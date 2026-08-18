import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { requiredOutcomeNotesByCase } from "./native-manual-prompts";
import { nativeManualCompletionBlockedUntil } from "./nativeManualCompletionBoundary";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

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

type ArtifactInfo = {
  path: string;
  present: boolean;
  bytes: number;
  validPng?: boolean;
  validXml?: boolean;
  width?: number;
  height?: number;
  nodeCount?: number;
  textLikeAttributeCount?: number;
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

type NativeDeviceEvidenceReport = {
  generatedAt: string;
  sourceSnapshots: Array<{ file: string; sha256: string }>;
  appSourceFingerprint: AppSourceFingerprint;
  manualPlanReport: ManualPlanReportGate;
  passed: boolean;
  status: "blocked" | "evidence_collected";
  rerunGate: NativeRerunGate;
  selectedSerial: string;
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
    commandArtifact: string;
  };
  app: {
    packageName: string;
    mainActivity: string;
    packageInstalled: boolean;
    mainActivityForeground: boolean;
    currentFocus?: string[];
    pidof?: string;
  };
  device?: {
    props: string[];
    wmSize: string[];
    wmDensity: string[];
  };
  evidenceArtifacts: Record<string, string>;
  caseNoteTemplates: Record<string, string>;
  screenshot?: ArtifactInfo;
  uiHierarchy?: ArtifactInfo;
  assessment: {
    deviceEvidenceReady: boolean;
    result:
      | "no_adb_device_online_for_native_device_evidence"
      | "adb_device_online_but_app_package_not_installed"
      | "adb_device_online_but_app_not_foreground"
      | "adb_device_online_but_screenshot_invalid"
      | "native_device_evidence_collected_manual_cases_still_required";
    reason: string;
  };
  manualCasesStillRequired: boolean;
  completionBoundary: {
    isCompletionEvidence: boolean;
    resultEntryAidOnly: boolean;
    connectsToDevice: boolean;
    collectsNativeEvidence: boolean;
    createsOrAppliesCompletedCandidate: boolean;
    editsLiveManualResults: boolean;
    requiresRealNativeManualEvidence: boolean;
    requiresZeroBlockerCompletionAudit: boolean;
    blockedUntil: string;
  };
  limitation: string;
};

type ManualCase = {
  id: string;
  title: string;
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
  fixtures: ManualFixture[];
  cases: ManualCase[];
};

type NativeManualExecutionQueueReport = {
  passed: boolean;
  caseQueue: Array<{
    id: string;
    completionBlockersCoveredWhenPassed: string[];
    allCaptureCommands: string[];
    nextCaptureCommand: string;
    captureEvidenceManifest: Array<{
      label: string;
      expectedArtifacts: string[];
    }>;
    notesTemplate: string;
    resultEntry: {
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
    readyForResultEntry: string;
  }>;
};

type NativeCaseEvidenceCaptureReport = {
  passed: boolean;
  commandExamples: Record<string, string>;
  notesTemplates: Record<string, string>;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-device-evidence-report.json");
const DEVICE_EVIDENCE_DIR = path.join(ARTIFACT_DIR, "native-device-evidence");
const NATIVE_UNBLOCKER_REPORT_PATH = path.join(ARTIFACT_DIR, "native-unblocker-report.json");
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
const PACKAGE_NAME = "com.anonymous.bead_count";
const MAIN_ACTIVITY = `${PACKAGE_NAME}/.MainActivity`;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const sourceSnapshotPaths = [
  "scripts/verify-native-device-evidence.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/native-manual-prompts.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-unblocker-report.json",
  "docs/test-cases/native-case-evidence-capture-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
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
const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
const commandString = (command: string, args: string[]) =>
  [command, ...args.map((arg) => (/\s|;|\||&|>|<|\(|\)|'|"/.test(arg) ? shellQuote(arg) : arg))].join(" ");
const LOGCAT_FILTER = /bead_count|ReactNativeJS|AndroidRuntime|ANR|FATAL/i;
const FOCUS_FILTER = /mCurrentFocus|mFocusedApp/;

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

const allowNonzeroResult = (result: RunResult, reason: string): RunResult => ({
  ...result,
  command: `${result.command} # nonzero exit accepted by verifier: ${reason}`,
  exitCode: 0,
});

const combineCommandResults = (command: string, results: RunResult[]): RunResult => {
  const stdout = results.map((result) => result.stdout.trim()).filter(Boolean).join("\n");
  const stderr = results.map((result) => result.stderr.trim()).filter(Boolean).join("\n");
  return {
    command,
    exitCode: results.every((result) => result.exitCode === 0) ? 0 : results.find((result) => result.exitCode !== 0)?.exitCode ?? null,
    signal: results.find((result) => result.signal)?.signal ?? null,
    stdout,
    stderr,
    stdoutTail: tail(stdout),
    stderrTail: tail(stderr),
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
    return {
      command: printableCommand,
      exitCode: result.status ?? null,
      signal: result.signal ?? null,
      stdout: Buffer.isBuffer(result.stdout) ? result.stdout.toString("utf8") : (result.stdout ?? ""),
      stderr: Buffer.isBuffer(result.stderr) ? result.stderr.toString("utf8") : (result.stderr ?? ""),
      stdoutTail: tail(Buffer.isBuffer(result.stdout) ? result.stdout.toString("utf8") : (result.stdout ?? "")),
      stderrTail: tail(Buffer.isBuffer(result.stderr) ? result.stderr.toString("utf8") : (result.stderr ?? "")),
    };
  }
};

const fileFingerprintLines = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  if (!existsSync(absolutePath)) {
    return ["outputBytes=0", "outputSha256=missing"];
  }
  return [`outputBytes=${statSync(absolutePath).size}`, `outputSha256=${sha256File(relativePath)}`];
};
const readJson = <T>(relativePath: string) => JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;
const formatCommandArtifact = (lines: string[]) => `${lines.join("\n").replace(/\n+$/u, "")}\n`;

const shouldPreserveExistingNativeEvidenceArtifact = (filePath: string) =>
  nativeRerunGate.shouldRepeatBlockedNativeAttempts === false && existsSync(filePath);

const existingTemplateMatchesCurrentAppSource = (filePath: string) =>
  existsSync(filePath) &&
  readFileSync(filePath, "utf8").includes(`App source fingerprint: ${currentAppSourceFingerprint}`) &&
  readFileSync(filePath, "utf8").includes(`App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`);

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

const manualPlan = readJson<ManualPlan>("docs/test-cases/manual-native-plan.json");
const manualPlanReport = readJson<ManualPlanReport>("docs/test-cases/manual-native-plan-report.json");
const nativeCaseEvidenceCaptureReport = readJson<NativeCaseEvidenceCaptureReport>(
  "docs/test-cases/native-case-evidence-capture-report.json",
);
const nativeManualExecutionQueueReport = readJson<NativeManualExecutionQueueReport>(
  "docs/test-cases/native-manual-execution-queue-report.json",
);
assert(existsSync(NATIVE_UNBLOCKER_REPORT_PATH), "native-unblocker-report.json is missing");
const nativeUnblockerReport = JSON.parse(readFileSync(NATIVE_UNBLOCKER_REPORT_PATH, "utf8")) as NativeUnblockerReport;
const nativeRerunGate = nativeUnblockerReport.rerunGate;
assert.equal(
  nativeCaseEvidenceCaptureReport.passed,
  true,
  "native device evidence notes templates require a passing native case evidence capture report",
);
assert.equal(
  nativeManualExecutionQueueReport.passed,
  true,
  "native device evidence notes templates require a passing native manual execution queue report",
);
assert.equal(nativeUnblockerReport.passed, true, "native device evidence requires a passing native unblocker report");
assert.equal(
  nativeRerunGate.shouldRepeatBlockedNativeAttempts,
  nativeRerunGate.status === "native_target_signal_available",
  "native device evidence rerun gate repeat flag must follow current target availability",
);
assert(
  nativeRerunGate.status === "native_target_signal_available"
    ? /native\/manual capture sequence can be attempted/.test(nativeRerunGate.reason)
    : /Do not repeat prior blocked/.test(nativeRerunGate.reason),
  "native device evidence requires a rerun gate reason that matches current target availability",
);
const manualPlanReportGate: ManualPlanReportGate = {
  path: "docs/test-cases/manual-native-plan-report.json",
  appSourceFingerprint: manualPlanReport.appSourceFingerprint,
  sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
};
assert.deepEqual(
  appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native device evidence app source fingerprint must match manual-native-plan-report.json",
);
assert(
  manualPlanReportGate.sourceSnapshotsCurrent,
  "native device evidence requires current manual-native-plan-report.json source snapshots before collecting evidence",
);
const manualCaseById = new Map(manualPlan.cases.map((manualCase) => [manualCase.id, manualCase]));
const fixtureById = new Map(manualPlan.fixtures.map((fixture) => [fixture.id, fixture]));
const queueCaseById = new Map(nativeManualExecutionQueueReport.caseQueue.map((manualCase) => [manualCase.id, manualCase]));

const buildFixtureLines = (manualCase: ManualCase) => {
  if (manualCase.fixtures.length === 0) {
    return ["- None required by this manual case."];
  }

  return manualCase.fixtures.map((fixtureId) => {
    const fixture = fixtureById.get(fixtureId);
    assert(fixture, `${manualCase.id} references unknown fixture: ${fixtureId}`);
    return `- ${fixture.id}: ${fixture.path} (${fixture.purpose})`;
  });
};

const captureLabelFromCommand = (command: string) => {
  const match = command.match(/\bCAPTURE_LABEL=([^\s]+)/);
  assert(match, `capture command must include CAPTURE_LABEL: ${command}`);
  return match[1];
};

const buildExpectedArtifactLines = (
  entries: NativeManualExecutionQueueReport["caseQueue"][number]["captureEvidenceManifest"],
) =>
  entries.flatMap((entry) => [
    `- ${entry.label}:`,
    ...entry.expectedArtifacts.map((artifactPath) => `  - ${artifactPath}`),
  ]);

const buildNotesTemplate = (
  manualCase: ManualCase,
  notes: string[],
  queueCase: NativeManualExecutionQueueReport["caseQueue"][number],
) => {
  const representativeCaptureCommand = nativeCaseEvidenceCaptureReport.commandExamples[manualCase.id];
  assert(representativeCaptureCommand, `${manualCase.id} queue case must include at least one capture command`);
  assert(
    queueCase.allCaptureCommands.includes(representativeCaptureCommand),
    `${manualCase.id} representative capture command must come from the execution queue`,
  );
  assert.equal(queueCase.resultEntry.notesTemplate, queueCase.notesTemplate, `${manualCase.id} queue notes template paths must match`);
  assert.equal(
    nativeCaseEvidenceCaptureReport.notesTemplates[manualCase.id],
    queueCase.notesTemplate,
    `${manualCase.id} capture report notes template path must match the execution queue`,
  );
  assert(
    queueCase.resultEntry.canonicalNotesFile.endsWith(`${manualCase.id}-notes.txt`),
    `${manualCase.id} canonical notes file must use the case notes suffix`,
  );
  assert.notEqual(
    queueCase.resultEntry.canonicalNotesFile,
    queueCase.resultEntry.notesTemplate,
    `${manualCase.id} canonical notes file must stay separate from the template`,
  );

  const candidateCheckBlockedReason = `Candidate init, readiness, and apply are blocked for ${manualCase.id} until every listed capture artifact exists and ${queueCase.resultEntry.canonicalNotesFile} is completed.`;

  return [
    `Case: ${manualCase.id}`,
    `Title: ${manualCase.title}`,
    `Capture label: ${captureLabelFromCommand(representativeCaptureCommand)}`,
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
    "Reviewed evidence files:",
    "- TODO: replace each checklist item below with `- <path>` after reviewing the file; readiness only accepts non-TODO reviewed evidence paths.",
    ...queueCase.resultEntry.evidenceToList.map((evidencePath) => `- TODO: review ${evidencePath}`),
    "",
    "Result entry guidance:",
    `- Notes template: ${queueCase.resultEntry.notesTemplate}`,
    `- Canonical notes file: ${queueCase.resultEntry.canonicalNotesFile}`,
    `- Suggested completed candidate: ${queueCase.resultEntry.suggestedCandidateFile}`,
    `- Live results target written by apply helper: ${queueCase.resultEntry.liveResultFile}`,
    `- Ready for result entry: ${queueCase.readyForResultEntry}`,
    "- Candidate checks: blocked_missing_evidence_files",
    `- Candidate checks blocked while case reports: ${queueCase.readyForResultEntry}`,
    `- Candidate blocked reason: ${candidateCheckBlockedReason}`,
    `- Candidate initialization command: ${queueCase.resultEntry.initializationCommand}`,
    `- Candidate readiness command: ${queueCase.resultEntry.readinessCommand}`,
    `- Candidate apply command: ${queueCase.resultEntry.applyCommand}`,
    `- Evidence entries to list in candidate: ${queueCase.resultEntry.evidenceToList.length}`,
    `- Queue artifact evidence entries: ${queueCase.resultEntry.queueArtifactEvidence.length}`,
    "- Candidate evidence files:",
    ...queueCase.resultEntry.evidenceToList.map((evidencePath) => `  - ${evidencePath}`),
    "- Queue artifact evidence files:",
    ...queueCase.resultEntry.queueArtifactEvidence.map((evidencePath) => `  - ${evidencePath}`),
    "- Do not mark this case passed from the base device evidence report alone.",
    "",
    "Completion blockers covered when passed:",
    ...queueCase.completionBlockersCoveredWhenPassed.map((item) => `- ${item}`),
    "",
    "Representative capture command:",
    `- ${representativeCaptureCommand}`,
    "",
    "All capture commands for this case:",
    ...queueCase.allCaptureCommands.map((command) => `- ${command}`),
    "",
    "Next capture command:",
    `- ${queueCase.nextCaptureCommand}`,
    "",
    "Expected capture artifacts by label:",
    ...buildExpectedArtifactLines(queueCase.captureEvidenceManifest),
    "",
    "Required fixtures from plan:",
    ...buildFixtureLines(manualCase),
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
    ...notes.map((note, index) => `- TODO: Q${index + 1}: ${note}`),
    "",
    "Observations:",
    "- TODO: replace this line with concrete native/manual observations before marking the case passed.",
    "",
  ].join("\n");
};

const writeCaseNoteTemplates = () =>
  Object.fromEntries(
    Object.entries(requiredOutcomeNotesByCase).map(([caseId, notes]) => {
      const manualCase = manualCaseById.get(caseId);
      const queueCase = queueCaseById.get(caseId);
      assert(manualCase, `manual plan missing case for notes template: ${caseId}`);
      assert(queueCase, `native manual execution queue missing case for notes template: ${caseId}`);
      const filePath = path.join(DEVICE_EVIDENCE_DIR, `${caseId}-notes.template.txt`);
      if (shouldPreserveExistingNativeEvidenceArtifact(filePath) && existingTemplateMatchesCurrentAppSource(filePath)) {
        return [caseId, path.relative(process.cwd(), filePath)];
      }
      writeFileSync(filePath, buildNotesTemplate(manualCase, notes, queueCase));
      return [caseId, path.relative(process.cwd(), filePath)];
    }),
  );
const caseNoteTemplates = writeCaseNoteTemplates();

const parseAdbDevices = (output: string) =>
  output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("List of devices"))
    .map((line) => {
      const [serial = "unknown", state = "unknown"] = line.split(/\s+/);
      return { serial, state, raw: line };
    });

const safeReadText = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  return existsSync(absolutePath) ? readFileSync(absolutePath, "utf8") : "";
};

const artifact = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  return {
    path: relativePath,
    present: existsSync(absolutePath),
    bytes: existsSync(absolutePath) ? statSync(absolutePath).size : 0,
  };
};

const pngArtifact = (relativePath: string): ArtifactInfo => {
  const info = artifact(relativePath);
  if (!info.present || info.bytes < 24) {
    return { ...info, validPng: false };
  }

  const bytes = readFileSync(path.join(process.cwd(), relativePath));
  const validPng =
    bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE) &&
    bytes.subarray(12, 16).toString("ascii") === "IHDR";
  if (!validPng) {
    return { ...info, validPng: false };
  }

  return {
    ...info,
    validPng: true,
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
};

const pngIsSubstantive = (info?: ArtifactInfo) =>
  Boolean(info?.present && info.bytes > 1024 && info.validPng && (info.width ?? 0) > 0 && (info.height ?? 0) > 0);

const uiHierarchyArtifact = (relativePath: string): ArtifactInfo => {
  const info = artifact(relativePath);
  if (!info.present || info.bytes === 0) {
    return { ...info, validXml: false };
  }
  const text = readFileSync(path.join(process.cwd(), relativePath), "utf8");
  const nodeCount = (text.match(/<node\b/g) ?? []).length;
  const textLikeAttributeCount = (text.match(/\b(?:text|content-desc|resource-id)="[^"]+"/g) ?? []).length;
  return {
    ...info,
    validXml: /^\s*<\?xml\b/.test(text) && /<hierarchy\b/.test(text) && nodeCount > 0,
    nodeCount,
    textLikeAttributeCount,
  };
};

const uiHierarchyIsSubstantive = (info?: ArtifactInfo) =>
  Boolean(info?.present && info.bytes > 256 && info.validXml && (info.nodeCount ?? 0) > 0);

mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });

const adbExists = existsSync(ADB);
const adbDevicesResult = runCommand(ADB, ["devices", "-l"]);
const adbDevices = parseAdbDevices(adbDevicesResult.stdout);
const onlineDevices = adbDevices.filter((device) => device.state === "device");
const selectedSerial = process.env.ANDROID_SERIAL || onlineDevices[0]?.serial;
const commandArtifacts = {
  adbDevices: writeCommand("adb-devices.txt", adbDevicesResult),
};

const buildCompletionBoundary = (connectsToDevice: boolean, collectsNativeEvidence: boolean) => ({
  isCompletionEvidence: false,
  resultEntryAidOnly: false,
  connectsToDevice,
  collectsNativeEvidence,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil: collectsNativeEvidence
    ? "completed-native-manual-case-evidence-result-apply-and-zero-blocker-audit"
    : nativeRerunGate.status === "native_target_signal_available"
      ? "foregrounded-installed-app-and-substantive-device-artifacts"
      : nativeManualCompletionBlockedUntil,
});

const blockedReport: NativeDeviceEvidenceReport = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  appSourceFingerprint,
  manualPlanReport: manualPlanReportGate,
  passed: true,
  status: "blocked",
  rerunGate: nativeRerunGate,
  selectedSerial: selectedSerial ?? "",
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
    commandArtifact: commandArtifacts.adbDevices,
  },
  app: {
    packageName: PACKAGE_NAME,
    mainActivity: MAIN_ACTIVITY,
    packageInstalled: false,
    mainActivityForeground: false,
  },
  evidenceArtifacts: commandArtifacts,
  caseNoteTemplates,
  assessment: {
    deviceEvidenceReady: false,
    result: "no_adb_device_online_for_native_device_evidence",
    reason: "No adb device is currently online, so native picker/share/gesture/manual evidence cannot be collected from this workstation.",
  },
  manualCasesStillRequired: true,
  completionBoundary: buildCompletionBoundary(false, false),
  limitation:
    "This collector only gathers device/runtime artifacts when a real device or stable emulator is already connected. It does not execute the manual native picker, share-sheet, gesture, responsiveness, or visual review cases by itself.",
};

let report: NativeDeviceEvidenceReport = blockedReport;

if (selectedSerial) {
  const shellArgs = (...args: string[]): string[] => ["-s", selectedSerial, "shell", ...args];
  const propCommands = [
    "ro.product.manufacturer",
    "ro.product.model",
    "ro.build.version.release",
    "ro.build.version.sdk",
    "ro.product.cpu.abi",
  ].map((property) => runCommand(ADB, shellArgs("getprop", property), 15000));
  const deviceProps = combineCommandResults(
    propCommands.map((result) => result.command).join("; "),
    propCommands,
  );
  const wmSize = runCommand(ADB, shellArgs("wm", "size"), 15000);
  const wmDensity = runCommand(ADB, shellArgs("wm", "density"), 15000);
  const packagePath = runCommand(ADB, shellArgs("pm", "path", PACKAGE_NAME), 15000);
  const resolveActivity = runCommand(ADB, shellArgs("cmd", "package", "resolve-activity", "--brief", PACKAGE_NAME), 15000);
  const currentFocus = filteredOutputResult(runCommand(ADB, ["-s", selectedSerial, "shell", "dumpsys", "window"], 15000), FOCUS_FILTER);
  const topActivity = headOutputResult(runCommand(ADB, ["-s", selectedSerial, "shell", "dumpsys", "activity", "top"], 15000), 120);
  const pidofApp = allowNonzeroResult(
    runCommand(ADB, shellArgs("pidof", PACKAGE_NAME), 10000),
    "pidof returns nonzero when the app process is absent",
  );
  const logcat = filteredLogcatResult(["-s", selectedSerial, "logcat", "-d", "-t", "200"], 15000);
  const screenshotPath = path.join(DEVICE_EVIDENCE_DIR, "current-screen.png");
  const screenshot = runToFile(ADB, ["-s", selectedSerial, "exec-out", "screencap", "-p"], screenshotPath, 20000);
  const packageInstalled = /^package:/m.test(packagePath.stdout);
  const mainActivityForeground = currentFocus.stdout.includes(PACKAGE_NAME) || topActivity.stdout.includes(PACKAGE_NAME);
  const screenshotRelativePath = path.relative(process.cwd(), screenshotPath);
  const screenshotArtifact = pngArtifact(screenshotRelativePath);
  const deviceUiHierarchyPath = "/sdcard/current-ui.xml";
  const uiHierarchyPath = path.join(DEVICE_EVIDENCE_DIR, "current-ui.xml");
  const uiHierarchyRelativePath = path.relative(process.cwd(), uiHierarchyPath);
  runCommand(ADB, shellArgs("rm", "-f", deviceUiHierarchyPath), 5000);
  const uiDump = runCommand(ADB, ["-s", selectedSerial, "shell", "uiautomator", "dump", deviceUiHierarchyPath], 15000);
  const uiPull =
    uiDump.exitCode === 0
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
  const deviceEvidenceReady =
    packageInstalled && mainActivityForeground && pngIsSubstantive(screenshotArtifact) && uiHierarchyIsSubstantive(uiHierarchy);
  const selectedOnlineDevice = onlineDevices.some((device) => device.serial === selectedSerial);
  const blockedResult = !packageInstalled
    ? "adb_device_online_but_app_package_not_installed"
    : !mainActivityForeground
      ? "adb_device_online_but_app_not_foreground"
      : "adb_device_online_but_screenshot_invalid";

  const richArtifacts = {
    ...commandArtifacts,
    deviceProps: writeCommand("device-props.txt", deviceProps),
    wmSize: writeCommand("wm-size.txt", wmSize),
    wmDensity: writeCommand("wm-density.txt", wmDensity),
    packagePath: writeCommand("pm-path.txt", packagePath),
    resolveActivity: writeCommand("resolve-activity.txt", resolveActivity),
    currentFocus: writeCommand("current-focus.txt", currentFocus),
    topActivity: writeCommand("activity-top.txt", topActivity),
    pidofApp: writeCommand("pidof-app.txt", pidofApp),
    logcat: writeCommand("logcat-app-tail.txt", logcat),
    screenshotStatus: writeCommand("screenshot-status.txt", screenshot, fileFingerprintLines(screenshotRelativePath)),
    screenshot: screenshotRelativePath,
    uiHierarchyStatus: writeCommand(
      "ui-hierarchy-status.txt",
      uiDump,
      [
        `$ ${uiPull.command}`,
        `pullExitCode=${uiPull.exitCode ?? "null"}`,
        `pullSignal=${uiPull.signal ?? "null"}`,
        ...fileFingerprintLines(uiHierarchyRelativePath),
        "",
        "pull stdout:",
        uiPull.stdout.trim(),
        "",
        "pull stderr:",
        uiPull.stderr.trim(),
      ],
    ),
    uiHierarchy: uiHierarchyRelativePath,
  };

  report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    appSourceFingerprint,
    manualPlanReport: manualPlanReportGate,
    passed: true,
    status: deviceEvidenceReady ? "evidence_collected" : "blocked",
    rerunGate: nativeRerunGate,
    selectedSerial,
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
      commandArtifact: commandArtifacts.adbDevices,
    },
    app: {
      packageName: PACKAGE_NAME,
      mainActivity: MAIN_ACTIVITY,
      packageInstalled,
      mainActivityForeground,
      currentFocus: currentFocus.stdoutTail,
      pidof: pidofApp.stdout.trim(),
    },
    device: {
      props: deviceProps.stdoutTail,
      wmSize: wmSize.stdoutTail,
      wmDensity: wmDensity.stdoutTail,
    },
    evidenceArtifacts: richArtifacts,
    caseNoteTemplates,
    screenshot: screenshotArtifact,
    uiHierarchy,
    assessment: {
      deviceEvidenceReady,
      result: deviceEvidenceReady ? "native_device_evidence_collected_manual_cases_still_required" : blockedResult,
      reason: deviceEvidenceReady
        ? "A native target is online, the app package is installed, the app is foregrounded, and a valid screenshot was collected. Manual picker, share-sheet, gesture, responsiveness, and visual results still need to be executed and recorded."
        : !packageInstalled
          ? `A native target is online (${selectedSerial}), but ${PACKAGE_NAME} is not installed, so app-specific manual evidence cannot start yet.`
          : !mainActivityForeground
            ? `A native target is online (${selectedSerial}) and ${PACKAGE_NAME} is installed, but the app is not foregrounded, so app-specific manual evidence cannot start yet.`
            : !uiHierarchyIsSubstantive(uiHierarchy)
              ? `A native target is online (${selectedSerial}) and ${PACKAGE_NAME} is installed and foregrounded, but the collected UI hierarchy XML is not valid or substantive.`
              : `A native target is online (${selectedSerial}) and ${PACKAGE_NAME} is installed and foregrounded, but the collected screenshot is not a valid substantive PNG.`,
    },
    manualCasesStillRequired: true,
    completionBoundary: buildCompletionBoundary(selectedOnlineDevice, deviceEvidenceReady),
    limitation:
      "This collector captures environment, package, foreground, screenshot, and log artifacts only. It does not execute the manual native picker, share-sheet, gesture, responsiveness, or visual review cases by itself.",
  };
}

assert.equal(report.passed, true, "native device evidence report must be generated");
assert.equal(report.androidSdk.adbExists, true, "native device evidence collector must find the configured adb binary");
assert(
  ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.androidSdk.rootSource),
  "native device evidence report must record the Android SDK root source",
);
assert.equal(
  report.androidSdk.defaultRoot,
  DEFAULT_SDK_ROOT,
  "native device evidence report must record the default Android SDK root",
);
assert.deepEqual(
  report.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native device evidence report app source fingerprint must match manual plan report",
);
assert.deepEqual(
  report.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native device evidence report must expose the current manual plan report gate",
);
assert.equal(report.adb.adbExists, true, "native device evidence collector must find adb");
assert(report.evidenceArtifacts.adbDevices, "native device evidence collector must save adb device output");
assert.deepEqual(report.rerunGate, nativeUnblockerReport.rerunGate, "native device evidence rerun gate must match native unblocker report");
assert.equal(
  report.rerunGate.shouldRepeatBlockedNativeAttempts,
  report.rerunGate.status === "native_target_signal_available",
  "native device evidence report rerun flag must follow current target availability",
);
assert.equal(
  Object.keys(report.caseNoteTemplates).length,
  Object.keys(requiredOutcomeNotesByCase).length,
  "native device evidence collector must write every case notes template",
);
for (const [caseId, templatePath] of Object.entries(report.caseNoteTemplates)) {
  assert(templatePath.endsWith(`${caseId}-notes.template.txt`), `${caseId} notes template must not masquerade as passed evidence`);
  assert(existsSync(path.join(process.cwd(), templatePath)), `${caseId} notes template was not written`);
  const templateText = readFileSync(path.join(process.cwd(), templatePath), "utf8");
  assert(templateText.includes("Do not list this template as passed evidence"), `${caseId} template must keep evidence boundary explicit`);
  assert(templateText.includes("Evidence reviewed:"), `${caseId} template must include evidence reviewed summary`);
  assert(templateText.includes("Reviewed evidence files:"), `${caseId} template must include reviewed evidence section`);
  assert(
    templateText.includes("readiness only accepts non-TODO reviewed evidence paths"),
    `${caseId} template must explain reviewed evidence TODO prompts are not accepted evidence`,
  );
  assert(templateText.includes("ISO timestamp"), `${caseId} template must request an ISO-like execution timestamp`);
  assert(templateText.includes("Android OS version"), `${caseId} template must request native OS version`);
  assert(templateText.includes("SDK level"), `${caseId} template must request native SDK level`);
  assert(templateText.includes("adb serial"), `${caseId} template must request adb serial`);
  assert(templateText.includes("app package com.anonymous.bead_count"), `${caseId} template must request the app package name`);
  assert(templateText.includes("App build/source revision:"), `${caseId} template must request app build/source revision`);
  assert(templateText.includes("App source fingerprint:"), `${caseId} template must request app source fingerprint`);
  assert(
    templateText.includes(`App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`),
    `${caseId} template must request app source fingerprint files`,
  );
  assert(templateText.includes("E1:"), `${caseId} template must include E-numbered required evidence prompts`);
  assert(templateText.includes("S1:"), `${caseId} template must include S-numbered step prompts`);
  assert(templateText.includes("R1:"), `${caseId} template must include R-numbered expected result prompts`);
  assert(templateText.includes(`${caseId}-notes.txt`), `${caseId} template must point to the real notes evidence name`);
}
assert.equal(report.manualCasesStillRequired, true, "device evidence collection must not replace manual native cases");
assert.deepEqual(
  report.completionBoundary,
  buildCompletionBoundary(
    report.adb.devices.some((device) => device.serial === report.selectedSerial && device.state === "device"),
    report.assessment.deviceEvidenceReady,
  ),
  "native device evidence report must expose its non-completion boundary",
);
assert(
  /does not execute the manual native picker/.test(report.limitation),
  "native device evidence limitation must keep manual execution gap explicit",
);
if (report.status === "evidence_collected") {
  assert(report.selectedSerial, "collected device evidence must record selected serial");
  assert.equal(report.app.packageInstalled, true, "collected evidence must have app package installed");
  assert.equal(report.app.mainActivityForeground, true, "collected evidence must have app foregrounded");
  assert.equal(report.assessment.deviceEvidenceReady, true, "collected evidence must be marked device-ready");
  const collectedScreenshot = report.screenshot;
  assert(collectedScreenshot?.present, "collected device evidence must save a screenshot");
  assert(collectedScreenshot.bytes > 1024, "collected device screenshot must be non-empty");
  assert.equal(collectedScreenshot.validPng, true, "collected device screenshot must be a valid PNG");
  assert((collectedScreenshot.width ?? 0) > 0, "collected device screenshot must have a positive width");
  assert((collectedScreenshot.height ?? 0) > 0, "collected device screenshot must have a positive height");
  assert(uiHierarchyIsSubstantive(report.uiHierarchy), "collected device evidence must save a substantive UI hierarchy XML");
  assert(report.evidenceArtifacts.uiHierarchyStatus, "collected device evidence must include a UI hierarchy status artifact");
} else {
  assert(
    report.assessment.result === "no_adb_device_online_for_native_device_evidence" ||
      report.assessment.result === "adb_device_online_but_app_package_not_installed" ||
      report.assessment.result === "adb_device_online_but_app_not_foreground" ||
      report.assessment.result === "adb_device_online_but_screenshot_invalid",
    "blocked native device evidence result is unexpected",
  );
  assert.equal(report.assessment.deviceEvidenceReady, false, "blocked native device evidence must not be ready");
}

const completionAudit = safeReadText("docs/test-cases/completion-audit-report.json");
assert(
  /"completionAchieved": false/.test(completionAudit),
  "native device evidence collector should be run while completion remains blocked",
);

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native rerun gate: ${report.rerunGate.status}`);
console.log(`Repeat blocked native attempts: ${String(report.rerunGate.shouldRepeatBlockedNativeAttempts)}`);
console.log(`Native rerun gate reason: ${report.rerunGate.reason}`);
console.log("Acceptable new native target signals:");
for (const signal of report.rerunGate.acceptableNewSignals) {
  console.log(`- ${signal}`);
}
console.log(`Native device evidence generated: ${report.assessment.result}.`);
