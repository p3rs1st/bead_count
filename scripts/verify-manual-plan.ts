import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type ManualCase = {
  id: string;
  category: string;
  title: string;
  required: boolean;
  fixtures: string[];
  codePaths: string[];
  steps: string[];
  expectedResults: string[];
  requiredEvidence: string[];
};

type ManualPlan = {
  schemaVersion: number;
  updatedAt: string;
  objective: string;
  statusPolicy: Record<string, string>;
  fixtures: Array<{ id: string; path: string; required: boolean; purpose: string }>;
  cases: ManualCase[];
};

type ManualResult = {
  caseId: string;
  status: "pending" | "blocked" | "failed" | "passed";
  completionBlockersCoveredWhenPassed?: string[];
  tester: string;
  executedAt: string;
  environment: string;
  evidence: string[];
  captureCommands?: string[];
  requiredEvidenceChecklist?: string[];
  requiredStepChecklist?: string[];
  expectedResultChecklist?: string[];
  requiredOutcomeNotes?: string[];
  observations: string;
};

type ManualResults = {
  schemaVersion: number;
  updatedAt: string;
  summary: {
    overallStatus: "pending" | "blocked" | "failed" | "passed";
    completionClaim: string;
    testedBy: string;
    executionWindow: string;
    environments: string[];
  };
  results: ManualResult[];
};

type EnvironmentContext = {
  caseId: string;
  environment: string;
};

type ManualPlanCompletionBoundary = {
  isCompletionEvidence: boolean;
  planResultVerifierOnly: boolean;
  executesNativeManualCases: boolean;
  executesPickerWorkflow: boolean;
  executesShareSheetWorkflow: boolean;
  executesGestureWorkflow: boolean;
  executesResponsivenessWorkflow: boolean;
  executesHumanVisualReview: boolean;
  collectsNativeEvidence: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  clearsCompletionAuditBlockers: boolean;
  supportsCompletionOnlyWhenManualCompletionAchieved: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const PLAN_PATH = path.join(ARTIFACT_DIR, "manual-native-plan.json");
const RESULTS_PATH = path.join(process.cwd(), nativeManualResultArtifacts.liveResults);
const TEMPLATE_PATH = path.join(process.cwd(), nativeManualResultArtifacts.templateResults);
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-report.json");
const RESULTS_OVERRIDE_PATH = process.env.MANUAL_NATIVE_RESULTS_PATH;
const ALLOW_OVERRIDE_COMPLETION = process.env.MANUAL_NATIVE_RESULTS_ALLOW_OVERRIDE_COMPLETION === "1";
const DEVICE_EVIDENCE_DIR = "docs/test-cases/native-device-evidence";
const BASE_DEVICE_EVIDENCE = [
  `${DEVICE_EVIDENCE_DIR}/adb-devices.txt`,
  `${DEVICE_EVIDENCE_DIR}/device-props.txt`,
  `${DEVICE_EVIDENCE_DIR}/screenshot-status.txt`,
  `${DEVICE_EVIDENCE_DIR}/current-screen.png`,
  `${DEVICE_EVIDENCE_DIR}/ui-hierarchy-status.txt`,
  `${DEVICE_EVIDENCE_DIR}/current-ui.xml`,
];
const APP_SOURCE_FINGERPRINT_FILES = [
  "App.tsx",
  "app.json",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "src/lib/files.ts",
  "src/lib/inventory.ts",
  "src/lib/palette.ts",
  "src/lib/patternRecognition.ts",
  "src/lib/storage.ts",
  "src/lib/types.ts",
] as const;
const EXPECTED_MANUAL_FIXTURE_IDS = [
  "generated-grid-pattern",
  "pixelbeads-cute-cat-webp",
  "pixelbeads-spongebob-webp",
  "web-import-deltas",
  "web-missing-amount-deltas",
  "web-empty-deltas",
  "web-import-backup",
  "web-incomplete-backup",
  "web-missing-pattern-image-backup",
  "web-malformed-pattern-image-map-backup",
  "web-dirty-backup",
  "web-invalid-backup",
  "web-corrupt-manifest-backup",
  "web-missing-manifest-backup",
  "web-incompatible-backup",
  "saved-web-screenshots",
] as const;
const EXPECTED_MANUAL_CASE_IDS = [
  "native-pattern-generated-grid",
  "native-pattern-downloaded-webp",
  "native-excel-import",
  "native-backup-import",
  "native-export-share-sheets",
  "native-runtime-responsiveness",
  "native-zoom-gesture",
  "human-visual-review",
] as const;
const EXPECTED_MANUAL_CATEGORIES = [
  "manual-visual-review",
  "native-backup",
  "native-export",
  "native-gesture",
  "native-inventory-import",
  "native-pattern-import",
  "native-responsiveness",
] as const;
const COMPLETION_BLOCKER_CASE_IDS_BY_REQUIREMENT: Record<string, Array<(typeof EXPECTED_MANUAL_CASE_IDS)[number]>> = {
  "方便使用：常用流程可快捷完成且状态清晰": [...EXPECTED_MANUAL_CASE_IDS],
  "导入拼豆图纸并自动识别数量": ["native-pattern-generated-grid", "native-pattern-downloaded-webp"],
  "支持导入导出账号内容": ["native-backup-import", "native-export-share-sheets"],
  "使用功能按钮时不能无提示卡住，长操作完成时提示": ["native-runtime-responsiveness"],
  "UI 符合现代审美且可读": ["native-zoom-gesture", "human-visual-review"],
  "多次测试并保证功能正确性": [...EXPECTED_MANUAL_CASE_IDS],
  "测试所有功能": [...EXPECTED_MANUAL_CASE_IDS],
  "测试所有 UI": [...EXPECTED_MANUAL_CASE_IDS],
  "测试用例尽可能覆盖": [...EXPECTED_MANUAL_CASE_IDS],
};
const COMPLETION_BLOCKER_REQUIREMENTS_BY_CASE_ID = EXPECTED_MANUAL_CASE_IDS.reduce(
  (requirementsByCase, caseId) => ({
    ...requirementsByCase,
    [caseId]: Object.entries(COMPLETION_BLOCKER_CASE_IDS_BY_REQUIREMENT)
      .filter(([, caseIds]) => caseIds.includes(caseId))
      .map(([requirement]) => requirement),
  }),
  {} as Record<(typeof EXPECTED_MANUAL_CASE_IDS)[number], string[]>,
);

const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const existsInRepo = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));
const unique = (values: string[]) => Array.from(new Set(values));
const repoRelative = (filePath: string) => path.relative(process.cwd(), filePath);
const sha256Path = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const buildAppSourceFingerprint = () => {
  const hash = createHash("sha256");
  for (const relativePath of APP_SOURCE_FINGERPRINT_FILES) {
    const absolutePath = path.join(process.cwd(), relativePath);
    assert(existsSync(absolutePath), `app source fingerprint file is missing: ${relativePath}`);
    hash.update(`${relativePath}\0`);
    hash.update(readFileSync(absolutePath));
    hash.update("\0");
  }
  return hash.digest("hex");
};
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const buildSourceSnapshots = (resultSourcePath: string) =>
  [
    "scripts/verify-manual-plan.ts",
    "scripts/stableGeneratedReport.ts",
    "scripts/nativeManualResultArtifacts.ts",
    "scripts/nativeManualCaptureProvenance.ts",
    "scripts/nativeManualMediaEvidence.ts",
    "docs/test-cases/manual-native-plan.json",
    nativeManualResultArtifacts.templateResults,
    repoRelative(resultSourcePath),
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256Path(path.join(process.cwd(), relativePath)),
  }));
const isRepoEvidencePath = (value: string) =>
  value === "App.tsx" || value.startsWith("docs/") || value.startsWith("src/") || value.startsWith("scripts/");
const isSupportedRepoEvidencePath = (value: string) =>
  value.trim() === value && !path.isAbsolute(value) && !value.split(/[\\/]+/).includes("..") && isRepoEvidencePath(value);
const assertEvidencePathStaysInRepo = (caseId: string, evidencePath: string, absolutePath: string) => {
  const repoRoot = realpathSync(process.cwd());
  const realEvidencePath = realpathSync(absolutePath);
  const relativeRealPath = path.relative(repoRoot, realEvidencePath);
  assert(
    relativeRealPath && !relativeRealPath.startsWith("..") && !path.isAbsolute(relativeRealPath),
    `${caseId} evidence must resolve inside the repo: ${evidencePath}`,
  );
};
const TEXT_EVIDENCE_EXTENSIONS = new Set([".csv", ".log", ".md", ".txt", ".ts", ".tsx", ".xml"]);
const MIN_BINARY_EVIDENCE_BYTES = 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

type PngImage = {
  width: number;
  height: number;
  pixels: Buffer;
};

const hasTodoPlaceholder = (value: string) => /\bTODO\b|待填写|after real-device execution/i.test(value);
const hasNotesTemplatePlaceholder = (value: string) =>
  hasTodoPlaceholder(value) ||
  /Do not use this TODO template as passed evidence/i.test(value) ||
  /Do not list this template as passed evidence/i.test(value);
const assertNoTodoPlaceholder = (label: string, value: string) => {
  assert(!hasTodoPlaceholder(value), `${label} still contains a TODO placeholder`);
};
const assertNoNotesTemplatePlaceholder = (label: string, value: string) => {
  assert(!hasNotesTemplatePlaceholder(value), `${label} still contains a notes-template placeholder`);
};
const isTemplateEvidencePath = (value: string) => /\.template\./.test(value);
const parseIsoTimestampMs = (label: string, value: string) => {
  const timestampMs = Date.parse(value);
  assert(!Number.isNaN(timestampMs), `${label} is not a parseable timestamp: ${value}`);
  assert(/\d{4}-\d{2}-\d{2}T/.test(value), `${label} should be recorded as an ISO-like timestamp: ${value}`);
  return timestampMs;
};
const assertIsoTimestamp = (label: string, value: string) => {
  parseIsoTimestampMs(label, value);
};
const assertExecutionWindow = (value: string, executedResults: ManualResult[]) => {
  const [start, end] = value.split("/");
  assert(start && end, `manual summary executionWindow must be a timestamp range: ${value}`);
  const startMs = parseIsoTimestampMs("manual summary executionWindow start", start);
  const endMs = parseIsoTimestampMs("manual summary executionWindow end", end);
  assert(startMs <= endMs, "manual summary executionWindow start must not be after end");
  for (const result of executedResults) {
    const executedAtMs = parseIsoTimestampMs(`${result.caseId} executedAt`, result.executedAt);
    assert(
      executedAtMs >= startMs && executedAtMs <= endMs,
      `${result.caseId} executedAt must fall within manual summary executionWindow`,
    );
  }
};

const pngChannels = (colorType: number) => {
  if (colorType === 2) {
    return 3;
  }
  if (colorType === 6) {
    return 4;
  }
  throw new Error(`Unsupported PNG color type ${colorType}`);
};

const decodePng = (caseId: string, evidencePath: string, bytes: Buffer): PngImage => {
  assert(bytes.length >= 24, `${caseId} PNG evidence is too small to contain dimensions: ${evidencePath}`);
  assert(bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE), `${caseId} PNG evidence has invalid signature: ${evidencePath}`);
  assert.equal(bytes.subarray(12, 16).toString("ascii"), "IHDR", `${caseId} PNG evidence is missing IHDR: ${evidencePath}`);

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const data = bytes.subarray(dataStart, dataEnd);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  assert(width > 0, `${caseId} PNG evidence has invalid width: ${evidencePath}`);
  assert(height > 0, `${caseId} PNG evidence has invalid height: ${evidencePath}`);
  assert.equal(bitDepth, 8, `${caseId} PNG evidence must use 8-bit channels: ${evidencePath}`);
  assert(idatChunks.length > 0, `${caseId} PNG evidence has no image data: ${evidencePath}`);

  const channels = pngChannels(colorType);
  const rowBytes = width * channels;
  const inflated = inflateSync(Buffer.concat(idatChunks));
  const pixels = Buffer.alloc(width * height * 4);
  let sourceOffset = 0;
  let previousRow = Buffer.alloc(rowBytes);
  for (let y = 0; y < height; y += 1) {
    const filter = inflated[sourceOffset];
    sourceOffset += 1;
    const row = Buffer.from(inflated.subarray(sourceOffset, sourceOffset + rowBytes));
    sourceOffset += rowBytes;
    const recon = Buffer.alloc(rowBytes);

    for (let x = 0; x < rowBytes; x += 1) {
      const left = x >= channels ? recon[x - channels] : 0;
      const up = previousRow[x] ?? 0;
      const upLeft = x >= channels ? previousRow[x - channels] : 0;
      let predictor = 0;
      if (filter === 1) {
        predictor = left;
      } else if (filter === 2) {
        predictor = up;
      } else if (filter === 3) {
        predictor = Math.floor((left + up) / 2);
      } else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) {
        throw new Error(`${caseId} PNG evidence uses unsupported PNG filter ${filter}: ${evidencePath}`);
      }
      recon[x] = (row[x] + predictor) & 0xff;
    }

    for (let x = 0; x < width; x += 1) {
      const sourceIndex = x * channels;
      const targetIndex = (y * width + x) * 4;
      pixels[targetIndex] = recon[sourceIndex];
      pixels[targetIndex + 1] = recon[sourceIndex + 1];
      pixels[targetIndex + 2] = recon[sourceIndex + 2];
      pixels[targetIndex + 3] = channels === 4 ? recon[sourceIndex + 3] : 255;
    }
    previousRow = recon;
  }

  return { width, height, pixels };
};

const assertPngEvidence = (caseId: string, evidencePath: string, bytes: Buffer) => {
  const image = decodePng(caseId, evidencePath, bytes);
  const sampleStep = Math.max(1, Math.floor(Math.sqrt((image.width * image.height) / 12000)));
  const colorBuckets = new Set<string>();
  let sampledPixels = 0;
  let nonWhitePixels = 0;
  let nonDarkPixels = 0;

  for (let y = 0; y < image.height; y += sampleStep) {
    for (let x = 0; x < image.width; x += sampleStep) {
      const index = (y * image.width + x) * 4;
      const r = image.pixels[index];
      const g = image.pixels[index + 1];
      const b = image.pixels[index + 2];
      const alpha = image.pixels[index + 3];
      if (alpha < 10) {
        continue;
      }
      sampledPixels += 1;
      colorBuckets.add(`${Math.floor(r / 32)}:${Math.floor(g / 32)}:${Math.floor(b / 32)}`);
      if (!(r > 248 && g > 248 && b > 248)) {
        nonWhitePixels += 1;
      }
      if (r > 18 || g > 18 || b > 18) {
        nonDarkPixels += 1;
      }
    }
  }

  assert(sampledPixels > 0, `${caseId} PNG evidence has no visible pixels: ${evidencePath}`);
  assert(colorBuckets.size >= 2, `${caseId} PNG evidence is visually too flat: ${evidencePath}`);
  assert(nonWhitePixels / sampledPixels >= 0.01, `${caseId} PNG evidence is mostly blank white: ${evidencePath}`);
  assert(nonDarkPixels / sampledPixels >= 0.01, `${caseId} PNG evidence is mostly blank dark: ${evidencePath}`);
};

const assertMp4Evidence = (caseId: string, evidencePath: string, bytes: Buffer) => {
  assert(bytes.length >= MIN_BINARY_EVIDENCE_BYTES, `${caseId} MP4 evidence is too small to be substantive: ${evidencePath}`);
  assert(bytes.length >= 12, `${caseId} MP4 evidence is too small to contain an ftyp box: ${evidencePath}`);
  const boxSize = bytes.readUInt32BE(0);
  assert(boxSize >= 8 && boxSize <= bytes.length, `${caseId} MP4 evidence has invalid first box size: ${evidencePath}`);
  assert.equal(bytes.subarray(4, 8).toString("ascii"), "ftyp", `${caseId} MP4 evidence is missing ftyp signature: ${evidencePath}`);
  assert(bytes.subarray(8, 12).toString("ascii").trim().length > 0, `${caseId} MP4 evidence is missing major brand: ${evidencePath}`);
};

const assertStructurallyValidRepoEvidence = (caseId: string, evidencePath: string) => {
  const absolutePath = path.join(process.cwd(), evidencePath);
  const linkStats = lstatSync(absolutePath);
  assert(!linkStats.isSymbolicLink(), `${caseId} evidence must be a regular repo file, not a symlink: ${evidencePath}`);
  assertEvidencePathStaysInRepo(caseId, evidencePath, absolutePath);
  const stats = statSync(absolutePath);
  assert(stats.isFile(), `${caseId} evidence must be a file: ${evidencePath}`);
  assert(stats.size > 0, `${caseId} evidence file is empty: ${evidencePath}`);

  const extension = path.extname(evidencePath).toLowerCase();
  const bytes = readFileSync(absolutePath);

  if (extension === ".png") {
    decodePng(caseId, evidencePath, bytes);
    return;
  }

  if (extension === ".json") {
    assert.doesNotThrow(
      () => JSON.parse(bytes.toString("utf8")),
      `${caseId} JSON evidence must be parseable: ${evidencePath}`,
    );
    return;
  }

  if (TEXT_EVIDENCE_EXTENSIONS.has(extension)) {
    assert(bytes.toString("utf8").trim().length > 0, `${caseId} text evidence is blank: ${evidencePath}`);
    return;
  }

  if (extension === ".webp") {
    assert(
      bytes.length >= 12 &&
        bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
        bytes.subarray(8, 12).toString("ascii") === "WEBP",
      `${caseId} WebP evidence has invalid signature: ${evidencePath}`,
    );
    return;
  }

  if (extension === ".mp4") {
    assertMp4Evidence(caseId, evidencePath, bytes);
    return;
  }

  assert(
    bytes.length >= MIN_BINARY_EVIDENCE_BYTES,
    `${caseId} binary evidence is too small to be substantive: ${evidencePath}`,
  );
};

const assertSubstantiveRepoEvidence = (caseId: string, evidencePath: string) => {
  const extension = path.extname(evidencePath).toLowerCase();
  const bytes = readFileSync(path.join(process.cwd(), evidencePath));

  if (extension === ".png") {
    assertPngEvidence(caseId, evidencePath, bytes);
    return;
  }

  if (extension === ".mp4") {
    assertMp4Evidence(caseId, evidencePath, bytes);
    return;
  }

  assertStructurallyValidRepoEvidence(caseId, evidencePath);
};

const isCaseNotesEvidencePath = (caseId: string, evidencePath: string) =>
  evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) && evidencePath.endsWith(`${caseId}-notes.txt`);
const isCaseNativeMediaEvidencePath = (caseId: string, evidencePath: string) =>
  evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
  evidencePath.includes(caseId) &&
  (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")) &&
  !BASE_DEVICE_EVIDENCE.includes(evidencePath);
const isVisualReviewNativeMediaEvidencePath = (evidencePath: string) =>
  evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
  (evidencePath.includes("human-visual-review") || evidencePath.includes("visual-review")) &&
  (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")) &&
  !BASE_DEVICE_EVIDENCE.includes(evidencePath);

const VISUAL_REVIEW_SCREEN_LABELS = ["inventory", "pattern-detail", "account-export"] as const;
const GENERATED_GRID_EVIDENCE_LABELS = [
  "busy",
  "detail",
] as const;
const DOWNLOADED_WEBP_EVIDENCE_LABELS = [
  "picker",
  "result",
] as const;
const EXCEL_IMPORT_EVIDENCE_LABELS = [
  "before",
  "after-main",
  "filtered-rows",
  "empty-failure",
] as const;
const BACKUP_IMPORT_EVIDENCE_LABELS = [
  "before",
  "after",
  "missing-image-warning",
  "dirty-sanitized",
  "invalid-nonzip",
  "corrupt-manifest",
  "missing-manifest",
  "incompatible-version",
  "incomplete-failure",
] as const;
const EXPORT_SHARE_SHEET_EVIDENCE_LABELS = [
  "inventory-share-sheet",
  "backup-share-sheet",
  "pattern-share-sheet",
  "completion",
] as const;
const ZOOM_GESTURE_EVIDENCE_LABELS = [
  "viewer-open",
  "pinch-zoomed",
  "dragged-zoomed",
  "viewer-closed",
] as const;

const commandStdoutLines = (value: string) => {
  const lines = value.split(/\r?\n/);
  const stdoutIndex = lines.findIndex((line) => line.trim() === "stdout:");
  const stderrIndex = lines.findIndex((line, index) => index > stdoutIndex && line.trim() === "stderr:");
  if (stdoutIndex === -1 || stderrIndex === -1) {
    return [];
  }
  return lines.slice(stdoutIndex + 1, stderrIndex).map((line) => line.trim()).filter(Boolean);
};

const onlineAdbDeviceSerials = (value: string) =>
  commandStdoutLines(value)
    .map((line) => line.trim())
    .flatMap((line) => {
      if (!line || line.startsWith("$") || line.startsWith("List of devices")) {
        return [];
      }
      const [serial, state] = line.split(/\s+/);
      return serial && state === "device" ? [serial] : [];
    });

const assertAdbDevicesEvidence = (caseId: string, value: string) => {
  assert(/adb devices -l/.test(value), `${caseId} passed base device evidence must include adb devices -l command`);
  assert(/exitCode=0/.test(value), `${caseId} passed base device evidence must include successful adb exitCode`);
  assert(/stdout:\s*\r?\n/.test(value), `${caseId} passed base device evidence must include stdout block`);
  assert(/List of devices attached/.test(value), `${caseId} passed base device evidence must include adb devices header`);
  const serials = onlineAdbDeviceSerials(value);
  assert(serials.length > 0, `${caseId} passed base device evidence must include an online adb device`);
  return serials;
};

const provenanceAdbDeviceSerials = (value: string) => {
  const adbDevicesIndex = value
    .split(/\r?\n/)
    .findIndex((line) => line.trim() === "ADB devices:");
  if (adbDevicesIndex === -1) {
    return [];
  }
  return value
    .split(/\r?\n/)
    .slice(adbDevicesIndex + 1)
    .map((line) => line.trim())
    .flatMap((line) => {
      const match = line.match(/^-\s+(\S+)\s+device\b/);
      return match?.[1] ? [match[1]] : [];
    });
};

const devicePropsCommandSerial = (value: string) => {
  const commandLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("$") && /getprop ro\.product\.manufacturer/.test(line));
  return commandLine?.match(/\badb\s+-s\s+(\S+)\s+shell\s+['"]?getprop\s+ro\.product\.manufacturer\b/)?.[1] ?? null;
};

const screenshotCommandSerial = (value: string) => {
  const commandLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("$") && /exec-out\s+screencap\s+-p/.test(line));
  return commandLine?.match(/\badb\s+-s\s+(\S+)\s+exec-out\s+screencap\s+-p\b/)?.[1] ?? null;
};

const screencapCommandSerials = (value: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("$") && /exec-out\s+screencap\s+-p/.test(line))
    .flatMap((line) => {
      const serial = line.match(/\badb\s+-s\s+(\S+)\s+exec-out\s+screencap\s+-p\b/)?.[1];
      return serial ? [serial] : [];
    });

const screenrecordCommandSerial = (value: string) => {
  const commandLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("$") && /\bshell\s+screenrecord\b/.test(line));
  return commandLine?.match(/\badb\s+-s\s+(\S+)\s+shell\s+screenrecord\b/)?.[1] ?? null;
};

const screenrecordPullCommandSerial = (value: string) => {
  const commandLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("$") && /\bpull\b/.test(line));
  return commandLine?.match(/\badb\s+-s\s+(\S+)\s+pull\b/)?.[1] ?? null;
};

const uiDumpCommandSerial = (value: string) => {
  const commandLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("$") && /\bshell\s+uiautomator\s+dump\b/.test(line));
  return commandLine?.match(/\badb\s+-s\s+(\S+)\s+shell\s+uiautomator\s+dump\b/)?.[1] ?? null;
};

const uiDumpPullCommandSerial = (value: string) => {
  const commandLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("$") && /\bpull\b/.test(line));
  return commandLine?.match(/\badb\s+-s\s+(\S+)\s+pull\b/)?.[1] ?? null;
};

const screenshotCommandWritesPath = (value: string, evidencePath: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .some((line) => {
      if (!line.startsWith("$")) {
        return false;
      }
      const outputPath = line.match(/>\s+(.+)$/)?.[1]?.trim();
      return outputPath === evidencePath || outputPath === path.join(process.cwd(), evidencePath);
    });

const pullCommandWritesPath = (value: string, evidencePath: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .some((line) => {
      if (!line.startsWith("$") || !/\bpull\b/.test(line)) {
        return false;
      }
      const parts = line.split(/\s+/);
      const outputPath = parts.at(-1);
      return outputPath === evidencePath || outputPath === path.join(process.cwd(), evidencePath);
    });

const assertOutputFingerprint = (caseId: string, value: string, evidencePath: string, label: string) => {
  const absolutePath = path.join(process.cwd(), evidencePath);
  const bytes = statSync(absolutePath).size;
  const sha256 = sha256Path(absolutePath);
  assert(
    new RegExp(`^outputBytes=${bytes}$`, "m").test(value),
    `${caseId} ${label} must record outputBytes for ${evidencePath}`,
  );
  assert(
    new RegExp(`^outputSha256=${sha256}$`, "m").test(value),
    `${caseId} ${label} must record outputSha256 for ${evidencePath}`,
  );
};

const assertUiHierarchyEvidence = (caseId: string, evidencePath: string) => {
  const text = readFileSync(path.join(process.cwd(), evidencePath), "utf8");
  const nodeCount = (text.match(/<node\b/g) ?? []).length;
  const textLikeAttributeCount = (text.match(/\b(?:text|content-desc|resource-id)="[^"]+"/g) ?? []).length;
  assert(/^\s*<\?xml\b/.test(text), `${caseId} UI hierarchy evidence must start with XML declaration: ${evidencePath}`);
  assert(/<hierarchy\b/.test(text), `${caseId} UI hierarchy evidence must include a hierarchy root: ${evidencePath}`);
  assert(nodeCount > 0, `${caseId} UI hierarchy evidence must include native UI nodes: ${evidencePath}`);
  assert(
    textLikeAttributeCount > 0,
    `${caseId} UI hierarchy evidence must include text, content-desc, or resource-id attributes: ${evidencePath}`,
  );
};

const assertDevicePropsEvidence = (caseId: string, onlineSerials: string[]) => {
  const devicePropsPath = `${DEVICE_EVIDENCE_DIR}/device-props.txt`;
  const devicePropsText = readFileSync(path.join(process.cwd(), devicePropsPath), "utf8");
  assert(/getprop ro\.product\.manufacturer/.test(devicePropsText), `${caseId} passed base device evidence must include device getprop command`);
  assert(/exitCode=0/.test(devicePropsText), `${caseId} passed base device evidence must include successful device getprop exitCode`);
  const serial = devicePropsCommandSerial(devicePropsText);
  assert(serial, `${caseId} passed base device evidence must include device getprop serial`);
  assert(
    onlineSerials.includes(serial),
    `${caseId} passed base device evidence must use the same online adb device serial for device getprop`,
  );
  const props = commandStdoutLines(devicePropsText);
  assert(props.length >= 5, `${caseId} passed base device evidence must include manufacturer, model, OS, SDK, and ABI`);
  assert(/^\d+$/.test(props[3]), `${caseId} passed base device evidence must include numeric Android SDK`);
  const propLabels = ["manufacturer", "model", "OS", "SDK", "ABI"];
  for (const [index, value] of props.slice(0, 5).entries()) {
    assert(
      !/^(unknown|null|undefined|n\/a|na|-|todo)$/i.test(value),
      `${caseId} passed base device evidence must include non-placeholder ${propLabels[index]}`,
    );
  }
};

const assertScreenshotStatusEvidence = (caseId: string, onlineSerials: string[]) => {
  const screenshotStatusPath = `${DEVICE_EVIDENCE_DIR}/screenshot-status.txt`;
  assert(existsInRepo(screenshotStatusPath), `${caseId} passed base screen evidence must include ${screenshotStatusPath}`);
  const screenshotStatusText = readFileSync(path.join(process.cwd(), screenshotStatusPath), "utf8");
  assert(/exec-out\s+screencap\s+-p/.test(screenshotStatusText), `${caseId} passed base screen evidence must include adb screencap command`);
  assert(/exitCode=0/.test(screenshotStatusText), `${caseId} passed base screen evidence must include successful adb screencap exitCode`);
  assert(
    screenshotCommandWritesPath(screenshotStatusText, `${DEVICE_EVIDENCE_DIR}/current-screen.png`),
    `${caseId} passed base screen evidence must write adb screencap to current-screen.png`,
  );
  const serial = screenshotCommandSerial(screenshotStatusText);
  assert(serial, `${caseId} passed base screen evidence must include adb screencap serial`);
  assert(
    onlineSerials.includes(serial),
    `${caseId} passed base screen evidence must use the same online adb device serial for screencap`,
  );
  assertOutputFingerprint(
    caseId,
    screenshotStatusText,
    `${DEVICE_EVIDENCE_DIR}/current-screen.png`,
    "passed base screen evidence",
  );
};

const assertUiHierarchyStatusEvidence = (caseId: string, onlineSerials: string[]) => {
  const uiStatusPath = `${DEVICE_EVIDENCE_DIR}/ui-hierarchy-status.txt`;
  assert(existsInRepo(uiStatusPath), `${caseId} passed base UI hierarchy evidence must include ${uiStatusPath}`);
  const uiStatusText = readFileSync(path.join(process.cwd(), uiStatusPath), "utf8");
  assert(/\bshell\s+uiautomator\s+dump\b/.test(uiStatusText), `${caseId} passed base UI hierarchy evidence must include uiautomator dump command`);
  assert(/\bpull\b/.test(uiStatusText), `${caseId} passed base UI hierarchy evidence must include adb pull command`);
  assert(/exitCode=0/.test(uiStatusText), `${caseId} passed base UI hierarchy evidence must include successful uiautomator dump exitCode`);
  assert(/pullExitCode=0/.test(uiStatusText), `${caseId} passed base UI hierarchy evidence must include successful UI hierarchy pullExitCode`);
  assert(
    pullCommandWritesPath(uiStatusText, `${DEVICE_EVIDENCE_DIR}/current-ui.xml`),
    `${caseId} passed base UI hierarchy evidence must pull to current-ui.xml`,
  );
  const dumpSerial = uiDumpCommandSerial(uiStatusText);
  assert(dumpSerial, `${caseId} passed base UI hierarchy evidence must include uiautomator dump serial`);
  assert(
    onlineSerials.includes(dumpSerial),
    `${caseId} passed base UI hierarchy evidence must use the same online adb device serial for uiautomator dump`,
  );
  const pullSerial = uiDumpPullCommandSerial(uiStatusText);
  assert(pullSerial, `${caseId} passed base UI hierarchy evidence must include adb pull serial`);
  assert.equal(
    pullSerial,
    dumpSerial,
    `${caseId} passed base UI hierarchy evidence must use the same adb serial for uiautomator dump and pull`,
  );
  assertOutputFingerprint(caseId, uiStatusText, `${DEVICE_EVIDENCE_DIR}/current-ui.xml`, "passed base UI hierarchy evidence");
  assertUiHierarchyEvidence(caseId, `${DEVICE_EVIDENCE_DIR}/current-ui.xml`);
};

const assertPassedBaseDeviceEvidence = (caseId: string) => {
  const adbDevicesPath = `${DEVICE_EVIDENCE_DIR}/adb-devices.txt`;
  const adbDevicesText = readFileSync(path.join(process.cwd(), adbDevicesPath), "utf8");
  const onlineSerials = assertAdbDevicesEvidence(caseId, adbDevicesText);
  assertDevicePropsEvidence(caseId, onlineSerials);
  assertScreenshotStatusEvidence(caseId, onlineSerials);
  assertUiHierarchyStatusEvidence(caseId, onlineSerials);
  return onlineSerials;
};

const caseScreenshotStatusPath = (evidencePath: string) =>
  `${evidencePath.slice(0, -path.extname(evidencePath).length)}-screenshot-status.txt`;
const caseVideoStatusPath = (evidencePath: string) =>
  `${evidencePath.slice(0, -path.extname(evidencePath).length)}-screenrecord-status.txt`;
const caseUiHierarchyStatusPath = (evidencePath: string) =>
  `${evidencePath.slice(0, -"-ui.xml".length)}-ui-hierarchy-status.txt`;
const caseCaptureProvenancePath = (artifactStemPath: string) => `${artifactStemPath}-capture-provenance.txt`;
const caseForegroundFocusPath = (artifactStemPath: string) => `${artifactStemPath}-focus.txt`;
const caseForegroundActivityPath = (artifactStemPath: string) => `${artifactStemPath}-activity-top.txt`;
const captureCommandCaseId = (command: string) => command.match(/\bCASE_ID=([^\s]+)/)?.[1] ?? "";
const captureCommandLabel = (command: string) => command.match(/\bCAPTURE_LABEL=([^\s]+)/)?.[1] ?? "";
const captureCommandNeedsVideo = (command: string) => /\bCAPTURE_VIDEO=1\b/.test(command);
const captureArtifactStem = (caseId: string, label: string) =>
  caseId === "human-visual-review" && label.startsWith("native-visual-review-") ? label : `${caseId}-${label}`;
const externalForegroundMatchersByCapture: Array<{
  caseId: string;
  labels: readonly string[];
  pattern: RegExp;
}> = [
  {
    caseId: "native-pattern-downloaded-webp",
    labels: ["picker"],
    pattern: /com\.android\.providers\.media\.module|PhotoPickerActivity|photopicker/i,
  },
  {
    caseId: "native-export-share-sheets",
    labels: ["inventory-share-sheet", "backup-share-sheet", "pattern-share-sheet"],
    pattern: /com\.android\.intentresolver|ChooserActivity|ResolverActivity|ShareSheet|sharesheet/i,
  },
];
const artifactStemLabel = (caseId: string, artifactStemPath: string) => {
  const stem = path.basename(artifactStemPath);
  if (caseId === "human-visual-review" && stem.startsWith("native-visual-review-")) {
    return stem;
  }
  const prefix = `${caseId}-`;
  return stem.startsWith(prefix) ? stem.slice(prefix.length) : "";
};
const foregroundMatchesExpectedUi = (caseId: string, label: string, focusText: string, activityText: string) => {
  if (focusText.includes("com.anonymous.bead_count") || activityText.includes("com.anonymous.bead_count")) {
    return true;
  }
  const matcher = externalForegroundMatchersByCapture.find((item) => item.caseId === caseId && item.labels.includes(label));
  return Boolean(matcher?.pattern.test(`${focusText}\n${activityText}`));
};
const captureCommandExpectedArtifacts = (command: string) => {
  const caseId = captureCommandCaseId(command);
  const label = captureCommandLabel(command);
  assert(caseId, `capture command must include CASE_ID: ${command}`);
  assert(label, `capture command must include CAPTURE_LABEL: ${command}`);
  const stem = captureArtifactStem(caseId, label);
  const mediaPath = captureCommandNeedsVideo(command)
    ? `${DEVICE_EVIDENCE_DIR}/${stem}.mp4`
    : `${DEVICE_EVIDENCE_DIR}/${stem}.png`;
  return {
    caseId,
    label,
    needsVideo: captureCommandNeedsVideo(command),
    mediaPath,
    mediaStatusPath: captureCommandNeedsVideo(command) ? caseVideoStatusPath(mediaPath) : caseScreenshotStatusPath(mediaPath),
    captureProvenancePath: caseCaptureProvenancePath(`${DEVICE_EVIDENCE_DIR}/${stem}`),
    uiHierarchyPath: `${DEVICE_EVIDENCE_DIR}/${stem}-ui.xml`,
    uiHierarchyStatusPath: `${DEVICE_EVIDENCE_DIR}/${stem}-ui-hierarchy-status.txt`,
    foregroundFocusPath: `${DEVICE_EVIDENCE_DIR}/${stem}-focus.txt`,
    foregroundActivityPath: `${DEVICE_EVIDENCE_DIR}/${stem}-activity-top.txt`,
  };
};

const assertCaseCaptureProvenanceEvidence = (
  caseId: string,
  provenancePath: string,
  expectedLabel: string,
  expectedMediaPath: string,
) => {
  assert(existsInRepo(provenancePath), `${caseId} passed capture provenance evidence must include ${provenancePath}`);
  const provenanceText = readFileSync(path.join(process.cwd(), provenancePath), "utf8");
  const selectedSerial = provenanceText.match(/^Selected adb serial:\s*(\S+)$/m)?.[1];
  assert(selectedSerial, `${caseId} passed capture provenance must record Selected adb serial in ${provenancePath}`);
  assert(
    provenanceText.includes(`Case: ${caseId}`),
    `${caseId} passed capture provenance must record Case: ${caseId} in ${provenancePath}`,
  );
  assert(
    provenanceText.includes(`Capture label: ${expectedLabel}`),
    `${caseId} passed capture provenance must record Capture label: ${expectedLabel} in ${provenancePath}`,
  );
  assert(
    provenanceAdbDeviceSerials(provenanceText).includes(selectedSerial),
    `${caseId} passed capture provenance must include selected serial in its ADB devices block in ${provenancePath}`,
  );
  assert(
    provenanceText.includes("Package: com.anonymous.bead_count"),
    `${caseId} passed capture provenance must record package com.anonymous.bead_count in ${provenancePath}`,
  );
  assert(
    provenanceText.includes(`App source fingerprint: ${currentAppSourceFingerprint}`),
    `${caseId} passed capture provenance must include current app source fingerprint ${currentAppSourceFingerprint} in ${provenancePath}`,
  );
  assert(
    provenanceText.includes(expectedMediaPath),
    `${caseId} passed capture provenance must reference captured media path ${expectedMediaPath} in ${provenancePath}`,
  );
  assert(
    provenanceText.includes(
      "Boundary: this provenance file records capture context only. It is not manual/native completion evidence by itself.",
    ),
    `${caseId} passed capture provenance must keep the non-completion boundary text in ${provenancePath}`,
  );
  return selectedSerial;
};

const assertCaseForegroundEvidence = (caseId: string, artifactStemPath: string, expectedSerials: readonly string[] | null) => {
  const focusPath = caseForegroundFocusPath(artifactStemPath);
  const activityPath = caseForegroundActivityPath(artifactStemPath);
  assert(existsInRepo(focusPath), `${caseId} passed foreground evidence must include ${focusPath}`);
  assert(existsInRepo(activityPath), `${caseId} passed foreground evidence must include ${activityPath}`);
  const focusText = readFileSync(path.join(process.cwd(), focusPath), "utf8");
  const activityText = readFileSync(path.join(process.cwd(), activityPath), "utf8");
  assert(/dumpsys\s+window/.test(focusText), `${caseId} foreground focus evidence must include dumpsys window command`);
  assert(/dumpsys\s+activity\s+top/.test(activityText), `${caseId} foreground activity evidence must include dumpsys activity top command`);
  assert(/exitCode=0/.test(focusText), `${caseId} foreground focus evidence must include successful exitCode`);
  assert(/exitCode=0/.test(activityText), `${caseId} foreground activity evidence must include successful exitCode`);
  const label = artifactStemLabel(caseId, artifactStemPath);
  assert(
    foregroundMatchesExpectedUi(caseId, label, focusText, activityText),
    `${caseId} foreground evidence must show com.anonymous.bead_count or the allowed system UI in focus or top activity for ${artifactStemPath}`,
  );
  const focusSerial = focusText.match(/\badb\s+-s\s+(\S+)\s+shell\s+dumpsys\s+window\b/)?.[1];
  const activitySerial = activityText.match(/\badb\s+-s\s+(\S+)\s+shell\s+dumpsys\s+activity\s+top\b/)?.[1];
  assert(focusSerial, `${caseId} foreground focus evidence must include adb serial`);
  assert(activitySerial, `${caseId} foreground activity evidence must include adb serial`);
  if (expectedSerials) {
    assert(
      expectedSerials.includes(focusSerial),
      `${caseId} foreground evidence must use the expected adb device serial for ${artifactStemPath}`,
    );
  }
  assert.equal(
    activitySerial,
    focusSerial,
    `${caseId} foreground focus and activity evidence must use the same adb device serial for ${artifactStemPath}`,
  );
  return focusSerial;
};

const assertCaseNativeScreenshotStatusEvidence = (
  caseId: string,
  mediaPath: string,
  expectedSerials: readonly string[] | null,
) => {
  if (!mediaPath.endsWith(".png")) {
    return null;
  }
  const statusPath = caseScreenshotStatusPath(mediaPath);
  assert(existsInRepo(statusPath), `${caseId} passed native screenshot evidence must include ${statusPath}`);
  const statusText = readFileSync(path.join(process.cwd(), statusPath), "utf8");
  assert(/exec-out\s+screencap\s+-p/.test(statusText), `${caseId} passed native screenshot evidence must include adb screencap command for ${mediaPath}`);
  assert(/exitCode=0/.test(statusText), `${caseId} passed native screenshot evidence must include successful adb screencap exitCode for ${mediaPath}`);
  assert(
    screenshotCommandWritesPath(statusText, mediaPath),
    `${caseId} passed native screenshot evidence must write adb screencap to ${mediaPath}`,
  );
  const serial = screenshotCommandSerial(statusText);
  assert(serial, `${caseId} passed native screenshot evidence must include adb screencap serial for ${mediaPath}`);
  if (expectedSerials) {
    assert(
      expectedSerials.includes(serial),
      `${caseId} passed native screenshot evidence must use the expected adb device serial for ${mediaPath}`,
    );
  }
  assertOutputFingerprint(caseId, statusText, mediaPath, "passed native screenshot evidence");
  return serial;
};

const assertCaseNativeVideoStatusEvidence = (
  caseId: string,
  mediaPath: string,
  expectedSerials: readonly string[] | null,
) => {
  if (!mediaPath.endsWith(".mp4")) {
    return null;
  }
  const statusPath = caseVideoStatusPath(mediaPath);
  assert(existsInRepo(statusPath), `${caseId} passed native video evidence must include ${statusPath}`);
  const statusText = readFileSync(path.join(process.cwd(), statusPath), "utf8");
  assert(/\bshell\s+screenrecord\b/.test(statusText), `${caseId} passed native video evidence must include adb screenrecord command for ${mediaPath}`);
  if (/^hostEncodedFallback=used$/m.test(statusText)) {
    const frameCount = Number(statusText.match(/^hostEncodedFallbackFrameCount=(\d+)$/m)?.[1] ?? "0");
    assert(frameCount >= 2, `${caseId} passed native fallback video evidence must record at least two adb screencap frames for ${mediaPath}`);
    assert(/hostFfmpegExitCode=0/.test(statusText), `${caseId} passed native fallback video evidence must include successful host ffmpeg exitCode for ${mediaPath}`);
    assert(!/^frameExitCode=(?!0$).+/m.test(statusText), `${caseId} passed native fallback video evidence must have successful adb screencap frame exitCodes for ${mediaPath}`);
    const frameSerials = screencapCommandSerials(statusText);
    assert(frameSerials.length >= frameCount, `${caseId} passed native fallback video evidence must include adb screencap serials for ${mediaPath}`);
    assert(
      !expectedSerials || frameSerials.every((serial) => expectedSerials.includes(serial)),
      `${caseId} passed native fallback video evidence must use the expected adb device serial for screencap frames ${mediaPath}`,
    );
    assert.equal(
      new Set(frameSerials).size,
      1,
      `${caseId} passed native fallback video evidence must use one adb serial for every screencap frame ${mediaPath}`,
    );
    assertOutputFingerprint(caseId, statusText, mediaPath, "passed native fallback video evidence");
    return frameSerials[0];
  }
  assert(/\bpull\b/.test(statusText), `${caseId} passed native video evidence must include adb pull command for ${mediaPath}`);
  assert(/exitCode=0/.test(statusText), `${caseId} passed native video evidence must include successful adb screenrecord exitCode for ${mediaPath}`);
  assert(/pullExitCode=0/.test(statusText), `${caseId} passed native video evidence must include successful adb pull exitCode for ${mediaPath}`);
  assert(
    pullCommandWritesPath(statusText, mediaPath),
    `${caseId} passed native video evidence must pull screenrecord to ${mediaPath}`,
  );
  const recordSerial = screenrecordCommandSerial(statusText);
  assert(recordSerial, `${caseId} passed native video evidence must include adb screenrecord serial for ${mediaPath}`);
  if (expectedSerials) {
    assert(
      expectedSerials.includes(recordSerial),
      `${caseId} passed native video evidence must use the expected adb device serial for ${mediaPath}`,
    );
  }
  const pullSerial = screenrecordPullCommandSerial(statusText);
  assert(pullSerial, `${caseId} passed native video evidence must include adb pull serial for ${mediaPath}`);
  assert.equal(
    pullSerial,
    recordSerial,
    `${caseId} passed native video evidence must use the same adb serial for screenrecord and pull ${mediaPath}`,
  );
  assertOutputFingerprint(caseId, statusText, mediaPath, "passed native video evidence");
  return recordSerial;
};

const assertCaseUiHierarchyStatusEvidence = (
  caseId: string,
  hierarchyPath: string,
  expectedSerials: readonly string[] | null,
) => {
  assert(hierarchyPath.endsWith("-ui.xml"), `${caseId} UI hierarchy evidence must use a -ui.xml filename: ${hierarchyPath}`);
  const statusPath = caseUiHierarchyStatusPath(hierarchyPath);
  assert(existsInRepo(statusPath), `${caseId} passed UI hierarchy evidence must include ${statusPath}`);
  const statusText = readFileSync(path.join(process.cwd(), statusPath), "utf8");
  assert(/\bshell\s+uiautomator\s+dump\b/.test(statusText), `${caseId} passed UI hierarchy evidence must include uiautomator dump command for ${hierarchyPath}`);
  assert(/\bpull\b/.test(statusText), `${caseId} passed UI hierarchy evidence must include adb pull command for ${hierarchyPath}`);
  assert(/exitCode=0/.test(statusText), `${caseId} passed UI hierarchy evidence must include successful uiautomator dump exitCode for ${hierarchyPath}`);
  assert(/pullExitCode=0/.test(statusText), `${caseId} passed UI hierarchy evidence must include successful adb pullExitCode for ${hierarchyPath}`);
  assert(
    pullCommandWritesPath(statusText, hierarchyPath),
    `${caseId} passed UI hierarchy evidence must pull to ${hierarchyPath}`,
  );
  const dumpSerial = uiDumpCommandSerial(statusText);
  assert(dumpSerial, `${caseId} passed UI hierarchy evidence must include uiautomator dump serial for ${hierarchyPath}`);
  if (expectedSerials) {
    assert(
      expectedSerials.includes(dumpSerial),
      `${caseId} passed UI hierarchy evidence must use the expected adb device serial for ${hierarchyPath}`,
    );
  }
  const pullSerial = uiDumpPullCommandSerial(statusText);
  assert(pullSerial, `${caseId} passed UI hierarchy evidence must include adb pull serial for ${hierarchyPath}`);
  assert.equal(
    pullSerial,
    dumpSerial,
    `${caseId} passed UI hierarchy evidence must use the same adb serial for dump and pull ${hierarchyPath}`,
  );
  assertOutputFingerprint(caseId, statusText, hierarchyPath, "passed UI hierarchy evidence");
  assertUiHierarchyEvidence(caseId, hierarchyPath);
  return dumpSerial;
};

const RESPONSIVENESS_EVIDENCE_LABELS = ["recognition", "backup-import", "backup-export"] as const;

const assertResponsivenessActionEvidence = (
  result: ManualResult,
  nativeMediaEvidence: string[],
  uiHierarchyEvidence: string[],
) => {
  const performanceEvidence = result.evidence.filter(
    (evidencePath) =>
      evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
      evidencePath.includes(result.caseId) &&
      evidencePath.endsWith("-gfxinfo.txt"),
  );
  for (const label of RESPONSIVENESS_EVIDENCE_LABELS) {
    assert(
      nativeMediaEvidence.some((evidencePath) => evidencePath.includes(`${result.caseId}-${label}`)),
      `${result.caseId} passed evidence must include ${label} native image or video evidence`,
    );
    assert(
      uiHierarchyEvidence.some((evidencePath) => evidencePath.includes(`${result.caseId}-${label}`)),
      `${result.caseId} passed evidence must include ${label} UI hierarchy evidence`,
    );
    assert(
      performanceEvidence.some((evidencePath) => evidencePath.includes(`${result.caseId}-${label}`)),
      `${result.caseId} passed evidence must include ${label} gfxinfo performance evidence`,
    );
  }
  for (const evidencePath of performanceEvidence) {
    const text = readFileSync(path.join(process.cwd(), evidencePath), "utf8");
    assert(/\bdumpsys\s+gfxinfo\s+com\.anonymous\.bead_count\b/.test(text), `${result.caseId} gfxinfo evidence must include the adb dumpsys command`);
    assert(/exitCode=0/.test(text), `${result.caseId} gfxinfo evidence must include successful exitCode`);
    const serial = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.startsWith("$") && /\bdumpsys\s+gfxinfo\b/.test(line))
      ?.match(/\badb\s+-s\s+(\S+)\s+shell\s+dumpsys\s+gfxinfo\b/)?.[1];
    assert(serial, `${result.caseId} gfxinfo evidence must include adb serial`);
    assert(
      /Profile data in ms|Janky frames|Total frames rendered|Stats since|Draw\s+Prepare\s+Process\s+Execute/i.test(text),
      `${result.caseId} gfxinfo evidence must include Android frame timing output`,
    );
  }
};

const assertPassedCaseEvidenceCoverage = (result: ManualResult) => {
  assert(result.captureCommands?.length, `${result.caseId} passed result must keep capture commands used for evidence collection`);
  const notesEvidencePaths = result.evidence.filter((evidencePath) => isCaseNotesEvidencePath(result.caseId, evidencePath));
  const canonicalNotesPath = `${DEVICE_EVIDENCE_DIR}/${result.caseId}-notes.txt`;
  assert(
    notesEvidencePaths.length > 0,
    `${result.caseId} passed evidence must include case-specific notes under native-device-evidence`,
  );
  assert.equal(notesEvidencePaths.length, 1, `${result.caseId} passed evidence must include exactly one case-specific notes file`);
  assert.equal(
    notesEvidencePaths[0],
    canonicalNotesPath,
    `${result.caseId} passed evidence must use canonical notes path ${canonicalNotesPath}`,
  );
  for (const evidencePath of BASE_DEVICE_EVIDENCE) {
    assert(result.evidence.includes(evidencePath), `${result.caseId} passed evidence must include ${evidencePath}`);
  }
  for (const command of result.captureCommands) {
    const expectedArtifacts = captureCommandExpectedArtifacts(command);
    assert.equal(expectedArtifacts.caseId, result.caseId, `${result.caseId} passed capture command CASE_ID mismatch: ${command}`);
    assert(
      result.evidence.includes(expectedArtifacts.mediaPath),
      `${result.caseId} passed evidence must include ${expectedArtifacts.label} ${expectedArtifacts.needsVideo ? "video" : "screenshot"} from capture command: ${expectedArtifacts.mediaPath}`,
    );
    assert(
      result.evidence.includes(expectedArtifacts.mediaStatusPath),
      `${result.caseId} passed evidence must include ${expectedArtifacts.label} media status from capture command: ${expectedArtifacts.mediaStatusPath}`,
    );
    assert(
      result.evidence.includes(expectedArtifacts.captureProvenancePath),
      `${result.caseId} passed evidence must include ${expectedArtifacts.label} capture provenance from capture command: ${expectedArtifacts.captureProvenancePath}`,
    );
    assert(
      result.evidence.includes(expectedArtifacts.uiHierarchyPath),
      `${result.caseId} passed evidence must include ${expectedArtifacts.label} UI hierarchy from capture command: ${expectedArtifacts.uiHierarchyPath}`,
    );
    assert(
      result.evidence.includes(expectedArtifacts.uiHierarchyStatusPath),
      `${result.caseId} passed evidence must include ${expectedArtifacts.label} UI hierarchy status from capture command: ${expectedArtifacts.uiHierarchyStatusPath}`,
    );
    assert(
      result.evidence.includes(expectedArtifacts.foregroundFocusPath),
      `${result.caseId} passed evidence must include ${expectedArtifacts.label} foreground focus from capture command: ${expectedArtifacts.foregroundFocusPath}`,
    );
    assert(
      result.evidence.includes(expectedArtifacts.foregroundActivityPath),
      `${result.caseId} passed evidence must include ${expectedArtifacts.label} foreground activity from capture command: ${expectedArtifacts.foregroundActivityPath}`,
    );
    const provenanceSerial = assertCaseCaptureProvenanceEvidence(
      result.caseId,
      expectedArtifacts.captureProvenancePath,
      expectedArtifacts.label,
      expectedArtifacts.mediaPath,
    );
    const captureSerials = [provenanceSerial];
    const mediaSerial = expectedArtifacts.needsVideo
      ? assertCaseNativeVideoStatusEvidence(result.caseId, expectedArtifacts.mediaPath, captureSerials)
      : assertCaseNativeScreenshotStatusEvidence(result.caseId, expectedArtifacts.mediaPath, captureSerials);
    assert(mediaSerial, `${result.caseId} passed capture command must expose media adb serial for ${expectedArtifacts.label}`);
    const uiSerial = assertCaseUiHierarchyStatusEvidence(result.caseId, expectedArtifacts.uiHierarchyPath, captureSerials);
    const foregroundSerial = assertCaseForegroundEvidence(
      result.caseId,
      expectedArtifacts.uiHierarchyPath.slice(0, -"-ui.xml".length),
      captureSerials,
    );
    assert.equal(
      mediaSerial,
      provenanceSerial,
      `${result.caseId} passed capture evidence must use the provenance adb serial for media: ${expectedArtifacts.label}`,
    );
    assert.equal(
      uiSerial,
      mediaSerial,
      `${result.caseId} passed capture evidence must use the same adb serial for media and UI hierarchy: ${expectedArtifacts.label}`,
    );
    assert.equal(
      foregroundSerial,
      mediaSerial,
      `${result.caseId} passed capture evidence must use the same adb serial for media and foreground: ${expectedArtifacts.label}`,
    );
  }
  if (result.caseId === "human-visual-review") {
    assert(
      result.evidence.includes("docs/test-cases/visual-review-report.json") &&
        result.evidence.includes("docs/test-cases/web-visual-review-report.json"),
      "human-visual-review passed evidence must include saved Web visual review reports",
    );
    const visualMediaEvidence = result.evidence.filter((evidencePath) => isVisualReviewNativeMediaEvidencePath(evidencePath));
    assert(
      visualMediaEvidence.length > 0,
      "human-visual-review passed evidence must include visual-review native screen image or video evidence",
    );
    for (const mediaPath of visualMediaEvidence) {
      assertCaseNativeScreenshotStatusEvidence(result.caseId, mediaPath, null);
      assertCaseNativeVideoStatusEvidence(result.caseId, mediaPath, null);
    }
    const visualHierarchyEvidence = result.evidence.filter((evidencePath) =>
      evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
      (evidencePath.includes("human-visual-review") || evidencePath.includes("visual-review")) &&
      evidencePath.endsWith("-ui.xml"),
    );
    assert(
      visualHierarchyEvidence.length > 0,
      "human-visual-review passed evidence must include visual-review UI hierarchy XML evidence",
    );
    for (const label of VISUAL_REVIEW_SCREEN_LABELS) {
      assert(
        visualMediaEvidence.some((evidencePath) => evidencePath.includes(`native-visual-review-${label}`)),
        `human-visual-review passed evidence must include native visual-review ${label} media evidence`,
      );
      assert(
        visualHierarchyEvidence.some((evidencePath) => evidencePath.includes(`native-visual-review-${label}`)),
        `human-visual-review passed evidence must include native visual-review ${label} UI hierarchy evidence`,
      );
    }
    for (const hierarchyPath of visualHierarchyEvidence) {
      assertCaseUiHierarchyStatusEvidence(result.caseId, hierarchyPath, null);
    }
    return;
  }

  const nativeMediaEvidence = result.evidence.filter((evidencePath) => isCaseNativeMediaEvidencePath(result.caseId, evidencePath));
  assert(
    nativeMediaEvidence.length > 0,
    `${result.caseId} passed evidence must include case-specific native image or video evidence`,
  );
  for (const mediaPath of nativeMediaEvidence) {
    assertCaseNativeScreenshotStatusEvidence(result.caseId, mediaPath, null);
    assertCaseNativeVideoStatusEvidence(result.caseId, mediaPath, null);
  }
  const uiHierarchyEvidence = result.evidence.filter(
    (evidencePath) =>
      evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
      evidencePath.includes(result.caseId) &&
      evidencePath.endsWith("-ui.xml"),
  );
  assert(
    uiHierarchyEvidence.length > 0,
    `${result.caseId} passed evidence must include case-specific UI hierarchy XML evidence`,
  );
  for (const hierarchyPath of uiHierarchyEvidence) {
    assertCaseUiHierarchyStatusEvidence(result.caseId, hierarchyPath, null);
  }
  if (result.caseId === "native-runtime-responsiveness") {
    assertResponsivenessActionEvidence(result, nativeMediaEvidence, uiHierarchyEvidence);
  }
  if (result.caseId === "native-pattern-generated-grid") {
    for (const label of GENERATED_GRID_EVIDENCE_LABELS) {
      assert(
        nativeMediaEvidence.some((evidencePath) => evidencePath.includes(`native-pattern-generated-grid-${label}`)),
        `native-pattern-generated-grid passed evidence must include ${label} native media evidence`,
      );
      assert(
        uiHierarchyEvidence.some((evidencePath) => evidencePath.includes(`native-pattern-generated-grid-${label}`)),
        `native-pattern-generated-grid passed evidence must include ${label} UI hierarchy evidence`,
      );
    }
  }
  if (result.caseId === "native-pattern-downloaded-webp") {
    for (const label of DOWNLOADED_WEBP_EVIDENCE_LABELS) {
      assert(
        nativeMediaEvidence.some((evidencePath) => evidencePath.includes(`native-pattern-downloaded-webp-${label}`)),
        `native-pattern-downloaded-webp passed evidence must include ${label} native media evidence`,
      );
      assert(
        uiHierarchyEvidence.some((evidencePath) => evidencePath.includes(`native-pattern-downloaded-webp-${label}`)),
        `native-pattern-downloaded-webp passed evidence must include ${label} UI hierarchy evidence`,
      );
    }
  }
  if (result.caseId === "native-excel-import") {
    for (const label of EXCEL_IMPORT_EVIDENCE_LABELS) {
      assert(
        nativeMediaEvidence.some((evidencePath) => evidencePath.includes(`native-excel-import-${label}`)),
        `native-excel-import passed evidence must include ${label} native media evidence`,
      );
      assert(
        uiHierarchyEvidence.some((evidencePath) => evidencePath.includes(`native-excel-import-${label}`)),
        `native-excel-import passed evidence must include ${label} UI hierarchy evidence`,
      );
    }
  }
  if (result.caseId === "native-backup-import") {
    for (const label of BACKUP_IMPORT_EVIDENCE_LABELS) {
      assert(
        nativeMediaEvidence.some((evidencePath) => evidencePath.includes(`native-backup-import-${label}`)),
        `native-backup-import passed evidence must include ${label} native media evidence`,
      );
      assert(
        uiHierarchyEvidence.some((evidencePath) => evidencePath.includes(`native-backup-import-${label}`)),
        `native-backup-import passed evidence must include ${label} UI hierarchy evidence`,
      );
    }
  }
  if (result.caseId === "native-export-share-sheets") {
    for (const label of EXPORT_SHARE_SHEET_EVIDENCE_LABELS) {
      assert(
        nativeMediaEvidence.some((evidencePath) => evidencePath.includes(`native-export-share-sheets-${label}`)),
        `native-export-share-sheets passed evidence must include ${label} native media evidence`,
      );
      assert(
        uiHierarchyEvidence.some((evidencePath) => evidencePath.includes(`native-export-share-sheets-${label}`)),
        `native-export-share-sheets passed evidence must include ${label} UI hierarchy evidence`,
      );
    }
  }
  if (result.caseId === "native-zoom-gesture") {
    for (const label of ZOOM_GESTURE_EVIDENCE_LABELS) {
      assert(
        nativeMediaEvidence.some((evidencePath) => evidencePath.includes(`native-zoom-gesture-${label}`)),
        `native-zoom-gesture passed evidence must include ${label} native media evidence`,
      );
      assert(
        uiHierarchyEvidence.some((evidencePath) => evidencePath.includes(`native-zoom-gesture-${label}`)),
        `native-zoom-gesture passed evidence must include ${label} UI hierarchy evidence`,
      );
    }
  }
};

const passedOutcomeRequirements: Record<string, Array<{ label: string; pattern: RegExp }>> = {
  "native-pattern-generated-grid": [
    { label: "grid-color-count recognition method", pattern: /grid-color-count/i },
    { label: "F2=40 count", pattern: /\bF2\s*=\s*40\b/i },
    { label: "B2=30 count", pattern: /\bB2\s*=\s*30\b/i },
    { label: "C5=15 count", pattern: /\bC5\s*=\s*15\b/i },
  ],
  "native-pattern-downloaded-webp": [
    { label: "native picker WebP behavior", pattern: /WebP/i },
    { label: "picker result", pattern: /picker/i },
    { label: "user-visible success or failure", pattern: /success|succeeded|failure|failed|user-visible/i },
    { label: "no silent hang", pattern: /no silent hang|without a silent hang|没有无提示卡住/i },
  ],
  "native-excel-import": [
    { label: "Excel target inventory", pattern: /target inventory|before Excel|导入前.*库存/i },
    { label: "Excel completion notice", pattern: /completion notice|Excel 已导入|完成提示/i },
    { label: "main Excel deltas", pattern: /F2\s*\+11|B2\s*\+4|C5\s*-2/i },
    { label: "Excel filtered invalid rows", pattern: /missing|zero|fractional|ignored|缺失|0|小数|忽略/i },
    { label: "missing-amount valid row", pattern: /B2\s*\+6|valid B2|有效.*B2/i },
    { label: "empty Excel failure", pattern: /empty Excel|没有可导入的记录|failure notice/i },
    { label: "Excel responsiveness", pattern: /DocumentPicker|busy|responsiveness|响应|忙态/i },
  ],
  "native-backup-import": [
    { label: "backup import completion notice", pattern: /completion notice|数据已导入|import complete/i },
    { label: "inventory or pattern merge", pattern: /inventory|pattern|库存|图纸/i },
    { label: "account isolation", pattern: /account isolation|other accounts remained isolated|账号隔离/i },
    { label: "missing pattern image warning", pattern: /missing pattern image|image was not restored|图片未恢复|图纸图片未恢复/i },
    { label: "missing image pattern retained", pattern: /retained pattern|pattern detail|图纸.*保留|图纸.*明细/i },
    { label: "missing image zoom disabled", pattern: /zoom.*disabled|disabled.*zoom|放大.*禁用|禁用.*放大/i },
    { label: "malformed image map warning", pattern: /malformed-pattern-image-map|malformed image mapping|image was not restored|图片未恢复/i },
    { label: "dirty backup inventory sanitization", pattern: /dirty backup|sanitized|清洗|脏备份/i },
    { label: "dirty backup invalid rows filtered", pattern: /fractional|negative|unknown|invalid|filtered|小数|负数|未知|无效|过滤/i },
    { label: "dirty backup valid pattern retained", pattern: /valid pattern|retained pattern|脏备份图纸|有效图纸/i },
    { label: "invalid non-ZIP backup failure", pattern: /invalid non-ZIP|unreadable|无法读取|non-ZIP/i },
    { label: "corrupt manifest backup failure", pattern: /corrupt-manifest|corrupt manifest|清单无法解析|manifest parse/i },
    { label: "missing manifest backup failure", pattern: /missing-manifest|missing manifest|缺少 bead-count-backup\.json/i },
    { label: "incompatible backup failure", pattern: /incompatible-version|incompatible|格式不兼容/i },
    { label: "incomplete backup failure notice", pattern: /incomplete backup|内容不完整|failure notice/i },
    { label: "incomplete backup data unchanged", pattern: /unchanged|kept unchanged|未改变|保持不变/i },
  ],
  "native-export-share-sheets": [
    { label: "inventory export", pattern: /inventory export|库存.*导出/i },
    { label: "backup export", pattern: /backup export|备份.*导出/i },
    { label: "pattern export", pattern: /pattern export|图纸.*导出/i },
    { label: "inventory native share sheet", pattern: /inventory export.*share sheet|share sheet.*inventory export|库存.*分享面板|分享面板.*库存/i },
    { label: "backup native share sheet", pattern: /backup export.*share sheet|share sheet.*backup export|备份.*分享面板|分享面板.*备份/i },
    { label: "pattern native share sheet", pattern: /pattern export.*share sheet|share sheet.*pattern export|图纸.*分享面板|分享面板.*图纸/i },
    { label: "completion notice", pattern: /completion notice|完成提示/i },
  ],
  "native-runtime-responsiveness": [
    { label: "recognition responsiveness", pattern: /recognition|识别/i },
    { label: "backup import responsiveness", pattern: /backup import|备份.*导入/i },
    { label: "backup export responsiveness", pattern: /backup export|备份.*导出/i },
    { label: "busy state", pattern: /busy|忙态|处理中/i },
    { label: "disabled conflicting buttons", pattern: /disabled|禁用/i },
    { label: "completion or failure feedback", pattern: /completion|failure|完成|失败/i },
    { label: "observed delay", pattern: /delay|duration|耗时|秒|ms/i },
  ],
  "native-zoom-gesture": [
    { label: "pinch zoom", pattern: /pinch|缩放/i },
    { label: "drag while zoomed", pattern: /drag|拖动/i },
    { label: "viewer close control", pattern: /close|关闭/i },
  ],
  "human-visual-review": [
    { label: "reviewer", pattern: /reviewer|reviewed by|Reviewer|评审/i },
    { label: "saved Web screenshots", pattern: /Web screenshots|saved Web|网页截图/i },
    { label: "native screens", pattern: /native screens|原生屏幕/i },
    { label: "visual pass criteria", pattern: /no material clipping|no clipping|no overlap|no hidden controls|无.*遮挡|无.*重叠/i },
  ],
};

const readCaseNotesEvidence = (caseId: string, evidencePath: string) => {
  if (!isCaseNotesEvidencePath(caseId, evidencePath)) {
    return "";
  }
  if (!isRepoEvidencePath(evidencePath)) {
    return "";
  }
  const extension = path.extname(evidencePath).toLowerCase();
  if (!TEXT_EVIDENCE_EXTENSIONS.has(extension)) {
    return "";
  }
  const absolutePath = path.join(process.cwd(), evidencePath);
  if (!existsSync(absolutePath)) {
    return "";
  }
  const notes = readFileSync(absolutePath, "utf8");
  assertNoNotesTemplatePlaceholder(`${caseId} notes evidence ${evidencePath}`, notes);
  return notes;
};

const assertPassedCaseOutcomeCoverage = (result: ManualResult) => {
  const requirements = passedOutcomeRequirements[result.caseId];
  assert(requirements, `${result.caseId} passed case is missing semantic outcome requirements`);
  const notesText = result.evidence.map((evidencePath) => readCaseNotesEvidence(result.caseId, evidencePath)).filter(Boolean).join("\n");
  const searchableText = `${result.observations}\n${notesText}`
    .split(/\r?\n/)
    .filter((line) => !/^\s*[ESRQ]\d+:\s/.test(line))
    .filter((line) => !/^\s*docs\/test-cases\//.test(line))
    .join("\n");
  for (const requirement of requirements) {
    assert(
      requirement.pattern.test(searchableText),
      `${result.caseId} passed outcome must mention ${requirement.label}`,
    );
  }
};

const requiredEvidenceCheckId = (requiredEvidence: string, index: number) => `E${index + 1}: ${requiredEvidence}`;
const requiredStepCheckId = (step: string, index: number) => `S${index + 1}: ${step}`;
const expectedResultCheckId = (expectedResult: string, index: number) => `R${index + 1}: ${expectedResult}`;
const requiredOutcomeNoteCheckId = (requiredOutcomeNote: string, index: number) => `Q${index + 1}: ${requiredOutcomeNote}`;
const expectedCompletionBlockersForCase = (caseId: string) => {
  assert(
    EXPECTED_MANUAL_CASE_IDS.includes(caseId as (typeof EXPECTED_MANUAL_CASE_IDS)[number]),
    `${caseId} is missing completion blocker coverage mapping`,
  );
  return COMPLETION_BLOCKER_REQUIREMENTS_BY_CASE_ID[caseId as (typeof EXPECTED_MANUAL_CASE_IDS)[number]];
};
const assertCompletionBlockerCoverage = (result: ManualResult) => {
  assert(
    Array.isArray(result.completionBlockersCoveredWhenPassed),
    `${result.caseId} result must include completionBlockersCoveredWhenPassed`,
  );
  assert.deepEqual(
    result.completionBlockersCoveredWhenPassed,
    expectedCompletionBlockersForCase(result.caseId),
    `${result.caseId} completionBlockersCoveredWhenPassed must match objective blocker coverage`,
  );
};
const assertPromptedTemplateResultShape = (result: ManualResult, plannedCase: ManualCase) => {
  assertCompletionBlockerCoverage(result);
  assert(result.captureCommands?.length, `${result.caseId} template result must include capture commands`);
  for (const command of result.captureCommands) {
    assert(command.includes(`CASE_ID=${result.caseId}`), `${result.caseId} template capture command must set CASE_ID`);
    assert(command.includes("CAPTURE_LABEL="), `${result.caseId} template capture command must set CAPTURE_LABEL`);
    assert(
      command.includes("npm run test:native-case-evidence"),
      `${result.caseId} template capture command must use the native case evidence helper`,
    );
  }
  assert.deepEqual(
    result.requiredEvidenceChecklist,
    plannedCase.requiredEvidence.map((requiredEvidence, index) => requiredEvidenceCheckId(requiredEvidence, index)),
    `${result.caseId} template required evidence checklist must mirror the plan`,
  );
  assert.deepEqual(
    result.requiredStepChecklist,
    plannedCase.steps.map((step, index) => requiredStepCheckId(step, index)),
    `${result.caseId} template required step checklist must mirror the plan`,
  );
  assert.deepEqual(
    result.expectedResultChecklist,
    plannedCase.expectedResults.map((expectedResult, index) => expectedResultCheckId(expectedResult, index)),
    `${result.caseId} template expected result checklist must mirror the plan`,
  );
  assert(result.requiredOutcomeNotes?.length, `${result.caseId} template must include required outcome note prompts`);
};
const assertPassedChecklistCoverage = (
  result: ManualResult,
  plannedCase: ManualCase,
  items: string[],
  buildCheckId: (item: string, index: number) => string,
  label: string,
) => {
  const notesText = result.evidence.map((evidencePath) => readCaseNotesEvidence(result.caseId, evidencePath)).filter(Boolean).join("\n");
  const searchableText = `${result.observations}\n${notesText}`;
  for (const [index, item] of items.entries()) {
    const checkId = buildCheckId(item, index);
    assert(
      searchableText.includes(checkId),
      `${result.caseId} passed observations or notes must explicitly answer ${label} ${checkId}`,
    );
  }
};
const assertPassedRequiredEvidenceChecklistCoverage = (result: ManualResult, plannedCase: ManualCase) =>
  assertPassedChecklistCoverage(
    result,
    plannedCase,
    plannedCase.requiredEvidence,
    requiredEvidenceCheckId,
    "required evidence item",
  );
const assertPassedRequiredStepChecklistCoverage = (result: ManualResult, plannedCase: ManualCase) =>
  assertPassedChecklistCoverage(result, plannedCase, plannedCase.steps, requiredStepCheckId, "planned step");
const assertPassedExpectedResultChecklistCoverage = (result: ManualResult, plannedCase: ManualCase) =>
  assertPassedChecklistCoverage(
    result,
    plannedCase,
    plannedCase.expectedResults,
    expectedResultCheckId,
    "expected result",
  );
const assertPassedRequiredOutcomeNotesCoverage = (result: ManualResult) => {
  const requiredOutcomeNotes = outcomeNotesByCase.get(result.caseId);
  assert(requiredOutcomeNotes?.length, `${result.caseId} passed case is missing required outcome note prompts`);
  assert.deepEqual(
    result.requiredOutcomeNotes,
    requiredOutcomeNotes,
    `${result.caseId} passed result must preserve required outcome note prompts from the template`,
  );
  const notesText = result.evidence.map((evidencePath) => readCaseNotesEvidence(result.caseId, evidencePath)).filter(Boolean).join("\n");
  const searchableText = `${result.observations}\n${notesText}`;
  for (const [index, requiredOutcomeNote] of requiredOutcomeNotes.entries()) {
    const checkId = requiredOutcomeNoteCheckId(requiredOutcomeNote, index);
    assert(
      searchableText.includes(checkId),
      `${result.caseId} passed observations or notes must explicitly answer required outcome note ${checkId}`,
    );
  }
};

const assertPassedCaseNotesProvenance = (result: ManualResult) => {
  const notesText = result.evidence.map((evidencePath) => readCaseNotesEvidence(result.caseId, evidencePath)).filter(Boolean).join("\n");
  const evidenceReviewedLines = notesText
    .split(/\r?\n/)
    .filter((line) => /^\s*Evidence reviewed\s*:/i.test(line));
  assert(
    /(^|\n)\s*(Tester|Reviewer|测试人|执行人|评审)\s*[:：]/i.test(notesText),
    `${result.caseId} passed notes must record tester or reviewer identity`,
  );
  assert(/executed at|review date|执行时间|日期/i.test(notesText), `${result.caseId} passed notes must record execution or review time`);
  assert(/\d{4}-\d{2}-\d{2}T/.test(notesText), `${result.caseId} passed notes must include an ISO-like execution timestamp`);
  assert(/environment|Android|device|simulator|emulator|环境/i.test(notesText), `${result.caseId} passed notes must record native environment`);
  assert(/com\.anonymous\.bead_count/.test(notesText), `${result.caseId} passed notes must include app package com.anonymous.bead_count`);
  assert(
    notesText.includes(`App source fingerprint: ${currentAppSourceFingerprint}`),
    `${result.caseId} passed notes must include current app source fingerprint ${currentAppSourceFingerprint}`,
  );
  assert.equal(evidenceReviewedLines.length, 1, `${result.caseId} passed notes must include exactly one Evidence reviewed summary`);
  assert(
    evidenceReviewedLines[0].replace(/^\s*Evidence reviewed\s*:/i, "").trim().length >= 24,
    `${result.caseId} passed notes Evidence reviewed summary is too thin`,
  );
  assert(
    /(^|\n)\s*Reviewed evidence files\s*:/i.test(notesText),
    `${result.caseId} passed notes must include Reviewed evidence files list`,
  );
};

const reviewedEvidenceFileEntries = (notesText: string) => {
  const lines = notesText.split(/\r?\n/);
  const sectionIndexes = lines
    .map((line, index) => (/^\s*Reviewed evidence files\s*:/i.test(line) ? index : -1))
    .filter((index) => index >= 0);
  assert.equal(sectionIndexes.length, 1, "passed notes must include exactly one Reviewed evidence files section");
  const startIndex = sectionIndexes[0];
  const entries = new Set<string>();
  for (const line of lines.slice(startIndex + 1)) {
    if (/^\s*[A-Z][A-Za-z /-]*\s*:\s*/.test(line) && !/^\s*docs\/test-cases\//.test(line)) {
      break;
    }
    const match = line.trim().match(/^(?:[-*]\s*)?(docs\/test-cases\/\S+)$/);
    if (match?.[1]) {
      entries.add(match[1]);
    }
  }
  return entries;
};

const assertPassedReviewedEvidenceFilesCoverage = (result: ManualResult) => {
  const notesText = result.evidence.map((evidencePath) => readCaseNotesEvidence(result.caseId, evidencePath)).filter(Boolean).join("\n");
  const reviewedFiles = reviewedEvidenceFileEntries(notesText);
  const notesEvidencePaths = result.evidence.filter((evidencePath) => isCaseNotesEvidencePath(result.caseId, evidencePath));
  const reviewableEvidencePaths = result.evidence.filter(
    (evidencePath) =>
      evidencePath.startsWith("docs/test-cases/") && !isCaseNotesEvidencePath(result.caseId, evidencePath),
  );
  const declaredEvidence = new Set(result.evidence);
  for (const notesPath of notesEvidencePaths) {
    assert(
      reviewedFiles.has(notesPath),
      `${result.caseId} passed notes Reviewed evidence files must list notes evidence ${notesPath}`,
    );
  }
  for (const evidencePath of reviewableEvidencePaths) {
    assert(
      reviewedFiles.has(evidencePath),
      `${result.caseId} passed notes Reviewed evidence files must list ${evidencePath}`,
    );
  }
  for (const reviewedFile of reviewedFiles) {
    assert(
      declaredEvidence.has(reviewedFile),
      `${result.caseId} passed notes Reviewed evidence files must not list undeclared evidence ${reviewedFile}`,
    );
  }
};

const assertPassedEnvironmentCoverage = ({ caseId, environment }: EnvironmentContext) => {
  assert(/com\.anonymous\.bead_count/.test(environment), `${caseId} passed environment must include app package com.anonymous.bead_count`);
  assert(/Android/i.test(environment), `${caseId} passed environment must identify the Android runtime`);
  assert(
    /device|simulator|emulator/i.test(environment),
    `${caseId} passed environment must identify the native device or stable simulator`,
  );
  assert(
    /model|Pixel|SM-|sdk_gphone|emulator|simulator/i.test(environment),
    `${caseId} passed environment must include a device or simulator model`,
  );
  assert(
    /OS|Android\s+\d+|SDK\s+\d+/i.test(environment),
    `${caseId} passed environment must include Android OS or SDK version`,
  );
  assert(
    /build|source|commit|revision|sha/i.test(environment),
    `${caseId} passed environment must include app build or source revision`,
  );
  assert(
    environment.includes(`App source fingerprint: ${currentAppSourceFingerprint}`),
    `${caseId} passed environment must include current app source fingerprint ${currentAppSourceFingerprint}`,
  );
};

assert(existsSync(PLAN_PATH), "manual-native-plan.json is missing");
assert(existsSync(TEMPLATE_PATH), `${path.basename(nativeManualResultArtifacts.templateResults)} is missing`);

const plan = readJson<ManualPlan>(PLAN_PATH);
const templateResults = readJson<ManualResults>(TEMPLATE_PATH);
const resultSource = RESULTS_OVERRIDE_PATH
  ? path.resolve(process.cwd(), RESULTS_OVERRIDE_PATH)
  : existsSync(RESULTS_PATH)
    ? RESULTS_PATH
    : TEMPLATE_PATH;
const resultKind = RESULTS_OVERRIDE_PATH ? "override-results" : existsSync(RESULTS_PATH) ? "actual-results" : "template";
assert(existsSync(resultSource), `manual results source is missing: ${resultSource}`);
const results = readJson<ManualResults>(resultSource);
const outcomeNotesByCase = new Map(
  templateResults.results.map((result) => [
    result.caseId,
    result.requiredOutcomeNotes ?? [],
  ]),
);

assert.equal(plan.schemaVersion, 1, "manual plan schema version changed unexpectedly");
assert(plan.objective.includes("native picker"), "manual plan objective must mention native picker validation");
assert(plan.objective.includes("visual review"), "manual plan objective must mention visual review");
assert.deepEqual(
  Object.keys(plan.statusPolicy).sort(),
  ["blocked", "failed", "passed", "pending"].sort(),
  "manual plan status policy must define every supported status",
);

assert.deepEqual(
  plan.fixtures.map((fixture) => fixture.id),
  [...EXPECTED_MANUAL_FIXTURE_IDS],
  "manual plan fixture matrix changed unexpectedly",
);
const fixtureIds = new Set<string>();
for (const fixture of plan.fixtures) {
  assert(fixture.id, "manual plan fixture is missing id");
  assert(!fixtureIds.has(fixture.id), `duplicate fixture id: ${fixture.id}`);
  fixtureIds.add(fixture.id);
  assert(fixture.path, `${fixture.id} fixture is missing path`);
  assert(fixture.purpose.length > 20, `${fixture.id} fixture purpose is too thin`);
  if (fixture.required) {
    assert(existsInRepo(fixture.path), `required fixture does not exist: ${fixture.path}`);
  }
}

const categories = new Set(plan.cases.map((manualCase) => manualCase.category));
assert.deepEqual(Array.from(categories).sort(), [...EXPECTED_MANUAL_CATEGORIES], "manual plan category matrix changed unexpectedly");

assert.deepEqual(
  plan.cases.map((manualCase) => manualCase.id),
  [...EXPECTED_MANUAL_CASE_IDS],
  "manual plan case matrix changed unexpectedly",
);
assert.equal(unique(plan.cases.map((manualCase) => manualCase.id)).length, plan.cases.length, "duplicate manual case ids");

for (const manualCase of plan.cases) {
  assert(manualCase.id, "manual case is missing id");
  assert(manualCase.title.length > 10, `${manualCase.id} title is too thin`);
  assert.equal(manualCase.required, true, `${manualCase.id} must be required until final completion`);
  assert(manualCase.codePaths.length > 0, `${manualCase.id} must record code paths`);
  assert(manualCase.steps.length >= 3, `${manualCase.id} must have executable steps`);
  assert(manualCase.expectedResults.length >= 3, `${manualCase.id} must have expected results`);
  assert(manualCase.requiredEvidence.length >= 3, `${manualCase.id} must require concrete evidence`);
  for (const fixtureId of manualCase.fixtures) {
    assert(fixtureIds.has(fixtureId), `${manualCase.id} references missing fixture ${fixtureId}`);
  }
}
const fixtureCaseCoverage = Object.fromEntries(
  plan.fixtures.map((fixture) => [
    fixture.id,
    plan.cases.filter((manualCase) => manualCase.required && manualCase.fixtures.includes(fixture.id)).map((manualCase) => manualCase.id),
  ]),
);
for (const fixture of plan.fixtures) {
  if (fixture.required) {
    assert(
      fixtureCaseCoverage[fixture.id].length > 0,
      `${fixture.id} required fixture must be covered by at least one required manual native case`,
    );
  }
}

assert.equal(results.schemaVersion, 1, "manual results schema version changed unexpectedly");
assert(["pending", "blocked", "failed", "passed"].includes(results.summary.overallStatus), "invalid manual overall status");
assert(results.summary.completionClaim.trim().length > 0, "manual summary completionClaim must explain current status");

const resultByCase = new Map(results.results.map((result) => [result.caseId, result]));
assert.equal(resultByCase.size, results.results.length, "duplicate manual result case ids");
const plannedCaseIds = new Set(plan.cases.map((manualCase) => manualCase.id));
const plannedCaseById = new Map(plan.cases.map((manualCase) => [manualCase.id, manualCase]));

for (const manualCase of plan.cases) {
  assert(resultByCase.has(manualCase.id), `missing manual result entry for ${manualCase.id}`);
}

for (const result of results.results) {
  assert(plannedCaseIds.has(result.caseId), `${result.caseId} result is not linked to a known plan case`);
  const plannedCase = plannedCaseById.get(result.caseId) as ManualCase;
  assert(["pending", "blocked", "failed", "passed"].includes(result.status), `${result.caseId} has invalid status`);
  assert.equal(typeof result.observations, "string", `${result.caseId} observations must be a string`);
  if (resultKind !== "actual-results" || result.status === "passed") {
    assertCompletionBlockerCoverage(result);
  }
  if (resultKind === "template") {
    assertPromptedTemplateResultShape(result, plannedCase);
  }

  if (["passed", "blocked", "failed"].includes(result.status)) {
    assert(result.tester.trim().length > 0, `${result.caseId} ${result.status} without tester`);
    assert(result.executedAt.trim().length > 0, `${result.caseId} ${result.status} without executedAt`);
    assertIsoTimestamp(`${result.caseId} executedAt`, result.executedAt);
    assert(result.environment.trim().length > 0, `${result.caseId} ${result.status} without environment`);
    assert(result.evidence.length > 0, `${result.caseId} ${result.status} without evidence`);
    assert.equal(unique(result.evidence).length, result.evidence.length, `${result.caseId} has duplicate evidence entries`);
    for (const evidencePath of result.evidence) {
      assert(evidencePath.trim().length > 0, `${result.caseId} has blank evidence entry`);
      assert(
        isSupportedRepoEvidencePath(evidencePath),
        `${result.caseId} evidence must be a supported repo-relative path: ${evidencePath}`,
      );
      assert(!isTemplateEvidencePath(evidencePath), `${result.caseId} must not list template files as execution evidence`);
      assert(existsInRepo(evidencePath), `${result.caseId} references missing evidence: ${evidencePath}`);
      assertStructurallyValidRepoEvidence(result.caseId, evidencePath);
    }
    assert(result.observations.trim().length > 0, `${result.caseId} ${result.status} without observations`);
    assertNoTodoPlaceholder(`${result.caseId} tester`, result.tester);
    assertNoTodoPlaceholder(`${result.caseId} executedAt`, result.executedAt);
    assertNoTodoPlaceholder(`${result.caseId} environment`, result.environment);
    assertNoTodoPlaceholder(`${result.caseId} observations`, result.observations);
    if (result.status === "passed") {
      assert(
        result.evidence.length >= plannedCase.requiredEvidence.length,
        `${result.caseId} passed without enough evidence entries for the plan`,
      );
      assertPassedCaseEvidenceCoverage(result);
      for (const evidencePath of result.evidence) {
        assertSubstantiveRepoEvidence(result.caseId, evidencePath);
      }
      assert(
        !/blocked|pending|cannot execute|could not execute|仍.*阻塞|无法执行|未完成/i.test(result.observations),
        `${result.caseId} passed observations still describe a blocker`,
      );
      assert(
        !/no real-device evidence|no adb device|FallbackHome|ANR|not usable/i.test(result.environment),
        `${result.caseId} passed environment still describes blocked runtime evidence`,
      );
      assertPassedEnvironmentCoverage(result);
      assertPassedCaseNotesProvenance(result);
      assertPassedReviewedEvidenceFilesCoverage(result);
      assertPassedRequiredEvidenceChecklistCoverage(result, plannedCase);
      assertPassedRequiredStepChecklistCoverage(result, plannedCase);
      assertPassedExpectedResultChecklistCoverage(result, plannedCase);
      assertPassedRequiredOutcomeNotesCoverage(result);
      assertPassedCaseOutcomeCoverage(result);
    }
  } else {
    assert(
      result.observations.trim().length > 0,
      `${result.caseId} must explicitly explain pending, blocked, or failed status`,
    );
  }
}

const requiredResults = plan.cases.map((manualCase) => resultByCase.get(manualCase.id) as ManualResult);
const expectedCompletionBlockersCoveredWhenPassedByCase = Object.fromEntries(
  plan.cases.map((manualCase) => [manualCase.id, expectedCompletionBlockersForCase(manualCase.id)]),
);
const statusCounts = {
  passed: requiredResults.filter((result) => result.status === "passed").length,
  pending: requiredResults.filter((result) => result.status === "pending").length,
  blocked: requiredResults.filter((result) => result.status === "blocked").length,
  failed: requiredResults.filter((result) => result.status === "failed").length,
};
const derivedOverallStatus =
  statusCounts.blocked > 0 ? "blocked" : statusCounts.failed > 0 ? "failed" : statusCounts.pending > 0 ? "pending" : "passed";
assert.equal(
  results.summary.overallStatus,
  derivedOverallStatus,
  "manual summary overallStatus must match required case result statuses",
);
if (results.summary.overallStatus !== "pending") {
  const executedResults = requiredResults.filter((result) => ["passed", "blocked", "failed"].includes(result.status));
  const summaryEnvironments = new Set(results.summary.environments);
  const summaryTesters = new Set(results.summary.testedBy.split(/[,;\n]+/).map((tester) => tester.trim()).filter(Boolean));
  assert(results.summary.testedBy.trim().length > 0, "manual summary testedBy must be filled for executed results");
  assert(results.summary.executionWindow.trim().length > 0, "manual summary executionWindow must be filled for executed results");
  assertExecutionWindow(results.summary.executionWindow, executedResults);
  assert(results.summary.environments.length > 0, "manual summary environments must be filled for executed results");
  assertNoTodoPlaceholder("manual summary completionClaim", results.summary.completionClaim);
  assertNoTodoPlaceholder("manual summary testedBy", results.summary.testedBy);
  assertNoTodoPlaceholder("manual summary executionWindow", results.summary.executionWindow);
  for (const environment of results.summary.environments) {
    assert(environment.trim().length > 0, "manual summary environments must not contain blank entries");
    assertNoTodoPlaceholder("manual summary environment", environment);
    if (results.summary.overallStatus === "passed") {
      assertPassedEnvironmentCoverage({ caseId: "manual summary", environment });
    }
  }
  if (results.summary.overallStatus === "passed") {
    for (const result of executedResults) {
      assert(
        summaryTesters.has(result.tester),
        `${result.caseId} passed tester must be listed exactly in manual summary testedBy`,
      );
      assert(
        summaryEnvironments.has(result.environment),
        `${result.caseId} passed environment must be listed exactly in manual summary environments`,
      );
    }
  }
}
const blockers = requiredResults
  .filter((result) => result.status !== "passed")
  .map((result) => ({
    caseId: result.caseId,
    status: result.status,
    evidenceCount: result.evidence.length,
    evidence: result.evidence,
    observations: result.observations,
  }));
const manualCompletionAchieved = blockers.length === 0;

if (results.summary.overallStatus === "passed") {
  assert(manualCompletionAchieved, "manual summary cannot be passed while required cases remain unpassed");
  assert(
    !/blocked|pending|cannot execute|could not execute|no real-device evidence|no adb device|FallbackHome|ANR|not usable|仍.*阻塞|无法执行|未完成/i.test(
      `${results.summary.completionClaim}\n${results.summary.environments.join("\n")}`,
    ),
    "manual summary passed state still describes blocked runtime evidence",
  );
}
if (manualCompletionAchieved) {
  assert(
    resultKind === "actual-results" || ALLOW_OVERRIDE_COMPLETION,
    "manual completion cannot be claimed from the template file",
  );
}

const completionBoundary: ManualPlanCompletionBoundary = {
  isCompletionEvidence: false,
  planResultVerifierOnly: true,
  executesNativeManualCases: false,
  executesPickerWorkflow: false,
  executesShareSheetWorkflow: false,
  executesGestureWorkflow: false,
  executesResponsivenessWorkflow: false,
  executesHumanVisualReview: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  clearsCompletionAuditBlockers: false,
  supportsCompletionOnlyWhenManualCompletionAchieved: manualCompletionAchieved,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil: manualCompletionAchieved
    ? "zero-blocker completion audit after real native/manual evidence and completed candidate apply"
    : "real native/manual case execution, completed result candidate apply, and zero-blocker completion audit",
};

assert.equal(completionBoundary.isCompletionEvidence, false, "manual plan report must not be final completion evidence");
assert.equal(completionBoundary.planResultVerifierOnly, true, "manual plan report must identify itself as a verifier only");
assert.equal(completionBoundary.executesNativeManualCases, false, "manual plan report must not execute native/manual cases");
assert.equal(completionBoundary.executesPickerWorkflow, false, "manual plan report must not execute picker workflows");
assert.equal(completionBoundary.executesShareSheetWorkflow, false, "manual plan report must not execute share-sheet workflows");
assert.equal(completionBoundary.executesGestureWorkflow, false, "manual plan report must not execute gesture workflows");
assert.equal(completionBoundary.executesResponsivenessWorkflow, false, "manual plan report must not execute responsiveness workflows");
assert.equal(completionBoundary.executesHumanVisualReview, false, "manual plan report must not execute human visual review");
assert.equal(completionBoundary.collectsNativeEvidence, false, "manual plan report must not collect native evidence");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "manual plan report must not create or apply completed candidates",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "manual plan report must not edit live manual results");
assert.equal(
  completionBoundary.clearsCompletionAuditBlockers,
  false,
  "manual plan report must not clear completion audit blockers by itself",
);
assert.equal(
  completionBoundary.supportsCompletionOnlyWhenManualCompletionAchieved,
  manualCompletionAchieved,
  "manual plan report support boundary must mirror manual completion status",
);
assert.equal(
  completionBoundary.requiresRealNativeManualEvidence,
  true,
  "manual plan report must require real native/manual evidence",
);
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "manual plan report must require a zero-blocker completion audit",
);
assert(
  /zero-blocker completion audit/.test(completionBoundary.blockedUntil),
  "manual plan completion boundary must name the final audit gate",
);
if (!manualCompletionAchieved) {
  assert(
    /real native\/manual case execution/.test(completionBoundary.blockedUntil),
    "unfinished manual plan completion boundary must name real native/manual execution",
  );
}

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(resultSource),
  appSourceFingerprint: {
    algorithm: "sha256",
    value: currentAppSourceFingerprint,
    files: APP_SOURCE_FINGERPRINT_FILES,
  },
  resultSource: path.relative(process.cwd(), resultSource),
  resultKind,
  manualCompletionAchieved,
  plan: {
    file: path.relative(process.cwd(), PLAN_PATH),
    caseCount: plan.cases.length,
    requiredCaseCount: plan.cases.filter((manualCase) => manualCase.required).length,
    caseIds: plan.cases.map((manualCase) => manualCase.id),
    fixtureCount: plan.fixtures.length,
    fixtureIds: plan.fixtures.map((fixture) => fixture.id),
    fixtureCaseCoverage,
    categories: Array.from(categories).sort(),
  },
  results: {
    file: path.relative(process.cwd(), resultSource),
    overallStatus: results.summary.overallStatus,
    passed: statusCounts.passed,
    pending: statusCounts.pending,
    blocked: statusCounts.blocked,
    failed: statusCounts.failed,
    evidenceCounts: Object.fromEntries(requiredResults.map((result) => [result.caseId, result.evidence.length])),
    requiredEvidenceChecklistIds: Object.fromEntries(
      plan.cases.map((manualCase) => [
        manualCase.id,
        manualCase.requiredEvidence.map((requiredEvidence, index) => requiredEvidenceCheckId(requiredEvidence, index)),
      ]),
    ),
    requiredStepChecklistIds: Object.fromEntries(
      plan.cases.map((manualCase) => [
        manualCase.id,
        manualCase.steps.map((step, index) => requiredStepCheckId(step, index)),
      ]),
    ),
    expectedResultChecklistIds: Object.fromEntries(
      plan.cases.map((manualCase) => [
        manualCase.id,
        manualCase.expectedResults.map((expectedResult, index) => expectedResultCheckId(expectedResult, index)),
      ]),
    ),
    requiredOutcomeNoteIds: Object.fromEntries(
      plan.cases.map((manualCase) => [
        manualCase.id,
        (outcomeNotesByCase.get(manualCase.id) ?? []).map((requiredOutcomeNote, index) =>
          requiredOutcomeNoteCheckId(requiredOutcomeNote, index),
        ),
      ]),
    ),
    completionBlockersCoveredWhenPassed: Object.fromEntries(
      requiredResults.map((result) => [result.caseId, result.completionBlockersCoveredWhenPassed ?? []]),
    ),
    expectedCompletionBlockersCoveredWhenPassed: expectedCompletionBlockersCoveredWhenPassedByCase,
  },
  blockers,
  completionBoundary,
  limitation: manualCompletionAchieved
    ? "This verifier validates that every required manual/native case has passed with result evidence."
    : "This verifier validates that the manual/native plan and result evidence are complete enough to trust. Pending or blocked results intentionally keep final completion blocked.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Manual/native plan verification passed: ${plan.cases.length} cases, ${blockers.length} unfinished result entries.`,
);
