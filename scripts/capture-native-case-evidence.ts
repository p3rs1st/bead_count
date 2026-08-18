import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { requiredOutcomeNotesByCase } from "./native-manual-prompts";
import { nativeManualCompletionBlockedUntil } from "./nativeManualCompletionBoundary";
import { nativeManualResultArtifactCommands, nativeManualResultArtifacts } from "./nativeManualResultArtifacts";

type ManualCase = {
  id: string;
  title: string;
  required: boolean;
  fixtures: string[];
  steps: string[];
  expectedResults: string[];
  requiredEvidence: string[];
};

type ManualFixture = {
  id: string;
  path: string;
  required: boolean;
  purpose: string;
};

type ManualPlan = {
  schemaVersion: number;
  fixtures: ManualFixture[];
  cases: ManualCase[];
};

type ManualResultDraft = {
  results: Array<{
    caseId: string;
    evidence: string[];
    completionBlockersCoveredWhenPassed: string[];
    requiredOutcomeNotes: string[];
  }>;
};

type AppSourceFingerprint = {
  algorithm: "sha256";
  value: string;
  files: string[];
};

type ManualPlanReport = {
  appSourceFingerprint: AppSourceFingerprint;
  sourceSnapshots: Array<{ file: string; sha256: string }>;
  manualCompletionAchieved: boolean;
};

type ManualPlanReportGate = {
  path: string;
  appSourceFingerprint: AppSourceFingerprint;
  sourceSnapshotsCurrent: boolean;
  manualCompletionAchieved: boolean;
};

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type NativeUnblockerReport = {
  passed: boolean;
  rerunGate: NativeRerunGate;
};

type NativeTargetSignalReport = {
  passed: boolean;
  mirrorsNativeUnblocker: boolean;
  rerunGate: NativeRerunGate;
};

type NativeManualEvidenceGapsReport = {
  caseGaps: Array<{
    id: string;
    readyForResultEntry: string;
  }>;
};

type RunResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  stdoutTail: string[];
  stderrTail: string[];
};

type AdbDevice = {
  serial: string;
  state: string;
  raw: string;
};

type PngArtifact = {
  path: string;
  present: boolean;
  bytes: number;
  validPng: boolean;
  width?: number;
  height?: number;
};

type VideoArtifact = {
  path: string;
  present: boolean;
  bytes: number;
  validMp4: boolean;
};

type UiHierarchyArtifact = {
  path: string;
  present: boolean;
  bytes: number;
  validXml: boolean;
  nodeCount?: number;
  textLikeAttributeCount?: number;
};

type TextArtifact = {
  path: string;
  present: boolean;
  bytes: number;
  nonblank: boolean;
};

type NativeCaseEvidenceCaptureReport = {
  generatedAt: string;
  sourceSnapshots: Array<{ file: string; sha256: string }>;
  appSourceFingerprint: AppSourceFingerprint;
  manualPlanReport: ManualPlanReportGate;
  passed: boolean;
  status: "not_requested" | "blocked" | "captured";
  plan: string;
  caseCount: number;
  selectedCaseId: string;
  captureLabel: string;
  rerunGate: NativeRerunGate;
  runtimeRerunGate: {
    report: string;
    commandBeforeExecution: string;
    field: string;
    mirrorsNativeUnblocker: boolean;
    behavior: string;
  };
  androidSdk: {
    root: string;
    rootSource: "ANDROID_SDK_ROOT" | "ANDROID_HOME" | "default";
    defaultRoot: string;
    adbPath: string;
    adbExists: boolean;
  };
  adb: {
    adbExists: boolean;
    devices: AdbDevice[];
    onlineDeviceCount: number;
    selectedSerial: string;
    commandArtifact: string;
  };
  app: {
    packageName: string;
    packageInstalled: boolean;
    mainActivityForeground: boolean;
    focusArtifacts: string[];
  };
  commandExamples: Record<string, string>;
  captureCommands: Record<string, string[]>;
  notesTemplates: Record<string, string>;
  capturedArtifacts: Record<string, string>;
  screenshot?: PngArtifact;
  video?: VideoArtifact;
  uiHierarchy?: UiHierarchyArtifact;
  performance?: TextArtifact;
  assessment: {
    captureReady: boolean;
    result:
      | "no_case_selected_for_native_case_capture"
      | "native_rerun_gate_closed_for_case_capture"
      | "no_adb_device_online_for_native_case_capture"
      | "adb_device_online_but_app_package_not_installed_for_case_capture"
      | "adb_device_online_but_app_not_foreground_for_case_capture"
      | "adb_device_online_but_case_screenshot_invalid"
      | "native_case_evidence_captured_manual_result_still_required";
    reason: string;
  };
  manualCasesStillRequired: boolean;
  completionBoundary: {
    isCompletionEvidence: boolean;
    resultEntryAidOnly: boolean;
    connectsToDevice: boolean;
    executesNativeManualCases: boolean;
    collectsNativeEvidence: boolean;
    createsOrAppliesCompletedCandidate: boolean;
    editsLiveManualResults: boolean;
    requiresRealNativeManualEvidence: boolean;
    requiresZeroBlockerCompletionAudit: boolean;
    blockedUntil: string;
  };
  limitation: string;
};

type QueueResultEntry = {
  liveResultFile: string;
  suggestedCandidateFile: string;
  canonicalNotesFile: string;
  notesTemplate: string;
  evidenceToList: string[];
  queueArtifactEvidence: string[];
  initializationCommand: string;
  readinessCommand: string;
  applyCommand: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const DEVICE_EVIDENCE_DIR = path.join(ARTIFACT_DIR, "native-device-evidence");
const PLAN_PATH = path.join(ARTIFACT_DIR, "manual-native-plan.json");
const PLAN_REPORT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-report.json");
const DRAFT_RESULT_PATH = path.join(process.cwd(), nativeManualResultArtifacts.deviceDraft);
const EVIDENCE_GAPS_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-evidence-gaps-report.json");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-case-evidence-capture-report.json");
const NATIVE_UNBLOCKER_REPORT_PATH = path.join(ARTIFACT_DIR, "native-unblocker-report.json");
const NATIVE_TARGET_SIGNAL_REPORT_PATH = path.join(ARTIFACT_DIR, "native-target-signal-report.json");
const DEFAULT_SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const resolveSdkRoot = () => {
  if (process.env.ANDROID_SDK_ROOT) {
    return { root: process.env.ANDROID_SDK_ROOT, source: "ANDROID_SDK_ROOT" as const };
  }
  if (process.env.ANDROID_HOME) {
    return { root: process.env.ANDROID_HOME, source: "ANDROID_HOME" as const };
  }
  return { root: DEFAULT_SDK_ROOT, source: "default" as const };
};
const resolvedSdk = resolveSdkRoot();
const SDK_ROOT = resolvedSdk.root;
const ADB = path.join(SDK_ROOT, "platform-tools", "adb");
const FFMPEG = "/opt/tiger/ss_bin/ffmpeg";
const PACKAGE_NAME = "com.anonymous.bead_count";
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const sourceSnapshotPaths = [
  "scripts/capture-native-case-evidence.ts",
  "scripts/native-manual-prompts.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/manual-native-plan.json",
  nativeManualResultArtifacts.deviceDraft,
  "docs/test-cases/native-unblocker-report.json",
  "docs/test-cases/native-target-signal-report.json",
] as const;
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

const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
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
const appSourceFingerprint: AppSourceFingerprint = {
  algorithm: "sha256",
  value: currentAppSourceFingerprint,
  files: [...APP_SOURCE_FINGERPRINT_FILES],
};
const isRepoRelativePath = (value: string) => value.length > 0 && !path.isAbsolute(value) && !value.split(/[\\/]/).includes("..");
const sourceSnapshotsCurrent = (snapshots: Array<{ file: string; sha256: string }>) =>
  snapshots.every((snapshot) => (
    isRepoRelativePath(snapshot.file) &&
    existsSync(path.join(process.cwd(), snapshot.file)) &&
    sha256File(snapshot.file) === snapshot.sha256
  ));

const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
const commandString = (command: string, args: string[]) =>
  [command, ...args.map((arg) => (/\s|;|\||&|>|<|\(|\)|'|"/.test(arg) ? shellQuote(arg) : arg))].join(" ");
const LOGCAT_FILTER = /bead_count|ReactNativeJS|AndroidRuntime|ANR|FATAL/i;
const FOCUS_FILTER = /mCurrentFocus|mFocusedApp/;
const parseCaptureLabel = () => {
  const value = (process.env.CAPTURE_LABEL || "snapshot").trim();
  assert(
    /^[a-z0-9_-]+$/.test(value),
    `CAPTURE_LABEL must be a simple queue label: CAPTURE_LABEL=${value}`,
  );
  return value;
};

const captureLabelsByCase: Record<string, readonly string[]> = {
  "native-pattern-generated-grid": ["busy", "detail"],
  "native-pattern-downloaded-webp": ["picker", "result"],
  "native-excel-import": ["before", "after-main", "filtered-rows", "empty-failure"],
  "native-backup-import": [
    "before",
    "after",
    "missing-image-warning",
    "dirty-sanitized",
    "invalid-nonzip",
    "corrupt-manifest",
    "missing-manifest",
    "incompatible-version",
    "incomplete-failure",
  ],
  "native-export-share-sheets": ["inventory-share-sheet", "backup-share-sheet", "pattern-share-sheet", "completion"],
  "native-runtime-responsiveness": ["recognition", "backup-import", "backup-export"],
  "native-zoom-gesture": ["viewer-open", "pinch-zoomed", "dragged-zoomed", "viewer-closed"],
  "human-visual-review": [
    "native-visual-review-inventory",
    "native-visual-review-pattern-detail",
    "native-visual-review-account-export",
  ],
};
const completionBlockerCaseIdsByRequirement: Record<string, readonly string[]> = {
  "方便使用：常用流程可快捷完成且状态清晰": Object.keys(captureLabelsByCase),
  "导入拼豆图纸并自动识别数量": ["native-pattern-generated-grid", "native-pattern-downloaded-webp"],
  "支持导入导出账号内容": ["native-backup-import", "native-export-share-sheets"],
  "使用功能按钮时不能无提示卡住，长操作完成时提示": ["native-runtime-responsiveness"],
  "UI 符合现代审美且可读": ["native-zoom-gesture", "human-visual-review"],
  "多次测试并保证功能正确性": Object.keys(captureLabelsByCase),
  "测试所有功能": Object.keys(captureLabelsByCase),
  "测试所有 UI": Object.keys(captureLabelsByCase),
  "测试用例尽可能覆盖": Object.keys(captureLabelsByCase),
};
const representativeCaptureLabelByCase: Record<string, string> = {
  "native-pattern-generated-grid": "detail",
  "native-pattern-downloaded-webp": "result",
  "native-excel-import": "after-main",
  "native-backup-import": "incomplete-failure",
  "native-export-share-sheets": "backup-share-sheet",
  "native-runtime-responsiveness": "backup-export",
  "native-zoom-gesture": "pinch-zoomed",
  "human-visual-review": "native-visual-review-account-export",
};

const captureCommandNeedsVideo = (caseId: string, label: string) =>
  caseId === "native-runtime-responsiveness" && label === "backup-export";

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

const captureAllowsExternalForeground = (caseId: string, label: string, focusText: string, activityText: string) => {
  const matcher = externalForegroundMatchersByCapture.find((item) => item.caseId === caseId && item.labels.includes(label));
  return Boolean(matcher?.pattern.test(`${focusText}\n${activityText}`));
};

const buildCaptureCommand = (caseId: string, label: string) =>
  `CASE_ID=${caseId} CAPTURE_LABEL=${label}${
    captureCommandNeedsVideo(caseId, label) ? " CAPTURE_VIDEO=1" : ""
  } npm run test:native-case-evidence`;
const buildArtifactStem = (caseId: string, label: string) =>
  caseId === "human-visual-review" && label.startsWith("native-visual-review-") ? label : `${caseId}-${label}`;
const unique = <T>(values: readonly T[]) => Array.from(new Set(values));
const buildExpectedArtifactsForCapture = (caseId: string, label: string) => {
  const artifactStem = buildArtifactStem(caseId, label);
  const artifact = (fileName: string) => path.join("docs", "test-cases", "native-device-evidence", fileName);
  const foregroundArtifacts = [
    artifact(`${artifactStem}-focus.txt`),
    artifact(`${artifactStem}-activity-top.txt`),
  ];
  const mediaArtifacts =
    captureCommandNeedsVideo(caseId, label) && caseId === "native-runtime-responsiveness"
      ? [artifact(`${artifactStem}.mp4`), artifact(`${artifactStem}-screenrecord-status.txt`)]
      : [artifact(`${artifactStem}.png`), artifact(`${artifactStem}-screenshot-status.txt`)];
  const secondaryVideoArtifacts =
    captureCommandNeedsVideo(caseId, label) && caseId !== "native-runtime-responsiveness"
      ? [artifact(`${artifactStem}.mp4`), artifact(`${artifactStem}-screenrecord-status.txt`)]
      : [];

  return unique([
    ...mediaArtifacts,
    artifact(`${artifactStem}-capture-provenance.txt`),
    ...foregroundArtifacts,
    ...secondaryVideoArtifacts,
    artifact(`${artifactStem}-ui.xml`),
    artifact(`${artifactStem}-ui-hierarchy-status.txt`),
    ...(caseId === "native-runtime-responsiveness" ? [artifact(`${artifactStem}-gfxinfo.txt`)] : []),
  ]);
};

const buildFixtureLines = (manualCase: ManualCase, fixtureById: Map<string, ManualFixture>) => {
  if (manualCase.fixtures.length === 0) {
    return ["- None required by this manual case."];
  }

  return manualCase.fixtures.map((fixtureId) => {
    const fixture = fixtureById.get(fixtureId);
    assert(fixture, `${manualCase.id} references unknown fixture: ${fixtureId}`);
    return `- ${fixture.id}: ${fixture.path} (${fixture.purpose})`;
  });
};

const canonicalNotesFileForCase = (caseId: string) =>
  path.posix.join("docs", "test-cases", "native-device-evidence", `${caseId}-notes.txt`);
const notesTemplateFileForCase = (caseId: string) =>
  path.posix.join("docs", "test-cases", "native-device-evidence", `${caseId}-notes.template.txt`);
const suggestedCandidateFile = nativeManualResultArtifacts.completedCandidate;
const liveManualResultFile = nativeManualResultArtifacts.liveResults;
const candidateInitCommand = nativeManualResultArtifactCommands.completedCandidateInit;
const candidateReadinessCommand = nativeManualResultArtifactCommands.completedCandidateReadiness;
const candidateApplyCommand = nativeManualResultArtifactCommands.completedCandidateApply;

const artifactReadyInRepo = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  return existsSync(absolutePath) && statSync(absolutePath).isFile() && statSync(absolutePath).size > 0;
};

const buildNotesTemplate = (manualCase: ManualCase, label: string, fixtureById: Map<string, ManualFixture>) => {
  const captureCommands = (captureLabelsByCase[manualCase.id] ?? []).map((captureLabel) =>
    buildCaptureCommand(manualCase.id, captureLabel),
  );
  const representativeCommand = buildCaptureCommand(manualCase.id, label);
  const expectedArtifactsByLabel = (captureLabelsByCase[manualCase.id] ?? []).map((captureLabel) => ({
    label: captureLabel,
    artifacts: buildExpectedArtifactsForCapture(manualCase.id, captureLabel),
  }));
  const queueArtifactEvidence = unique(expectedArtifactsByLabel.flatMap((entry) => entry.artifacts));
  const canonicalNotesFile = canonicalNotesFileForCase(manualCase.id);
  const draftResult = draftResultByCase.get(manualCase.id);
  assert(draftResult, `${manualCase.id} is missing from manual native result draft`);
  const fallbackResultEntry: QueueResultEntry = {
    liveResultFile: liveManualResultFile,
    suggestedCandidateFile,
    canonicalNotesFile,
    notesTemplate: notesTemplateFileForCase(manualCase.id),
    evidenceToList: draftResult.evidence,
    queueArtifactEvidence,
    initializationCommand: candidateInitCommand,
    readinessCommand: candidateReadinessCommand,
    applyCommand: candidateApplyCommand,
  };
  const resultEntry = fallbackResultEntry;
  const completionBlockersCoveredWhenPassed = completionBlockersCoveredWhenPassedByCase.get(manualCase.id) ?? [];
  const readyForResultEntry =
    evidenceGapByCase.get(manualCase.id)?.readyForResultEntry ??
    (resultEntry.evidenceToList.every(artifactReadyInRepo)
      ? "needs_manual_observations_and_candidate_apply"
      : "missing_evidence_files");
  const candidateBlockedReason = `Candidate init, readiness, and apply are blocked for ${manualCase.id} until every listed capture artifact exists and ${canonicalNotesFile} is completed.`;

  return [
    `Case: ${manualCase.id}`,
    `Title: ${manualCase.title}`,
    `Capture label: ${label}`,
    "",
    "This is a template for real-device execution notes. Do not list this template as passed evidence.",
    `After executing the case, copy the completed observations into ${manualCase.id}-notes.txt and replace every TODO.`,
    "",
    "Tester: TODO",
    "Executed at: TODO ISO timestamp, for example 2026-07-30T10:15:00+08:00",
    "Environment: TODO Android device or stable emulator model, Android OS version, SDK level, adb serial, and app package com.anonymous.bead_count",
    "App build/source revision: TODO APK variant or source commit used for this native/manual run",
    `App source fingerprint: ${currentAppSourceFingerprint} (current value from docs/test-cases/manual-native-plan-report.json; verify before execution)`,
    `App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")} (current file list from docs/test-cases/manual-native-plan-report.json; verify before execution)`,
    "Evidence reviewed: TODO summary of the screenshots, UI hierarchy XML, status files, videos, gfxinfo, and logs used for this result",
    "",
    "Representative capture command:",
    `- ${representativeCommand}`,
    "",
    "All capture commands for this case:",
    ...captureCommands.map((command) => `- ${command}`),
    "",
    "Expected capture artifacts by label:",
    ...expectedArtifactsByLabel.flatMap(({ label: captureLabel, artifacts }) => [
      `- ${captureLabel}:`,
      ...artifacts.map((artifact) => `  - ${artifact}`),
    ]),
    "",
    "Reviewed evidence files:",
    "- TODO: replace each checklist item below with `- <path>` after reviewing the file; readiness only accepts non-TODO reviewed evidence paths.",
    ...resultEntry.evidenceToList.map((artifact) => `- TODO: review ${artifact}`),
    "",
    "Completion blockers covered when passed:",
    ...completionBlockersCoveredWhenPassed.map((requirement) => `- ${requirement}`),
    "",
    "Result entry guidance:",
    `- Notes template: ${resultEntry.notesTemplate}`,
    `- Canonical notes file: ${resultEntry.canonicalNotesFile}`,
    `- Suggested completed candidate: ${resultEntry.suggestedCandidateFile}`,
    `- Live results target written by apply helper: ${resultEntry.liveResultFile}`,
    `- Ready for result entry: ${readyForResultEntry}`,
    "- Candidate checks: blocked_missing_evidence_files",
    `- Candidate checks blocked while case reports: ${readyForResultEntry}`,
    `- Candidate blocked reason: ${candidateBlockedReason}`,
    `- Candidate initialization command: ${resultEntry.initializationCommand}`,
    `- Candidate readiness command: ${resultEntry.readinessCommand}`,
    `- Candidate apply command: ${resultEntry.applyCommand}`,
    `- Evidence entries to list in candidate: ${resultEntry.evidenceToList.length}`,
    `- Queue artifact evidence entries: ${resultEntry.queueArtifactEvidence.length}`,
    "- Candidate evidence files:",
    ...resultEntry.evidenceToList.map((artifact) => `  - ${artifact}`),
    "- Queue artifact evidence files:",
    ...resultEntry.queueArtifactEvidence.map((artifact) => `  - ${artifact}`),
    "",
    "Required fixtures from plan:",
    ...buildFixtureLines(manualCase, fixtureById),
    "",
    "Required execution steps from plan:",
    ...manualCase.steps.map((item, index) => `- TODO: S${index + 1}: ${item}`),
    "",
    "Expected results from plan:",
    ...manualCase.expectedResults.map((item, index) => `- TODO: R${index + 1}: ${item}`),
    "",
    "Required evidence from plan:",
    ...manualCase.requiredEvidence.map((item, index) => `- TODO: E${index + 1}: ${item}`),
    "",
    "Required outcome notes:",
    ...draftResult.requiredOutcomeNotes.map((item, index) => `- TODO: Q${index + 1}: ${item}`),
    "",
    "Observations:",
    "- TODO: replace this line with concrete native/manual observations before marking the case passed.",
    "",
  ].join("\n");
};

const parseCaseId = () => {
  const cliArg = process.argv.slice(2).find((arg) => arg.startsWith("--case-id="));
  const value = (process.env.CASE_ID || cliArg?.slice("--case-id=".length) || "").trim();
  if (!value) {
    return "";
  }
  assert(
    /^[a-z0-9_-]+$/.test(value),
    `CASE_ID must be a simple queue id: CASE_ID=${value}`,
  );
  return value;
};
const parseOptionalBooleanEnv = (name: "CAPTURE_VIDEO" | "CAPTURE_VALIDATE_ONLY" | "CAPTURE_TEMPLATES_ONLY") => {
  const value = process.env[name] ?? "";
  assert(
    value === "" || value === "0" || value === "1",
    `${name} must be unset, 0, or 1: ${name}=${value}`,
  );
  return value === "1";
};
const parseCaptureVideo = () => parseOptionalBooleanEnv("CAPTURE_VIDEO");
const parseValidateOnly = () => parseOptionalBooleanEnv("CAPTURE_VALIDATE_ONLY");
const parseCaptureVideoSeconds = () => {
  const value = process.env.CAPTURE_VIDEO_SECONDS ?? "";
  if (!value) {
    return 8;
  }
  assert(
    /^\d+$/.test(value),
    `CAPTURE_VIDEO_SECONDS must be an integer between 1 and 30: CAPTURE_VIDEO_SECONDS=${value}`,
  );
  const seconds = Number(value);
  assert(
    seconds >= 1 && seconds <= 30,
    `CAPTURE_VIDEO_SECONDS must be an integer between 1 and 30: CAPTURE_VIDEO_SECONDS=${value}`,
  );
  return seconds;
};

const runCommand = (command: string, args: string[], timeout = 15000): RunResult => {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout,
    env: {
      ...process.env,
      ANDROID_HOME: SDK_ROOT,
      ANDROID_SDK_ROOT: SDK_ROOT,
    },
  });

  return {
    command: commandString(command, args),
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
  };
};

const skippedCommandResult = (command: string, args: string[], reason: string): RunResult => ({
  command: `${commandString(command, args)} # skipped: ${reason}`,
  exitCode: null,
  signal: null,
  stdout: "",
  stderr: reason,
  stdoutTail: [],
  stderrTail: [reason],
});

const filteredLogcatResult = (args: string[], timeout = 15000): RunResult => {
  const result = runCommand(ADB, args, timeout);
  const stdout = result.stdout
    .split(/\r?\n/)
    .filter((line) => LOGCAT_FILTER.test(line))
    .join("\n");
  return {
    ...result,
    command: `${result.command} # filtered by verifier: ${LOGCAT_FILTER}`,
    stdout,
    stdoutTail: tail(stdout),
  };
};

const filteredOutputResult = (result: RunResult, filter: RegExp): RunResult => {
  const stdout = result.stdout
    .split(/\r?\n/)
    .filter((line) => filter.test(line))
    .join("\n");
  return {
    ...result,
    command: `${result.command} # filtered by verifier: ${filter}`,
    stdout,
    stdoutTail: tail(stdout),
  };
};

const headOutputResult = (result: RunResult, lines: number): RunResult => {
  const stdout = result.stdout.split(/\r?\n/).slice(0, lines).join("\n");
  return {
    ...result,
    command: `${result.command} # first ${lines} lines selected by verifier`,
    stdout,
    stdoutTail: tail(stdout),
  };
};

const runToFile = (command: string, args: string[], outputPath: string, timeout = 15000): RunResult => {
  const printableCommand = `${commandString(command, args)} > ${outputPath}`;
  try {
    const stdout = execFileSync(command, args, {
      cwd: process.cwd(),
      encoding: "buffer",
      timeout,
      env: {
        ...process.env,
        ANDROID_HOME: SDK_ROOT,
        ANDROID_SDK_ROOT: SDK_ROOT,
      },
      maxBuffer: 50 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    writeFileSync(outputPath, stdout);
    return {
      command: printableCommand,
      exitCode: 0,
      signal: null,
      stdout: "",
      stderr: "",
      stdoutTail: [],
      stderrTail: [],
    };
  } catch (error) {
    const result = error as {
      status?: number | null;
      signal?: NodeJS.Signals | null;
      stdout?: Buffer | string;
      stderr?: Buffer | string;
    };
    if (Buffer.isBuffer(result.stdout) && result.stdout.length > 0) {
      writeFileSync(outputPath, result.stdout);
    }
    const stdout = Buffer.isBuffer(result.stdout) ? result.stdout.toString("utf8") : (result.stdout ?? "");
    const stderr = Buffer.isBuffer(result.stderr) ? result.stderr.toString("utf8") : (result.stderr ?? "");
    return {
      command: printableCommand,
      exitCode: result.status ?? null,
      signal: result.signal ?? null,
      stdout,
      stderr,
      stdoutTail: tail(stdout),
      stderrTail: tail(stderr),
    };
  }
};

const captureHostEncodedVideoFallback = (
  selectedSerial: string,
  artifactStem: string,
  videoPath: string,
  captureVideoSeconds: number,
) => {
  const fallbackDir = path.join("/tmp", `bead-count-native-video-${process.pid}-${artifactStem}`);
  rmSync(fallbackDir, { recursive: true, force: true });
  mkdirSync(fallbackDir, { recursive: true });
  const frameCount = Math.max(2, Math.min(captureVideoSeconds, 8));
  const frameResults: Array<{ framePath: string; result: RunResult }> = [];
  for (let index = 0; index < frameCount; index += 1) {
    const framePath = path.join(fallbackDir, `frame-${String(index + 1).padStart(3, "0")}.png`);
    const result = runToFile(ADB, ["-s", selectedSerial, "exec-out", "screencap", "-p"], framePath, 10000);
    frameResults.push({ framePath, result });
    if (index < frameCount - 1) {
      spawnSync("sleep", ["1"], { cwd: process.cwd(), encoding: "utf8" });
    }
  }
  const ffmpegCommand = existsSync(FFMPEG) ? FFMPEG : "ffmpeg";
  const ffmpegResult = runCommand(
    ffmpegCommand,
    [
      "-y",
      "-framerate",
      "1",
      "-i",
      path.join(fallbackDir, "frame-%03d.png"),
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-vf",
      "scale=trunc(iw/2)*2:trunc(ih/2)*2",
      videoPath,
    ],
    30000,
  );
  rmSync(fallbackDir, { recursive: true, force: true });
  return { frameCount, frameResults, ffmpegResult };
};

const fileFingerprintLines = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  if (!existsSync(absolutePath)) {
    return ["outputBytes=0", "outputSha256=missing"];
  }
  return [`outputBytes=${statSync(absolutePath).size}`, `outputSha256=${sha256File(relativePath)}`];
};
const formatCommandArtifact = (lines: string[]) => `${lines.join("\n").replace(/\n+$/u, "")}\n`;

const shouldPreserveExistingNativeEvidenceArtifact = (filePath: string) =>
  nativeRerunGate.shouldRepeatBlockedNativeAttempts === false && existsSync(filePath);

const existingTemplateMatchesCurrentAppSource = (filePath: string) =>
  existsSync(filePath) &&
  readFileSync(filePath, "utf8").includes(`App source fingerprint: ${currentAppSourceFingerprint}`) &&
  readFileSync(filePath, "utf8").includes(`App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`);

const existingTemplateMatchesDraftPrompts = (filePath: string, draftResult: ManualResultDraft["results"][number]) => {
  if (!existsSync(filePath)) {
    return false;
  }
  const templateText = readFileSync(filePath, "utf8");
  return draftResult.requiredOutcomeNotes.every((item, index) => templateText.includes(`- TODO: Q${index + 1}: ${item}`));
};
const existingTemplateMatchesResultEntryGuidance = (
  filePath: string,
  readyForResultEntry: string,
  candidateBlockedReason: string,
) => {
  if (!existsSync(filePath)) {
    return false;
  }
  const templateText = readFileSync(filePath, "utf8");
  return (
    templateText.includes(`- Ready for result entry: ${readyForResultEntry}`) &&
    templateText.includes(`- Candidate checks blocked while case reports: ${readyForResultEntry}`) &&
    templateText.includes(`- Candidate blocked reason: ${candidateBlockedReason}`)
  );
};

const writeCaptureProvenance = (
  artifactStem: string,
  details: {
    selectedCaseId: string;
    captureLabel: string;
    selectedSerial: string;
    adbDevices: AdbDevice[];
    packageInstalled: boolean;
    mainActivityForeground: boolean;
    captureReady: boolean;
    capturedArtifacts: Record<string, string>;
  },
) => {
  const relativePath = path.join("docs", "test-cases", "native-device-evidence", `${artifactStem}-capture-provenance.txt`);
  const absolutePath = path.join(process.cwd(), relativePath);
  const sourceSnapshots = buildSourceSnapshots();
  writeFileSync(
    absolutePath,
    [
      `Case: ${details.selectedCaseId}`,
      `Capture label: ${details.captureLabel}`,
      `Captured at: ${new Date().toISOString()}`,
      `Selected adb serial: ${details.selectedSerial}`,
      `Package: ${PACKAGE_NAME}`,
      `Package installed: ${details.packageInstalled ? "yes" : "no"}`,
      `Main activity foreground: ${details.mainActivityForeground ? "yes" : "no"}`,
      `Capture ready: ${details.captureReady ? "yes" : "no"}`,
      `App source fingerprint: ${currentAppSourceFingerprint}`,
      `App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`,
      "ADB devices:",
      ...(details.adbDevices.length > 0 ? details.adbDevices.map((device) => `- ${device.raw}`) : ["- none"]),
      "Capture helper source snapshots:",
      ...sourceSnapshots.map((snapshot) => `- ${snapshot.file}: ${snapshot.sha256}`),
      "Captured artifact references:",
      ...Object.entries(details.capturedArtifacts).map(([key, value]) => `- ${key}: ${value}`),
      "",
      "Boundary: this provenance file records capture context only. It is not manual/native completion evidence by itself.",
      "",
    ].join("\n"),
  );
  return relativePath;
};

const writeCommand = (fileName: string, result: RunResult, extraLines: string[] = []) => {
  const filePath = path.join(DEVICE_EVIDENCE_DIR, fileName);
  if (shouldPreserveExistingNativeEvidenceArtifact(filePath)) {
    return path.relative(process.cwd(), filePath);
  }
  writeFileSync(
    filePath,
    formatCommandArtifact([
      `$ ${result.command}`,
      `exitCode=${result.exitCode ?? "null"}`,
      `signal=${result.signal ?? "null"}`,
      ...extraLines,
      "",
      "stdout:",
      result.stdout.trim(),
      "",
      "stderr:",
      result.stderr.trim(),
    ]),
  );
  return path.relative(process.cwd(), filePath);
};

const parseAdbDevices = (output: string) =>
  output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("List of devices"))
    .map((line) => {
      const [serial = "unknown", state = "unknown"] = line.split(/\s+/);
      return { serial, state, raw: line };
    });

const pngArtifact = (relativePath: string): PngArtifact => {
  const absolutePath = path.join(process.cwd(), relativePath);
  if (!existsSync(absolutePath)) {
    return { path: relativePath, present: false, bytes: 0, validPng: false };
  }

  const bytes = readFileSync(absolutePath);
  const validPng =
    bytes.length >= 24 &&
    bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE) &&
    bytes.subarray(12, 16).toString("ascii") === "IHDR";
  if (!validPng) {
    return {
      path: relativePath,
      present: true,
      bytes: statSync(absolutePath).size,
      validPng: false,
    };
  }

  return {
    path: relativePath,
    present: true,
    bytes: statSync(absolutePath).size,
    validPng: true,
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
};

const pngIsSubstantive = (artifact?: PngArtifact) =>
  Boolean(artifact?.present && artifact.validPng && artifact.bytes > 1024 && (artifact.width ?? 0) > 0 && (artifact.height ?? 0) > 0);

const videoArtifact = (relativePath: string): VideoArtifact => {
  const absolutePath = path.join(process.cwd(), relativePath);
  if (!existsSync(absolutePath)) {
    return { path: relativePath, present: false, bytes: 0, validMp4: false };
  }

  const bytes = readFileSync(absolutePath);
  return {
    path: relativePath,
    present: true,
    bytes: statSync(absolutePath).size,
    validMp4: bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp",
  };
};

const videoIsSubstantive = (artifact?: VideoArtifact) => Boolean(artifact?.present && artifact.validMp4 && artifact.bytes > 1024);

const uiHierarchyArtifact = (relativePath: string): UiHierarchyArtifact => {
  const absolutePath = path.join(process.cwd(), relativePath);
  if (!existsSync(absolutePath)) {
    return { path: relativePath, present: false, bytes: 0, validXml: false };
  }

  const text = readFileSync(absolutePath, "utf8");
  const nodeCount = (text.match(/<node\b/g) ?? []).length;
  const textLikeAttributeCount = (text.match(/\b(?:text|content-desc|resource-id)="[^"]+"/g) ?? []).length;
  return {
    path: relativePath,
    present: true,
    bytes: statSync(absolutePath).size,
    validXml: /^\s*<\?xml\b/.test(text) && /<hierarchy\b/.test(text) && nodeCount > 0,
    nodeCount,
    textLikeAttributeCount,
  };
};

const uiHierarchyIsSubstantive = (artifact?: UiHierarchyArtifact) =>
  Boolean(artifact?.present && artifact.validXml && artifact.bytes > 256 && (artifact.nodeCount ?? 0) > 0);

const textArtifact = (relativePath: string): TextArtifact => {
  const absolutePath = path.join(process.cwd(), relativePath);
  if (!existsSync(absolutePath)) {
    return { path: relativePath, present: false, bytes: 0, nonblank: false };
  }

  const text = readFileSync(absolutePath, "utf8");
  return {
    path: relativePath,
    present: true,
    bytes: statSync(absolutePath).size,
    nonblank: text.trim().length > 0,
  };
};

const performanceIsSubstantive = (artifact?: TextArtifact) =>
  Boolean(artifact?.present && artifact.nonblank && artifact.bytes > 128);

assert(existsSync(PLAN_PATH), "manual-native-plan.json is missing");
assert(existsSync(PLAN_REPORT_PATH), "manual-native-plan-report.json is missing");
assert(existsSync(NATIVE_UNBLOCKER_REPORT_PATH), "native-unblocker-report.json is missing");
assert(existsSync(NATIVE_TARGET_SIGNAL_REPORT_PATH), "native-target-signal-report.json is missing");
const plan = readJson<ManualPlan>(PLAN_PATH);
const draftResultFile = readJson<ManualResultDraft>(DRAFT_RESULT_PATH);
const evidenceGapsReport = existsSync(EVIDENCE_GAPS_REPORT_PATH)
  ? readJson<NativeManualEvidenceGapsReport>(EVIDENCE_GAPS_REPORT_PATH)
  : null;
const manualPlanReport = readJson<ManualPlanReport>(PLAN_REPORT_PATH);
const nativeUnblockerReport = readJson<NativeUnblockerReport>(NATIVE_UNBLOCKER_REPORT_PATH);
const nativeTargetSignalReport = readJson<NativeTargetSignalReport>(NATIVE_TARGET_SIGNAL_REPORT_PATH);
const nativeRerunGate = nativeTargetSignalReport.rerunGate;
const manualPlanReportGate: ManualPlanReportGate = {
  path: path.relative(process.cwd(), PLAN_REPORT_PATH),
  appSourceFingerprint: manualPlanReport.appSourceFingerprint,
  sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
};
assert.equal(plan.schemaVersion, 1, "manual plan schema version changed unexpectedly");
assert(plan.cases.length >= 7, "manual plan must cover all native/manual cases");
assert(plan.cases.every((manualCase) => manualCase.required), "every native/manual case must remain required");
assert.deepEqual(
  appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native case capture app source fingerprint must match manual-native-plan-report.json",
);
assert(
  manualPlanReportGate.sourceSnapshotsCurrent,
  "native case capture requires current manual-native-plan-report.json source snapshots before collecting evidence",
);
assert.equal(nativeUnblockerReport.passed, true, "native case capture requires a passing native unblocker report");
assert.equal(nativeTargetSignalReport.passed, true, "native case capture requires a passing native target signal report");
assert.equal(
  nativeTargetSignalReport.mirrorsNativeUnblocker,
  true,
  "native case capture requires native target signal report to mirror the native unblocker gate",
);
assert.deepEqual(
  nativeTargetSignalReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native case capture requires target-signal and unblocker rerun gates to match before collecting evidence",
);
assert.equal(
  nativeRerunGate.shouldRepeatBlockedNativeAttempts,
  nativeRerunGate.status === "native_target_signal_available",
  "native case capture rerun flag must follow current target availability",
);
assert(
  nativeRerunGate.status === "native_target_signal_available"
    ? /native\/manual capture sequence can be attempted/.test(nativeRerunGate.reason)
    : /Do not repeat prior blocked/.test(nativeRerunGate.reason),
  "native case capture requires a rerun gate reason that matches current target availability",
);

const manualCaseIds = plan.cases.map((manualCase) => manualCase.id);
const manualCaseById = new Map(plan.cases.map((manualCase) => [manualCase.id, manualCase]));
const fixtureById = new Map(plan.fixtures.map((fixture) => [fixture.id, fixture]));
const draftResultByCase = new Map(draftResultFile.results.map((result) => [result.caseId, result]));
const evidenceGapByCase = new Map((evidenceGapsReport?.caseGaps ?? []).map((caseGap) => [caseGap.id, caseGap]));
const completionBlockersCoveredWhenPassedByCase = new Map(
  plan.cases.map((manualCase) => [
    manualCase.id,
    Object.entries(completionBlockerCaseIdsByRequirement)
      .filter(([, caseIds]) => caseIds.includes(manualCase.id))
      .map(([requirement]) => requirement),
  ]),
);
const selectedCaseId = parseCaseId();
if (selectedCaseId) {
  assert(manualCaseIds.includes(selectedCaseId), `unknown CASE_ID: ${selectedCaseId}`);
}

mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });

const captureLabel = parseCaptureLabel();
const captureVideo = parseCaptureVideo();
const validateOnly = parseValidateOnly();
const templatesOnly = parseOptionalBooleanEnv("CAPTURE_TEMPLATES_ONLY");
if (selectedCaseId) {
  const validLabels = captureLabelsByCase[selectedCaseId] ?? [];
  assert(
    validLabels.includes(captureLabel),
    `unknown CAPTURE_LABEL for ${selectedCaseId}: ${captureLabel}. Valid labels: ${validLabels.join(", ")}`,
  );
  assert(
    !captureCommandNeedsVideo(selectedCaseId, captureLabel) || captureVideo,
    `CAPTURE_VIDEO=1 is required for ${selectedCaseId}/${captureLabel}`,
  );
}
if (validateOnly) {
  console.log(`Native rerun gate: ${nativeRerunGate.status}`);
  console.log(`Repeat blocked native attempts: ${String(nativeRerunGate.shouldRepeatBlockedNativeAttempts)}`);
  console.log(`Native rerun gate reason: ${nativeRerunGate.reason}`);
  console.log("Acceptable new native target signals:");
  for (const signal of nativeRerunGate.acceptableNewSignals) {
    console.log(`- ${signal}`);
  }
  console.log(`Native case evidence capture parameters valid: ${selectedCaseId || "no-case"}/${captureLabel}.`);
  process.exit(0);
}
const captureVideoSeconds = parseCaptureVideoSeconds();
const writeNotesTemplate = (manualCase: ManualCase) => {
  const notesPath = path.join(DEVICE_EVIDENCE_DIR, `${manualCase.id}-notes.template.txt`);
  const representativeLabel = representativeCaptureLabelByCase[manualCase.id];
  assert(representativeLabel, `${manualCase.id} is missing a representative capture label`);
  const draftResult = draftResultByCase.get(manualCase.id);
  assert(draftResult, `${manualCase.id} is missing from manual native result draft`);
  const canonicalNotesFile = canonicalNotesFileForCase(manualCase.id);
  const readyForResultEntry =
    evidenceGapByCase.get(manualCase.id)?.readyForResultEntry ??
    (draftResult.evidence.every(artifactReadyInRepo)
      ? "needs_manual_observations_and_candidate_apply"
      : "missing_evidence_files");
  const candidateBlockedReason = `Candidate init, readiness, and apply are blocked for ${manualCase.id} until every listed capture artifact exists and ${canonicalNotesFile} is completed.`;
  if (
    shouldPreserveExistingNativeEvidenceArtifact(notesPath) &&
    existingTemplateMatchesCurrentAppSource(notesPath) &&
    existingTemplateMatchesDraftPrompts(notesPath, draftResult) &&
    existingTemplateMatchesResultEntryGuidance(notesPath, readyForResultEntry, candidateBlockedReason)
  ) {
    return path.relative(process.cwd(), notesPath);
  }
  writeFileSync(notesPath, buildNotesTemplate(manualCase, representativeLabel, fixtureById));
  return path.relative(process.cwd(), notesPath);
};
const commandExamples = Object.fromEntries(
  manualCaseIds.map((caseId) => [caseId, buildCaptureCommand(caseId, representativeCaptureLabelByCase[caseId])]),
);
const captureCommands = Object.fromEntries(
  manualCaseIds.map((caseId) => [
    caseId,
    (captureLabelsByCase[caseId] ?? []).map((label) => buildCaptureCommand(caseId, label)),
  ]),
);
const notesTemplates = Object.fromEntries(plan.cases.map((manualCase) => [manualCase.id, writeNotesTemplate(manualCase)]));
if (templatesOnly) {
  console.log(`Native case evidence notes templates refreshed: ${Object.keys(notesTemplates).length} templates.`);
  process.exit(0);
}

const nativeCaptureRerunGateOpen = nativeRerunGate.shouldRepeatBlockedNativeAttempts;
const nativeCaptureRerunGateClosedReason =
  "Native rerun gate is closed; adb-backed native case capture is blocked until a new native target signal is available.";
const adbExists = existsSync(ADB);
const adbDevicesResult = nativeCaptureRerunGateOpen
  ? runCommand(ADB, ["devices", "-l"])
  : skippedCommandResult(ADB, ["devices", "-l"], nativeCaptureRerunGateClosedReason);
const adbDevices = parseAdbDevices(adbDevicesResult.stdout);
const onlineDevices = adbDevices.filter((device) => device.state === "device");
const selectedSerial = process.env.ANDROID_SERIAL || onlineDevices[0]?.serial || "";
const adbDevicesArtifact = writeCommand("adb-devices.txt", adbDevicesResult);

const baseReport = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  appSourceFingerprint,
  manualPlanReport: manualPlanReportGate,
  passed: true,
  plan: path.relative(process.cwd(), PLAN_PATH),
  caseCount: plan.cases.length,
  selectedCaseId,
  captureLabel,
  rerunGate: nativeRerunGate,
  runtimeRerunGate: {
    report: path.relative(process.cwd(), NATIVE_TARGET_SIGNAL_REPORT_PATH),
    commandBeforeExecution: "npm run test:native-target-signal",
    field: "rerunGate.shouldRepeatBlockedNativeAttempts",
    mirrorsNativeUnblocker: nativeTargetSignalReport.mirrorsNativeUnblocker,
    behavior:
      "native case capture reads the current native target signal report at execution time instead of relying on a stale native-unblocker gate snapshot",
  },
  androidSdk: {
    root: SDK_ROOT,
    rootSource: resolvedSdk.source,
    defaultRoot: DEFAULT_SDK_ROOT,
    adbPath: ADB,
    adbExists,
  },
  adb: {
    adbExists,
    devices: adbDevices,
    onlineDeviceCount: onlineDevices.length,
    selectedSerial,
    commandArtifact: adbDevicesArtifact,
  },
  app: {
    packageName: PACKAGE_NAME,
    packageInstalled: false,
    mainActivityForeground: false,
    focusArtifacts: [],
  },
  commandExamples,
  captureCommands,
  notesTemplates,
  capturedArtifacts: {
    adbDevices: adbDevicesArtifact,
  },
  manualCasesStillRequired: true,
  completionBoundary: {
    isCompletionEvidence: false,
    resultEntryAidOnly: false,
    connectsToDevice: false,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil: nativeManualCompletionBlockedUntil,
  },
  limitation:
    "This helper captures current-device artifacts for a named manual case only. It does not execute native picker, document picker, share-sheet, gesture, responsiveness, or visual-review workflows, and it never marks manual-native-results.json cases as passed.",
};

let report: NativeCaseEvidenceCaptureReport;

if (!selectedCaseId) {
  report = {
    ...baseReport,
    status: "not_requested",
    assessment: {
      captureReady: false,
      result: "no_case_selected_for_native_case_capture",
      reason:
        "No CASE_ID was provided. The helper validated manual case ids and command examples without collecting case-specific evidence.",
    },
  };
} else if (!nativeCaptureRerunGateOpen) {
  report = {
    ...baseReport,
    status: "blocked",
    assessment: {
      captureReady: false,
      result: "native_rerun_gate_closed_for_case_capture",
      reason: `${nativeCaptureRerunGateClosedReason} ${nativeRerunGate.reason}`,
    },
  };
} else if (!selectedSerial) {
  report = {
    ...baseReport,
    status: "blocked",
    assessment: {
      captureReady: false,
      result: "no_adb_device_online_for_native_case_capture",
      reason: "No adb device is currently online, so case-specific native evidence cannot be captured from this workstation.",
    },
  };
} else {
  const shellArgs = (...args: string[]) => ["-s", selectedSerial, "shell", ...args];
  const packagePath = runCommand(ADB, shellArgs("pm", "path", PACKAGE_NAME), 15000);
  const currentFocus = filteredOutputResult(runCommand(ADB, ["-s", selectedSerial, "shell", "dumpsys", "window"], 15000), FOCUS_FILTER);
  const topActivity = headOutputResult(runCommand(ADB, ["-s", selectedSerial, "shell", "dumpsys", "activity", "top"], 15000), 120);
  const logcat = filteredLogcatResult(["-s", selectedSerial, "logcat", "-d", "-t", "300"], 15000);
  const artifactStem = buildArtifactStem(selectedCaseId, captureLabel);
  const screenshotPath = path.join(DEVICE_EVIDENCE_DIR, `${artifactStem}.png`);
  const screenshotResult = runToFile(ADB, ["-s", selectedSerial, "exec-out", "screencap", "-p"], screenshotPath, 20000);
  const screenshotRelativePath = path.relative(process.cwd(), screenshotPath);
  const screenshot = pngArtifact(screenshotRelativePath);
  const deviceUiHierarchyPath = `/sdcard/Download/bead-count-test-fixtures/${artifactStem}-ui.xml`;
  const uiHierarchyPath = path.join(DEVICE_EVIDENCE_DIR, `${artifactStem}-ui.xml`);
  const uiHierarchyRelativePath = path.relative(process.cwd(), uiHierarchyPath);
  runCommand(ADB, shellArgs("rm", "-f", deviceUiHierarchyPath), 5000);
  const uiDumpResult = runCommand(ADB, ["-s", selectedSerial, "shell", "uiautomator", "dump", deviceUiHierarchyPath], 15000);
  const uiPullResult =
    uiDumpResult.exitCode === 0
      ? runCommand(ADB, ["-s", selectedSerial, "pull", deviceUiHierarchyPath, uiHierarchyRelativePath], 15000)
      : {
          command: commandString(ADB, ["-s", selectedSerial, "pull", deviceUiHierarchyPath, uiHierarchyRelativePath]),
          exitCode: null,
          signal: null,
          stdout: "",
          stderr: "Skipped because uiautomator dump did not exit successfully.",
          stdoutTail: [],
          stderrTail: ["Skipped because uiautomator dump did not exit successfully."],
        };
  const uiHierarchy = uiHierarchyArtifact(uiHierarchyRelativePath);
  const gfxinfoResult = runCommand(ADB, shellArgs("dumpsys", "gfxinfo", PACKAGE_NAME), 15000);
  let video: VideoArtifact | undefined;
  let videoStatusArtifact: string | undefined;
  let videoArtifactPath: string | undefined;
  if (captureVideo) {
    const deviceVideoPath = `/sdcard/Download/bead-count-test-fixtures/${artifactStem}.mp4`;
    const videoPath = path.join(DEVICE_EVIDENCE_DIR, `${artifactStem}.mp4`);
    const videoRelativePath = path.relative(process.cwd(), videoPath);
    try {
      unlinkSync(videoPath);
    } catch {
      // The target file usually does not exist before capture.
    }
    runCommand(ADB, shellArgs("rm", "-f", deviceVideoPath), 5000);
    const screenrecordResult = runCommand(
      ADB,
      ["-s", selectedSerial, "shell", "screenrecord", "--time-limit", String(captureVideoSeconds), deviceVideoPath],
      (captureVideoSeconds + 10) * 1000,
    );
    const pullResult =
      screenrecordResult.exitCode === 0
        ? runCommand(ADB, ["-s", selectedSerial, "pull", deviceVideoPath, videoRelativePath], 30000)
        : {
            command: commandString(ADB, ["-s", selectedSerial, "pull", deviceVideoPath, videoRelativePath]),
            exitCode: null,
            signal: null,
            stdout: "",
            stderr: "Skipped because screenrecord did not exit successfully.",
            stdoutTail: [],
            stderrTail: ["Skipped because screenrecord did not exit successfully."],
          };
    const shouldUseHostEncodedFallback =
      !existsSync(videoPath) || statSync(videoPath).size === 0 || pullResult.exitCode !== 0;
    const hostEncodedFallback = shouldUseHostEncodedFallback
      ? captureHostEncodedVideoFallback(selectedSerial, artifactStem, videoPath, captureVideoSeconds)
      : null;
    video = videoArtifact(videoRelativePath);
    videoArtifactPath = videoRelativePath;
    videoStatusArtifact = writeCommand(
      `${artifactStem}-screenrecord-status.txt`,
      screenrecordResult,
      [
        `$ ${pullResult.command}`,
        `pullExitCode=${pullResult.exitCode ?? "null"}`,
        `pullSignal=${pullResult.signal ?? "null"}`,
        ...(hostEncodedFallback
          ? [
              "hostEncodedFallback=used",
              `hostEncodedFallbackFrameCount=${hostEncodedFallback.frameCount}`,
              ...hostEncodedFallback.frameResults.flatMap(({ framePath, result }, index) => [
                `$ ${result.command}`,
                `frameIndex=${index + 1}`,
                `framePath=${framePath}`,
                `frameExitCode=${result.exitCode ?? "null"}`,
                `frameSignal=${result.signal ?? "null"}`,
              ]),
              `$ ${hostEncodedFallback.ffmpegResult.command}`,
              `hostFfmpegExitCode=${hostEncodedFallback.ffmpegResult.exitCode ?? "null"}`,
              `hostFfmpegSignal=${hostEncodedFallback.ffmpegResult.signal ?? "null"}`,
            ]
          : ["hostEncodedFallback=not_used"]),
        ...fileFingerprintLines(videoRelativePath),
        "",
        "pull stdout:",
        pullResult.stdout.trim(),
        "",
        "pull stderr:",
        pullResult.stderr.trim(),
        ...(hostEncodedFallback
          ? [
              "",
              "fallback ffmpeg stdout:",
              hostEncodedFallback.ffmpegResult.stdout.trim(),
              "",
              "fallback ffmpeg stderr:",
              hostEncodedFallback.ffmpegResult.stderr.trim(),
            ]
          : []),
      ],
    );
  }
  const packageInstalled = /^package:/m.test(packagePath.stdout);
  const mainActivityForeground = currentFocus.stdout.includes(PACKAGE_NAME) || topActivity.stdout.includes(PACKAGE_NAME);
  const foregroundAccepted =
    mainActivityForeground || captureAllowsExternalForeground(selectedCaseId, captureLabel, currentFocus.stdout, topActivity.stdout);
  const performanceArtifact = writeCommand(`${artifactStem}-gfxinfo.txt`, gfxinfoResult);
  const performance = textArtifact(performanceArtifact);
  const captureReady =
    packageInstalled &&
    foregroundAccepted &&
    pngIsSubstantive(screenshot) &&
    uiHierarchyIsSubstantive(uiHierarchy) &&
    (selectedCaseId !== "native-runtime-responsiveness" || performanceIsSubstantive(performance)) &&
    (!captureVideo || videoIsSubstantive(video));
  const caseArtifactsBase = {
    adbDevices: adbDevicesArtifact,
    notesTemplate: notesTemplates[selectedCaseId],
    packagePath: writeCommand(`${artifactStem}-pm-path.txt`, packagePath),
    currentFocus: writeCommand(`${artifactStem}-focus.txt`, currentFocus),
    topActivity: writeCommand(`${artifactStem}-activity-top.txt`, topActivity),
    logcat: writeCommand(`${artifactStem}-logcat.txt`, logcat),
    screenshotStatus: writeCommand(
      `${artifactStem}-screenshot-status.txt`,
      screenshotResult,
      fileFingerprintLines(screenshotRelativePath),
    ),
    screenshot: screenshotRelativePath,
    uiHierarchyStatus: writeCommand(
      `${artifactStem}-ui-hierarchy-status.txt`,
      uiDumpResult,
      [
        `$ ${uiPullResult.command}`,
        `pullExitCode=${uiPullResult.exitCode ?? "null"}`,
        `pullSignal=${uiPullResult.signal ?? "null"}`,
        ...fileFingerprintLines(uiHierarchyRelativePath),
        "",
        "pull stdout:",
        uiPullResult.stdout.trim(),
        "",
        "pull stderr:",
        uiPullResult.stderr.trim(),
      ],
    ),
    uiHierarchy: uiHierarchyRelativePath,
    performance: performanceArtifact,
    ...(videoArtifactPath ? { video: videoArtifactPath } : {}),
    ...(videoStatusArtifact ? { videoStatus: videoStatusArtifact } : {}),
  };
  const captureProvenance = writeCaptureProvenance(artifactStem, {
    selectedCaseId,
    captureLabel,
    selectedSerial,
    adbDevices,
    packageInstalled,
    mainActivityForeground,
    captureReady,
    capturedArtifacts: caseArtifactsBase,
  });
  const caseArtifacts = {
    ...caseArtifactsBase,
    captureProvenance,
  };

  report = {
    ...baseReport,
    status: captureReady ? "captured" : "blocked",
    app: {
      packageName: PACKAGE_NAME,
      packageInstalled,
      mainActivityForeground,
      focusArtifacts: [caseArtifacts.currentFocus, caseArtifacts.topActivity],
    },
    capturedArtifacts: caseArtifacts,
    screenshot,
    uiHierarchy,
    performance,
    video,
    assessment: {
      captureReady,
      result: captureReady
        ? "native_case_evidence_captured_manual_result_still_required"
        : !packageInstalled
          ? "adb_device_online_but_app_package_not_installed_for_case_capture"
          : !foregroundAccepted
            ? "adb_device_online_but_app_not_foreground_for_case_capture"
          : "adb_device_online_but_case_screenshot_invalid",
      reason: captureReady
        ? `Captured current-device evidence for ${selectedCaseId}. The tester must still execute the manual steps, write observations in ${suggestedCandidateFile}, run readiness, and apply the candidate so the helper writes ${liveManualResultFile}.`
        : !packageInstalled
          ? `A native target is online (${selectedSerial}), but ${PACKAGE_NAME} is not installed.`
          : !foregroundAccepted
            ? `A native target is online (${selectedSerial}) and ${PACKAGE_NAME} is installed, but the expected app or system UI is not foregrounded for ${selectedCaseId}/${captureLabel} capture.`
          : captureVideo && !videoIsSubstantive(video)
            ? `A native target is online (${selectedSerial}), but the collected ${selectedCaseId} screenrecord is not a valid substantive MP4.`
            : !uiHierarchyIsSubstantive(uiHierarchy)
              ? `A native target is online (${selectedSerial}), but the collected ${selectedCaseId} UI hierarchy XML is not valid or substantive.`
              : selectedCaseId === "native-runtime-responsiveness" && !performanceIsSubstantive(performance)
                ? `A native target is online (${selectedSerial}), but the collected ${selectedCaseId} gfxinfo performance evidence is not substantive.`
              : `A native target is online (${selectedSerial}), but the collected ${selectedCaseId} screenshot is not a valid substantive PNG.`,
    },
  };
}

assert.equal(report.passed, true, "native case evidence capture report must pass");
assert.equal(report.plan, "docs/test-cases/manual-native-plan.json", "native case capture plan path changed unexpectedly");
assert.equal(report.caseCount, plan.cases.length, "native case capture case count mismatch");
assert.deepEqual(report.rerunGate, nativeTargetSignalReport.rerunGate, "native case capture report rerun gate must match native target signal report");
assert.deepEqual(report.rerunGate, nativeUnblockerReport.rerunGate, "native case capture report rerun gate must match native unblocker report");
assert.equal(
  report.rerunGate.shouldRepeatBlockedNativeAttempts,
  report.rerunGate.status === "native_target_signal_available",
  "native case capture report rerun flag must follow current target availability",
);
assert.deepEqual(
  report.runtimeRerunGate,
  {
    report: "docs/test-cases/native-target-signal-report.json",
    commandBeforeExecution: "npm run test:native-target-signal",
    field: "rerunGate.shouldRepeatBlockedNativeAttempts",
    mirrorsNativeUnblocker: true,
    behavior:
      "native case capture reads the current native target signal report at execution time instead of relying on a stale native-unblocker gate snapshot",
  },
  "native case capture report must expose the runtime target-signal gate",
);
assert.deepEqual(
  report.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native case capture report app source fingerprint must match manual plan report",
);
assert.deepEqual(
  report.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native case capture report must expose the current manual plan report gate",
);
assert.equal(report.androidSdk.adbExists, true, "native case evidence capture must find the configured adb binary");
assert(
  ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.androidSdk.rootSource),
  "native case evidence capture must record the Android SDK root source",
);
assert.equal(
  report.androidSdk.defaultRoot,
  DEFAULT_SDK_ROOT,
  "native case evidence capture must record the default Android SDK root",
);
assert.equal(report.adb.adbExists, true, "native case evidence capture must find adb");
assert.equal(Object.keys(report.commandExamples).length, plan.cases.length, "native case capture must include every case command");
assert.equal(Object.keys(report.captureCommands).length, plan.cases.length, "native case capture must include every case command list");
for (const caseId of manualCaseIds) {
  assert(report.commandExamples[caseId]?.includes(`CASE_ID=${caseId}`), `${caseId} command example must set CASE_ID`);
  assert(
    report.commandExamples[caseId]?.includes("npm run test:native-case-evidence"),
    `${caseId} command example must use the npm capture script`,
  );
  assert(captureLabelsByCase[caseId]?.length > 0, `${caseId} must have capture labels`);
  assert.deepEqual(
    report.captureCommands[caseId],
    captureLabelsByCase[caseId].map((label) => buildCaptureCommand(caseId, label)),
    `${caseId} capture commands must cover every required capture label`,
  );
  assert(
    report.captureCommands[caseId].includes(report.commandExamples[caseId]),
    `${caseId} command example must come from the full capture command list`,
  );
  for (const command of report.captureCommands[caseId]) {
    assert(command.includes(`CASE_ID=${caseId}`), `${caseId} capture command must set CASE_ID`);
    assert(command.includes("CAPTURE_LABEL="), `${caseId} capture command must set CAPTURE_LABEL`);
    assert(command.includes("npm run test:native-case-evidence"), `${caseId} capture command must use the npm capture script`);
  }
  if (caseId === "human-visual-review") {
    for (const label of captureLabelsByCase[caseId]) {
      assert.equal(
        buildArtifactStem(caseId, label),
        label,
        `${caseId} visual-review capture label must map to the draft evidence filename stem`,
      );
    }
  }
  assert(report.notesTemplates[caseId], `${caseId} must have a notes template path or placeholder`);
  assert(!path.isAbsolute(report.notesTemplates[caseId]), `${caseId} notes template path must be repo-relative`);
  assert(
    report.notesTemplates[caseId].endsWith(`${caseId}-notes.template.txt`),
    `${caseId} notes template must remain separate from passed notes evidence`,
  );
  assert(existsSync(path.join(process.cwd(), report.notesTemplates[caseId])), `${caseId} notes template was not written`);
  const templateText = readFileSync(path.join(process.cwd(), report.notesTemplates[caseId]), "utf8");
  assert(templateText.includes("Do not list this template as passed evidence"), `${caseId} notes template must keep evidence boundary explicit`);
  assert(templateText.includes("Evidence reviewed:"), `${caseId} notes template must include evidence reviewed summary`);
  assert(templateText.includes("Reviewed evidence files:"), `${caseId} notes template must include reviewed evidence section`);
  assert(
    templateText.includes("readiness only accepts non-TODO reviewed evidence paths"),
    `${caseId} notes template must explain that reviewed evidence TODO paths are prompts only`,
  );
  assert(templateText.includes("ISO timestamp"), `${caseId} notes template must request an ISO-like execution timestamp`);
  assert(templateText.includes("Android OS version"), `${caseId} notes template must request native OS version`);
  assert(templateText.includes("SDK level"), `${caseId} notes template must request native SDK level`);
  assert(templateText.includes("adb serial"), `${caseId} notes template must request the adb serial`);
  assert(
    templateText.includes("app package com.anonymous.bead_count"),
    `${caseId} notes template must request the app package name`,
  );
  assert(templateText.includes("App build/source revision:"), `${caseId} notes template must request app build/source revision`);
  assert(templateText.includes("App source fingerprint:"), `${caseId} notes template must request app source fingerprint`);
  assert(
    templateText.includes(`App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`),
    `${caseId} notes template must request app source fingerprint files`,
  );
  assert(templateText.includes("Representative capture command:"), `${caseId} notes template must include representative capture command guidance`);
  assert(
    templateText.includes(report.commandExamples[caseId]),
    `${caseId} notes template must include the representative capture command`,
  );
  assert(templateText.includes("All capture commands for this case:"), `${caseId} notes template must include all capture command guidance`);
  for (const command of report.captureCommands[caseId]) {
    assert(templateText.includes(command), `${caseId} notes template must include capture command: ${command}`);
  }
  assert(templateText.includes("Expected capture artifacts by label:"), `${caseId} notes template must include expected artifact guidance`);
  for (const label of captureLabelsByCase[caseId]) {
    assert(templateText.includes(`- ${label}:`), `${caseId} notes template must include artifact label: ${label}`);
    for (const artifact of buildExpectedArtifactsForCapture(caseId, label)) {
      assert(templateText.includes(artifact), `${caseId} notes template must include expected artifact: ${artifact}`);
    }
  }
  assert(templateText.includes("E1:"), `${caseId} notes template must include E-numbered required evidence prompts`);
  assert(templateText.includes("S1:"), `${caseId} notes template must include S-numbered step prompts`);
  assert(templateText.includes("R1:"), `${caseId} notes template must include R-numbered expected result prompts`);
  assert(templateText.includes("Q1:"), `${caseId} notes template must include Q-numbered required outcome-note prompts`);
  assert(templateText.includes(`${caseId}-notes.txt`), `${caseId} notes template must point to the passed notes evidence name`);
}
assert.equal(report.manualCasesStillRequired, true, "native case capture must not replace manual native cases");
assert.equal(report.completionBoundary.isCompletionEvidence, false, "native case capture must not be completion evidence");
assert.equal(report.completionBoundary.executesNativeManualCases, false, "native case capture must not claim native/manual execution");
assert.equal(report.completionBoundary.collectsNativeEvidence, false, "native case capture must not claim completed evidence collection");
assert(
  /does not execute native picker/.test(report.limitation) && /never marks manual-native-results\.json cases as passed/.test(report.limitation),
  "native case capture limitation must keep manual execution gap explicit",
);
assert(
  !report.assessment.reason.includes("update manual-native-results.json") &&
    (report.status !== "captured" ||
      (report.assessment.reason.includes(suggestedCandidateFile) &&
        report.assessment.reason.includes("run readiness") &&
        report.assessment.reason.includes(`helper writes ${liveManualResultFile}`))),
  "native case capture success guidance must route result entry through the completed candidate and apply helper",
);
if (report.status === "captured") {
  assert(report.selectedCaseId, "captured native case evidence must record a case id");
  assert.equal(report.app.packageInstalled, true, "captured native case evidence must have app package installed");
  assert.equal(report.app.focusArtifacts.length, 2, "captured native case evidence must include focus and activity artifacts");
  assert(
    report.app.mainActivityForeground ||
      captureAllowsExternalForeground(
        report.selectedCaseId,
        report.captureLabel,
        readFileSync(path.join(process.cwd(), report.app.focusArtifacts[0]), "utf8"),
        readFileSync(path.join(process.cwd(), report.app.focusArtifacts[1]), "utf8"),
      ),
    "captured native case evidence must have app foregrounded or an allowed system UI foregrounded",
  );
  for (const focusArtifact of report.app.focusArtifacts) {
    assert(existsSync(path.join(process.cwd(), focusArtifact)), `captured native case focus artifact is missing: ${focusArtifact}`);
  }
  assert(report.capturedArtifacts.notesTemplate, "captured native case evidence must include a notes template artifact");
  assert(report.capturedArtifacts.captureProvenance, "captured native case evidence must include capture provenance artifact");
  assert(
    existsSync(path.join(process.cwd(), report.capturedArtifacts.captureProvenance)),
    `captured native case provenance artifact is missing: ${report.capturedArtifacts.captureProvenance}`,
  );
  const provenanceText = readFileSync(path.join(process.cwd(), report.capturedArtifacts.captureProvenance), "utf8");
  assert(provenanceText.includes(`Case: ${report.selectedCaseId}`), "captured native case provenance must record the case id");
  assert(provenanceText.includes(`Capture label: ${report.captureLabel}`), "captured native case provenance must record the label");
  assert(provenanceText.includes(`Selected adb serial: ${report.adb.selectedSerial}`), "captured native case provenance must record adb serial");
  assert(
    provenanceText.includes(`Package: ${PACKAGE_NAME}`),
    "captured native case provenance must record the app package",
  );
  assert(
    provenanceText.includes("App source fingerprint:"),
    "captured native case provenance must record app source fingerprint",
  );
  const expectedMediaPath = report.capturedArtifacts.video ?? report.capturedArtifacts.screenshot;
  assert(expectedMediaPath, "captured native case evidence must include a media artifact path");
  assert(
    provenanceText.includes(expectedMediaPath),
    "captured native case provenance must reference the captured media artifact",
  );
  assert(
    /not manual\/native completion evidence by itself/.test(provenanceText),
    "captured native case provenance must keep completion boundary explicit",
  );
  assert(pngIsSubstantive(report.screenshot), "captured native case evidence must save a substantive screenshot");
  assert(uiHierarchyIsSubstantive(report.uiHierarchy), "captured native case evidence must save a substantive UI hierarchy XML");
  assert(report.capturedArtifacts.uiHierarchyStatus, "captured native case evidence must include a UI hierarchy status artifact");
  if (report.selectedCaseId === "native-runtime-responsiveness") {
    assert(performanceIsSubstantive(report.performance), "captured responsiveness evidence must save substantive gfxinfo output");
    assert(report.capturedArtifacts.performance, "captured responsiveness evidence must include a gfxinfo artifact");
  }
  if (captureVideo) {
    assert(videoIsSubstantive(report.video), "captured native case video evidence must save a substantive MP4");
    assert(report.capturedArtifacts.videoStatus, "captured native case video evidence must include a screenrecord status artifact");
  }
} else if (report.selectedCaseId) {
  assert(report.notesTemplates[report.selectedCaseId], "blocked selected native case must still produce a notes template");
} else {
  assert.equal(report.assessment.captureReady, false, "uncaptured native case evidence must not be marked ready");
}

writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native rerun gate: ${report.rerunGate.status}`);
console.log(`Repeat blocked native attempts: ${String(report.rerunGate.shouldRepeatBlockedNativeAttempts)}`);
console.log(`Native rerun gate reason: ${report.rerunGate.reason}`);
console.log("Acceptable new native target signals:");
for (const signal of report.rerunGate.acceptableNewSignals) {
  console.log(`- ${signal}`);
}
console.log(`Native case evidence capture: ${report.assessment.result}.`);
