import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { deflateSync } from "node:zlib";

type ManualResult = {
  caseId: string;
  status: "pending" | "blocked" | "failed" | "passed";
  tester: string;
  executedAt: string;
  environment: string;
  evidence: string[];
  completionBlockersCoveredWhenPassed?: string[];
  captureCommands?: string[];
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

type ManualPlan = {
  cases: Array<{
    id: string;
    steps: string[];
    expectedResults: string[];
    requiredEvidence: string[];
  }>;
};

type NegativeCase = {
  id: string;
  expectedError: RegExp;
  mutate: (results: ManualResults) => void;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const PLAN_PATH = path.join(ARTIFACT_DIR, "manual-native-plan.json");
const LIVE_RESULTS_PATH = path.join(ARTIFACT_DIR, "manual-native-results.json");
const TEMPLATE_RESULTS_PATH = path.join(ARTIFACT_DIR, "manual-native-results.template.json");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-negative-report.json");
const TEMP_DIR = path.join(ARTIFACT_DIR, ".tmp-manual-negative");
const DEVICE_EVIDENCE_DIR = path.join(ARTIFACT_DIR, "native-device-evidence");
const BASE_DEVICE_EVIDENCE = [
  "docs/test-cases/native-device-evidence/adb-devices.txt",
  "docs/test-cases/native-device-evidence/device-props.txt",
  "docs/test-cases/native-device-evidence/screenshot-status.txt",
  "docs/test-cases/native-device-evidence/current-screen.png",
  "docs/test-cases/native-device-evidence/ui-hierarchy-status.txt",
  "docs/test-cases/native-device-evidence/current-ui.xml",
];
const TEMPLATE_EVIDENCE =
  "docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt";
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
const captureCommand = (caseId: string, label: string, captureVideo = false) =>
  `CASE_ID=${caseId} CAPTURE_LABEL=${label}${captureVideo ? " CAPTURE_VIDEO=1" : ""} npm run test:native-case-evidence`;
const captureCommandsByCase: Record<string, string[]> = {
  "native-pattern-generated-grid": GENERATED_GRID_EVIDENCE_LABELS.map((label) =>
    captureCommand("native-pattern-generated-grid", label),
  ),
  "native-pattern-downloaded-webp": DOWNLOADED_WEBP_EVIDENCE_LABELS.map((label) =>
    captureCommand("native-pattern-downloaded-webp", label),
  ),
  "native-excel-import": EXCEL_IMPORT_EVIDENCE_LABELS.map((label) => captureCommand("native-excel-import", label)),
  "native-backup-import": BACKUP_IMPORT_EVIDENCE_LABELS.map((label) => captureCommand("native-backup-import", label)),
  "native-export-share-sheets": EXPORT_SHARE_SHEET_EVIDENCE_LABELS.map((label) =>
    captureCommand("native-export-share-sheets", label),
  ),
  "native-runtime-responsiveness": [
    captureCommand("native-runtime-responsiveness", "recognition"),
    captureCommand("native-runtime-responsiveness", "backup-import"),
    captureCommand("native-runtime-responsiveness", "backup-export", true),
  ],
  "native-zoom-gesture": ZOOM_GESTURE_EVIDENCE_LABELS.map((label) => captureCommand("native-zoom-gesture", label)),
  "human-visual-review": [
    captureCommand("human-visual-review", "native-visual-review-inventory"),
    captureCommand("human-visual-review", "native-visual-review-pattern-detail"),
    captureCommand("human-visual-review", "native-visual-review-account-export", true),
  ],
};

const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  [
    "scripts/verify-manual-plan-negative.ts",
    "scripts/verify-manual-plan.ts",
    "scripts/nativeManualCaptureProvenance.ts",
    "scripts/nativeManualMediaEvidence.ts",
    "docs/test-cases/manual-native-results.json",
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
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
const buildAppSourceFingerprint = () => {
  const hash = createHash("sha256");
  for (const relativePath of APP_SOURCE_FINGERPRINT_FILES) {
    hash.update(`${relativePath}\0`);
    hash.update(readFileSync(path.join(process.cwd(), relativePath)));
    hash.update("\0");
  }
  return hash.digest("hex");
};
const currentAppSourceFingerprint = buildAppSourceFingerprint();

const baseResults = readJson<ManualResults>(LIVE_RESULTS_PATH);
const templateResults = readJson<ManualResults>(TEMPLATE_RESULTS_PATH);
const manualPlan = readJson<ManualPlan>(PLAN_PATH);
assert(baseResults.results[0], "manual native results must include at least one result");
const requiredEvidenceChecklistByCase = new Map(
  manualPlan.cases.map((manualCase) => [
    manualCase.id,
    manualCase.requiredEvidence.map((requiredEvidence, index) => `E${index + 1}: ${requiredEvidence}`),
  ]),
);
const requiredStepChecklistByCase = new Map(
  manualPlan.cases.map((manualCase) => [
    manualCase.id,
    manualCase.steps.map((step, index) => `S${index + 1}: ${step}`),
  ]),
);
const expectedResultChecklistByCase = new Map(
  manualPlan.cases.map((manualCase) => [
    manualCase.id,
    manualCase.expectedResults.map((expectedResult, index) => `R${index + 1}: ${expectedResult}`),
  ]),
);
const requiredOutcomeNotesByCase = new Map(
  templateResults.results.map((result) => [
    result.caseId,
    (result.requiredOutcomeNotes ?? []).map((requiredOutcomeNote, index) => `Q${index + 1}: ${requiredOutcomeNote}`),
  ]),
);
type ChecklistOptions = {
  evidence?: boolean;
  steps?: boolean;
  expectedResults?: boolean;
  outcomeNotes?: boolean;
};
const requiredEvidenceChecklistText = (caseId: string) => {
  const checklist = requiredEvidenceChecklistByCase.get(caseId);
  assert(checklist, `${caseId} is missing required evidence checklist`);
  return checklist.join("\n");
};
const requiredStepChecklistText = (caseId: string) => {
  const checklist = requiredStepChecklistByCase.get(caseId);
  assert(checklist, `${caseId} is missing required step checklist`);
  return checklist.join("\n");
};
const expectedResultChecklistText = (caseId: string) => {
  const checklist = expectedResultChecklistByCase.get(caseId);
  assert(checklist, `${caseId} is missing expected result checklist`);
  return checklist.join("\n");
};
const requiredOutcomeNotesText = (caseId: string) => {
  const checklist = requiredOutcomeNotesByCase.get(caseId);
  assert(checklist?.length, `${caseId} is missing required outcome note checklist`);
  return checklist.join("\n");
};
const appendRequiredEvidenceChecklist = (caseId: string, content: string, options: ChecklistOptions = {}) => {
  const includeEvidence = options.evidence ?? true;
  const includeSteps = options.steps ?? true;
  const includeExpectedResults = options.expectedResults ?? true;
  const includeOutcomeNotes = options.outcomeNotes ?? true;
  const checklists = [
    includeEvidence ? requiredEvidenceChecklistText(caseId) : "",
    includeSteps ? requiredStepChecklistText(caseId) : "",
    includeExpectedResults ? expectedResultChecklistText(caseId) : "",
    includeOutcomeNotes ? requiredOutcomeNotesText(caseId) : "",
  ].filter(Boolean);
  return `${content.trimEnd()}\n${checklists.join("\n")}\n`;
};
const cleanPassedEvidence = [
  "docs/test-cases/native-readiness-report.json",
  "docs/test-cases/native-unblocker-report.json",
  "docs/test-cases/native-device-evidence-report.json",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/completion-audit-report.json",
];

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});
const crc32 = (buffer: Buffer) => {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};
const pngChunk = (type: string, data: Buffer) => {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
};
const buildTestPng = (flat: boolean) => {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(8, 0);
  ihdr.writeUInt32BE(8, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rows = Array.from({ length: 8 }, (_, y) => {
    const pixels = Buffer.alloc(8 * 4);
    for (let x = 0; x < 8; x += 1) {
      const offset = x * 4;
      const checker = (x + y) % 2 === 0;
      pixels[offset] = flat ? 255 : checker ? 20 : 230;
      pixels[offset + 1] = flat ? 255 : checker ? 120 : 245;
      pixels[offset + 2] = flat ? 255 : checker ? 220 : 40;
      pixels[offset + 3] = 255;
    }
    return Buffer.concat([Buffer.from([0]), pixels]);
  });
  const idat = deflateSync(Buffer.concat(rows));
  return Buffer.concat([signature, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]);
};
const writeTestPng = (filePath: string, flat: boolean) => {
  writeFileSync(filePath, buildTestPng(flat));
};
const writeFlatPng = (filePath: string) => writeTestPng(filePath, true);
const writeSubstantivePng = (filePath: string) => writeTestPng(filePath, false);

const makeRepoRelativeTempEvidence = (fileName: string, content: string | Buffer) => {
  const evidencePath = path.join(TEMP_DIR, fileName);
  writeFileSync(evidencePath, content);
  return path.relative(process.cwd(), evidencePath);
};

const createdBaseEvidencePaths: string[] = [];
const createdTemporaryDeviceEvidencePaths: string[] = [];
const createdTemporaryOutsideEvidencePaths: string[] = [];
const originalTemporaryDeviceEvidence = new Map<string, Buffer | null>();
const BASE_DEVICE_EVIDENCE_ABSOLUTE = {
  adbDevices: path.join(DEVICE_EVIDENCE_DIR, "adb-devices.txt"),
  deviceProps: path.join(DEVICE_EVIDENCE_DIR, "device-props.txt"),
  screenshotStatus: path.join(DEVICE_EVIDENCE_DIR, "screenshot-status.txt"),
  currentScreen: path.join(DEVICE_EVIDENCE_DIR, "current-screen.png"),
  uiHierarchyStatus: path.join(DEVICE_EVIDENCE_DIR, "ui-hierarchy-status.txt"),
  currentUi: path.join(DEVICE_EVIDENCE_DIR, "current-ui.xml"),
};
const originalBaseDeviceEvidence = new Map<string, Buffer | null>();
const rememberBaseDeviceEvidence = (filePath: string) => {
  if (!originalBaseDeviceEvidence.has(filePath)) {
    originalBaseDeviceEvidence.set(filePath, existsSync(filePath) ? readFileSync(filePath) : null);
  }
};
const restoreBaseDeviceEvidence = () => {
  for (const [filePath, content] of originalBaseDeviceEvidence) {
    if (content === null) {
      rmSync(filePath, { force: true });
    } else {
      writeFileSync(filePath, content);
    }
  }
};
const rememberTemporaryDeviceEvidence = (filePath: string) => {
  if (!originalTemporaryDeviceEvidence.has(filePath)) {
    originalTemporaryDeviceEvidence.set(filePath, existsSync(filePath) ? readFileSync(filePath) : null);
  }
  createdTemporaryDeviceEvidencePaths.push(filePath);
};
const writeTemporaryDeviceEvidence = (filePath: string, content: string | Buffer) => {
  rememberTemporaryDeviceEvidence(filePath);
  writeFileSync(filePath, content);
};
const writeTemporaryDevicePng = (filePath: string, flat: boolean) => {
  writeTemporaryDeviceEvidence(filePath, buildTestPng(flat));
};
const removeTemporaryDeviceEvidence = (filePath: string) => {
  rememberTemporaryDeviceEvidence(filePath);
  rmSync(filePath, { force: true });
};
const restoreTemporaryDeviceEvidence = () => {
  for (const [filePath, content] of originalTemporaryDeviceEvidence) {
    if (content === null) {
      rmSync(filePath, { force: true });
    } else {
      writeFileSync(filePath, content);
    }
  }
};
const makeRepoRelativeSymlinkEvidence = (fileName: string) => {
  const outsideTarget = path.join(process.cwd(), "..", `.bead-count-${process.pid}-${fileName}.outside-target`);
  writeFileSync(outsideTarget, "Temporary outside-target evidence for negative verifier.\n");
  createdTemporaryOutsideEvidencePaths.push(outsideTarget);
  const evidencePath = path.join(TEMP_DIR, fileName);
  symlinkSync(outsideTarget, evidencePath);
  return path.relative(process.cwd(), evidencePath);
};
const writeIfMissing = (filePath: string, write: () => void) => {
  if (!existsSync(filePath)) {
    write();
    createdBaseEvidencePaths.push(filePath);
  }
};
const devicePropsCommand = (serial: string) =>
  `/data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell 'getprop ro.product.manufacturer; getprop ro.product.model; getprop ro.build.version.release; getprop ro.build.version.sdk; getprop ro.product.cpu.abi'`;
const wrappedDevicePropsEvidence = (props: string[], serial = "emulator-5554") =>
  [
    `$ ${devicePropsCommand(serial)}`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    ...props,
    "",
    "stderr:",
    "",
  ].join("\n");
const wrappedScreenshotStatusEvidence = (
  serial = "emulator-5554",
  outputPath = `${DEVICE_EVIDENCE_DIR}/current-screen.png`,
) => {
  const absoluteOutputPath = path.isAbsolute(outputPath) ? outputPath : path.join(process.cwd(), outputPath);
  const outputBytes = existsSync(absoluteOutputPath) ? statSync(absoluteOutputPath).size : 0;
  const outputSha256 = existsSync(absoluteOutputPath)
    ? createHash("sha256").update(readFileSync(absoluteOutputPath)).digest("hex")
    : "missing";
  return [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} exec-out screencap -p > ${outputPath}`,
    "exitCode=0",
    "signal=null",
    `outputBytes=${outputBytes}`,
    `outputSha256=${outputSha256}`,
    "",
    "stdout:",
    "",
    "stderr:",
    "",
  ].join("\n");
};
const wrappedUiHierarchyStatusEvidence = (
  serial = "emulator-5554",
  outputPath = `${DEVICE_EVIDENCE_DIR}/current-ui.xml`,
  devicePath = "/sdcard/Download/bead-count-test-fixtures/current-ui.xml",
) => {
  const absoluteOutputPath = path.isAbsolute(outputPath) ? outputPath : path.join(process.cwd(), outputPath);
  const outputBytes = existsSync(absoluteOutputPath) ? statSync(absoluteOutputPath).size : 0;
  const outputSha256 = existsSync(absoluteOutputPath)
    ? createHash("sha256").update(readFileSync(absoluteOutputPath)).digest("hex")
    : "missing";
  return [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell uiautomator dump ${devicePath}`,
    "exitCode=0",
    "signal=null",
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} pull ${devicePath} ${outputPath}`,
    "pullExitCode=0",
    "pullSignal=null",
    `outputBytes=${outputBytes}`,
    `outputSha256=${outputSha256}`,
    "",
    "stdout:",
    "",
    "stderr:",
    "",
  ].join("\n");
};
const screenshotStatusPathFor = (relativeImagePath: string) =>
  path.join(process.cwd(), `${relativeImagePath.slice(0, -path.extname(relativeImagePath).length)}-screenshot-status.txt`);
const screenrecordStatusPathFor = (relativeVideoPath: string) =>
  path.join(process.cwd(), `${relativeVideoPath.slice(0, -path.extname(relativeVideoPath).length)}-screenrecord-status.txt`);
const captureProvenancePathFor = (relativeArtifactPath: string) =>
  path.join(process.cwd(), `${relativeArtifactPath.slice(0, -path.extname(relativeArtifactPath).length)}-capture-provenance.txt`);
const uiHierarchyStatusPathFor = (relativeUiPath: string) =>
  path.join(process.cwd(), `${relativeUiPath.slice(0, -"-ui.xml".length)}-ui-hierarchy-status.txt`);
const foregroundFocusPathFor = (relativeArtifactPath: string) =>
  path.join(process.cwd(), `${relativeArtifactPath.slice(0, -path.extname(relativeArtifactPath).length)}-focus.txt`);
const foregroundActivityPathFor = (relativeArtifactPath: string) =>
  path.join(process.cwd(), `${relativeArtifactPath.slice(0, -path.extname(relativeArtifactPath).length)}-activity-top.txt`);
const uiHierarchyEvidence = (label: string) =>
  [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>',
    `<hierarchy rotation="0">`,
    `  <node index="0" text="${label}" resource-id="com.anonymous.bead_count:id/${label}" content-desc="${label}" />`,
    `</hierarchy>`,
    "",
  ].join("\n");
const wrappedForegroundFocusEvidence = (serial = "emulator-5554", packageName = "com.anonymous.bead_count") =>
  [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' || true`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    `mCurrentFocus=Window{123 u0 ${packageName}/${packageName}.MainActivity}`,
    `mFocusedApp=ActivityRecord{456 u0 ${packageName}/.MainActivity t1}`,
    "",
    "stderr:",
    "",
  ].join("\n");
const wrappedForegroundActivityEvidence = (serial = "emulator-5554", packageName = "com.anonymous.bead_count") =>
  [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell dumpsys activity top | head -120`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    `ACTIVITY ${packageName}/.MainActivity 123 pid=456`,
    `mResumedActivity: ActivityRecord{456 u0 ${packageName}/.MainActivity t1}`,
    "",
    "stderr:",
    "",
  ].join("\n");
const wrappedCaptureProvenanceEvidence = (
  caseId: string,
  label: string,
  mediaPath: string,
  serial = "emulator-5554",
  fingerprint = currentAppSourceFingerprint,
) =>
  [
    `Case: ${caseId}`,
    `Capture label: ${label}`,
    "Captured at: 2026-07-28T00:00:00Z",
    `Selected adb serial: ${serial}`,
    "Package: com.anonymous.bead_count",
    "Package installed: yes",
    "Main activity foreground: yes",
    "Capture ready: yes",
    `App source fingerprint: ${fingerprint}`,
    `App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`,
    "ADB devices:",
    "- emulator-5554          device product:sdk_gphone64_x86_64 model:Pixel_6 device:emu64x transport_id:1",
    "Captured artifact references:",
    `- media: ${mediaPath}`,
    "",
    "Boundary: this provenance file records capture context only. It is not manual/native completion evidence by itself.",
    "",
  ].join("\n");
const makeCaptureProvenanceEvidenceFor = (
  caseId: string,
  label: string,
  relativeArtifactPath: string,
  serial = "emulator-5554",
) => {
  const provenancePath = captureProvenancePathFor(relativeArtifactPath);
  writeTemporaryDeviceEvidence(provenancePath, wrappedCaptureProvenanceEvidence(caseId, label, relativeArtifactPath, serial));
  return path.relative(process.cwd(), provenancePath);
};
const makeForegroundEvidenceFor = (relativeArtifactPath: string, packageName = "com.anonymous.bead_count") => {
  const focusPath = foregroundFocusPathFor(relativeArtifactPath);
  const activityPath = foregroundActivityPathFor(relativeArtifactPath);
  writeTemporaryDeviceEvidence(focusPath, wrappedForegroundFocusEvidence("emulator-5554", packageName));
  writeTemporaryDeviceEvidence(activityPath, wrappedForegroundActivityEvidence("emulator-5554", packageName));
  return [path.relative(process.cwd(), focusPath), path.relative(process.cwd(), activityPath)];
};
const wrappedScreenrecordStatusEvidence = (
  serial = "emulator-5554",
  outputPath = `${DEVICE_EVIDENCE_DIR}/native-runtime-responsiveness-negative-temp.mp4`,
  devicePath = "/sdcard/Download/bead-count-test-fixtures/native-runtime-responsiveness-negative-temp.mp4",
) => {
  const absoluteOutputPath = path.isAbsolute(outputPath) ? outputPath : path.join(process.cwd(), outputPath);
  const outputBytes = existsSync(absoluteOutputPath) ? statSync(absoluteOutputPath).size : 0;
  const outputSha256 = existsSync(absoluteOutputPath)
    ? createHash("sha256").update(readFileSync(absoluteOutputPath)).digest("hex")
    : "missing";
  return [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell screenrecord --time-limit 8 ${devicePath}`,
    "exitCode=0",
    "signal=null",
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} pull ${devicePath} ${outputPath}`,
    "pullExitCode=0",
    "pullSignal=null",
    `outputBytes=${outputBytes}`,
    `outputSha256=${outputSha256}`,
    "",
    "stdout:",
    "",
    "stderr:",
    "",
  ].join("\n");
};
const wrappedGfxinfoEvidence = (serial = "emulator-5554") =>
  [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell dumpsys gfxinfo com.anonymous.bead_count`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    "Stats since: 123456789ns",
    "Total frames rendered: 120",
    "Janky frames: 2 (1.67%)",
    "Profile data in ms:",
    "Draw Prepare Process Execute",
    "1.00 0.50 2.00 0.25",
    "",
    "stderr:",
    "",
  ].join("\n");
const ensureTemporaryBaseDeviceEvidence = () => {
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  rememberBaseDeviceEvidence(BASE_DEVICE_EVIDENCE_ABSOLUTE.adbDevices);
  rememberBaseDeviceEvidence(BASE_DEVICE_EVIDENCE_ABSOLUTE.deviceProps);
  rememberBaseDeviceEvidence(BASE_DEVICE_EVIDENCE_ABSOLUTE.screenshotStatus);
  rememberBaseDeviceEvidence(BASE_DEVICE_EVIDENCE_ABSOLUTE.currentScreen);
  rememberBaseDeviceEvidence(BASE_DEVICE_EVIDENCE_ABSOLUTE.uiHierarchyStatus);
  rememberBaseDeviceEvidence(BASE_DEVICE_EVIDENCE_ABSOLUTE.currentUi);
  writeFileSync(
    BASE_DEVICE_EVIDENCE_ABSOLUTE.adbDevices,
    [
      "$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb devices -l",
      "exitCode=0",
      "signal=null",
      "",
      "stdout:",
      "List of devices attached",
      "emulator-5554          device product:sdk_gphone64_x86_64 model:Pixel_6 device:emu64x transport_id:1",
      "",
      "stderr:",
      "",
    ].join("\n"),
  );
  writeFileSync(
    BASE_DEVICE_EVIDENCE_ABSOLUTE.deviceProps,
    wrappedDevicePropsEvidence(["Google", "Pixel 6", "15", "35", "x86_64"]),
  );
  writeSubstantivePng(BASE_DEVICE_EVIDENCE_ABSOLUTE.currentScreen);
  writeFileSync(BASE_DEVICE_EVIDENCE_ABSOLUTE.screenshotStatus, wrappedScreenshotStatusEvidence());
  writeFileSync(BASE_DEVICE_EVIDENCE_ABSOLUTE.currentUi, uiHierarchyEvidence("current-ui"));
  writeFileSync(BASE_DEVICE_EVIDENCE_ABSOLUTE.uiHierarchyStatus, wrappedUiHierarchyStatusEvidence());
};
const PASSED_ENVIRONMENT =
  `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision negative-fixture-sha, build debug negative-fixture, App source fingerprint: ${currentAppSourceFingerprint}`;
const STALE_APP_SOURCE_FINGERPRINT = "0".repeat(64);
const passedNotesByCase: Record<string, string> = {
  "native-pattern-generated-grid":
    `Tester: negative verifier
Executed at: 2026-07-28T00:30:00Z
Environment: ${PASSED_ENVIRONMENT}
Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.
grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible and the detail screen matched expected totals.
`,
  "native-pattern-downloaded-webp":
    `Tester: negative verifier
Executed at: 2026-07-28T00:31:00Z
Environment: ${PASSED_ENVIRONMENT}
Evidence reviewed: base adb/device screenshots plus case-specific native picker/result screenshot evidence.
WebP picker result was user-visible success. The native picker accepted or normalized the WebP fixture, recognition returned a visible result, and there was no silent hang.
`,
  "native-excel-import":
    `Tester: negative verifier
Executed at: 2026-07-28T00:31:30Z
Environment: ${PASSED_ENVIRONMENT}
Evidence reviewed: base adb/device screenshots plus case-specific native Excel import evidence.
Target inventory before Excel import was recorded. The main Excel import showed a completion notice and processed three bead colors; F2 +11, B2 +4, and C5 -2 were applied to the active account.
The missing-amount workbook ignored missing, zero, and fractional rows and applied only the valid B2 +6 row. The empty Excel import showed a failure notice and inventory stayed unchanged.
DocumentPicker behavior, busy labels, and responsiveness were observed during Excel imports with no silent hang.
`,
  "native-backup-import":
    `Tester: negative verifier
Executed at: 2026-07-28T00:32:00Z
Environment: ${PASSED_ENVIRONMENT}
Evidence reviewed: base adb/device screenshots plus case-specific before/after backup import evidence.
Backup import complete with a completion notice. Inventory and pattern data merged into the target account, and account isolation was confirmed because other accounts remained isolated.
The missing pattern image backup showed a visible image was not restored warning, the retained pattern detail remained available, and the missing image zoom entry was disabled.
The dirty backup sanitization filtered fractional, negative, unknown, invalid, and empty rows, while the valid dirty backup pattern 脏备份图纸 remained available.
The invalid non-ZIP backup showed the unreadable failure notice and left inventory, patterns, and active account unchanged.
The corrupt-manifest backup showed the manifest parse failure notice and left inventory, patterns, and active account unchanged.
The missing-manifest backup showed the missing bead-count-backup.json failure notice and left inventory, patterns, and active account unchanged.
The incompatible-version backup showed the incompatible format failure notice and left inventory, patterns, and active account unchanged.
The incomplete backup showed a failure notice and the inventory, patterns, and active account stayed unchanged.
`,
  "native-export-share-sheets":
    `Tester: negative verifier
Executed at: 2026-07-28T00:33:00Z
Environment: ${PASSED_ENVIRONMENT}
Evidence reviewed: base adb/device screenshots plus case-specific native share sheet screenshot evidence.
Inventory export, backup export, and pattern export each opened a native share sheet. After returning, the app showed a completion notice for the export flow.
`,
  "native-runtime-responsiveness":
    `Tester: negative verifier
Executed at: 2026-07-28T00:34:00Z
Environment: ${PASSED_ENVIRONMENT}
Evidence reviewed: base adb/device screenshots plus case-specific busy screenshot or native screenrecord evidence.
Recognition, backup import, and backup export responsiveness were observed. Busy state appeared, conflicting buttons were disabled, completion feedback appeared, and the observed delay duration was under 2 seconds for each action.
`,
  "native-zoom-gesture":
    `Tester: negative verifier
Executed at: 2026-07-28T00:35:00Z
Environment: ${PASSED_ENVIRONMENT}
Evidence reviewed: base adb/device screenshots plus case-specific native zoom viewer screenshot evidence.
Pinch zoom changed the image scale, drag worked while zoomed, and the close control remained usable in the native viewer.
`,
  "human-visual-review":
    `Reviewer: negative verifier
Review date: 2026-07-28T00:36:00Z
Environment: ${PASSED_ENVIRONMENT}
Evidence reviewed: saved Web screenshots, visual-review reports, and native screens.
Saved Web screenshots and native screens were reviewed. Visual pass criteria met: no material clipping, no overlap, and no hidden controls.
`,
};

const makeCaseNotesEvidence = (
  caseId: string,
  content = passedNotesByCase[caseId],
  includeChecklist = true,
  includeReviewedEvidenceFiles = true,
  reviewedEvidenceFiles: string[] = [],
  checklistOptions: ChecklistOptions = {},
) => {
  const notesPath = path.join(DEVICE_EVIDENCE_DIR, `${caseId}-notes.txt`);
  assert(content, `${caseId} is missing passed-note fixture text`);
  const reviewedEvidence = [
    "Reviewed evidence files:",
    ...BASE_DEVICE_EVIDENCE,
    ...cleanPassedEvidence,
    `docs/test-cases/native-device-evidence/${caseId}-notes.txt`,
    ...reviewedEvidenceFiles,
  ].join("\n");
  const contentWithReviewedEvidence = includeReviewedEvidenceFiles ? `${content.trimEnd()}\n${reviewedEvidence}\n` : content;
  writeTemporaryDeviceEvidence(
    notesPath,
    includeChecklist ? appendRequiredEvidenceChecklist(caseId, contentWithReviewedEvidence, checklistOptions) : contentWithReviewedEvidence,
  );
  return path.relative(process.cwd(), notesPath);
};
const makeTempCaseNotesEvidence = (
  caseId: string,
  content = passedNotesByCase[caseId],
  includeChecklist = true,
  includeReviewedEvidenceFiles = true,
  reviewedEvidenceFiles: string[] = [],
  checklistOptions: ChecklistOptions = {},
) => {
  const notesPath = path.join(TEMP_DIR, `${caseId}-notes.txt`);
  assert(content, `${caseId} is missing passed-note fixture text`);
  const reviewedEvidence = [
    "Reviewed evidence files:",
    ...BASE_DEVICE_EVIDENCE,
    ...cleanPassedEvidence,
    `docs/test-cases/native-device-evidence/${caseId}-notes.txt`,
    ...reviewedEvidenceFiles,
  ].join("\n");
  const contentWithReviewedEvidence = includeReviewedEvidenceFiles ? `${content.trimEnd()}\n${reviewedEvidence}\n` : content;
  writeFileSync(
    notesPath,
    includeChecklist ? appendRequiredEvidenceChecklist(caseId, contentWithReviewedEvidence, checklistOptions) : contentWithReviewedEvidence,
  );
  return path.relative(process.cwd(), notesPath);
};
const makeCaseSpecificImageEvidence = (caseId: string, label = "negative-temp-detail") => {
  const imagePath = path.join(DEVICE_EVIDENCE_DIR, `${caseId}-${label}.png`);
  writeTemporaryDevicePng(imagePath, false);
  const relativeImagePath = path.relative(process.cwd(), imagePath);
  const statusPath = screenshotStatusPathFor(relativeImagePath);
  writeTemporaryDeviceEvidence(statusPath, wrappedScreenshotStatusEvidence("emulator-5554", relativeImagePath));
  return relativeImagePath;
};
const makeCaseSpecificUiHierarchyEvidence = (caseId: string, label = "negative-temp-detail") => {
  const uiPath = path.join(DEVICE_EVIDENCE_DIR, `${caseId}-${label}-ui.xml`);
  writeTemporaryDeviceEvidence(uiPath, uiHierarchyEvidence(caseId));
  const relativeUiPath = path.relative(process.cwd(), uiPath);
  const statusPath = uiHierarchyStatusPathFor(relativeUiPath);
  writeTemporaryDeviceEvidence(
    statusPath,
    wrappedUiHierarchyStatusEvidence(
      "emulator-5554",
      relativeUiPath,
      `/sdcard/Download/bead-count-test-fixtures/${caseId}-${label}-ui.xml`,
    ),
  );
  return relativeUiPath;
};
const makeCaseSpecificVisualEvidence = (caseId: string) => [
  ...(() => {
    const label = "negative-temp-detail";
    const imagePath = makeCaseSpecificImageEvidence(caseId, label);
    const uiPath = makeCaseSpecificUiHierarchyEvidence(caseId, label);
    return [
      imagePath,
      path.relative(process.cwd(), screenshotStatusPathFor(imagePath)),
      makeCaptureProvenanceEvidenceFor(caseId, label, imagePath),
      ...makeForegroundEvidenceFor(imagePath),
      uiPath,
      path.relative(process.cwd(), uiHierarchyStatusPathFor(uiPath)),
    ];
  })(),
];
const makeCaseSpecificLabeledVisualEvidence = (caseId: string, label: string) => {
  const imagePath = makeCaseSpecificImageEvidence(caseId, label);
  const uiPath = makeCaseSpecificUiHierarchyEvidence(caseId, label);
  return [
    imagePath,
    path.relative(process.cwd(), screenshotStatusPathFor(imagePath)),
    makeCaptureProvenanceEvidenceFor(caseId, label, imagePath),
    ...makeForegroundEvidenceFor(imagePath),
    uiPath,
    path.relative(process.cwd(), uiHierarchyStatusPathFor(uiPath)),
  ];
};
const makeNativeDeviceImageEvidence = (caseId: string) => {
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  const imagePath = path.join(DEVICE_EVIDENCE_DIR, `${caseId}-negative-temp.png`);
  writeTemporaryDevicePng(imagePath, false);
  const relativeImagePath = path.relative(process.cwd(), imagePath);
  const statusPath = screenshotStatusPathFor(relativeImagePath);
  writeTemporaryDeviceEvidence(statusPath, wrappedScreenshotStatusEvidence("emulator-5554", relativeImagePath));
  return relativeImagePath;
};
const makeVisualReviewScreenEvidence = () =>
  VISUAL_REVIEW_SCREEN_LABELS.flatMap((label) => {
    const relativeMediaPath =
      label === "account-export"
        ? makeLabeledCaseSpecificMp4Evidence("native-visual-review", label)
        : (() => {
            const imagePath = path.join(DEVICE_EVIDENCE_DIR, `native-visual-review-${label}.png`);
            writeTemporaryDevicePng(imagePath, false);
            const relativeImagePath = path.relative(process.cwd(), imagePath);
            const screenshotStatusPath = screenshotStatusPathFor(relativeImagePath);
            writeTemporaryDeviceEvidence(screenshotStatusPath, wrappedScreenshotStatusEvidence("emulator-5554", relativeImagePath));
            return relativeImagePath;
          })();

    const uiPath = path.join(DEVICE_EVIDENCE_DIR, `native-visual-review-${label}-ui.xml`);
    writeTemporaryDeviceEvidence(uiPath, uiHierarchyEvidence(`native-visual-review-${label}`));
    const relativeUiPath = path.relative(process.cwd(), uiPath);
    const uiStatusPath = uiHierarchyStatusPathFor(relativeUiPath);
    writeTemporaryDeviceEvidence(
      uiStatusPath,
      wrappedUiHierarchyStatusEvidence(
        "emulator-5554",
        relativeUiPath,
        `/sdcard/Download/bead-count-test-fixtures/native-visual-review-${label}-ui.xml`,
      ),
    );

    const mediaStatusPath = label === "account-export" ? screenrecordStatusPathFor(relativeMediaPath) : screenshotStatusPathFor(relativeMediaPath);
    const captureLabel = `native-visual-review-${label}`;
    return [
      relativeMediaPath,
      path.relative(process.cwd(), mediaStatusPath),
      makeCaptureProvenanceEvidenceFor("human-visual-review", captureLabel, relativeMediaPath),
      ...makeForegroundEvidenceFor(relativeMediaPath),
      relativeUiPath,
      path.relative(process.cwd(), uiStatusPath),
    ];
  });
const makeCaseSpecificTextEvidence = (caseId: string) => {
  const textPath = path.join(DEVICE_EVIDENCE_DIR, `${caseId}-negative-temp-log.txt`);
  writeTemporaryDeviceEvidence(textPath, `Text-only case evidence for ${caseId}; this must not replace native image or video evidence.\n`);
  return path.relative(process.cwd(), textPath);
};
const makeFakeCaseSpecificMp4Evidence = (caseId: string) => {
  const videoPath = path.join(DEVICE_EVIDENCE_DIR, `${caseId}-negative-temp.mp4`);
  writeTemporaryDeviceEvidence(videoPath, Buffer.concat([Buffer.from("not-an-mp4\n"), Buffer.alloc(2048, 1)]));
  return path.relative(process.cwd(), videoPath);
};
const makeValidCaseSpecificMp4Evidence = (caseId: string) => {
  const videoPath = path.join(DEVICE_EVIDENCE_DIR, `${caseId}-negative-temp.mp4`);
  const ftypBox = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]),
    Buffer.from("ftypisom", "ascii"),
    Buffer.from([0x00, 0x00, 0x02, 0x00]),
    Buffer.from("isomiso2", "ascii"),
  ]);
  writeTemporaryDeviceEvidence(videoPath, Buffer.concat([ftypBox, Buffer.alloc(2048, 1)]));
  const relativeVideoPath = path.relative(process.cwd(), videoPath);
  const statusPath = screenrecordStatusPathFor(relativeVideoPath);
  writeTemporaryDeviceEvidence(statusPath, wrappedScreenrecordStatusEvidence("emulator-5554", relativeVideoPath));
  makeCaptureProvenanceEvidenceFor(caseId, "negative-temp", relativeVideoPath);
  makeForegroundEvidenceFor(relativeVideoPath);
  return relativeVideoPath;
};
const makeLabeledCaseSpecificMp4Evidence = (caseId: string, label: string) => {
  const videoPath = path.join(DEVICE_EVIDENCE_DIR, `${caseId}-${label}.mp4`);
  const ftypBox = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]),
    Buffer.from("ftypisom", "ascii"),
    Buffer.from([0x00, 0x00, 0x02, 0x00]),
    Buffer.from("isomiso2", "ascii"),
  ]);
  writeTemporaryDeviceEvidence(videoPath, Buffer.concat([ftypBox, Buffer.alloc(2048, 1)]));
  const relativeVideoPath = path.relative(process.cwd(), videoPath);
  const statusPath = screenrecordStatusPathFor(relativeVideoPath);
  writeTemporaryDeviceEvidence(
    statusPath,
    wrappedScreenrecordStatusEvidence(
      "emulator-5554",
      relativeVideoPath,
      `/sdcard/Download/bead-count-test-fixtures/${caseId}-${label}.mp4`,
    ),
  );
  makeCaptureProvenanceEvidenceFor(caseId, label, relativeVideoPath);
  makeForegroundEvidenceFor(relativeVideoPath);
  return relativeVideoPath;
};
const makeCaseSpecificGfxinfoEvidence = (caseId: string, label = "negative-temp-detail") => {
  const gfxinfoPath = path.join(DEVICE_EVIDENCE_DIR, `${caseId}-${label}-gfxinfo.txt`);
  writeTemporaryDeviceEvidence(gfxinfoPath, wrappedGfxinfoEvidence());
  return path.relative(process.cwd(), gfxinfoPath);
};
const makeResponsivenessActionEvidence = (caseId: string) =>
  ["recognition", "backup-import", "backup-export"].flatMap((label) => [
    ...(label === "backup-export"
      ? (() => {
          const videoPath = makeLabeledCaseSpecificMp4Evidence(caseId, label);
          const uiPath = makeCaseSpecificUiHierarchyEvidence(caseId, label);
          return [
            videoPath,
            path.relative(process.cwd(), screenrecordStatusPathFor(videoPath)),
            path.relative(process.cwd(), captureProvenancePathFor(videoPath)),
            ...makeForegroundEvidenceFor(videoPath),
            uiPath,
            path.relative(process.cwd(), uiHierarchyStatusPathFor(uiPath)),
          ];
        })()
      : makeCaseSpecificLabeledVisualEvidence(caseId, label)),
    makeCaseSpecificGfxinfoEvidence(caseId, label),
  ]);
const makeGeneratedGridEvidence = (caseId: string) =>
  GENERATED_GRID_EVIDENCE_LABELS.flatMap((label) => makeCaseSpecificLabeledVisualEvidence(caseId, label));
const makeDownloadedWebpEvidence = (caseId: string) =>
  DOWNLOADED_WEBP_EVIDENCE_LABELS.flatMap((label) => makeCaseSpecificLabeledVisualEvidence(caseId, label));
const makeExcelImportEvidence = (caseId: string) =>
  EXCEL_IMPORT_EVIDENCE_LABELS.flatMap((label) => makeCaseSpecificLabeledVisualEvidence(caseId, label));
const makeBackupImportEvidence = (caseId: string) =>
  BACKUP_IMPORT_EVIDENCE_LABELS.flatMap((label) => makeCaseSpecificLabeledVisualEvidence(caseId, label));
const makeExportShareSheetEvidence = (caseId: string) =>
  EXPORT_SHARE_SHEET_EVIDENCE_LABELS.flatMap((label) => makeCaseSpecificLabeledVisualEvidence(caseId, label));
const makeZoomGestureEvidence = (caseId: string) =>
  ZOOM_GESTURE_EVIDENCE_LABELS.flatMap((label) => makeCaseSpecificLabeledVisualEvidence(caseId, label));
const makeCompleteCaseSpecificVisualEvidence = (caseId: string) =>
  caseId === "native-runtime-responsiveness"
    ? makeResponsivenessActionEvidence(caseId)
    : caseId === "native-pattern-generated-grid"
      ? makeGeneratedGridEvidence(caseId)
    : caseId === "native-pattern-downloaded-webp"
      ? makeDownloadedWebpEvidence(caseId)
    : caseId === "native-excel-import"
      ? makeExcelImportEvidence(caseId)
    : caseId === "native-backup-import"
      ? makeBackupImportEvidence(caseId)
    : caseId === "native-export-share-sheets"
      ? makeExportShareSheetEvidence(caseId)
    : caseId === "native-zoom-gesture"
      ? makeZoomGestureEvidence(caseId)
    : makeCaseSpecificVisualEvidence(caseId);
const makeCleanPassedEvidenceFor = (caseId: string) => {
  if (caseId === "human-visual-review") {
    ensureTemporaryBaseDeviceEvidence();
    const visualReviewScreenEvidence = makeVisualReviewScreenEvidence();
    const visualReviewReportEvidence = [
      "docs/test-cases/visual-review-report.json",
      "docs/test-cases/web-visual-review-report.json",
    ];
    const notesEvidence = makeCaseNotesEvidence(
      caseId,
      passedNotesByCase[caseId],
      true,
      true,
      [...visualReviewReportEvidence, ...visualReviewScreenEvidence],
    );
    return [
      ...BASE_DEVICE_EVIDENCE,
      ...cleanPassedEvidence,
      ...visualReviewReportEvidence,
      notesEvidence,
      ...visualReviewScreenEvidence,
    ];
  }
  ensureTemporaryBaseDeviceEvidence();
  const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(caseId);
  const notesEvidence = makeCaseNotesEvidence(caseId, passedNotesByCase[caseId], true, true, caseSpecificEvidence);
  return [
    ...BASE_DEVICE_EVIDENCE,
    ...cleanPassedEvidence,
    notesEvidence,
    ...caseSpecificEvidence,
  ];
};
const markSummaryPassed = (results: ManualResults) => {
  results.summary.overallStatus = "passed";
  results.summary.completionClaim = "All required native/manual cases passed with real-device evidence in this negative verifier fixture.";
  results.summary.testedBy = [...new Set(results.results.map((result) => result.tester))].join(", ");
  results.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  results.summary.environments = [PASSED_ENVIRONMENT];
};
const fillPassedCaptureCommands = (results: ManualResults) => {
  for (const result of results.results) {
    if (result.status !== "passed") {
      continue;
    }
    const commands = captureCommandsByCase[result.caseId];
    assert(commands, `${result.caseId} is missing negative fixture capture commands`);
    result.captureCommands ??= commands;
  }
};
const fillPassedOutcomePrompts = (results: ManualResults) => {
  for (const result of results.results) {
    if (result.status !== "passed") {
      continue;
    }
    const templateResult = templateResults.results.find((candidate) => candidate.caseId === result.caseId);
    assert(templateResult?.requiredOutcomeNotes?.length, `${result.caseId} is missing template outcome prompts`);
    result.requiredOutcomeNotes = templateResult.requiredOutcomeNotes;
  }
};
const fillCompletionBlockerCoverage = (results: ManualResults) => {
  for (const result of results.results) {
    const templateResult = templateResults.results.find((candidate) => candidate.caseId === result.caseId);
    if (!templateResult?.completionBlockersCoveredWhenPassed?.length) {
      continue;
    }
    result.completionBlockersCoveredWhenPassed = [...templateResult.completionBlockersCoveredWhenPassed];
  }
};

const ensureTemplateEvidence = () => {
  const absolutePath = path.join(process.cwd(), TEMPLATE_EVIDENCE);
  if (!existsSync(absolutePath)) {
    mkdirSync(path.dirname(absolutePath), { recursive: true });
    writeFileSync(
      absolutePath,
      [
        "Case: native-pattern-generated-grid",
        "",
        "This is a template for real-device execution notes. Do not list this template as passed evidence.",
        "After executing the case, copy the completed observations into native-pattern-generated-grid-notes.txt and replace every TODO.",
        "",
      ].join("\n"),
    );
    createdBaseEvidencePaths.push(absolutePath);
  }
};

const negativeCases: NegativeCase[] = [
  {
    id: "summary-status-mismatch",
    expectedError: /manual summary overallStatus must match required case result statuses/,
    mutate: (results) => {
      results.summary.overallStatus = "passed";
    },
  },
  {
    id: "executed-at-not-iso",
    expectedError: /executedAt should be recorded as an ISO-like timestamp/,
    mutate: (results) => {
      results.results[0].executedAt = "2026-07-28 00:28:30";
    },
  },
  {
    id: "summary-window-reversed",
    expectedError: /manual summary executionWindow start must not be after end/,
    mutate: (results) => {
      results.summary.executionWindow = "2026-07-28T01:00:00Z/2026-07-28T00:00:00Z";
    },
  },
  {
    id: "executed-at-outside-summary-window",
    expectedError: /executedAt must fall within manual summary executionWindow/,
    mutate: (results) => {
      results.summary.executionWindow = "2026-07-28T00:00:00Z/2026-07-28T00:01:00Z";
    },
  },
  {
    id: "todo-placeholder-in-executed-result",
    expectedError: /still contains a TODO placeholder/,
    mutate: (results) => {
      results.results[0].observations = "TODO: replace after real-device execution";
    },
  },
  {
    id: "duplicate-evidence",
    expectedError: /has duplicate evidence entries/,
    mutate: (results) => {
      const evidencePath = results.results[0].evidence[0];
      assert(evidencePath, "base blocked result must include evidence");
      results.results[0].evidence = [evidencePath, evidencePath];
    },
  },
  {
    id: "absolute-evidence-path",
    expectedError: /evidence must be a supported repo-relative path/,
    mutate: (results) => {
      results.results[0].evidence = [path.join(process.cwd(), "docs/test-cases/manual-native-plan.json")];
    },
  },
  {
    id: "unsupported-relative-evidence-path",
    expectedError: /evidence must be a supported repo-relative path/,
    mutate: (results) => {
      results.results[0].evidence = ["manual-native-plan.json"];
    },
  },
  {
    id: "blocked-blank-text-evidence",
    expectedError: /text evidence is blank/,
    mutate: (results) => {
      results.results[0].evidence = [makeRepoRelativeTempEvidence("blank-blocked-evidence.txt", "\n")];
    },
  },
  {
    id: "blocked-invalid-json-evidence",
    expectedError: /JSON evidence must be parseable/,
    mutate: (results) => {
      results.results[0].evidence = [makeRepoRelativeTempEvidence("invalid-blocked-evidence.json", "{not-json")];
    },
  },
  {
    id: "blocked-invalid-png-evidence",
    expectedError: /PNG evidence has invalid signature/,
    mutate: (results) => {
      results.results[0].evidence = [
        makeRepoRelativeTempEvidence("invalid-blocked-evidence.png", "not a png but long enough to pass the size precheck"),
      ];
    },
  },
  {
    id: "blocked-invalid-webp-evidence",
    expectedError: /WebP evidence has invalid signature/,
    mutate: (results) => {
      results.results[0].evidence = [makeRepoRelativeTempEvidence("invalid-blocked-evidence.webp", "not a webp")];
    },
  },
  {
    id: "symlink-evidence",
    expectedError: /evidence must be a regular repo file, not a symlink/,
    mutate: (results) => {
      results.results[0].evidence = [makeRepoRelativeSymlinkEvidence("symlink-blocked-evidence.txt")];
    },
  },
  {
    id: "passed-still-blocked",
    expectedError: /passed observations still describe a blocker/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
        result.observations = "Passed with real-device evidence.";
      }
      results.results[0] = {
        ...results.results[0],
        status: "passed",
        observations: "Still blocked because no real-device evidence was recorded.",
      };
    },
  },
  {
    id: "passed-missing-capture-commands",
    expectedError: /passed result must keep capture commands used for evidence collection/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      fillPassedCaptureCommands(results);
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      target.captureCommands = [];
    },
  },
  {
    id: "passed-summary-still-blocked",
    expectedError: /manual summary passed state still describes blocked runtime evidence/,
    mutate: (results) => {
      markSummaryPassed(results);
      results.summary.completionClaim = "All cases passed, but no real-device evidence was recorded.";
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
    },
  },
  {
    id: "passed-summary-environment-missing-package",
    expectedError: /manual summary passed environment must include app package com\.anonymous\.bead_count/,
    mutate: (results) => {
      markSummaryPassed(results);
      results.summary.environments = [
        "Real Android device model Pixel 6, Android 15 SDK 35, source revision negative-fixture-sha, build debug negative-fixture",
      ];
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
    },
  },
  {
    id: "passed-summary-environment-missing-build-source",
    expectedError: /manual summary passed environment must include app build or source revision/,
    mutate: (results) => {
      markSummaryPassed(results);
      results.summary.environments = ["Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded"];
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
    },
  },
  {
    id: "passed-summary-missing-executed-environment",
    expectedError: /passed environment must be listed exactly in manual summary environments/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      target.environment =
        `${PASSED_ENVIRONMENT}, capture session native-pattern-generated-grid at 2026-07-28T00:30:00Z`;
    },
  },
  {
    id: "passed-summary-missing-executed-tester",
    expectedError: /passed tester must be listed exactly in manual summary testedBy/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      target.tester = "Different Native Tester";
    },
  },
  {
    id: "passed-environment-missing-package",
    expectedError: /passed environment must include app package com\.anonymous\.bead_count/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment =
          "Real Android device model Pixel 6, Android 15 SDK 35, source revision negative-fixture-sha, build debug negative-fixture";
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
    },
  },
  {
    id: "passed-environment-missing-device-model",
    expectedError: /passed environment must identify the native device or stable simulator|passed environment must include a device or simulator model/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment =
          "Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision negative-fixture-sha, build debug negative-fixture";
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
    },
  },
  {
    id: "passed-environment-missing-android-version",
    expectedError: /passed environment must include Android OS or SDK version/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment =
          "Real Android device model Pixel 6, app package com.anonymous.bead_count foregrounded, source revision negative-fixture-sha, build debug negative-fixture";
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
    },
  },
  {
    id: "passed-environment-missing-build-source",
    expectedError: /passed environment must include app build or source revision/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = "Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded";
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
    },
  },
  {
    id: "passed-environment-missing-current-app-source-fingerprint",
    expectedError: /passed environment must include current app source fingerprint/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment =
          "Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision negative-fixture-sha, build debug negative-fixture";
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
    },
  },
  {
    id: "passed-environment-stale-app-source-fingerprint",
    expectedError: /passed environment must include current app source fingerprint/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment =
          `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision negative-fixture-sha, build debug negative-fixture, App source fingerprint: ${STALE_APP_SOURCE_FINGERPRINT}`;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
    },
  },
  {
    id: "passed-notes-missing-current-app-source-fingerprint",
    expectedError: /passed notes must include current app source fingerprint/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid negative fixture target is missing");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          [
            "Tester: negative verifier",
            "Executed at: 2026-07-28T00:30:00Z",
            "Environment: Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision negative-fixture-sha, build debug negative-fixture",
            "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
            "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible and the detail screen matched expected totals.",
          ].join("\n"),
          true,
          true,
          caseSpecificEvidence,
        ),
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-flat-png-evidence",
    expectedError: /PNG evidence is visually too flat/,
    mutate: (results) => {
      const flatPngPath = path.join(TEMP_DIR, "flat-evidence.png");
      writeFlatPng(flatPngPath);
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = [path.relative(process.cwd(), flatPngPath), ...makeCleanPassedEvidenceFor(result.caseId)];
      }
    },
  },
  {
    id: "passed-missing-base-device-evidence",
    expectedError: /passed evidence must include docs\/test-cases\/native-device-evidence\/adb-devices\.txt/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = [...cleanPassedEvidence, makeCaseNotesEvidence(result.caseId)];
      }
    },
  },
  {
    id: "passed-base-adb-without-online-device",
    expectedError: /passed base device evidence must include an online adb device/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(
        BASE_DEVICE_EVIDENCE_ABSOLUTE.adbDevices,
        [
          "$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb devices -l",
          "exitCode=0",
          "signal=null",
          "",
          "stdout:",
          "List of devices attached",
          "",
          "stderr:",
          "",
        ].join("\n"),
      );
    },
  },
  {
    id: "passed-base-adb-loose-device-row",
    expectedError: /passed base device evidence must include adb devices -l command/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(
        BASE_DEVICE_EVIDENCE_ABSOLUTE.adbDevices,
        "emulator-5554          device product:sdk_gphone64_x86_64 model:Pixel_6 device:emu64x transport_id:1\n",
      );
    },
  },
  {
    id: "passed-human-review-base-adb-without-online-device",
    expectedError: /human-visual-review passed base device evidence must include an online adb device/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(
        BASE_DEVICE_EVIDENCE_ABSOLUTE.adbDevices,
        [
          "$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb devices -l",
          "exitCode=0",
          "signal=null",
          "",
          "stdout:",
          "List of devices attached",
          "",
          "stderr:",
          "",
        ].join("\n"),
      );
      for (const result of results.results) {
        if (result.caseId !== "human-visual-review") {
          result.status = "blocked";
          result.observations = "Blocked fixture so this case targets human visual review base adb evidence only.";
        }
      }
      results.summary.overallStatus = "blocked";
    },
  },
  {
    id: "passed-human-review-missing-current-screen",
    expectedError: /human-visual-review passed evidence must include docs\/test-cases\/native-device-evidence\/current-screen\.png/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "human-visual-review");
      assert(target, "human-visual-review result must exist");
      target.evidence = target.evidence.filter((evidencePath) => evidencePath !== BASE_DEVICE_EVIDENCE[3]);
    },
  },
  {
    id: "passed-base-screenshot-status-missing",
    expectedError: /passed evidence must include docs\/test-cases\/native-device-evidence\/screenshot-status\.txt/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId).filter((evidencePath) => evidencePath !== BASE_DEVICE_EVIDENCE[2]);
      }
    },
  },
  {
    id: "passed-base-screenshot-status-serial-mismatch",
    expectedError: /passed base screen evidence must use the same online adb device serial for screencap/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(BASE_DEVICE_EVIDENCE_ABSOLUTE.screenshotStatus, wrappedScreenshotStatusEvidence("emulator-5580"));
    },
  },
  {
    id: "passed-base-screenshot-status-wrong-output",
    expectedError: /passed base screen evidence must write adb screencap to current-screen\.png/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(
        BASE_DEVICE_EVIDENCE_ABSOLUTE.screenshotStatus,
        wrappedScreenshotStatusEvidence("emulator-5554", `${DEVICE_EVIDENCE_DIR}/other-screen.png`),
      );
    },
  },
  {
    id: "passed-base-screenshot-status-missing-fingerprint",
    expectedError: /passed base screen evidence must record outputBytes for docs\/test-cases\/native-device-evidence\/current-screen\.png/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(
        BASE_DEVICE_EVIDENCE_ABSOLUTE.screenshotStatus,
        [
          "$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s emulator-5554 exec-out screencap -p > docs/test-cases/native-device-evidence/current-screen.png",
          "exitCode=0",
          "signal=null",
          "",
          "stdout:",
          "",
          "stderr:",
          "",
        ].join("\n"),
      );
    },
  },
  {
    id: "passed-base-screenshot-status-stale-sha",
    expectedError: /passed base screen evidence must record outputSha256 for docs\/test-cases\/native-device-evidence\/current-screen\.png/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(
        BASE_DEVICE_EVIDENCE_ABSOLUTE.screenshotStatus,
        [
          "$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s emulator-5554 exec-out screencap -p > docs/test-cases/native-device-evidence/current-screen.png",
          `exitCode=0`,
          `signal=null`,
          `outputBytes=${statSync(BASE_DEVICE_EVIDENCE_ABSOLUTE.currentScreen).size}`,
          "outputSha256=0000000000000000000000000000000000000000000000000000000000000000",
          "",
          "stdout:",
          "",
          "stderr:",
          "",
        ].join("\n"),
      );
    },
  },
  {
    id: "passed-base-device-props-too-thin",
    expectedError: /passed base device evidence must include manufacturer, model, OS, SDK, and ABI/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(BASE_DEVICE_EVIDENCE_ABSOLUTE.deviceProps, wrappedDevicePropsEvidence(["Pixel 6"]));
    },
  },
  {
    id: "passed-base-device-props-raw-lines",
    expectedError: /passed base device evidence must include device getprop command/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(BASE_DEVICE_EVIDENCE_ABSOLUTE.deviceProps, "Google\nPixel 6\n15\n35\nx86_64\n");
    },
  },
  {
    id: "passed-base-device-props-placeholder",
    expectedError: /passed base device evidence must include non-placeholder manufacturer/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(
        BASE_DEVICE_EVIDENCE_ABSOLUTE.deviceProps,
        wrappedDevicePropsEvidence(["unknown", "Pixel 6", "15", "35", "x86_64"]),
      );
    },
  },
  {
    id: "passed-base-device-props-serial-mismatch",
    expectedError: /passed base device evidence must use the same online adb device serial for device getprop/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(
        BASE_DEVICE_EVIDENCE_ABSOLUTE.deviceProps,
        wrappedDevicePropsEvidence(["Google", "Pixel 6", "15", "35", "x86_64"], "emulator-5580"),
      );
    },
  },
  {
    id: "passed-notes-outside-device-evidence",
    expectedError: /passed evidence must include case-specific notes under native-device-evidence/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId).map((evidencePath) =>
          evidencePath.endsWith(`${result.caseId}-notes.txt`) ? makeTempCaseNotesEvidence(result.caseId) : evidencePath,
        );
      }
    },
  },
  {
    id: "passed-duplicate-case-notes-evidence",
    expectedError: /passed evidence must include exactly one case-specific notes file/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const duplicateNotes = path.join(DEVICE_EVIDENCE_DIR, "duplicate", `${target.caseId}-notes.txt`);
      mkdirSync(path.dirname(duplicateNotes), { recursive: true });
      writeTemporaryDeviceEvidence(
        duplicateNotes,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:30:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: duplicate notes fixture.",
          "Reviewed evidence files:",
          path.relative(process.cwd(), duplicateNotes),
        ].join("\n"),
      );
      target.evidence = [
        ...target.evidence,
        path.relative(process.cwd(), duplicateNotes),
      ];
    },
  },
  {
    id: "passed-notes-missing-tester",
    expectedError: /passed notes must record tester or reviewer identity/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          [
            "Executed at: 2026-07-28T00:30:00Z",
            `Environment: ${PASSED_ENVIRONMENT}`,
            "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
            "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          ].join("\n"),
        ),
        ...makeCompleteCaseSpecificVisualEvidence(target.caseId),
      ];
    },
  },
  {
    id: "passed-notes-missing-iso-time",
    expectedError: /passed notes must include an ISO-like execution timestamp/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          [
            "Tester: negative verifier",
            "Executed at: July 28 2026",
            `Environment: ${PASSED_ENVIRONMENT}`,
            "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
            "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          ].join("\n"),
        ),
        ...makeCompleteCaseSpecificVisualEvidence(target.caseId),
      ];
    },
  },
  {
    id: "passed-notes-missing-package",
    expectedError: /passed notes must include app package com\.anonymous\.bead_count/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          [
            "Tester: negative verifier",
            "Executed at: 2026-07-28T00:30:00Z",
            "Environment: Real Android device model Pixel 6, Android 15 SDK 35, source revision negative-fixture-sha, build debug negative-fixture",
            "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
            "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          ].join("\n"),
        ),
        ...makeCompleteCaseSpecificVisualEvidence(target.caseId),
      ];
    },
  },
  {
    id: "passed-notes-missing-evidence-review",
    expectedError: /passed notes must include exactly one Evidence reviewed summary/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          [
            "Tester: negative verifier",
            "Executed at: 2026-07-28T00:30:00Z",
            `Environment: ${PASSED_ENVIRONMENT}`,
            "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          ].join("\n"),
        ),
        ...makeCompleteCaseSpecificVisualEvidence(target.caseId),
      ];
    },
  },
  {
    id: "passed-notes-thin-evidence-review",
    expectedError: /passed notes Evidence reviewed summary is too thin/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          [
            "Tester: negative verifier",
            "Executed at: 2026-07-28T00:30:00Z",
            `Environment: ${PASSED_ENVIRONMENT}`,
            "Evidence reviewed: done",
            "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          ].join("\n"),
          true,
          true,
          caseSpecificEvidence,
        ),
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-notes-missing-reviewed-evidence-files",
    expectedError: /passed notes must include Reviewed evidence files list/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          [
            "Tester: negative verifier",
            "Executed at: 2026-07-28T00:30:00Z",
            `Environment: ${PASSED_ENVIRONMENT}`,
            "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
            "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          ].join("\n"),
          true,
          false,
        ),
        ...makeCompleteCaseSpecificVisualEvidence(target.caseId),
      ];
    },
  },
  {
    id: "passed-notes-duplicate-reviewed-evidence-files-section",
    expectedError: /passed notes must include exactly one Reviewed evidence files section/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      const notesEvidence = makeCaseNotesEvidence(
        target.caseId,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:30:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
          "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          "Reviewed evidence files:",
          ...BASE_DEVICE_EVIDENCE,
          ...cleanPassedEvidence,
          `docs/test-cases/native-device-evidence/${target.caseId}-notes.txt`,
          ...caseSpecificEvidence,
          "Reviewed evidence files:",
          "docs/test-cases/visual-review-report.json",
        ].join("\n"),
        true,
        false,
      );
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        notesEvidence,
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-only-notes-case-specific-evidence",
    expectedError: /passed evidence must include busy screenshot from capture command/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        if (result.caseId === "human-visual-review") {
          result.evidence = makeCleanPassedEvidenceFor(result.caseId);
        } else {
          ensureTemporaryBaseDeviceEvidence();
          result.evidence = [...BASE_DEVICE_EVIDENCE, ...cleanPassedEvidence, makeCaseNotesEvidence(result.caseId)];
        }
      }
    },
  },
  {
    id: "passed-text-only-case-specific-evidence",
    expectedError: /passed evidence must include busy screenshot from capture command/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        if (result.caseId === "human-visual-review") {
          result.evidence = makeCleanPassedEvidenceFor(result.caseId);
        } else {
          ensureTemporaryBaseDeviceEvidence();
          result.evidence = [
            ...BASE_DEVICE_EVIDENCE,
            ...cleanPassedEvidence,
            makeCaseNotesEvidence(result.caseId),
            makeCaseSpecificTextEvidence(result.caseId),
          ];
        }
      }
    },
  },
  {
    id: "passed-case-screenshot-status-missing",
    expectedError: /references missing evidence: docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy-screenshot-status\.txt/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const mediaPath = target.evidence.find((evidencePath) => evidencePath.endsWith(`${target.caseId}-busy.png`));
      assert(mediaPath, "case-specific PNG evidence must exist in fixture");
      removeTemporaryDeviceEvidence(screenshotStatusPathFor(mediaPath));
    },
  },
  {
    id: "passed-case-screenshot-status-wrong-output",
    expectedError: /passed native screenshot evidence must write adb screencap to docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy\.png/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const mediaPath = target.evidence.find((evidencePath) => evidencePath.endsWith(`${target.caseId}-busy.png`));
      assert(mediaPath, "case-specific PNG evidence must exist in fixture");
      writeTemporaryDeviceEvidence(
        screenshotStatusPathFor(mediaPath),
        wrappedScreenshotStatusEvidence("emulator-5554", `${DEVICE_EVIDENCE_DIR}/wrong-case-screen.png`),
      );
    },
  },
  {
    id: "passed-case-screenshot-status-serial-mismatch",
    expectedError: /passed capture provenance must record Selected adb serial: emulator-5580/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const mediaPath = target.evidence.find((evidencePath) => evidencePath.endsWith(`${target.caseId}-busy.png`));
      assert(mediaPath, "case-specific PNG evidence must exist in fixture");
      writeTemporaryDeviceEvidence(screenshotStatusPathFor(mediaPath), wrappedScreenshotStatusEvidence("emulator-5580", mediaPath));
    },
  },
  {
    id: "passed-case-screenshot-status-stale-sha",
    expectedError: /passed native screenshot evidence must record outputSha256 for docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy\.png/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const mediaPath = target.evidence.find((evidencePath) => evidencePath.endsWith(`${target.caseId}-busy.png`));
      assert(mediaPath, "case-specific PNG evidence must exist in fixture");
      writeTemporaryDeviceEvidence(
        screenshotStatusPathFor(mediaPath),
        wrappedScreenshotStatusEvidence("emulator-5554", mediaPath).replace(
          /^outputSha256=[a-f0-9]+$/m,
          "outputSha256=0000000000000000000000000000000000000000000000000000000000000000",
        ),
      );
    },
  },
  {
    id: "passed-case-capture-provenance-missing",
    expectedError: /passed evidence must include busy capture provenance from capture command/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      target.evidence = target.evidence.filter(
        (evidencePath) =>
          evidencePath !== "docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-capture-provenance.txt",
      );
    },
  },
  {
    id: "passed-case-capture-provenance-label-mismatch",
    expectedError: /passed capture provenance must record Capture label: busy/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const provenancePath = path.join(DEVICE_EVIDENCE_DIR, "native-pattern-generated-grid-busy-capture-provenance.txt");
      writeFileSync(
        provenancePath,
        wrappedCaptureProvenanceEvidence(
          "native-pattern-generated-grid",
          "wrong-busy",
          "docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy.png",
        ),
      );
    },
  },
  {
    id: "passed-case-capture-provenance-serial-mismatch",
    expectedError: /passed capture provenance must record Selected adb serial: emulator-5554/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const provenancePath = path.join(DEVICE_EVIDENCE_DIR, "native-pattern-generated-grid-busy-capture-provenance.txt");
      writeFileSync(
        provenancePath,
        wrappedCaptureProvenanceEvidence(
          "native-pattern-generated-grid",
          "busy",
          "docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy.png",
          "emulator-5580",
        ),
      );
    },
  },
  {
    id: "passed-case-capture-provenance-package-missing",
    expectedError: /passed capture provenance must record package com\.anonymous\.bead_count/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const provenancePath = path.join(DEVICE_EVIDENCE_DIR, "native-pattern-generated-grid-busy-capture-provenance.txt");
      writeFileSync(
        provenancePath,
        wrappedCaptureProvenanceEvidence(
          "native-pattern-generated-grid",
          "busy",
          "docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy.png",
        ).replace("Package: com.anonymous.bead_count", "Package: com.example.other"),
      );
    },
  },
  {
    id: "passed-case-capture-provenance-stale-fingerprint",
    expectedError: /passed capture provenance must include current app source fingerprint/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const provenancePath = path.join(DEVICE_EVIDENCE_DIR, "native-pattern-generated-grid-busy-capture-provenance.txt");
      writeFileSync(
        provenancePath,
        wrappedCaptureProvenanceEvidence(
          "native-pattern-generated-grid",
          "busy",
          "docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy.png",
          "emulator-5554",
          STALE_APP_SOURCE_FINGERPRINT,
        ),
      );
    },
  },
  {
    id: "passed-case-capture-provenance-boundary-missing",
    expectedError: /passed capture provenance must keep the non-completion boundary text/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const provenancePath = path.join(DEVICE_EVIDENCE_DIR, "native-pattern-generated-grid-busy-capture-provenance.txt");
      writeFileSync(
        provenancePath,
        wrappedCaptureProvenanceEvidence(
          "native-pattern-generated-grid",
          "busy",
          "docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy.png",
        ).replace(
          "Boundary: this provenance file records capture context only. It is not manual/native completion evidence by itself.",
          "Boundary: missing.",
        ),
      );
    },
  },
  {
    id: "passed-case-foreground-focus-missing",
    expectedError: /passed evidence must include busy foreground focus from capture command/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      target.evidence = target.evidence.filter(
        (evidencePath) => evidencePath !== "docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-focus.txt",
      );
    },
  },
  {
    id: "passed-case-foreground-wrong-app",
    expectedError: /foreground evidence must show com\.anonymous\.bead_count/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const focusPath = path.join(DEVICE_EVIDENCE_DIR, "native-pattern-generated-grid-busy-focus.txt");
      const activityPath = path.join(DEVICE_EVIDENCE_DIR, "native-pattern-generated-grid-busy-activity-top.txt");
      writeTemporaryDeviceEvidence(focusPath, wrappedForegroundFocusEvidence("emulator-5554", "com.android.launcher"));
      writeTemporaryDeviceEvidence(activityPath, wrappedForegroundActivityEvidence("emulator-5554", "com.android.launcher"));
    },
  },
  {
    id: "passed-case-foreground-serial-mismatch",
    expectedError: /passed capture evidence must use the same adb serial for media and foreground/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      writeFileSync(
        BASE_DEVICE_EVIDENCE_ABSOLUTE.adbDevices,
        [
          "$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb devices -l",
          "exitCode=0",
          "signal=null",
          "",
          "stdout:",
          "List of devices attached",
          "emulator-5554          device product:sdk_gphone64_x86_64 model:Pixel_6 device:emu64x transport_id:1",
          "emulator-5580          device product:sdk_gphone64_x86_64 model:Pixel_7 device:emu64x transport_id:2",
          "",
          "stderr:",
          "",
        ].join("\n"),
      );
      const focusPath = path.join(DEVICE_EVIDENCE_DIR, "native-pattern-generated-grid-busy-focus.txt");
      const activityPath = path.join(DEVICE_EVIDENCE_DIR, "native-pattern-generated-grid-busy-activity-top.txt");
      writeTemporaryDeviceEvidence(focusPath, wrappedForegroundFocusEvidence("emulator-5580"));
      writeTemporaryDeviceEvidence(activityPath, wrappedForegroundActivityEvidence("emulator-5580"));
    },
  },
  {
    id: "passed-fake-mp4-evidence",
    expectedError: /MP4 evidence has invalid first box size|MP4 evidence is missing ftyp signature/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        if (result.caseId === "human-visual-review") {
          result.evidence = makeCleanPassedEvidenceFor(result.caseId);
        } else {
          ensureTemporaryBaseDeviceEvidence();
          result.evidence = [
            ...BASE_DEVICE_EVIDENCE,
            ...cleanPassedEvidence,
            makeCaseNotesEvidence(result.caseId),
            makeFakeCaseSpecificMp4Evidence(result.caseId),
          ];
        }
      }
    },
  },
  {
    id: "passed-mp4-status-missing",
    expectedError: /references missing evidence: docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export-screenrecord-status\.txt/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-runtime-responsiveness");
      assert(target, "native-runtime-responsiveness result must exist");
      const videoPath = target.evidence.find((evidencePath) => evidencePath.endsWith("native-runtime-responsiveness-backup-export.mp4"));
      assert(videoPath, "backup-export video evidence must exist in fixture");
      removeTemporaryDeviceEvidence(screenrecordStatusPathFor(videoPath));
    },
  },
  {
    id: "passed-mp4-status-wrong-output",
    expectedError: /passed native video evidence must pull screenrecord to docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export\.mp4/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-runtime-responsiveness");
      assert(target, "native-runtime-responsiveness result must exist");
      const videoPath = target.evidence.find((evidencePath) => evidencePath.endsWith("native-runtime-responsiveness-backup-export.mp4"));
      assert(videoPath, "backup-export video evidence must exist in fixture");
      writeTemporaryDeviceEvidence(
        screenrecordStatusPathFor(videoPath),
        wrappedScreenrecordStatusEvidence("emulator-5554", `${DEVICE_EVIDENCE_DIR}/wrong-video.mp4`),
      );
    },
  },
  {
    id: "passed-mp4-status-serial-mismatch",
    expectedError: /passed capture provenance must record Selected adb serial: emulator-5580/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-runtime-responsiveness");
      assert(target, "native-runtime-responsiveness result must exist");
      const videoPath = target.evidence.find((evidencePath) => evidencePath.endsWith("native-runtime-responsiveness-backup-export.mp4"));
      assert(videoPath, "backup-export video evidence must exist in fixture");
      writeTemporaryDeviceEvidence(screenrecordStatusPathFor(videoPath), wrappedScreenrecordStatusEvidence("emulator-5580", videoPath));
    },
  },
  {
    id: "passed-mp4-status-pull-serial-mismatch",
    expectedError: /passed native video evidence must use the same adb serial for screenrecord and pull docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export\.mp4/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-runtime-responsiveness");
      assert(target, "native-runtime-responsiveness result must exist");
      const videoPath = target.evidence.find((evidencePath) => evidencePath.endsWith("native-runtime-responsiveness-backup-export.mp4"));
      assert(videoPath, "backup-export video evidence must exist in fixture");
      writeFileSync(
        screenrecordStatusPathFor(videoPath),
        wrappedScreenrecordStatusEvidence("emulator-5554", videoPath).replace(
          /\$ \/data00\/home\/liucaiyu\/Android\/Sdk\/platform-tools\/adb -s emulator-5554 pull/,
          "$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s emulator-5580 pull",
        ),
      );
    },
  },
  {
    id: "passed-mp4-status-stale-sha",
    expectedError: /passed native video evidence must record outputSha256 for docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export\.mp4/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-runtime-responsiveness");
      assert(target, "native-runtime-responsiveness result must exist");
      const videoPath = target.evidence.find((evidencePath) => evidencePath.endsWith("native-runtime-responsiveness-backup-export.mp4"));
      assert(videoPath, "backup-export video evidence must exist in fixture");
      writeFileSync(
        screenrecordStatusPathFor(videoPath),
        wrappedScreenrecordStatusEvidence("emulator-5554", videoPath).replace(
          /^outputSha256=[a-f0-9]+$/m,
          "outputSha256=0000000000000000000000000000000000000000000000000000000000000000",
        ),
      );
    },
  },
  {
    id: "passed-human-review-without-native-screen",
    expectedError: /human-visual-review passed evidence must include native-visual-review-inventory screenshot from capture command/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        if (result.caseId === "human-visual-review") {
          result.evidence = [
            ...BASE_DEVICE_EVIDENCE,
            ...cleanPassedEvidence,
            "docs/test-cases/visual-review-report.json",
            "docs/test-cases/web-visual-review-report.json",
            makeCaseNotesEvidence(result.caseId, passedNotesByCase[result.caseId], true, true, [
              "docs/test-cases/visual-review-report.json",
              "docs/test-cases/web-visual-review-report.json",
            ]),
          ];
        } else {
          result.evidence = makeCleanPassedEvidenceFor(result.caseId);
        }
      }
    },
  },
  {
    id: "passed-human-review-with-unrelated-native-screen",
    expectedError: /human-visual-review passed evidence must include native-visual-review-inventory screenshot from capture command/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        if (result.caseId === "human-visual-review") {
          result.evidence = [
            ...BASE_DEVICE_EVIDENCE,
            ...cleanPassedEvidence,
            "docs/test-cases/visual-review-report.json",
            "docs/test-cases/web-visual-review-report.json",
            makeCaseNotesEvidence(result.caseId, passedNotesByCase[result.caseId], true, true, [
              "docs/test-cases/visual-review-report.json",
              "docs/test-cases/web-visual-review-report.json",
            ]),
            makeNativeDeviceImageEvidence("native-zoom-gesture"),
          ];
        } else {
          result.evidence = makeCleanPassedEvidenceFor(result.caseId);
        }
      }
    },
  },
  {
    id: "passed-human-review-missing-reviewed-web-report",
    expectedError: /human-visual-review passed notes Reviewed evidence files must list docs\/test-cases\/web-visual-review-report\.json/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "human-visual-review");
      assert(target, "human-visual-review result must exist");
      const visualReviewScreenEvidence = makeVisualReviewScreenEvidence();
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        "docs/test-cases/visual-review-report.json",
        "docs/test-cases/web-visual-review-report.json",
        makeCaseNotesEvidence(target.caseId, passedNotesByCase[target.caseId], true, true, [
          "docs/test-cases/visual-review-report.json",
          ...visualReviewScreenEvidence,
        ]),
        ...visualReviewScreenEvidence,
      ];
    },
  },
  {
    id: "passed-human-review-screenshot-status-missing",
    expectedError: /human-visual-review passed evidence must include native-visual-review-inventory media status from capture command/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "human-visual-review");
      assert(target, "human-visual-review result must exist");
      const mediaPath = target.evidence.find((evidencePath) => evidencePath.endsWith("native-visual-review-inventory.png"));
      assert(mediaPath, "visual-review PNG evidence must exist in fixture");
      const statusPath = path.relative(process.cwd(), screenshotStatusPathFor(mediaPath));
      target.evidence = target.evidence.filter((evidencePath) => evidencePath !== statusPath);
      removeTemporaryDeviceEvidence(screenshotStatusPathFor(mediaPath));
    },
  },
  {
    id: "passed-human-review-screenshot-status-wrong-output",
    expectedError: /human-visual-review passed native screenshot evidence must write adb screencap to docs\/test-cases\/native-device-evidence\/native-visual-review-inventory\.png/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "human-visual-review");
      assert(target, "human-visual-review result must exist");
      const mediaPath = target.evidence.find((evidencePath) => evidencePath.endsWith("native-visual-review-inventory.png"));
      assert(mediaPath, "visual-review PNG evidence must exist in fixture");
      writeTemporaryDeviceEvidence(
        screenshotStatusPathFor(mediaPath),
        wrappedScreenshotStatusEvidence("emulator-5554", `${DEVICE_EVIDENCE_DIR}/wrong-visual-screen.png`),
      );
    },
  },
  {
    id: "passed-human-review-screenshot-status-serial-mismatch",
    expectedError: /human-visual-review passed capture provenance must record Selected adb serial: emulator-5580/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "human-visual-review");
      assert(target, "human-visual-review result must exist");
      const mediaPath = target.evidence.find((evidencePath) => evidencePath.endsWith("native-visual-review-inventory.png"));
      assert(mediaPath, "visual-review PNG evidence must exist in fixture");
      writeTemporaryDeviceEvidence(screenshotStatusPathFor(mediaPath), wrappedScreenshotStatusEvidence("emulator-5580", mediaPath));
    },
  },
  {
    id: "passed-human-review-screenshot-status-stale-sha",
    expectedError: /human-visual-review passed native screenshot evidence must record outputSha256 for docs\/test-cases\/native-device-evidence\/native-visual-review-inventory\.png/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "human-visual-review");
      assert(target, "human-visual-review result must exist");
      const mediaPath = target.evidence.find((evidencePath) => evidencePath.endsWith("native-visual-review-inventory.png"));
      assert(mediaPath, "visual-review PNG evidence must exist in fixture");
      writeFileSync(
        screenshotStatusPathFor(mediaPath),
        wrappedScreenshotStatusEvidence("emulator-5554", mediaPath).replace(
          /^outputSha256=[a-f0-9]+$/m,
          "outputSha256=0000000000000000000000000000000000000000000000000000000000000000",
        ),
      );
    },
  },
  {
    id: "passed-missing-semantic-outcome",
    expectedError: /passed outcome must mention F2=40 count/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      const notesEvidence = makeCaseNotesEvidence(
        target.caseId,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:30:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
          "grid-color-count recognition completed on native, but this intentionally weak note omits the required F2 per-color count assertion while mentioning B2=30 and C5=15.",
        ].join("\n"),
        true,
        true,
        caseSpecificEvidence,
      );
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        notesEvidence,
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-missing-required-evidence-checklist-item",
    expectedError: /passed observations or notes must explicitly answer required evidence item E1:/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(target.caseId, passedNotesByCase[target.caseId], false, true, caseSpecificEvidence),
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-missing-required-step-checklist-item",
    expectedError: /passed observations or notes must explicitly answer planned step S1:/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          passedNotesByCase[target.caseId],
          true,
          true,
          caseSpecificEvidence,
          { steps: false },
        ),
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-missing-expected-result-checklist-item",
    expectedError: /passed observations or notes must explicitly answer expected result R1:/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          passedNotesByCase[target.caseId],
          true,
          true,
          caseSpecificEvidence,
          { expectedResults: false },
        ),
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-missing-required-outcome-note-item",
    expectedError: /passed observations or notes must explicitly answer required outcome note Q1:/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          passedNotesByCase[target.caseId],
          true,
          true,
          caseSpecificEvidence,
          { outcomeNotes: false },
        ),
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-missing-excel-import-outcome",
    expectedError: /native-excel-import passed outcome must mention main Excel deltas/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-excel-import");
      assert(target, "native-excel-import result must exist");
      const caseSpecificEvidence = makeExcelImportEvidence(target.caseId);
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          [
            "Tester: negative verifier",
            "Executed at: 2026-07-28T00:31:30Z",
            `Environment: ${PASSED_ENVIRONMENT}`,
            "Evidence reviewed: base adb/device screenshots plus case-specific native Excel import evidence.",
            "Target inventory before Excel import was recorded. The main Excel import showed a completion notice and processed three bead colors.",
            "The missing-amount workbook ignored missing, zero, and fractional rows and applied only the valid B2 +6 row. The empty Excel import showed a failure notice and inventory stayed unchanged.",
            "DocumentPicker behavior, busy labels, and responsiveness were observed during Excel imports with no silent hang.",
          ].join("\n"),
          true,
          true,
          caseSpecificEvidence,
        ),
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-missing-backup-missing-image-outcome",
    expectedError: /native-backup-import passed outcome must mention missing pattern image warning/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-backup-import");
      assert(target, "native-backup-import result must exist");
      const caseSpecificEvidence = target.evidence.filter(
        (evidencePath) => evidencePath.startsWith("docs/test-cases/native-device-evidence/") && evidencePath.includes(target.caseId),
      );
      makeCaseNotesEvidence(
        target.caseId,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:32:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: base adb/device screenshots plus case-specific before/after backup import evidence.",
          "Backup import complete with a completion notice. Inventory and pattern data merged into the target account, and account isolation was confirmed because other accounts remained isolated.",
          "The dirty backup sanitization filtered fractional, negative, unknown, invalid, and empty rows, while the valid dirty backup pattern 脏备份图纸 remained available.",
          "The invalid non-ZIP backup showed the unreadable failure notice and left inventory, patterns, and active account unchanged.",
          "The corrupt-manifest backup showed the manifest parse failure notice and left inventory, patterns, and active account unchanged.",
          "The missing-manifest backup showed the missing bead-count-backup.json failure notice and left inventory, patterns, and active account unchanged.",
          "The incompatible-version backup showed the incompatible format failure notice and left inventory, patterns, and active account unchanged.",
          "The incomplete backup showed a failure notice and the inventory, patterns, and active account stayed unchanged.",
        ].join("\n"),
        true,
        true,
        caseSpecificEvidence,
      );
    },
  },
  {
    id: "passed-missing-backup-dirty-sanitization-outcome",
    expectedError: /native-backup-import passed outcome must mention dirty backup inventory sanitization/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-backup-import");
      assert(target, "native-backup-import result must exist");
      const caseSpecificEvidence = target.evidence.filter(
        (evidencePath) => evidencePath.startsWith("docs/test-cases/native-device-evidence/") && evidencePath.includes(target.caseId),
      );
      makeCaseNotesEvidence(
        target.caseId,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:32:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: base adb/device screenshots plus case-specific before/after backup import evidence.",
          "Backup import complete with a completion notice. Inventory and pattern data merged into the target account, and account isolation was confirmed because other accounts remained isolated.",
          "The missing pattern image backup showed a visible image was not restored warning, the retained pattern detail remained available, and the missing image zoom entry was disabled.",
          "The invalid non-ZIP backup showed the unreadable failure notice and left inventory, patterns, and active account unchanged.",
          "The corrupt-manifest backup showed the manifest parse failure notice and left inventory, patterns, and active account unchanged.",
          "The missing-manifest backup showed the missing bead-count-backup.json failure notice and left inventory, patterns, and active account unchanged.",
          "The incompatible-version backup showed the incompatible format failure notice and left inventory, patterns, and active account unchanged.",
          "The incomplete backup showed a failure notice and the inventory, patterns, and active account stayed unchanged.",
        ].join("\n"),
        true,
        true,
        caseSpecificEvidence,
      );
    },
  },
  {
    id: "passed-missing-backup-invalid-fixtures-outcome",
    expectedError: /native-backup-import passed outcome must mention invalid non-ZIP backup failure/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-backup-import");
      assert(target, "native-backup-import result must exist");
      const caseSpecificEvidence = target.evidence.filter(
        (evidencePath) => evidencePath.startsWith("docs/test-cases/native-device-evidence/") && evidencePath.includes(target.caseId),
      );
      makeCaseNotesEvidence(
        target.caseId,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:32:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: base adb/device screenshots plus case-specific before/after backup import evidence.",
          "Backup import complete with a completion notice. Inventory and pattern data merged into the target account, and account isolation was confirmed because other accounts remained isolated.",
          "The missing pattern image backup showed a visible image was not restored warning, the retained pattern detail remained available, and the missing image zoom entry was disabled.",
          "The dirty backup sanitization filtered fractional, negative, unknown, invalid, and empty rows, while the valid dirty backup pattern 脏备份图纸 remained available.",
          "The incomplete backup showed a failure notice and the inventory, patterns, and active account stayed unchanged.",
        ].join("\n"),
        true,
        true,
        caseSpecificEvidence,
      );
    },
  },
  {
    id: "passed-template-evidence",
    expectedError: /must not list template files as execution evidence/,
    mutate: (results) => {
      ensureTemplateEvidence();
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      target.evidence = [TEMPLATE_EVIDENCE, ...target.evidence];
    },
  },
  {
    id: "passed-capture-template-as-notes",
    expectedError: /must not list template files as execution evidence/,
    mutate: (results) => {
      ensureTemplateEvidence();
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        TEMPLATE_EVIDENCE,
        ...makeCompleteCaseSpecificVisualEvidence(target.caseId),
      ];
    },
  },
  {
    id: "passed-notes-template-warning",
    expectedError: /notes-template placeholder/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        makeCaseNotesEvidence(
          target.caseId,
          [
            "This is a template for real-device execution notes. Do not list this template as passed evidence.",
            "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15.",
          ].join("\n"),
        ),
        ...makeCompleteCaseSpecificVisualEvidence(target.caseId),
      ];
    },
  },
  {
    id: "passed-notes-missing-reviewed-evidence-path",
    expectedError: /passed notes Reviewed evidence files must list docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy\.png/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const notesEvidence = makeCaseNotesEvidence(
        target.caseId,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:30:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
          "The narrative mentions docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy.png but does not list it in the reviewed-files section.",
          "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          "Reviewed evidence files:",
          ...BASE_DEVICE_EVIDENCE,
          ...cleanPassedEvidence,
          `docs/test-cases/native-device-evidence/${target.caseId}-notes.txt`,
        ].join("\n"),
        true,
        false,
      );
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        notesEvidence,
        ...makeCompleteCaseSpecificVisualEvidence(target.caseId),
      ];
    },
  },
  {
    id: "passed-notes-missing-reviewed-base-device-evidence-path",
    expectedError: /passed notes Reviewed evidence files must list docs\/test-cases\/native-device-evidence\/adb-devices\.txt/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      const notesEvidence = makeCaseNotesEvidence(
        target.caseId,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:30:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
          "The narrative mentions docs/test-cases/native-device-evidence/adb-devices.txt but does not list it in the reviewed-files section.",
          "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          "Reviewed evidence files:",
          ...BASE_DEVICE_EVIDENCE.filter((evidencePath) => evidencePath !== "docs/test-cases/native-device-evidence/adb-devices.txt"),
          ...cleanPassedEvidence,
          `docs/test-cases/native-device-evidence/${target.caseId}-notes.txt`,
          ...caseSpecificEvidence,
        ].join("\n"),
        true,
        false,
      );
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        notesEvidence,
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-notes-reviewed-evidence-narrative-only",
    expectedError: /passed notes Reviewed evidence files must list docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-detail\.png/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      const missingListEntry = "docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail.png";
      const notesEvidence = makeCaseNotesEvidence(
        target.caseId,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:30:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
          "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          "Reviewed evidence files:",
          ...BASE_DEVICE_EVIDENCE,
          ...cleanPassedEvidence,
          `docs/test-cases/native-device-evidence/${target.caseId}-notes.txt`,
          ...caseSpecificEvidence.filter((evidencePath) => evidencePath !== missingListEntry),
          `Reviewed but not as a list item: ${missingListEntry}`,
        ].join("\n"),
        true,
        false,
      );
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        notesEvidence,
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-notes-missing-reviewed-notes-evidence-path",
    expectedError: /passed notes Reviewed evidence files must list notes evidence docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-notes\.txt/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      const notesEvidence = makeCaseNotesEvidence(
        target.caseId,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:30:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence and case notes.",
          "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          "Reviewed evidence files:",
          ...BASE_DEVICE_EVIDENCE,
          ...cleanPassedEvidence,
          ...caseSpecificEvidence,
        ].join("\n"),
        true,
        false,
      );
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        notesEvidence,
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-notes-reviewed-undeclared-evidence",
    expectedError: /passed notes Reviewed evidence files must not list undeclared evidence docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-unlisted\.png/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      const undeclaredEvidence = "docs/test-cases/native-device-evidence/native-pattern-generated-grid-unlisted.png";
      writeTemporaryDevicePng(path.join(process.cwd(), undeclaredEvidence), false);
      const notesEvidence = makeCaseNotesEvidence(
        target.caseId,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:30:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
          "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          "Reviewed evidence files:",
          ...BASE_DEVICE_EVIDENCE,
          ...cleanPassedEvidence,
          `docs/test-cases/native-device-evidence/${target.caseId}-notes.txt`,
          ...caseSpecificEvidence,
          undeclaredEvidence,
        ].join("\n"),
        true,
        false,
      );
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        notesEvidence,
        ...caseSpecificEvidence,
      ];
    },
  },
  {
    id: "passed-notes-reviewed-undeclared-report-evidence",
    expectedError: /passed notes Reviewed evidence files must not list undeclared evidence docs\/test-cases\/visual-review-report\.json/,
    mutate: (results) => {
      markSummaryPassed(results);
      for (const result of results.results) {
        result.status = "passed";
        result.environment = PASSED_ENVIRONMENT;
        result.observations = "Passed with real-device evidence.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
      }
      const target = results.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      const caseSpecificEvidence = makeCompleteCaseSpecificVisualEvidence(target.caseId);
      const notesEvidence = makeCaseNotesEvidence(
        target.caseId,
        [
          "Tester: negative verifier",
          "Executed at: 2026-07-28T00:30:00Z",
          `Environment: ${PASSED_ENVIRONMENT}`,
          "Evidence reviewed: base adb/device screenshots, case-specific native screenshot evidence, and an undeclared report file.",
          "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible.",
          "Reviewed evidence files:",
          ...BASE_DEVICE_EVIDENCE,
          ...cleanPassedEvidence,
          `docs/test-cases/native-device-evidence/${target.caseId}-notes.txt`,
          ...caseSpecificEvidence,
          "docs/test-cases/visual-review-report.json",
        ].join("\n"),
        true,
        false,
      );
      target.evidence = [
        ...BASE_DEVICE_EVIDENCE,
        ...cleanPassedEvidence,
        notesEvidence,
        ...caseSpecificEvidence,
      ];
    },
  },
];

mkdirSync(TEMP_DIR, { recursive: true });
let caseResults: Array<{
  id: string;
  fixture: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  expectedError: string;
  matchedError: string;
  stdoutTail: string[];
  stderrTail: string[];
  passed: true;
}> = [];
try {
  caseResults = negativeCases.map((negativeCase) => {
    const mutatedResults = clone(baseResults);
    negativeCase.mutate(mutatedResults);
    fillCompletionBlockerCoverage(mutatedResults);
    fillPassedCaptureCommands(mutatedResults);
    fillPassedOutcomePrompts(mutatedResults);
    const fixturePath = path.join(TEMP_DIR, `${negativeCase.id}.json`);
    writeFileSync(fixturePath, `${JSON.stringify(mutatedResults, null, 2)}\n`);

    const result = spawnSync("npm", ["run", "test:manual-plan"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        ...process.env,
        MANUAL_NATIVE_RESULTS_PATH: fixturePath,
      },
      timeout: 30000,
    });
    const output = `${result.stdout}\n${result.stderr}`;
    const failedAsExpected = result.status !== 0 && negativeCase.expectedError.test(output);
    const matchedError = negativeCase.expectedError.exec(output)?.[0] ?? "";
    assert(
      failedAsExpected,
      `${negativeCase.id} did not fail with expected verifier error. exit=${result.status} stdout=${result.stdout} stderr=${result.stderr}`,
    );

    return {
      id: negativeCase.id,
      fixture: path.relative(process.cwd(), fixturePath),
      exitCode: result.status,
      signal: result.signal,
      expectedError: negativeCase.expectedError.source,
      matchedError,
      stdoutTail: result.stdout.trim().split(/\r?\n/).filter(Boolean).slice(-8),
      stderrTail: result.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-8),
      passed: true,
    };
  });
} finally {
  restoreBaseDeviceEvidence();
  rmSync(TEMP_DIR, { recursive: true, force: true });
  for (const createdPath of createdBaseEvidencePaths) {
    rmSync(createdPath, { force: true });
  }
  restoreTemporaryDeviceEvidence();
  for (const createdPath of createdTemporaryOutsideEvidencePaths) {
    rmSync(createdPath, { force: true });
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  sourceResults: path.relative(process.cwd(), LIVE_RESULTS_PATH),
  caseCount: caseResults.length,
  cases: caseResults.map((caseResult) => ({
    ...caseResult,
    fixture: "removed after verifier rejection",
  })),
  limitation:
    "This negative verifier mutates temporary copies of manual-native-results.json and confirms the manual plan verifier rejects inconsistent, placeholder, or semantically incomplete native/manual results.",
};

writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Manual/native negative verification passed: ${caseResults.length} invalid result shapes rejected.`);
