import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";

type ManualResult = {
  caseId: string;
  status: "pending" | "blocked" | "failed" | "passed";
  tester: string;
  executedAt: string;
  environment: string;
  evidence: string[];
  completionBlockersCoveredWhenPassed?: string[];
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

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const DEVICE_EVIDENCE_DIR = path.join(ARTIFACT_DIR, "native-device-evidence");
const DEVICE_EVIDENCE_REPO_DIR = "docs/test-cases/native-device-evidence";
const DRAFT_RESULTS_PATH = path.join(process.cwd(), nativeManualResultArtifacts.deviceDraft);
const LIVE_RESULTS_PATH = path.join(process.cwd(), nativeManualResultArtifacts.liveResults);
const CASE_ID = "native-pattern-generated-grid";
const RUNTIME_CASE_ID = "native-runtime-responsiveness";
const HUMAN_VISUAL_REVIEW_CASE_ID = "human-visual-review";
const MEDIA_SERIAL = "emulator-5554";
const FOREGROUND_SERIAL = "emulator-5580";
const OFFLINE_STATUS_SERIAL = "emulator-5599";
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
type NegativeFixtureOptions = {
  fingerprint: string;
  foregroundSerial: string;
  completionClaim: string;
  observations: string;
  sourceRevision: string;
  build: string;
  omittedReviewedEvidencePath?: string;
  narrativeOnlyReviewedEvidencePath?: string;
  extraReviewedEvidencePath?: string;
  duplicateReviewedEvidencePath?: string;
  duplicateReviewedEvidenceSection?: boolean;
  omitEvidenceReviewedSummary?: boolean;
  thinEvidenceReviewedSummary?: boolean;
  omitNotesAppSourceFingerprint?: boolean;
  omitCaptureCommands?: boolean;
  duplicateCaptureCommand?: boolean;
  mismatchedCaptureCommand?: boolean;
  passedEnvironmentOverride?: string;
  flatPngEvidencePath?: string;
  omittedResultEvidencePath?: string;
  invalidCaptureProvenanceLabel?: boolean;
  omitNotesAppSourceFingerprintFiles?: boolean;
};
type HumanVisualReviewFixtureOptions = {
  omittedReviewedEvidencePath?: string;
  omittedResultEvidencePath?: string;
  sourceRevision: string;
  build: string;
  completionClaim: string;
  observations: string;
  evidenceReviewSummary: string;
  reviewObservation: string;
};
const BASE_DEVICE_EVIDENCE = [
  `${DEVICE_EVIDENCE_REPO_DIR}/adb-devices.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/device-props.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/screenshot-status.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/current-screen.png`,
  `${DEVICE_EVIDENCE_REPO_DIR}/ui-hierarchy-status.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/current-ui.xml`,
];
const HUMAN_VISUAL_REVIEW_NOTES_EVIDENCE = `${DEVICE_EVIDENCE_REPO_DIR}/${HUMAN_VISUAL_REVIEW_CASE_ID}-notes.txt`;
const VISUAL_REVIEW_REPORT_EVIDENCE = [
  "docs/test-cases/visual-review-report.json",
  "docs/test-cases/web-visual-review-report.json",
] as const;
const CASE_CAPTURE_EVIDENCE = [
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy.png`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy-screenshot-status.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy-capture-provenance.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy-focus.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy-activity-top.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy-ui.xml`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy-ui-hierarchy-status.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-detail.png`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-detail-screenshot-status.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-detail-capture-provenance.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-detail-focus.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-detail-activity-top.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-detail-ui.xml`,
  `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-detail-ui-hierarchy-status.txt`,
];
const HUMAN_VISUAL_REVIEW_SCREEN_EVIDENCE = [
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-inventory.png`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-inventory-screenshot-status.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-inventory-capture-provenance.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-inventory-focus.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-inventory-activity-top.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-inventory-ui.xml`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-inventory-ui-hierarchy-status.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-pattern-detail.png`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-pattern-detail-screenshot-status.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-pattern-detail-capture-provenance.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-pattern-detail-focus.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-pattern-detail-activity-top.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-pattern-detail-ui.xml`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-pattern-detail-ui-hierarchy-status.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-account-export.png`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-account-export-screenshot-status.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-account-export-capture-provenance.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-account-export-focus.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-account-export-activity-top.txt`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-account-export-ui.xml`,
  `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-account-export-ui-hierarchy-status.txt`,
];
const UNDECLARED_REVIEWED_EVIDENCE = `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-unlisted.png`;
const originalEvidence = new Map<string, Buffer | null>();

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
const rememberEvidencePath = (absolutePath: string) => {
  if (!originalEvidence.has(absolutePath)) {
    originalEvidence.set(absolutePath, existsSync(absolutePath) ? readFileSync(absolutePath) : null);
  }
};
const pngChunk = (type: string, data: Buffer) => {
  const typeBuffer = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
};
const writeSubstantivePng = (filePath: string) => {
  rememberEvidencePath(filePath);
  const width = 36;
  const height = 36;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rows = Array.from({ length: height }, (_, y) => {
    const pixels = Buffer.alloc(width * 4);
    for (let x = 0; x < width; x += 1) {
      const offset = x * 4;
      pixels[offset] = (x * 7 + y * 11) % 256;
      pixels[offset + 1] = (x * 13 + 60) % 256;
      pixels[offset + 2] = (y * 17 + 90) % 256;
      pixels[offset + 3] = 255;
    }
    return Buffer.concat([Buffer.from([0]), pixels]);
  });
  writeFileSync(
    filePath,
    Buffer.concat([signature, pngChunk("IHDR", ihdr), pngChunk("IDAT", deflateSync(Buffer.concat(rows))), pngChunk("IEND", Buffer.alloc(0))]),
  );
};
const writeFlatPng = (filePath: string) => {
  rememberEvidencePath(filePath);
  const width = 36;
  const height = 36;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 4, 255)]);
  const rows = Array.from({ length: height }, () => row);
  writeFileSync(
    filePath,
    Buffer.concat([signature, pngChunk("IHDR", ihdr), pngChunk("IDAT", deflateSync(Buffer.concat(rows))), pngChunk("IEND", Buffer.alloc(0))]),
  );
};
const writeInvalidMp4 = (filePath: string) => {
  rememberEvidencePath(filePath);
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, Buffer.concat([Buffer.from("not-real-mp4-evidence\n", "ascii"), Buffer.alloc(2048, 2)]));
};
const writeValidMp4 = (filePath: string) => {
  rememberEvidencePath(filePath);
  mkdirSync(path.dirname(filePath), { recursive: true });
  const ftypBox = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]),
    Buffer.from("ftypisom", "ascii"),
    Buffer.from([0x00, 0x00, 0x02, 0x00]),
    Buffer.from("isomiso2", "ascii"),
  ]);
  writeFileSync(filePath, Buffer.concat([ftypBox, Buffer.alloc(2048, 1)]));
};
const sha256Path = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const fillCompletionBlockerCoverageFromDraft = (results: ManualResults, draftResults: ManualResults) => {
  const completionBlockersByCase = new Map(
    draftResults.results.map((result) => [result.caseId, result.completionBlockersCoveredWhenPassed ?? []]),
  );
  for (const result of results.results) {
    const coverage = completionBlockersByCase.get(result.caseId);
    if (coverage?.length) {
      result.completionBlockersCoveredWhenPassed = [...coverage];
    }
  }
};
const writeManualResultsFixture = (candidatePath: string, results: ManualResults, draftResults: ManualResults) => {
  fillCompletionBlockerCoverageFromDraft(results, draftResults);
  writeFileSync(candidatePath, `${JSON.stringify(results, null, 2)}\n`);
};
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
const outputFingerprintLines = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  return [`outputBytes=${statSync(absolutePath).size}`, `outputSha256=${sha256Path(absolutePath)}`];
};
const devicePropsCommand = (serial: string) =>
  `/data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell 'getprop ro.product.manufacturer; getprop ro.product.model; getprop ro.build.version.release; getprop ro.build.version.sdk; getprop ro.product.cpu.abi'`;
const writeTextEvidence = (relativePath: string, lines: string[]) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  rememberEvidencePath(absolutePath);
  mkdirSync(path.dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, `${lines.join("\n")}\n`);
};
const writeUiHierarchyEvidence = (relativePath: string, label: string) =>
  writeTextEvidence(relativePath, [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>',
    '<hierarchy rotation="0">',
    `  <node index="0" text="${label}" resource-id="com.anonymous.bead_count:id/${label}" content-desc="${label}" />`,
    "</hierarchy>",
  ]);
const writeInvalidUiHierarchyEvidence = (relativePath: string) =>
  writeTextEvidence(relativePath, [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>',
    '<hierarchy rotation="0">',
    "</hierarchy>",
  ]);
const writeScreenshotStatusEvidence = (relativePath: string, serial = MEDIA_SERIAL) =>
  writeTextEvidence(`${relativePath.slice(0, -path.extname(relativePath).length)}-screenshot-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} exec-out screencap -p > ${relativePath}`,
    "exitCode=0",
    "signal=null",
    ...outputFingerprintLines(relativePath),
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
const writeUiHierarchyStatusEvidence = (relativePath: string, serial = MEDIA_SERIAL) => {
  const devicePath = `/sdcard/Download/bead-count-test-fixtures/${path.basename(relativePath)}`;
  writeTextEvidence(`${relativePath.slice(0, -"-ui.xml".length)}-ui-hierarchy-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell uiautomator dump ${devicePath}`,
    "exitCode=0",
    "signal=null",
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} pull ${devicePath} ${relativePath}`,
    "pullExitCode=0",
    "pullSignal=null",
    ...outputFingerprintLines(relativePath),
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
};
const writeScreenrecordStatusEvidence = (relativePath: string, serial = MEDIA_SERIAL) => {
  const devicePath = `/sdcard/Download/bead-count-test-fixtures/${path.basename(relativePath)}`;
  writeTextEvidence(`${relativePath.slice(0, -path.extname(relativePath).length)}-screenrecord-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell screenrecord --time-limit 8 ${devicePath}`,
    "exitCode=0",
    "signal=null",
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} pull ${devicePath} ${relativePath}`,
    "pullExitCode=0",
    "pullSignal=null",
    ...outputFingerprintLines(relativePath),
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
};
const writeCaptureProvenanceEvidence = (relativeMediaPath: string, serial = MEDIA_SERIAL, captureLabel?: string) => {
  const stem = relativeMediaPath.slice(0, -path.extname(relativeMediaPath).length);
  writeTextEvidence(`${stem}-capture-provenance.txt`, [
    `Case: ${relativeMediaPath.includes(RUNTIME_CASE_ID) ? RUNTIME_CASE_ID : relativeMediaPath.includes("native-visual-review-") ? HUMAN_VISUAL_REVIEW_CASE_ID : CASE_ID}`,
    `Capture label: ${captureLabel ?? path.basename(stem)}`,
    "Captured at: 2026-07-30T00:00:00Z",
    `Selected adb serial: ${serial}`,
    "Package: com.anonymous.bead_count",
    "Package installed: yes",
    "Main activity foreground: yes",
    "Capture ready: yes",
    `App source fingerprint: ${buildAppSourceFingerprint()}`,
    `App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`,
    "ADB devices:",
    "- emulator-5554          device product:sdk_gphone64_x86_64 model:Pixel_6 device:emu64x transport_id:1",
    "- emulator-5580          device product:sdk_gphone64_x86_64 model:Pixel_7 device:emu64x transport_id:2",
    "Captured artifact references:",
    `- media: ${relativeMediaPath}`,
    "Boundary: this provenance file records capture context only. It is not manual/native completion evidence by itself.",
  ]);
};
const writeInvalidCaptureProvenanceEvidence = (relativeMediaPath: string) => {
  const stem = relativeMediaPath.slice(0, -path.extname(relativeMediaPath).length);
  writeTextEvidence(`${stem}-capture-provenance.txt`, [
    `Case: ${CASE_ID}`,
    "Capture label: wrong-label",
    "Captured at: 2026-07-30T00:00:00Z",
    `Selected adb serial: ${MEDIA_SERIAL}`,
    "Package: com.anonymous.bead_count",
    "Package installed: yes",
    "Main activity foreground: yes",
    "Capture ready: yes",
    `App source fingerprint: ${buildAppSourceFingerprint()}`,
    `App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`,
    "ADB devices:",
    "- emulator-5554          device product:sdk_gphone64_x86_64 model:Pixel_6 device:emu64x transport_id:1",
    "Captured artifact references:",
    `- media: ${relativeMediaPath}`,
    "Boundary: this provenance file records capture context only. It is not manual/native completion evidence by itself.",
  ]);
};
const writeWrongOutputScreenrecordStatusEvidence = (relativePath: string, serial = MEDIA_SERIAL) => {
  const devicePath = `/sdcard/Download/bead-count-test-fixtures/${path.basename(relativePath)}`;
  const wrongOutputPath = `${DEVICE_EVIDENCE_REPO_DIR}/wrong-video.mp4`;
  writeTextEvidence(`${relativePath.slice(0, -path.extname(relativePath).length)}-screenrecord-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell screenrecord --time-limit 8 ${devicePath}`,
    "exitCode=0",
    "signal=null",
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} pull ${devicePath} ${wrongOutputPath}`,
    "pullExitCode=0",
    "pullSignal=null",
    ...outputFingerprintLines(relativePath),
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
};
const writeSerialMismatchScreenrecordStatusEvidence = (relativePath: string) => {
  const devicePath = `/sdcard/Download/bead-count-test-fixtures/${path.basename(relativePath)}`;
  writeTextEvidence(`${relativePath.slice(0, -path.extname(relativePath).length)}-screenrecord-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${OFFLINE_STATUS_SERIAL} shell screenrecord --time-limit 8 ${devicePath}`,
    "exitCode=0",
    "signal=null",
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${OFFLINE_STATUS_SERIAL} pull ${devicePath} ${relativePath}`,
    "pullExitCode=0",
    "pullSignal=null",
    ...outputFingerprintLines(relativePath),
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
};
const writePullSerialMismatchScreenrecordStatusEvidence = (relativePath: string) => {
  const devicePath = `/sdcard/Download/bead-count-test-fixtures/${path.basename(relativePath)}`;
  writeTextEvidence(`${relativePath.slice(0, -path.extname(relativePath).length)}-screenrecord-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${MEDIA_SERIAL} shell screenrecord --time-limit 8 ${devicePath}`,
    "exitCode=0",
    "signal=null",
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${FOREGROUND_SERIAL} pull ${devicePath} ${relativePath}`,
    "pullExitCode=0",
    "pullSignal=null",
    ...outputFingerprintLines(relativePath),
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
};
const writeStaleScreenrecordStatusEvidence = (relativePath: string) => {
  const devicePath = `/sdcard/Download/bead-count-test-fixtures/${path.basename(relativePath)}`;
  writeTextEvidence(`${relativePath.slice(0, -path.extname(relativePath).length)}-screenrecord-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${MEDIA_SERIAL} shell screenrecord --time-limit 8 ${devicePath}`,
    "exitCode=0",
    "signal=null",
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${MEDIA_SERIAL} pull ${devicePath} ${relativePath}`,
    "pullExitCode=0",
    "pullSignal=null",
    `outputBytes=${statSync(path.join(process.cwd(), relativePath)).size}`,
    "outputSha256=0000000000000000000000000000000000000000000000000000000000000000",
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
};
const writeGfxinfoEvidence = (relativePath: string, serial = MEDIA_SERIAL) =>
  writeTextEvidence(relativePath, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell dumpsys gfxinfo com.anonymous.bead_count`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    "Profile data in ms:",
    "Stats since: 123456789ns",
    "Total frames rendered: 120",
    "Janky frames: 0 (0.00%)",
    "Draw Prepare Process Execute",
    "",
    "stderr:",
  ]);
const writeInvalidGfxinfoEvidence = (relativePath: string, serial = MEDIA_SERIAL) =>
  writeTextEvidence(relativePath, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell dumpsys gfxinfo com.anonymous.bead_count`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    "No frame timing output captured for this invalid negative fixture.",
    "",
    "stderr:",
  ]);
const writeBaseScreenshotStatusEvidence = () =>
  writeTextEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/screenshot-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${MEDIA_SERIAL} exec-out screencap -p > ${DEVICE_EVIDENCE_REPO_DIR}/current-screen.png`,
    "exitCode=0",
    "signal=null",
    ...outputFingerprintLines(`${DEVICE_EVIDENCE_REPO_DIR}/current-screen.png`),
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
const writeBaseUiHierarchyStatusEvidence = () => {
  const relativePath = `${DEVICE_EVIDENCE_REPO_DIR}/current-ui.xml`;
  const devicePath = "/sdcard/Download/bead-count-test-fixtures/current-ui.xml";
  writeTextEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/ui-hierarchy-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${MEDIA_SERIAL} shell uiautomator dump ${devicePath}`,
    "exitCode=0",
    "signal=null",
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${MEDIA_SERIAL} pull ${devicePath} ${relativePath}`,
    "pullExitCode=0",
    "pullSignal=null",
    ...outputFingerprintLines(relativePath),
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
};
const writeForegroundEvidence = (relativeMediaPath: string, serial = FOREGROUND_SERIAL) => {
  const stem = relativeMediaPath.slice(0, -path.extname(relativeMediaPath).length);
  writeTextEvidence(`${stem}-focus.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' || true`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    "mCurrentFocus=Window{123 u0 com.anonymous.bead_count/com.anonymous.bead_count.MainActivity}",
    "mFocusedApp=ActivityRecord{456 u0 com.anonymous.bead_count/.MainActivity t1}",
    "",
    "stderr:",
  ]);
  writeTextEvidence(`${stem}-activity-top.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell dumpsys activity top | head -120`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    "ACTIVITY com.anonymous.bead_count/.MainActivity 123 pid=456",
    "mResumedActivity: ActivityRecord{456 u0 com.anonymous.bead_count/.MainActivity t1}",
    "",
    "stderr:",
  ]);
};
const writeWrongAppForegroundEvidence = (relativeMediaPath: string, serial = MEDIA_SERIAL) => {
  const stem = relativeMediaPath.slice(0, -path.extname(relativeMediaPath).length);
  writeTextEvidence(`${stem}-focus.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' || true`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    "mCurrentFocus=Window{123 u0 com.android.launcher/com.android.launcher.Launcher}",
    "mFocusedApp=ActivityRecord{456 u0 com.android.launcher/.Launcher t1}",
    "",
    "stderr:",
  ]);
  writeTextEvidence(`${stem}-activity-top.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${serial} shell dumpsys activity top | head -120`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    "ACTIVITY com.android.launcher/.Launcher 123 pid=456",
    "mResumedActivity: ActivityRecord{456 u0 com.android.launcher/.Launcher t1}",
    "",
    "stderr:",
  ]);
};
const writeCaseCaptureEvidence = (label: string, foregroundSerial = FOREGROUND_SERIAL) => {
  const mediaPath = `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-${label}.png`;
  const uiPath = `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-${label}-ui.xml`;
  writeSubstantivePng(path.join(process.cwd(), mediaPath));
  writeScreenshotStatusEvidence(mediaPath);
  writeCaptureProvenanceEvidence(mediaPath, MEDIA_SERIAL, label);
  writeForegroundEvidence(mediaPath, foregroundSerial);
  writeUiHierarchyEvidence(uiPath, `${CASE_ID}-${label}`);
  writeUiHierarchyStatusEvidence(uiPath);
};
const writeRuntimeScreenshotEvidence = (label: string, serial = MEDIA_SERIAL) => {
  const mediaPath = `${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-${label}.png`;
  const uiPath = `${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-${label}-ui.xml`;
  writeSubstantivePng(path.join(process.cwd(), mediaPath));
  writeScreenshotStatusEvidence(mediaPath, serial);
  writeCaptureProvenanceEvidence(mediaPath, serial, label);
  writeForegroundEvidence(mediaPath, serial);
  writeUiHierarchyEvidence(uiPath, `${RUNTIME_CASE_ID}-${label}`);
  writeUiHierarchyStatusEvidence(uiPath, serial);
  writeGfxinfoEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-${label}-gfxinfo.txt`, serial);
};
const writeRuntimeInvalidVideoEvidence = (label: string, serial = MEDIA_SERIAL) => {
  const mediaPath = `${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-${label}.mp4`;
  const uiPath = `${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-${label}-ui.xml`;
  writeInvalidMp4(path.join(process.cwd(), mediaPath));
  writeScreenrecordStatusEvidence(mediaPath, serial);
  writeCaptureProvenanceEvidence(mediaPath, serial, label);
  writeForegroundEvidence(mediaPath, serial);
  writeUiHierarchyEvidence(uiPath, `${RUNTIME_CASE_ID}-${label}`);
  writeUiHierarchyStatusEvidence(uiPath, serial);
  writeGfxinfoEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-${label}-gfxinfo.txt`, serial);
};
const writeRuntimeVideoEvidence = (label: string, serial = MEDIA_SERIAL) => {
  const mediaPath = `${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-${label}.mp4`;
  const uiPath = `${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-${label}-ui.xml`;
  writeValidMp4(path.join(process.cwd(), mediaPath));
  writeScreenrecordStatusEvidence(mediaPath, serial);
  writeCaptureProvenanceEvidence(mediaPath, serial, label);
  writeForegroundEvidence(mediaPath, serial);
  writeUiHierarchyEvidence(uiPath, `${RUNTIME_CASE_ID}-${label}`);
  writeUiHierarchyStatusEvidence(uiPath, serial);
  writeGfxinfoEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-${label}-gfxinfo.txt`, serial);
};
const writeHumanVisualReviewScreenEvidence = () => {
  for (const label of ["inventory", "pattern-detail"] as const) {
    const mediaPath = `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-${label}.png`;
    const uiPath = `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-${label}-ui.xml`;
    writeSubstantivePng(path.join(process.cwd(), mediaPath));
    writeScreenshotStatusEvidence(mediaPath);
    writeCaptureProvenanceEvidence(mediaPath, MEDIA_SERIAL, `native-visual-review-${label}`);
    writeForegroundEvidence(mediaPath, MEDIA_SERIAL);
    writeUiHierarchyEvidence(uiPath, `native-visual-review-${label}`);
    writeUiHierarchyStatusEvidence(uiPath);
  }
  const screenshotPath = `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-account-export.png`;
  const uiPath = `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-account-export-ui.xml`;
  writeSubstantivePng(path.join(process.cwd(), screenshotPath));
  writeScreenshotStatusEvidence(screenshotPath);
  writeCaptureProvenanceEvidence(screenshotPath, MEDIA_SERIAL, "native-visual-review-account-export");
  writeForegroundEvidence(screenshotPath, MEDIA_SERIAL);
  writeUiHierarchyEvidence(uiPath, "native-visual-review-account-export");
  writeUiHierarchyStatusEvidence(uiPath);
};
const writeBaseEvidence = () => {
  writeTextEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/adb-devices.txt`, [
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
  ]);
  writeTextEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/device-props.txt`, [
    `$ ${devicePropsCommand(MEDIA_SERIAL)}`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    "Google",
    "Pixel 6",
    "15",
    "35",
    "x86_64",
    "",
    "stderr:",
  ]);
  writeSubstantivePng(path.join(process.cwd(), `${DEVICE_EVIDENCE_REPO_DIR}/current-screen.png`));
  writeBaseScreenshotStatusEvidence();
  writeUiHierarchyEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/current-ui.xml`, "current-ui");
  writeBaseUiHierarchyStatusEvidence();
};
const writeInvalidDevicePropsEvidence = () =>
  writeTextEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/device-props.txt`, [
    `$ ${devicePropsCommand(MEDIA_SERIAL)}`,
    "exitCode=0",
    "signal=null",
    "",
    "stdout:",
    "unknown",
    "Pixel 6",
    "15",
    "35",
    "x86_64",
    "",
    "stderr:",
  ]);
const writeStaleBaseScreenshotStatusEvidence = () =>
  writeTextEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/screenshot-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${MEDIA_SERIAL} exec-out screencap -p > ${DEVICE_EVIDENCE_REPO_DIR}/current-screen.png`,
    "exitCode=0",
    "signal=null",
    `outputBytes=${statSync(path.join(process.cwd(), `${DEVICE_EVIDENCE_REPO_DIR}/current-screen.png`)).size}`,
    "outputSha256=0000000000000000000000000000000000000000000000000000000000000000",
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
const writeStaleBaseUiHierarchyStatusEvidence = () => {
  const relativePath = `${DEVICE_EVIDENCE_REPO_DIR}/current-ui.xml`;
  const devicePath = "/sdcard/Download/bead-count-test-fixtures/current-ui.xml";
  writeTextEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/ui-hierarchy-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${MEDIA_SERIAL} shell uiautomator dump ${devicePath}`,
    "exitCode=0",
    "signal=null",
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${MEDIA_SERIAL} pull ${devicePath} ${relativePath}`,
    "pullExitCode=0",
    "pullSignal=null",
    `outputBytes=${statSync(path.join(process.cwd(), relativePath)).size}`,
    "outputSha256=0000000000000000000000000000000000000000000000000000000000000000",
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
};
const writeStaleCaseScreenshotStatusEvidence = (label: string) => {
  const relativePath = `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-${label}.png`;
  writeTextEvidence(`${relativePath.slice(0, -path.extname(relativePath).length)}-screenshot-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${MEDIA_SERIAL} exec-out screencap -p > ${relativePath}`,
    "exitCode=0",
    "signal=null",
    `outputBytes=${statSync(path.join(process.cwd(), relativePath)).size}`,
    "outputSha256=0000000000000000000000000000000000000000000000000000000000000000",
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
};
const writeWrongOutputCaseScreenshotStatusEvidence = (label: string) => {
  const relativePath = `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-${label}.png`;
  const wrongOutputPath = `${DEVICE_EVIDENCE_REPO_DIR}/wrong-case-screen.png`;
  writeTextEvidence(`${relativePath.slice(0, -path.extname(relativePath).length)}-screenshot-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${MEDIA_SERIAL} exec-out screencap -p > ${wrongOutputPath}`,
    "exitCode=0",
    "signal=null",
    ...outputFingerprintLines(relativePath),
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
};
const writeSerialMismatchCaseScreenshotStatusEvidence = (label: string) => {
  const relativePath = `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-${label}.png`;
  writeTextEvidence(`${relativePath.slice(0, -path.extname(relativePath).length)}-screenshot-status.txt`, [
    `$ /data00/home/liucaiyu/Android/Sdk/platform-tools/adb -s ${OFFLINE_STATUS_SERIAL} exec-out screencap -p > ${relativePath}`,
    "exitCode=0",
    "signal=null",
    ...outputFingerprintLines(relativePath),
    "",
    "stdout:",
    "",
    "stderr:",
  ]);
};
const writeCaseNotes = (
  fingerprint: string,
  omittedReviewedEvidencePath?: string,
  narrativeOnlyReviewedEvidencePath?: string,
  extraReviewedEvidencePath?: string,
  duplicateReviewedEvidencePath?: string,
  duplicateReviewedEvidenceSection?: boolean,
  omitEvidenceReviewedSummary?: boolean,
  thinEvidenceReviewedSummary?: boolean,
  omitNotesAppSourceFingerprint?: boolean,
  omitNotesAppSourceFingerprintFiles?: boolean,
) => {
  const evidence = [
    ...BASE_DEVICE_EVIDENCE,
    `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-notes.txt`,
    ...CASE_CAPTURE_EVIDENCE,
  ];
  const environmentDetails = [
    "Real Android device model Pixel 6",
    "Android 15 SDK 35",
    "app package com.anonymous.bead_count foregrounded",
    "source revision negative-fixture-sha",
    "build debug negative-fixture",
    ...(omitNotesAppSourceFingerprint ? [] : [`App source fingerprint: ${fingerprint}`]),
  ].join(", ");
  writeTextEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-notes.txt`, [
    "Tester: negative verifier",
    "Executed at: 2026-07-30T00:00:00Z",
    `Environment: ${environmentDetails}`,
    ...(omitNotesAppSourceFingerprintFiles ? [] : [`App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`]),
    ...(omitEvidenceReviewedSummary
      ? []
      : [
          thinEvidenceReviewedSummary
            ? "Evidence reviewed: done"
            : "Evidence reviewed: base adb/device screenshots plus case-specific native screenshot evidence.",
        ]),
    "grid-color-count recognition completed on native. Counts confirmed: F2=40, B2=30, C5=15. Busy state was visible and the detail screen matched expected totals.",
    "Reviewed evidence files:",
    ...evidence.filter(
      (evidencePath) => evidencePath !== omittedReviewedEvidencePath && evidencePath !== narrativeOnlyReviewedEvidencePath,
    ),
    ...(extraReviewedEvidencePath ? [extraReviewedEvidencePath] : []),
    ...(duplicateReviewedEvidencePath ? [duplicateReviewedEvidencePath] : []),
    ...(narrativeOnlyReviewedEvidencePath ? [`Reviewed but not as a list item: ${narrativeOnlyReviewedEvidencePath}`] : []),
    ...(duplicateReviewedEvidenceSection ? ["Reviewed evidence files:", `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-detail.png`] : []),
    "E1: Device or simulator platform and OS version",
    "E2: Screenshot and UI hierarchy of busy/import state during generated grid recognition",
    "E3: Screenshot and UI hierarchy of pattern detail counts",
    "E4: Tester notes on responsiveness",
    "S1: Run the Expo app on a native simulator or real device.",
    "S2: Open Patterns and choose the generated grid JPEG from the image picker.",
    "S3: Watch the import while recognition is running.",
    "S4: Open the imported pattern detail after success.",
    "R1: A visible busy label appears while selecting or recognizing the image.",
    "R2: Recognition completes without an app freeze or native crash.",
    "R3: The result shows success with method or note for grid-color-count.",
    "R4: Recognized counts include F2=40, B2=30, and C5=15.",
    "Q1: Record the observed recognition method, including grid-color-count if the case passed.",
    "Q2: Record the expected counts exactly as F2=40, B2=30, and C5=15.",
    "Q3: Record the busy state, or explain why recognition completed too quickly to capture it.",
    "Q4: Record responsiveness notes during recognition.",
  ]);
};
const collectTemporaryEvidencePaths = () =>
  [
    ...BASE_DEVICE_EVIDENCE,
    ...CASE_CAPTURE_EVIDENCE,
    `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-notes.txt`,
    `${DEVICE_EVIDENCE_REPO_DIR}/current-screen-screenshot-status.txt`,
    `${DEVICE_EVIDENCE_REPO_DIR}/current-ui-hierarchy-status.txt`,
    UNDECLARED_REVIEWED_EVIDENCE,
  ].map((relativePath) => path.join(process.cwd(), relativePath));

export const cleanupNativeManualSerialMismatchFixture = () => {
  for (const [absolutePath, original] of originalEvidence) {
    if (original === null || original === undefined) {
      rmSync(absolutePath, { force: true });
    } else {
      mkdirSync(path.dirname(absolutePath), { recursive: true });
      writeFileSync(absolutePath, original);
    }
  }
  originalEvidence.clear();
};

const writeRuntimeCaseNotes = (result: ManualResult, fingerprint: string) => {
  writeTextEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-notes.txt`, [
    "Tester: negative verifier",
    "Executed at: 2026-07-30T00:02:00Z",
    `Environment: Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision invalid-video-negative-fixture, build debug invalid-video-negative-fixture, App source fingerprint: ${fingerprint}`,
    `App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`,
    "Evidence reviewed: base adb/device screenshots plus responsiveness screenshots, screenrecord, UI hierarchy, and gfxinfo evidence.",
    "Recognition, backup import, and backup export responsiveness were observed. Busy state appeared, conflicting buttons were disabled, completion feedback appeared, and the observed delay duration was under 2 seconds for each action.",
    "Reviewed evidence files:",
    ...result.evidence,
    ...(result.requiredEvidenceChecklist ?? []),
    ...(result.requiredStepChecklist ?? []),
    ...(result.expectedResultChecklist ?? []),
    ...(result.requiredOutcomeNotes ?? []).map((note, index) => `Q${index + 1}: ${note}`),
  ]);
};

const writeHumanVisualReviewNotes = (
  result: ManualResult,
  fingerprint: string,
  options: {
    omittedReviewedEvidencePath?: string;
    sourceRevision: string;
    build: string;
    evidenceReviewSummary: string;
    reviewObservation: string;
  },
) => {
  writeTextEvidence(HUMAN_VISUAL_REVIEW_NOTES_EVIDENCE, [
    "Reviewer: negative verifier",
    "Review date: 2026-07-30T00:09:00Z",
    `Environment: Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision ${options.sourceRevision}, build ${options.build}, App source fingerprint: ${fingerprint}`,
    `App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`,
    options.evidenceReviewSummary,
    options.reviewObservation,
    "Reviewed evidence files:",
    ...result.evidence.filter((evidencePath) => evidencePath !== options.omittedReviewedEvidencePath),
    ...(result.requiredEvidenceChecklist ?? []),
    ...(result.requiredStepChecklist ?? []),
    ...(result.expectedResultChecklist ?? []),
    ...(result.requiredOutcomeNotes ?? []).map((note, index) => `Q${index + 1}: ${note}`),
  ]);
};

const writeHumanVisualReviewNegativeFixture = (candidatePath: string, options: HumanVisualReviewFixtureOptions) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeHumanVisualReviewScreenEvidence();

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === HUMAN_VISUAL_REVIEW_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === HUMAN_VISUAL_REVIEW_CASE_ID);
  assert(draftResult, `${HUMAN_VISUAL_REVIEW_CASE_ID} draft result is missing`);
  assert(targetResult, `${HUMAN_VISUAL_REVIEW_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision ${options.sourceRevision}, build ${options.build}, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim = options.completionClaim;
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:09:00Z",
    environment: passedEnvironment,
    evidence: [
      ...BASE_DEVICE_EVIDENCE,
      ...VISUAL_REVIEW_REPORT_EVIDENCE,
      HUMAN_VISUAL_REVIEW_NOTES_EVIDENCE,
      ...HUMAN_VISUAL_REVIEW_SCREEN_EVIDENCE,
    ].filter((evidencePath) => evidencePath !== options.omittedResultEvidencePath),
    observations: options.observations,
  } satisfies ManualResult);
  writeHumanVisualReviewNotes(targetResult, fingerprint, {
    omittedReviewedEvidencePath: options.omittedReviewedEvidencePath,
    sourceRevision: options.sourceRevision,
    build: options.build,
    evidenceReviewSummary: options.evidenceReviewSummary,
    reviewObservation: options.reviewObservation,
  });

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

const writeNativeManualNegativeFixture = (candidatePath: string, options: NegativeFixtureOptions) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeCaseCaptureEvidence("busy", options.foregroundSerial);
  writeCaseCaptureEvidence("detail", options.foregroundSerial);
  if (options.invalidCaptureProvenanceLabel) {
    writeInvalidCaptureProvenanceEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy.png`);
  }
  if (options.flatPngEvidencePath) {
    writeFlatPng(path.join(process.cwd(), options.flatPngEvidencePath));
    if (options.flatPngEvidencePath.endsWith(".png")) {
      writeScreenshotStatusEvidence(options.flatPngEvidencePath);
    }
  }
  if (options.extraReviewedEvidencePath) {
    writeSubstantivePng(path.join(process.cwd(), options.extraReviewedEvidencePath));
  }
  writeCaseNotes(
    options.fingerprint,
    options.omittedReviewedEvidencePath,
    options.narrativeOnlyReviewedEvidencePath,
    options.extraReviewedEvidencePath,
    options.duplicateReviewedEvidencePath,
    options.duplicateReviewedEvidenceSection,
    options.omitEvidenceReviewedSummary,
    options.thinEvidenceReviewedSummary,
    options.omitNotesAppSourceFingerprint,
    options.omitNotesAppSourceFingerprintFiles,
  );

  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === CASE_ID);
  assert(draftResult, `${CASE_ID} draft result is missing`);
  assert(targetResult, `${CASE_ID} live result is missing`);

  const passedEnvironment =
    options.passedEnvironmentOverride ??
    `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision ${options.sourceRevision}, build ${options.build}, App source fingerprint: ${options.fingerprint}`;
  const passedEvidence = [
    ...BASE_DEVICE_EVIDENCE,
    `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-notes.txt`,
    ...CASE_CAPTURE_EVIDENCE,
  ].filter((evidencePath) => evidencePath !== options.omittedResultEvidencePath);
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim = options.completionClaim;
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [
    `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision ${options.sourceRevision}, build ${options.build}, App source fingerprint: ${options.fingerprint}`,
  ];
  const captureCommands = options.omitCaptureCommands
    ? []
    : [
      ...(draftResult.captureCommands ?? []),
      ...(options.duplicateCaptureCommand && draftResult.captureCommands?.[0] ? [draftResult.captureCommands[0]] : []),
    ];
  if (options.mismatchedCaptureCommand && captureCommands[0]) {
    captureCommands[0] = captureCommands[0].replace("CAPTURE_LABEL=busy", "CAPTURE_LABEL=unexpected");
  }
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:00:00Z",
    environment: passedEnvironment,
    evidence: passedEvidence,
    captureCommands,
    observations: options.observations,
  } satisfies ManualResult);

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualMissingHumanReviewNativeScreenFixture = (candidatePath: string) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === HUMAN_VISUAL_REVIEW_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === HUMAN_VISUAL_REVIEW_CASE_ID);
  assert(draftResult, `${HUMAN_VISUAL_REVIEW_CASE_ID} draft result is missing`);
  assert(targetResult, `${HUMAN_VISUAL_REVIEW_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision missing-human-review-native-screen-negative-fixture, build debug missing-human-review-native-screen-negative-fixture, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim =
    "Invalid candidate fixture: human visual review is marked passed with Web review reports but omits required native visual-review screen captures.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:09:00Z",
    environment: passedEnvironment,
    evidence: [
      ...BASE_DEVICE_EVIDENCE,
      ...VISUAL_REVIEW_REPORT_EVIDENCE,
      HUMAN_VISUAL_REVIEW_NOTES_EVIDENCE,
    ],
    observations:
      "Invalid passed candidate fixture with saved Web visual review reports and notes. This candidate must still be rejected because the human visual review omits native inventory, pattern detail, and account/export screen capture evidence from the native/manual execution queue.",
  } satisfies ManualResult);
  writeHumanVisualReviewNotes(targetResult, fingerprint, {
    sourceRevision: "missing-human-review-native-screen-negative-fixture",
    build: "debug missing-human-review-native-screen-negative-fixture",
    evidenceReviewSummary:
      "Evidence reviewed: base adb/device screenshots plus saved Web visual review reports; native visual-review screens are intentionally missing for this invalid fixture.",
    reviewObservation:
      "Saved Web screenshots and reports were reviewed, but native inventory, pattern detail, and account/export screen captures were not attached.",
  });

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualMissingHumanReviewReviewedWebReportFixture = (candidatePath: string) => {
  writeHumanVisualReviewNegativeFixture(candidatePath, {
    sourceRevision: "missing-human-review-reviewed-web-report-negative-fixture",
    build: "debug missing-human-review-reviewed-web-report-negative-fixture",
    completionClaim:
      "Invalid candidate fixture: human visual review is marked passed with complete queue evidence, but notes omit a saved Web visual review report from Reviewed evidence files.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Saved Web visual review reports and native visual-review screens were declared, but this candidate must still be rejected because the notes omit web-visual-review-report.json from Reviewed evidence files.",
    evidenceReviewSummary:
      "Evidence reviewed: base adb/device screenshots plus saved Web visual review reports and native visual-review screen captures.",
    reviewObservation:
      "Saved Web screenshots, reports, and native inventory, pattern detail, and account/export screen captures were declared, but the Reviewed evidence files section intentionally omits web-visual-review-report.json.",
    omittedReviewedEvidencePath: "docs/test-cases/web-visual-review-report.json",
  });
};

export const writeNativeManualMissingHumanReviewAccountExportUiStatusFixture = (candidatePath: string) => {
  writeHumanVisualReviewNegativeFixture(candidatePath, {
    sourceRevision: "missing-human-review-account-export-ui-status-negative-fixture",
    build: "debug missing-human-review-account-export-ui-status-negative-fixture",
    completionClaim:
      "Invalid candidate fixture: human visual review is marked passed with a native account/export screenshot, but omits its UI hierarchy status evidence from the candidate evidence list.",
    observations:
      "Invalid passed candidate fixture with native visual-review media files present on disk. This candidate must still be rejected because the account/export UI hierarchy status artifact is not declared in result evidence.",
    evidenceReviewSummary:
      "Evidence reviewed: base adb/device screenshots plus saved Web visual review reports and native visual-review screen captures.",
    reviewObservation:
      "Saved Web screenshots, reports, and native inventory, pattern detail, and account/export screen captures were declared, but the candidate intentionally omits the account/export UI hierarchy status artifact.",
    omittedResultEvidencePath: `${DEVICE_EVIDENCE_REPO_DIR}/native-visual-review-account-export-ui-hierarchy-status.txt`,
  });
};

export const writeNativeManualSerialMismatchFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: FOREGROUND_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but foreground capture evidence uses a different adb serial.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because foreground capture evidence uses a different adb serial.",
    sourceRevision: "negative-fixture-sha",
    build: "debug negative-fixture",
  });
};

export const writeNativeManualStaleFingerprintFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: "0000000000000000000000000000000000000000000000000000000000000000",
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its environment and notes use a stale app source fingerprint.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the recorded App source fingerprint is stale.",
    sourceRevision: "stale-source-negative-fixture",
    build: "debug stale-fingerprint-negative-fixture",
  });
};

export const writeNativeManualBlockedRuntimeLanguageFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its observations still describe blocked native runtime evidence.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Still blocked because no real-device evidence was recorded; grid-color-count expected F2=40, B2=30, and C5=15 but this passed result must be rejected.",
    sourceRevision: "blocked-runtime-language-negative-fixture",
    build: "debug blocked-runtime-language-negative-fixture",
  });
};

export const writeNativeManualBlockedRuntimeEnvironmentFixture = (candidatePath: string) => {
  const fingerprint = buildAppSourceFingerprint();
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint,
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its environment still describes runtime failure evidence.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Grid color count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the case environment provenance is contradictory.",
    sourceRevision: "blocked-runtime-environment-negative-fixture",
    build: "debug blocked-runtime-environment-negative-fixture",
    passedEnvironmentOverride:
      `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision blocked-runtime-environment-negative-fixture, build debug blocked-runtime-environment-negative-fixture, App source fingerprint: ${fingerprint}, ANR observed during validation`,
  });
};

export const writeNativeManualMissingCaptureCommandsFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete evidence, but it omits the capture commands used to produce that evidence.",
    observations:
      "Invalid passed candidate fixture with complete native/manual evidence artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because capture commands were removed.",
    sourceRevision: "missing-capture-commands-negative-fixture",
    build: "debug missing-capture-commands-negative-fixture",
    omitCaptureCommands: true,
  });
};

export const writeNativeManualDuplicateCaptureCommandFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its capture command list repeats the same command.",
    observations:
      "Invalid passed candidate fixture with complete native/manual evidence artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because a capture command was duplicated.",
    sourceRevision: "duplicate-capture-command-negative-fixture",
    build: "debug duplicate-capture-command-negative-fixture",
    duplicateCaptureCommand: true,
  });
};

export const writeNativeManualMismatchedCaptureCommandsFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its capture command list does not match the execution queue.",
    observations:
      "Invalid passed candidate fixture with complete native/manual evidence artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because a capture command was changed from the execution queue command.",
    sourceRevision: "mismatched-capture-command-negative-fixture",
    build: "debug mismatched-capture-command-negative-fixture",
    mismatchedCaptureCommand: true,
  });
};

export const writeNativeManualEnvironmentMissingPackageFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete evidence, but its environment omits the app package.",
    observations:
      "Invalid passed candidate fixture with complete native/manual evidence artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because case environment provenance is incomplete.",
    sourceRevision: "environment-missing-package-negative-fixture",
    build: "debug environment-missing-package-negative-fixture",
    passedEnvironmentOverride:
      "Real Android device model Pixel 6, Android 15 SDK 35, source revision environment-missing-package-negative-fixture, build debug environment-missing-package-negative-fixture",
  });
};

export const writeNativeManualInvalidCaptureProvenanceFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete evidence, but capture provenance does not match the capture command.",
    observations:
      "Invalid passed candidate fixture with complete native/manual evidence artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because capture provenance is inconsistent.",
    sourceRevision: "invalid-capture-provenance-negative-fixture",
    build: "debug invalid-capture-provenance-negative-fixture",
    invalidCaptureProvenanceLabel: true,
  });
};

export const writeNativeManualMissingReviewedEvidenceFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its notes omit a declared evidence file from Reviewed evidence files.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the notes did not list every reviewed evidence file.",
    sourceRevision: "missing-reviewed-evidence-negative-fixture",
    build: "debug missing-reviewed-evidence-negative-fixture",
    omittedReviewedEvidencePath: `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy.png`,
  });
};

export const writeNativeManualMissingReviewedNotesEvidenceFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its notes omit the notes evidence file from Reviewed evidence files.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the notes did not list the notes evidence file as reviewed.",
    sourceRevision: "missing-reviewed-notes-evidence-negative-fixture",
    build: "debug missing-reviewed-notes-evidence-negative-fixture",
    omittedReviewedEvidencePath: `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-notes.txt`,
  });
};

export const writeNativeManualMissingReviewedBaseDeviceEvidenceFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its notes omit base device evidence from Reviewed evidence files.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the notes did not list base adb device evidence as reviewed.",
    sourceRevision: "missing-reviewed-base-device-evidence-negative-fixture",
    build: "debug missing-reviewed-base-device-evidence-negative-fixture",
    omittedReviewedEvidencePath: `${DEVICE_EVIDENCE_REPO_DIR}/adb-devices.txt`,
  });
};

export const writeNativeManualNarrativeOnlyReviewedEvidenceFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its notes mention a reviewed evidence file only in prose.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the notes mention detail evidence without listing it as reviewed.",
    sourceRevision: "narrative-only-reviewed-evidence-negative-fixture",
    build: "debug narrative-only-reviewed-evidence-negative-fixture",
    narrativeOnlyReviewedEvidencePath: `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-detail.png`,
  });
};

export const writeNativeManualUndeclaredReviewedEvidenceFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its notes list an undeclared evidence file in Reviewed evidence files.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the notes listed a reviewed evidence file that was not declared by the result.",
    sourceRevision: "undeclared-reviewed-evidence-negative-fixture",
    build: "debug undeclared-reviewed-evidence-negative-fixture",
    extraReviewedEvidencePath: UNDECLARED_REVIEWED_EVIDENCE,
  });
};

export const writeNativeManualDuplicateReviewedEvidenceSectionFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its notes include duplicate Reviewed evidence files sections.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the notes duplicated the Reviewed evidence files section.",
    sourceRevision: "duplicate-reviewed-evidence-section-negative-fixture",
    build: "debug duplicate-reviewed-evidence-section-negative-fixture",
    duplicateReviewedEvidenceSection: true,
  });
};

export const writeNativeManualDuplicateReviewedEvidencePathFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its notes list the same reviewed evidence file twice.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the notes duplicated a reviewed evidence file.",
    sourceRevision: "duplicate-reviewed-evidence-path-negative-fixture",
    build: "debug duplicate-reviewed-evidence-path-negative-fixture",
    duplicateReviewedEvidencePath: `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy.png`,
  });
};

export const writeNativeManualMissingEvidenceReviewSummaryFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its notes omit the Evidence reviewed summary.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the notes did not summarize reviewed evidence.",
    sourceRevision: "missing-evidence-review-summary-negative-fixture",
    build: "debug missing-evidence-review-summary-negative-fixture",
    omitEvidenceReviewedSummary: true,
  });
};

export const writeNativeManualThinEvidenceReviewSummaryFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its notes keep a too-thin Evidence reviewed summary.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the notes did not substantively summarize reviewed evidence.",
    sourceRevision: "thin-evidence-review-summary-negative-fixture",
    build: "debug thin-evidence-review-summary-negative-fixture",
    thinEvidenceReviewedSummary: true,
  });
};

export const writeNativeManualMissingNotesAppSourceFingerprintFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its notes omit the current app source fingerprint.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the notes did not record the current app source fingerprint.",
    sourceRevision: "missing-notes-app-source-fingerprint-negative-fixture",
    build: "debug missing-notes-app-source-fingerprint-negative-fixture",
    omitNotesAppSourceFingerprint: true,
  });
};

export const writeNativeManualMissingNotesAppSourceFingerprintFilesFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its notes omit the app source fingerprint file list.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the notes did not record the app source fingerprint file list.",
    sourceRevision: "missing-notes-app-source-fingerprint-files-negative-fixture",
    build: "debug missing-notes-app-source-fingerprint-files-negative-fixture",
    omitNotesAppSourceFingerprintFiles: true,
  });
};

export const writeNativeManualFlatScreenshotFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its screenshot content is visually flat.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the captured screenshot is not substantive native UI evidence.",
    sourceRevision: "flat-screenshot-negative-fixture",
    build: "debug flat-screenshot-negative-fixture",
    flatPngEvidencePath: `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy.png`,
  });
};

export const writeNativeManualInvalidVideoFixture = (candidatePath: string) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeRuntimeScreenshotEvidence("recognition");
  writeRuntimeScreenshotEvidence("backup-import");
  writeRuntimeInvalidVideoEvidence("backup-export");

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  assert(draftResult, `${RUNTIME_CASE_ID} draft result is missing`);
  assert(targetResult, `${RUNTIME_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision invalid-video-negative-fixture, build debug invalid-video-negative-fixture, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim =
    "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its screenrecord MP4 content is invalid.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:02:00Z",
    environment: passedEnvironment,
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Recognition, backup import, and backup export responsiveness completed with busy state, disabled conflicting buttons, completion feedback, and observed delay duration under 2 seconds; this candidate must still be rejected because the backup-export screenrecord MP4 is invalid.",
  } satisfies ManualResult);
  writeRuntimeCaseNotes(targetResult, fingerprint);

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualWrongOutputVideoStatusFixture = (candidatePath: string) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeRuntimeScreenshotEvidence("recognition");
  writeRuntimeScreenshotEvidence("backup-import");
  writeRuntimeVideoEvidence("backup-export");
  writeWrongOutputScreenrecordStatusEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-backup-export.mp4`);

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  assert(draftResult, `${RUNTIME_CASE_ID} draft result is missing`);
  assert(targetResult, `${RUNTIME_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision wrong-output-video-status-negative-fixture, build debug wrong-output-video-status-negative-fixture, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim =
    "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its screenrecord status pulls to the wrong output path.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:02:30Z",
    environment: passedEnvironment,
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Recognition, backup import, and backup export responsiveness completed with busy state, disabled conflicting buttons, completion feedback, and observed delay duration under 2 seconds; this candidate must still be rejected because the backup-export screenrecord status pulls to the wrong output path.",
  } satisfies ManualResult);
  writeRuntimeCaseNotes(targetResult, fingerprint);

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualSerialMismatchVideoStatusFixture = (candidatePath: string) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeRuntimeScreenshotEvidence("recognition");
  writeRuntimeScreenshotEvidence("backup-import");
  writeRuntimeVideoEvidence("backup-export");
  writeSerialMismatchScreenrecordStatusEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-backup-export.mp4`);

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  assert(draftResult, `${RUNTIME_CASE_ID} draft result is missing`);
  assert(targetResult, `${RUNTIME_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision serial-mismatch-video-status-negative-fixture, build debug serial-mismatch-video-status-negative-fixture, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim =
    "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its screenrecord status uses a non-online adb serial.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:02:45Z",
    environment: passedEnvironment,
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Recognition, backup import, and backup export responsiveness completed with busy state, disabled conflicting buttons, completion feedback, and observed delay duration under 2 seconds; this candidate must still be rejected because the backup-export screenrecord status uses a non-online adb serial.",
  } satisfies ManualResult);
  writeRuntimeCaseNotes(targetResult, fingerprint);

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualPullSerialMismatchVideoStatusFixture = (candidatePath: string) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeRuntimeScreenshotEvidence("recognition");
  writeRuntimeScreenshotEvidence("backup-import");
  writeRuntimeVideoEvidence("backup-export");
  writePullSerialMismatchScreenrecordStatusEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-backup-export.mp4`);

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  assert(draftResult, `${RUNTIME_CASE_ID} draft result is missing`);
  assert(targetResult, `${RUNTIME_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision pull-serial-mismatch-video-status-negative-fixture, build debug pull-serial-mismatch-video-status-negative-fixture, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim =
    "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its screenrecord status uses different adb serials for recording and pull.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:02:50Z",
    environment: passedEnvironment,
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Recognition, backup import, and backup export responsiveness completed with busy state, disabled conflicting buttons, completion feedback, and observed delay duration under 2 seconds; this candidate must still be rejected because the backup-export screenrecord status uses different adb serials for recording and pull.",
  } satisfies ManualResult);
  writeRuntimeCaseNotes(targetResult, fingerprint);

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualStaleVideoStatusFixture = (candidatePath: string) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeRuntimeScreenshotEvidence("recognition");
  writeRuntimeScreenshotEvidence("backup-import");
  writeRuntimeVideoEvidence("backup-export");
  writeStaleScreenrecordStatusEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-backup-export.mp4`);

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  assert(draftResult, `${RUNTIME_CASE_ID} draft result is missing`);
  assert(targetResult, `${RUNTIME_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision stale-video-status-negative-fixture, build debug stale-video-status-negative-fixture, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim =
    "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its screenrecord status records a stale output fingerprint.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:02:55Z",
    environment: passedEnvironment,
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Recognition, backup import, and backup export responsiveness completed with busy state, disabled conflicting buttons, completion feedback, and observed delay duration under 2 seconds; this candidate must still be rejected because the backup-export screenrecord status records a stale output fingerprint.",
  } satisfies ManualResult);
  writeRuntimeCaseNotes(targetResult, fingerprint);

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualInvalidGfxinfoFixture = (candidatePath: string) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeRuntimeScreenshotEvidence("recognition");
  writeRuntimeScreenshotEvidence("backup-import");
  writeRuntimeVideoEvidence("backup-export");
  writeInvalidGfxinfoEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-backup-import-gfxinfo.txt`);

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  assert(draftResult, `${RUNTIME_CASE_ID} draft result is missing`);
  assert(targetResult, `${RUNTIME_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision invalid-gfxinfo-negative-fixture, build debug invalid-gfxinfo-negative-fixture, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim =
    "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its gfxinfo performance content is invalid.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:03:00Z",
    environment: passedEnvironment,
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Recognition, backup import, and backup export responsiveness completed with busy state, disabled conflicting buttons, completion feedback, and observed delay duration under 2 seconds; this candidate must still be rejected because the backup-import gfxinfo artifact lacks Android frame timing output.",
  } satisfies ManualResult);
  writeRuntimeCaseNotes(targetResult, fingerprint);

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualInvalidUiHierarchyFixture = (candidatePath: string) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeRuntimeScreenshotEvidence("recognition");
  writeRuntimeScreenshotEvidence("backup-import");
  writeRuntimeVideoEvidence("backup-export");
  writeInvalidUiHierarchyEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-recognition-ui.xml`);
  writeUiHierarchyStatusEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${RUNTIME_CASE_ID}-recognition-ui.xml`);

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  assert(draftResult, `${RUNTIME_CASE_ID} draft result is missing`);
  assert(targetResult, `${RUNTIME_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision invalid-ui-hierarchy-negative-fixture, build debug invalid-ui-hierarchy-negative-fixture, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim =
    "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its UI hierarchy content is invalid.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:04:00Z",
    environment: passedEnvironment,
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Recognition, backup import, and backup export responsiveness completed with busy state, disabled conflicting buttons, completion feedback, and observed delay duration under 2 seconds; this candidate must still be rejected because the recognition UI hierarchy artifact has no native UI nodes.",
  } satisfies ManualResult);
  writeRuntimeCaseNotes(targetResult, fingerprint);

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualInvalidDevicePropsFixture = (candidatePath: string) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeInvalidDevicePropsEvidence();
  writeRuntimeScreenshotEvidence("recognition");
  writeRuntimeScreenshotEvidence("backup-import");
  writeRuntimeVideoEvidence("backup-export");

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  assert(draftResult, `${RUNTIME_CASE_ID} draft result is missing`);
  assert(targetResult, `${RUNTIME_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision invalid-device-props-negative-fixture, build debug invalid-device-props-negative-fixture, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim =
    "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its base device props evidence is invalid.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:05:00Z",
    environment: passedEnvironment,
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Recognition, backup import, and backup export responsiveness completed with busy state, disabled conflicting buttons, completion feedback, and observed delay duration under 2 seconds; this candidate must still be rejected because the base device props artifact uses a placeholder manufacturer.",
  } satisfies ManualResult);
  writeRuntimeCaseNotes(targetResult, fingerprint);

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualStaleBaseScreenshotStatusFixture = (candidatePath: string) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeStaleBaseScreenshotStatusEvidence();
  writeRuntimeScreenshotEvidence("recognition");
  writeRuntimeScreenshotEvidence("backup-import");
  writeRuntimeVideoEvidence("backup-export");

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  assert(draftResult, `${RUNTIME_CASE_ID} draft result is missing`);
  assert(targetResult, `${RUNTIME_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision stale-base-screenshot-status-negative-fixture, build debug stale-base-screenshot-status-negative-fixture, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim =
    "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its base screenshot status fingerprint is stale.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:06:00Z",
    environment: passedEnvironment,
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Recognition, backup import, and backup export responsiveness completed with busy state, disabled conflicting buttons, completion feedback, and observed delay duration under 2 seconds; this candidate must still be rejected because the base screenshot status artifact records a stale outputSha256.",
  } satisfies ManualResult);
  writeRuntimeCaseNotes(targetResult, fingerprint);

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualStaleBaseUiHierarchyStatusFixture = (candidatePath: string) => {
  cleanupNativeManualSerialMismatchFixture();
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeBaseEvidence();
  writeStaleBaseUiHierarchyStatusEvidence();
  writeRuntimeScreenshotEvidence("recognition");
  writeRuntimeScreenshotEvidence("backup-import");
  writeRuntimeVideoEvidence("backup-export");

  const fingerprint = buildAppSourceFingerprint();
  const draftResults = JSON.parse(readFileSync(DRAFT_RESULTS_PATH, "utf8")) as ManualResults;
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResults;
  const draftResult = draftResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  const targetResult = liveResults.results.find((result) => result.caseId === RUNTIME_CASE_ID);
  assert(draftResult, `${RUNTIME_CASE_ID} draft result is missing`);
  assert(targetResult, `${RUNTIME_CASE_ID} live result is missing`);

  const passedEnvironment = `Real Android device model Pixel 6, Android 15 SDK 35, app package com.anonymous.bead_count foregrounded, source revision stale-base-ui-hierarchy-status-negative-fixture, build debug stale-base-ui-hierarchy-status-negative-fixture, App source fingerprint: ${fingerprint}`;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim =
    "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its base UI hierarchy status fingerprint is stale.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [passedEnvironment];
  Object.assign(targetResult, {
    ...draftResult,
    status: "passed",
    tester: "TRAE CLI",
    executedAt: "2026-07-30T00:07:00Z",
    environment: passedEnvironment,
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. Recognition, backup import, and backup export responsiveness completed with busy state, disabled conflicting buttons, completion feedback, and observed delay duration under 2 seconds; this candidate must still be rejected because the base UI hierarchy status artifact records a stale outputSha256.",
  } satisfies ManualResult);
  writeRuntimeCaseNotes(targetResult, fingerprint);

  mkdirSync(path.dirname(candidatePath), { recursive: true });
  writeManualResultsFixture(candidatePath, liveResults, draftResults);
};

export const writeNativeManualStaleCaseScreenshotStatusFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its case screenshot status fingerprint is stale.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the busy screenshot status artifact records a stale outputSha256.",
    sourceRevision: "stale-case-screenshot-status-negative-fixture",
    build: "debug stale-case-screenshot-status-negative-fixture",
  });
  writeStaleCaseScreenshotStatusEvidence("busy");
};

export const writeNativeManualWrongOutputCaseScreenshotStatusFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its case screenshot status writes to the wrong output path.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the busy screenshot status artifact writes to the wrong output path.",
    sourceRevision: "wrong-output-case-screenshot-status-negative-fixture",
    build: "debug wrong-output-case-screenshot-status-negative-fixture",
  });
  writeWrongOutputCaseScreenshotStatusEvidence("busy");
};

export const writeNativeManualSerialMismatchCaseScreenshotStatusFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its case screenshot status uses a non-online adb serial.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the busy screenshot status artifact uses a non-online adb serial.",
    sourceRevision: "serial-mismatch-case-screenshot-status-negative-fixture",
    build: "debug serial-mismatch-case-screenshot-status-negative-fixture",
  });
  writeSerialMismatchCaseScreenshotStatusEvidence("busy");
};

export const writeNativeManualWrongAppForegroundFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but its foreground evidence shows the wrong app.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the busy foreground evidence shows a different app package.",
    sourceRevision: "wrong-app-foreground-negative-fixture",
    build: "debug wrong-app-foreground-negative-fixture",
  });
  writeWrongAppForegroundEvidence(`${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy.png`);
};

export const writeNativeManualMissingForegroundFocusFixture = (candidatePath: string) => {
  writeNativeManualNegativeFixture(candidatePath, {
    fingerprint: buildAppSourceFingerprint(),
    foregroundSerial: MEDIA_SERIAL,
    completionClaim:
      "Invalid candidate fixture: one native/manual case is marked passed with complete queue evidence, but it omits foreground focus evidence.",
    observations:
      "Invalid passed candidate fixture with complete native/manual queue artifacts. grid-color-count completed with F2=40, B2=30, and C5=15; this candidate must still be rejected because the busy foreground focus evidence is not declared.",
    sourceRevision: "missing-foreground-focus-negative-fixture",
    build: "debug missing-foreground-focus-negative-fixture",
    omittedResultEvidencePath: `${DEVICE_EVIDENCE_REPO_DIR}/${CASE_ID}-busy-focus.txt`,
  });
};
