import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nativeManualCompletionBlockedUntil } from "./nativeManualCompletionBoundary";
import { nativeManualResultArtifactCommands, nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type NextRecommendedCaptureArtifactStatus = {
  ready: boolean;
  expectedArtifactCount: number;
  presentArtifactCount: number;
  missingArtifactCount: number;
  invalidArtifactCount: number;
  expectedArtifacts: string[];
  presentArtifacts: string[];
  missingArtifacts: string[];
  invalidArtifacts: string[];
  invalidArtifactDetails: Array<{
    artifact: string;
    reason: string;
  }>;
};

type MissingEvidenceRecoveryInstruction = {
  path: string;
  kind: string;
  action: "wait_for_real_native_execution";
  notesTemplate: string;
  canonicalNotesFile: string;
  nextCaptureCommand: string;
  rule: string;
};

type StaleAppSourceFingerprintRecoveryInstruction = {
  caseId: string;
  path: string;
  kind: string;
  action: "recapture_on_current_app_source";
  observedFingerprints: string[];
  currentFingerprint: string;
  notesTemplate: string;
  canonicalNotesFile: string;
  nextCaptureCommand: string;
  rule: string;
};

type EvidenceGapsReport = {
  totals: {
    staleAppSourceFingerprintRecoveryInstructions: number;
  };
};

type ShortcutExcludedCapture = {
  gate: "STALE_SOURCE_ONLY=1";
  caseCount: number;
  commandCount: number;
  cases: Array<{
    caseId: string;
    readyForResultEntry: string;
    commandCount: number;
    invalidArtifactCount: number;
    invalidArtifactDetails: Array<{
      command: string;
      label: string;
      artifact: string;
      reason: string;
    }>;
    nextCaptureCommand: string;
    filteredDryRunCommand: string;
    filteredPreflightCommand: string;
    filteredInteractiveCommand: string;
    canonicalNotesFile: string;
    notesTemplate: string;
    reason: string;
  }>;
  rule: string;
};

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type NextActionsConnectPhase = {
  phase: "connect-target";
  status: string;
  detail: string;
  recommendedAdbCommand: string;
  recommendedAdbCommandSource: string;
  fallbackAdbCommand: string;
  fallbackAdbCommandSource: string;
  diagnosticAdbCommand: string;
  rerunGate: NativeRerunGate;
  unblockSequence: Array<{
    id: string;
    action: string;
    command: string;
    evidence: string;
    executableNow: boolean;
  }>;
};

type NextActionsPreparePhase = {
  phase: "prepare-device";
  commands: string[];
};

type NextActionsCapturePhase = {
  phase: "capture-evidence";
  dryRunCommand: string;
  executionPreflightCommand: string;
  interactiveExecutionCommand: string;
  continuousExecutionCommand: string;
  deviceEvidenceGate: string;
  deviceEvidenceReadyCheck: string;
  filters: string[];
  filterConsistency: {
    filters: string[];
    dryRunCommand: string;
    executionPreflightCommand: string;
    interactiveExecutionCommand: string;
    continuousExecutionCommand: string;
    rule: string;
  };
  staleSourceOnlyCapture: {
    gate: "STALE_SOURCE_ONLY=1";
    source: string;
    caseIds: string[];
    caseCount: number;
    commandCount: number;
    dryRunCommand: string;
    executionPreflightCommand: string;
    interactiveExecutionCommand: string;
    continuousExecutionCommand: string;
    rule: string;
  };
  shortcutExcludedCapture: ShortcutExcludedCapture;
  nextRecommendedCapture: {
    caseId: string;
    captureLabel: string;
    nextCaptureCommand: string;
    filteredDryRunCommand: string;
    filteredPreflightCommand: string;
    filteredInteractiveCommand: string;
    notesTemplate: string;
    canonicalNotesFile: string;
    suggestedCandidateFile: string;
    readyForResultEntry: string;
    candidateCheckStatus: string;
    candidateCheckBlockedReason: string;
    artifactStatus: NextRecommendedCaptureArtifactStatus;
  };
  captureProvenanceChecklist: string[];
  commandCount: number;
  cases: Array<{
    id: string;
    readyForResultEntry: string;
    candidateCheckStatus: string;
    candidateBlockedWhileCaseReports: string;
    candidateCheckBlockedReason: string;
    missingEvidenceRecoveryInstructions: MissingEvidenceRecoveryInstruction[];
    nextCaptureCommand: string;
    allCaptureCommands: string[];
    notesTemplate: string;
    canonicalNotesFile: string;
    initializationCommand: string;
    readinessCommand: string;
    applyCommand: string;
  }>;
};

type NextActionsFinalizationPhase = {
  phase: "record-and-apply-results";
  defaultCandidate: string;
  defaultCandidateExists: boolean;
  resultEntryChecklist: {
    command: string;
    markdown: string;
    report: string;
    purpose: string;
  };
  candidateInitialization: {
    command: string;
    candidate: string;
    report: string;
    purpose: string;
  };
  candidateReadiness: {
    command: string;
    candidate: string;
    report: string;
    purpose: string;
  };
  candidateApply: {
    command: string;
    candidate: string;
    report: string;
    purpose: string;
  };
  finalizationCommands: string[];
};

type NextActionsReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  currentBlockers: {
    localUnblockerAvailable: boolean;
    onlineDeviceCount: number;
    deviceEvidenceStatus: string;
    fixtureStagingStatus: string;
    appLaunchPrepStatus: string;
    manualCasesStillRequired: boolean;
  };
  totals: {
    caseCount: number;
    captureCommandCount: number;
    missingEvidence: number;
    missingEvidenceFiles: Array<{
      caseId: string;
      path: string;
      kind: string;
    }>;
    staleAppSourceFingerprintRecoveryInstructions: StaleAppSourceFingerprintRecoveryInstruction[];
  };
  recommendedSession: {
    preflightCommand: string;
    guardedAllInOneCommand: string;
    recommendedConnectedDeviceSequence: string[];
    finalizationHandoff: {
      candidatePath: string;
      candidatePathPlaceholder: string;
      candidateInitializationCommand: string;
      candidateReadinessCommand: string;
      candidateApplyCommand: string;
      finalizeSessionCommand: string;
      allInOneSessionCommand: string;
      completionAuditCommand: string;
      preFinalizeChecklist: string[];
      guardrails: {
        candidateMustExist: boolean;
        candidateMustBeSeparateFromLiveResults: boolean;
        candidateMustNotBePlaceholder: boolean;
        initializationDoesNotCreateCompletionEvidence: boolean;
        readinessRequiredBeforeApply: boolean;
        applyRequiredBeforeCompletionAudit: boolean;
        completionEvidenceRequiresZeroBlockerAudit: boolean;
      };
    };
    nextRecommendedCapture: {
      caseId: string;
      captureLabel: string;
      nextCaptureCommand: string;
      filteredDryRunCommand: string;
      filteredPreflightCommand: string;
      filteredInteractiveCommand: string;
      notesTemplate: string;
      canonicalNotesFile: string;
      suggestedCandidateFile: string;
      readyForResultEntry: string;
      candidateCheckStatus: string;
      candidateCheckBlockedReason: string;
      artifactStatus: NextRecommendedCaptureArtifactStatus;
    };
    shortcutExcludedCapture: ShortcutExcludedCapture;
  };
  recommendedSequence: Array<{ phase: string; [key: string]: any }>;
  limitation: string;
};

type CaptureCommandsReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  script: {
    file: string;
    defaultMode: string;
    executionGate: string;
    executionPreflightOnlyGate: string;
    perCaptureConfirmationGate: string;
    filters: string[];
  };
  staleSourceFilter: {
    gate: "STALE_SOURCE_ONLY=1";
    source: string;
    caseIds: string[];
    caseCount: number;
    commandCount: number;
  };
  caseCount: number;
  commandCount: number;
  limitation: string;
};

type ResultEntryChecklistReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  candidateFlow: {
    suggestedCandidateFile: string;
    initializationCommand: string;
    readinessCommand: string;
    applyCommand: string;
  };
  summary: {
    caseCount: number;
    captureCommandCount: number;
    pendingSkeletonCaseCount: number;
    blockedResultEntryCaseCount: number;
    requiredFieldCount: number;
    requiredEvidencePromptCount: number;
    requiredStepPromptCount: number;
    expectedResultPromptCount: number;
    requiredOutcomeNoteCount: number;
    completionBlockerReferenceCount: number;
    evidenceToListCount: number;
    queueArtifactEvidenceCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestMissingArtifactCount: number;
    captureManifestInvalidArtifactCount?: number;
    defaultCandidateExists: boolean;
    manualCasesStillRequired: boolean;
  };
  completionBoundary: CompletionBoundary;
  cases: Array<{
    id: string;
    completionBlockersCoveredWhenPassed: string[];
    readyForResultEntry: string;
    missingEvidenceCount: number;
    captureCommandCount: number;
    captureManifestMissingArtifactCount: number;
    captureManifestInvalidArtifactCount?: number;
    evidenceToListCount: number;
    queueArtifactEvidenceCount: number;
    canonicalNotesFile: string;
    notesTemplate: string;
    notesCompletionGuardrail: {
      templateFile: string;
      canonicalNotesFile: string;
      candidateEvidenceUsesCanonicalNotes: boolean;
      candidateEvidenceUsesTemplate: boolean;
      rule: string;
    };
    missingEvidenceRecoveryInstructions: MissingEvidenceRecoveryInstruction[];
    nextCaptureCommand: string;
    candidateCheckStatus: string;
    candidateBlockedWhileCaseReports: string;
    candidateCheckBlockedReason: string;
    initializationCommand: string;
    readinessCommand: string;
    applyCommand: string;
  }>;
  limitation: string;
};

type CompletionBoundary = {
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

type ManualPlanReport = {
  appSourceFingerprint: {
    algorithm: string;
    value: string;
    files: string[];
  };
  sourceSnapshots: SourceSnapshot[];
  manualCompletionAchieved: boolean;
};

type ManualPlanReportGate = {
  path: string;
  appSourceFingerprint: ManualPlanReport["appSourceFingerprint"];
  appSourceFingerprintCurrent: boolean;
  sourceSnapshotsCurrent: boolean;
  manualCompletionAchieved: boolean;
};

type PackageJson = {
  scripts: Record<string, string>;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-session-script-report.json");
const SESSION_SCRIPT_PATH = path.join(ARTIFACT_DIR, "native-manual-device-session.sh");
const NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT = "docs/test-cases/native-target-signal-report.json";
const SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const PLATFORM_TOOLS_PATH = `${SDK_ROOT}/platform-tools`;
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
const sourceSnapshotPaths = [
  "scripts/verify-native-manual-session-script.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "package.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-manual-capture-commands-report.json",
  "docs/test-cases/native-manual-result-entry-checklist-report.json",
] as const;
const assertions = [
  "generated session shell defaults to plan-only dry-run mode",
  "generated session shell is written with executable permissions for direct native/manual use",
  "generated session shell can run plan dry-run directly through its executable entrypoint",
  "generated session shell requires RUN_NATIVE_SESSION=1 before executing preparation, capture, or finalization commands",
  "generated session shell executes parsed session commands directly without bash -lc",
  "generated session shell rejects unsupported or duplicated parsed commands before execution",
  "generated session shell blocks adb-backed preflight and execution while the native rerun gate is closed",
  "generated session shell rechecks live native target availability before trusting an open rerun gate report",
  "generated session shell requires MANUAL_NATIVE_RESULTS_PATH before executing result readiness or apply finalization commands",
  "generated session shell rejects placeholder, missing, live, template, draft, skeleton, and report paths before finalization commands",
  "generated session shell requires RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 before all-phase finalization",
  "generated session shell rejects malformed session gate values before phase execution",
  "generated session shell refreshes post-signal target, unblocker, readiness, next-actions, runbook, preflight, and handoff gates before all-phase execution",
  "generated session shell delegates capture execution to the existing dry-run-gated capture helper",
  "generated session shell preserves prepare, capture, and finalization command order from the next-actions report",
  "generated session shell exposes per-phase execution through NATIVE_SESSION_PHASE",
  "generated session shell exposes connect-target as a guidance-only phase",
  "generated session shell prints the result-entry checklist command and artifacts before finalization",
  "generated session shell prints result-entry checklist prompt counts in plan mode",
  "generated session shell prints a concise connected-device quick start before dense case handoff details",
  "generated session shell prints a next recommended capture summary before dense case handoff details",
  "generated session shell prints every case result-entry handoff in plan mode",
  "generated session shell prints every case completion blocker coverage in plan mode",
  "generated session shell prints the current app source fingerprint and fingerprint files in plan mode",
  "generated session shell prints current device-readiness blocker statuses in plan mode",
  "generated session shell prints generated-report and live adb online-device counts in plan mode",
  "generated session shell prints the native rerun gate in plan mode",
  "generated session shell prints the capture provenance checklist in plan mode",
  "generated session shell bootstraps Android SDK platform-tools onto PATH before device phases",
  "generated session shell keeps manual-native-results.json and completion-evidence boundaries explicit",
  "package.json exposes a plan-only native/manual session entry that runs the generated shell without RUN_NATIVE_SESSION",
] as const;

const sha256Text = (text: string) => createHash("sha256").update(text).digest("hex");
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildAppSourceFingerprint = () => {
  const hash = createHash("sha256");
  for (const relativePath of APP_SOURCE_FINGERPRINT_FILES) {
    hash.update(`${relativePath}\0`);
    hash.update(readFileSync(path.join(process.cwd(), relativePath)));
    hash.update("\0");
  }
  return {
    algorithm: "sha256" as const,
    value: hash.digest("hex"),
    files: [...APP_SOURCE_FINGERPRINT_FILES],
  };
};
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const isRepoRelativePath = (value: string) => value.length > 0 && !path.isAbsolute(value) && !value.split(/[\\/]/).includes("..");
const sourceSnapshotsCurrent = (snapshots: SourceSnapshot[]) =>
  snapshots.every((snapshot) => (
    isRepoRelativePath(snapshot.file) &&
    existsSync(path.join(process.cwd(), snapshot.file)) &&
    sha256File(snapshot.file) === snapshot.sha256
  ));
const readJson = <T>(relativePath: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;
const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
const npmRunScriptNames = (command: string) =>
  Array.from(command.matchAll(/(?:^|\s)npm run ([^\s]+)/g)).map((match) => match[1]);
const assertPackageScripts = (label: string, commands: readonly string[], packageJson: PackageJson) => {
  for (const command of commands) {
    for (const scriptName of npmRunScriptNames(command)) {
      assert(packageJson.scripts[scriptName], `${label} command references missing package script ${scriptName}: ${command}`);
    }
  }
};
const requireRecommendedPhase = (report: NextActionsReport, phase: string) => {
  const entry = report.recommendedSequence.find((candidate) => candidate.phase === phase);
  assert(entry, `next-actions recommended sequence must include phase: ${phase}`);
  return entry;
};
const wirelessAdbCommands = [
  "npm run test:wireless-adb-target",
  "WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
  "WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
  "WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
];
const formatConnectedDeviceQuickStartStep = (
  stepNumber: number,
  command: string,
  context?: { targetSignalOccurrence?: number },
) => {
  switch (command) {
    case "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait":
      return `${stepNumber}. Run ${command} while connecting the target; it is wait evidence only, not completion evidence.`;
    case "npm run test:wireless-adb-target":
      return `${stepNumber}. Run ${command} to discover wireless adb services if USB adb is not already online.`;
    case "WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target":
      return `${stepNumber}. If the device shows a pairing code, run ${command}; the pair code is redacted from saved reports.`;
    case "WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target":
      return `${stepNumber}. If the device is already paired, run ${command}.`;
    case "WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target":
      return `${stepNumber}. If a prior device endpoint may still be reusable, run ${command}; it writes sidecar diagnostic evidence only.`;
    case "npm run test:native-target-signal":
      if (context?.targetSignalOccurrence && context.targetSignalOccurrence > 1) {
        return `${stepNumber}. Run ${command} to confirm the target signal after unblocker refresh.`;
      }
      return `${stepNumber}. Run ${command} after a target signal appears.`;
    case "npm run test:native-unblocker":
      return `${stepNumber}. Run ${command}; continue only when it reports a native target signal.`;
    case "npm run test:native-manual-session-script":
      return `${stepNumber}. Run ${command} to refresh the phase-gated session helper.`;
    case "npm run native-manual-post-signal-check":
      return `${stepNumber}. Run ${command}; continue only when the post-signal gates pass.`;
    default:
      return `${stepNumber}. Run ${command}.`;
  }
};
const formatConnectedDeviceQuickStartLines = (commands: string[]) => {
  let targetSignalOccurrence = 0;
  return commands.map((command, index) => {
    if (command === "npm run test:native-target-signal") {
      targetSignalOccurrence += 1;
    }
    return `  ${formatConnectedDeviceQuickStartStep(index + 2, command, { targetSignalOccurrence })}`;
  });
};
const outputLines = (value: string) => value.trim().split(/\r?\n/).filter(Boolean);
const outputTail = (value: string) => outputLines(value).slice(-48);
const runSessionScriptPath = (scriptPath: string, env?: Record<string, string>, timeout = 30000) =>
  spawnSync("bash", [scriptPath], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout,
    env: env ? { ...process.env, ...env } : process.env,
  });
const runSessionScript = (env?: Record<string, string>, timeout = 30000) => runSessionScriptPath(SESSION_SCRIPT_PATH, env, timeout);

const packageJson = readJson<PackageJson>("package.json");
const manualPlanReport = readJson<ManualPlanReport>("docs/test-cases/manual-native-plan-report.json");
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const manualPlanReportGate: ManualPlanReportGate = {
  path: "docs/test-cases/manual-native-plan-report.json",
  appSourceFingerprint: manualPlanReport.appSourceFingerprint,
  appSourceFingerprintCurrent: JSON.stringify(manualPlanReport.appSourceFingerprint) === JSON.stringify(currentAppSourceFingerprint),
  sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
};
const nextActionsReport = readJson<NextActionsReport>("docs/test-cases/native-manual-next-actions-report.json");
const evidenceGapsReport = readJson<EvidenceGapsReport>("docs/test-cases/native-manual-evidence-gaps-report.json");
const connectPhase = requireRecommendedPhase(nextActionsReport, "connect-target") as NextActionsConnectPhase;
const preparePhase = requireRecommendedPhase(nextActionsReport, "prepare-device") as NextActionsPreparePhase;
const capturePhase = requireRecommendedPhase(nextActionsReport, "capture-evidence") as NextActionsCapturePhase;
const finalizationPhase = requireRecommendedPhase(
  nextActionsReport,
  "record-and-apply-results",
) as NextActionsFinalizationPhase;
const captureCommandsReport = readJson<CaptureCommandsReport>("docs/test-cases/native-manual-capture-commands-report.json");
const resultEntryChecklistReport = readJson<ResultEntryChecklistReport>(
  "docs/test-cases/native-manual-result-entry-checklist-report.json",
);

assert.equal(manualPlanReport.appSourceFingerprint.algorithm, "sha256", "session script requires a sha256 app source fingerprint");
assert.match(
  manualPlanReport.appSourceFingerprint.value,
  /^[a-f0-9]{64}$/,
  "session script requires a current 64-character app source fingerprint",
);
assert(
  manualPlanReport.appSourceFingerprint.files.includes("App.tsx") &&
    manualPlanReport.appSourceFingerprint.files.includes("package.json"),
  "session script app source fingerprint must cover core app source files",
);
assert(
  manualPlanReportGate.appSourceFingerprintCurrent,
  "session script requires manual-native-plan-report.json app source fingerprint to match current app source before printing execution guidance",
);
assert(
  manualPlanReportGate.sourceSnapshotsCurrent,
  "session script requires current manual-native-plan-report.json source snapshots before printing execution guidance",
);

assert.equal(nextActionsReport.passed, true, "session script requires a passing next-actions report");
assert.equal(nextActionsReport.status, "missing_native_manual_evidence", "session script must preserve missing evidence status");
assert.equal(nextActionsReport.currentBlockers.manualCasesStillRequired, true, "session script must keep manual cases required");
assert(
  nextActionsReport.currentBlockers.deviceEvidenceStatus === "blocked" ||
    nextActionsReport.currentBlockers.deviceEvidenceStatus === "evidence_collected",
  "session script must preserve current device evidence state",
);
assert(
  nextActionsReport.currentBlockers.fixtureStagingStatus === "blocked" ||
    nextActionsReport.currentBlockers.fixtureStagingStatus === "staged",
  "session script must preserve current fixture staging state",
);
assert(
  nextActionsReport.currentBlockers.appLaunchPrepStatus === "blocked" ||
    nextActionsReport.currentBlockers.appLaunchPrepStatus === "launched",
  "session script must preserve current app launch prep state",
);
assert.equal(connectPhase.phase, "connect-target", "session script connect phase changed");
assert.equal(
  connectPhase.recommendedAdbCommand,
  "adb",
  "session script connect phase must keep adb as the command inside the bootstrapped session shell",
);
assert.equal(
  connectPhase.recommendedAdbCommandSource,
  "bootstrapped Android SDK platform-tools PATH",
  "session script connect phase must preserve the bootstrapped adb command source",
);
assert.equal(
  connectPhase.fallbackAdbCommand,
  connectPhase.diagnosticAdbCommand,
  "session script connect phase fallback adb command must mirror the diagnostic absolute adb command",
);
assert(
  connectPhase.fallbackAdbCommand.endsWith("/platform-tools/adb"),
  "session script connect phase fallback adb command must expose the absolute platform-tools adb path",
);
assert.equal(
  connectPhase.rerunGate.shouldRepeatBlockedNativeAttempts,
  connectPhase.rerunGate.status === "native_target_signal_available",
  "session script rerun flag must follow next-actions native target availability",
);
assert(
  connectPhase.rerunGate.status === "native_target_signal_available"
    ? /native\/manual capture sequence can be attempted/.test(connectPhase.rerunGate.reason)
    : /Do not repeat prior blocked/.test(connectPhase.rerunGate.reason),
  "session script rerun gate reason must match current target availability",
);
assert.equal(preparePhase.phase, "prepare-device", "session script prepare phase changed");
assert.equal(capturePhase.phase, "capture-evidence", "session script capture phase changed");
assert.equal(finalizationPhase.phase, "record-and-apply-results", "session script finalization phase changed");
assert.equal(
  packageJson.scripts["native-manual-session"],
  "bash docs/test-cases/native-manual-device-session.sh",
  "session script requires a short plan-only npm entry for the generated native/manual session helper",
);
assert.equal(
  packageJson.scripts["native-manual-post-signal-check"],
  "NATIVE_SESSION_PHASE=post-signal-check RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  "session script requires the post-signal native/manual gate refresh npm entry",
);
assert.equal(
  finalizationPhase.resultEntryChecklist.command,
  "npm run test:native-manual-result-entry-checklist",
  "session script requires the result-entry checklist command in next-actions",
);
assert.equal(
  finalizationPhase.candidateInitialization.command,
  nativeManualResultArtifactCommands.completedCandidateInit,
  "session script requires the completed-candidate initialization command in next-actions",
);
assert.equal(
  finalizationPhase.candidateInitialization.candidate,
  finalizationPhase.defaultCandidate,
  "session script candidate initialization target must match the default candidate path",
);
assert.equal(captureCommandsReport.passed, true, "session script requires a passing capture command report");
assert.equal(captureCommandsReport.commandCount, nextActionsReport.totals.captureCommandCount, "capture helper command count mismatch");
assert.equal(captureCommandsReport.caseCount, nextActionsReport.totals.caseCount, "capture helper case count mismatch");
assert.equal(captureCommandsReport.script.defaultMode, "dry-run", "capture helper must stay dry-run by default");
assert.deepEqual(captureCommandsReport.script.filters, ["CAPTURE_CASE_ID", "CAPTURE_LABEL_FILTER"], "capture helper filters changed");
assert.equal(
  nextActionsReport.totals.missingEvidenceFiles.length,
  nextActionsReport.totals.missingEvidence,
  "session script missing evidence file list must match next-actions missing evidence total",
);
assert(
  nextActionsReport.totals.missingEvidenceFiles.every(
    (evidence) => evidence.caseId.length > 0 && evidence.path.length > 0 && evidence.kind.length > 0,
  ),
  "session script missing evidence file entries must include case id, path, and kind",
);
assert.equal(resultEntryChecklistReport.passed, true, "session script requires a passing result-entry checklist report");
assert.equal(
  resultEntryChecklistReport.status,
  nextActionsReport.status,
  "session script result-entry checklist status must match next-actions",
);
assert.equal(
  resultEntryChecklistReport.summary.caseCount,
  nextActionsReport.totals.caseCount,
  "session script result-entry checklist case count mismatch",
);
assert.equal(
  resultEntryChecklistReport.summary.captureCommandCount,
  nextActionsReport.totals.captureCommandCount,
  "session script result-entry checklist capture command count mismatch",
);
assert.equal(
  resultEntryChecklistReport.summary.manualCasesStillRequired,
  true,
  "session script result-entry checklist must keep manual cases required",
);
assert.equal(
  resultEntryChecklistReport.summary.defaultCandidateExists,
  false,
  "session script result-entry checklist must keep default candidate absent",
);
assertPackageScripts("prepare", preparePhase.commands, packageJson);
assertPackageScripts("capture", capturePhase.cases.flatMap((manualCase) => manualCase.allCaptureCommands), packageJson);
assertPackageScripts("finalization", finalizationPhase.finalizationCommands, packageJson);

const prepareCommands = preparePhase.commands;
const finalizationCommands = finalizationPhase.finalizationCommands;
const resultEntryChecklist = finalizationPhase.resultEntryChecklist;
const candidateInitialization = finalizationPhase.candidateInitialization;
const candidateReadiness = finalizationPhase.candidateReadiness;
const candidateApply = finalizationPhase.candidateApply;
const captureFilterConsistency = capturePhase.filterConsistency;
const staleSourceOnlyCapture = capturePhase.staleSourceOnlyCapture;
const shortcutExcludedCapture = capturePhase.shortcutExcludedCapture;
const staleAppSourceRecoveryInstructions = nextActionsReport.totals.staleAppSourceFingerprintRecoveryInstructions;
const recommendedConnectedDeviceSequence = nextActionsReport.recommendedSession.recommendedConnectedDeviceSequence;
const connectedDeviceSequenceWithoutWirelessAdb = recommendedConnectedDeviceSequence.filter(
  (command) => !wirelessAdbCommands.includes(command),
);
const connectedDeviceQuickStartLines = [
  "  1. Connect a real Android device or stable simulator that can launch the app UI.",
  ...formatConnectedDeviceQuickStartLines(recommendedConnectedDeviceSequence.slice(0, 10)),
  "  12. Run NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  "  13. Rerun npm run test:native-manual-session-preflight after prepare.",
  "  14. Run NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  "  15. Run NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  `  16. Fill ${resultEntryChecklist.markdown}, then initialize ${candidateInitialization.candidate}.`,
  `  17. Run ${candidateReadiness.command}.`,
  `  18. Run ${candidateApply.command}.`,
  `  19. Optionally run ${nextActionsReport.recommendedSession.finalizationHandoff.finalizeSessionCommand} as the session-wrapper finalization check.`,
];
const deviceReadinessSummary = {
  localUnblockerAvailable: nextActionsReport.currentBlockers.localUnblockerAvailable,
  onlineDeviceCount: nextActionsReport.currentBlockers.onlineDeviceCount,
  deviceEvidenceStatus: nextActionsReport.currentBlockers.deviceEvidenceStatus,
  fixtureStagingStatus: nextActionsReport.currentBlockers.fixtureStagingStatus,
  appLaunchPrepStatus: nextActionsReport.currentBlockers.appLaunchPrepStatus,
  connectTargetCommands: connectPhase.unblockSequence.map((step: { command: string }) => step.command),
  preflightCommand: nextActionsReport.recommendedSession.preflightCommand,
  captureDeviceEvidenceGate: capturePhase.deviceEvidenceGate,
  captureDeviceEvidenceReadyCheck: capturePhase.deviceEvidenceReadyCheck,
  rerunGate: connectPhase.rerunGate,
};
assert.deepEqual(
  deviceReadinessSummary.connectTargetCommands,
  connectedDeviceSequenceWithoutWirelessAdb.slice(
    0,
    deviceReadinessSummary.connectTargetCommands.length,
  ),
  "session script connect-target commands must lead the recommended connected-device sequence after wireless ADB setup is excluded",
);
assert.deepEqual(
  recommendedConnectedDeviceSequence.slice(1, 5),
  wirelessAdbCommands,
  "session script recommended connected-device sequence must expose wireless ADB discover, pair, connect, and historical retry immediately after the current native-target gate command",
);
assert(
  deviceReadinessSummary.rerunGate.shouldRepeatBlockedNativeAttempts ||
    deviceReadinessSummary.connectTargetCommands.includes(
      "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait",
    ),
  "session script connect-target commands must include the native-target wait helper while the native rerun gate is closed",
);
assert(
  !deviceReadinessSummary.rerunGate.shouldRepeatBlockedNativeAttempts ||
    (deviceReadinessSummary.connectTargetCommands.includes("npm run test:native-unblocker") &&
      deviceReadinessSummary.connectTargetCommands.includes("npm run test:native-target-signal") &&
      deviceReadinessSummary.connectTargetCommands.includes("npm run test:native-manual-session-script") &&
      deviceReadinessSummary.connectTargetCommands.includes("npm run native-manual-post-signal-check")),
  "session script connect-target commands must include the post-signal refresh sequence while the native rerun gate is open",
);
assert(
  deviceReadinessSummary.connectTargetCommands.includes("npm run test:native-manual-session-script") &&
    deviceReadinessSummary.connectTargetCommands.includes("npm run native-manual-post-signal-check"),
  "session script connect-target commands must include the session helper refresh and post-signal native/manual gate",
);
const resultEntrySummary = {
  status: resultEntryChecklistReport.status,
  caseCount: resultEntryChecklistReport.summary.caseCount,
  pendingSkeletonCaseCount: resultEntryChecklistReport.summary.pendingSkeletonCaseCount,
  blockedResultEntryCaseCount: resultEntryChecklistReport.summary.blockedResultEntryCaseCount,
  requiredFieldCount: resultEntryChecklistReport.summary.requiredFieldCount,
  requiredEvidencePromptCount: resultEntryChecklistReport.summary.requiredEvidencePromptCount,
  requiredStepPromptCount: resultEntryChecklistReport.summary.requiredStepPromptCount,
  expectedResultPromptCount: resultEntryChecklistReport.summary.expectedResultPromptCount,
  requiredOutcomeNoteCount: resultEntryChecklistReport.summary.requiredOutcomeNoteCount,
  completionBlockerReferenceCount: resultEntryChecklistReport.summary.completionBlockerReferenceCount,
  evidenceToListCount: resultEntryChecklistReport.summary.evidenceToListCount,
  queueArtifactEvidenceCount: resultEntryChecklistReport.summary.queueArtifactEvidenceCount,
  captureManifestReadyCommandCount: resultEntryChecklistReport.summary.captureManifestReadyCommandCount,
  captureManifestMissingArtifactCount: resultEntryChecklistReport.summary.captureManifestMissingArtifactCount,
  captureManifestInvalidArtifactCount: resultEntryChecklistReport.summary.captureManifestInvalidArtifactCount ?? 0,
  defaultCandidateExists: resultEntryChecklistReport.summary.defaultCandidateExists,
};
const resultEntryCaseSummaries = resultEntryChecklistReport.cases.map((manualCase) => ({
  id: manualCase.id,
  completionBlockersCoveredWhenPassed: manualCase.completionBlockersCoveredWhenPassed,
  nextCaptureCommand: manualCase.nextCaptureCommand,
  notesTemplate: manualCase.notesTemplate,
  canonicalNotesFile: manualCase.canonicalNotesFile,
  suggestedCandidateFile: resultEntryChecklistReport.candidateFlow.suggestedCandidateFile,
  readyForResultEntry: manualCase.readyForResultEntry,
  candidateCheckStatus: manualCase.candidateCheckStatus,
  candidateBlockedWhileCaseReports: manualCase.candidateBlockedWhileCaseReports,
  candidateCheckBlockedReason: manualCase.candidateCheckBlockedReason,
  missingEvidenceRecoveryInstructions: manualCase.missingEvidenceRecoveryInstructions,
  evidenceToListCount: manualCase.evidenceToListCount,
  queueArtifactEvidenceCount: manualCase.queueArtifactEvidenceCount,
  captureManifestMissingArtifactCount: manualCase.captureManifestMissingArtifactCount,
  captureManifestInvalidArtifactCount: manualCase.captureManifestInvalidArtifactCount ?? 0,
  initializationCommand: manualCase.initializationCommand,
  readinessCommand: manualCase.readinessCommand,
  applyCommand: manualCase.applyCommand,
}));
assert(resultEntryCaseSummaries.length > 0, "session script requires at least one native/manual result-entry case");
assert(capturePhase.cases.length > 0, "session script requires at least one native/manual capture case");
const nextRecommendedResultEntryCase = resultEntryCaseSummaries[0];
const nextRecommendedCaptureCase = capturePhase.cases[0];
assert.equal(
  nextRecommendedResultEntryCase.id,
  nextRecommendedCaptureCase.id,
  "session script next recommended capture case must preserve the first capture phase case",
);
assert.equal(
  nextRecommendedResultEntryCase.nextCaptureCommand,
  nextRecommendedCaptureCase.nextCaptureCommand,
  "session script next recommended capture command must match the capture phase",
);
const nextCaptureLabelMatch = /\bCAPTURE_LABEL=([^\s]+)/.exec(nextRecommendedResultEntryCase.nextCaptureCommand);
assert(nextCaptureLabelMatch, "session script next recommended capture command must include CAPTURE_LABEL");
const nextCaptureLabel = nextCaptureLabelMatch[1];
const expandCaptureFilterCommand = (command: string) =>
  command.replace("<case-id>", nextRecommendedResultEntryCase.id).replace("<label>", nextCaptureLabel);
const nextRecommendedCapture = {
  caseId: nextRecommendedResultEntryCase.id,
  captureLabel: nextCaptureLabel,
  nextCaptureCommand: nextRecommendedResultEntryCase.nextCaptureCommand,
  filteredDryRunCommand: expandCaptureFilterCommand(captureFilterConsistency.dryRunCommand),
  filteredPreflightCommand: expandCaptureFilterCommand(captureFilterConsistency.executionPreflightCommand),
  filteredInteractiveCommand: expandCaptureFilterCommand(captureFilterConsistency.interactiveExecutionCommand),
  notesTemplate: nextRecommendedResultEntryCase.notesTemplate,
  canonicalNotesFile: nextRecommendedResultEntryCase.canonicalNotesFile,
  suggestedCandidateFile: nextRecommendedResultEntryCase.suggestedCandidateFile,
  readyForResultEntry: nextRecommendedResultEntryCase.readyForResultEntry,
  candidateCheckStatus: nextRecommendedResultEntryCase.candidateCheckStatus,
  candidateCheckBlockedReason: nextRecommendedResultEntryCase.candidateCheckBlockedReason,
  artifactStatus: nextActionsReport.recommendedSession.nextRecommendedCapture.artifactStatus,
} as const;
assert.deepEqual(
  nextActionsReport.recommendedSession.nextRecommendedCapture,
  nextRecommendedCapture,
  "session script next recommended capture must mirror the next-actions recommended session summary",
);
const finalizationHandoff = nextActionsReport.recommendedSession.finalizationHandoff;
assert.deepEqual(
  finalizationHandoff,
  {
    candidatePath: candidateInitialization.candidate,
    candidatePathPlaceholder: nativeManualResultArtifacts.completedCandidatePlaceholder,
    candidateInitializationCommand: candidateInitialization.command,
    candidateReadinessCommand: candidateReadiness.command,
    candidateApplyCommand: candidateApply.command,
    finalizeSessionCommand: nextActionsReport.recommendedSession.finalizationHandoff.finalizeSessionCommand,
    allInOneSessionCommand: nextActionsReport.recommendedSession.guardedAllInOneCommand,
    completionAuditCommand: "npm run test:completion-audit",
    preFinalizeChecklist: finalizationHandoff.preFinalizeChecklist,
    guardrails: {
      candidateMustExist: true,
      candidateMustBeSeparateFromLiveResults: true,
      candidateMustNotBePlaceholder: true,
      initializationDoesNotCreateCompletionEvidence: true,
      readinessRequiredBeforeApply: true,
      applyRequiredBeforeCompletionAudit: true,
      completionEvidenceRequiresZeroBlockerAudit: true,
    },
  },
  "session script finalization handoff must mirror next-actions candidate flow and guarded session command",
);
assert(
  finalizationHandoff.preFinalizeChecklist.length >= 5 &&
    finalizationHandoff.preFinalizeChecklist.some((item) => item.includes(finalizationHandoff.candidatePath)) &&
    finalizationHandoff.preFinalizeChecklist.some((item) => item.includes("MANUAL_NATIVE_RESULTS_PATH")) &&
    finalizationHandoff.preFinalizeChecklist.some((item) => item.includes("zero-blocker completion audit")),
  "session script finalization handoff checklist must include candidate, env var, and completion audit guidance",
);
const notesCompletionGuardrailByCaseId = new Map(
  resultEntryChecklistReport.cases.map((manualCase) => [manualCase.id, manualCase.notesCompletionGuardrail]),
);
const notesCompletionGuardrailFor = (caseId: string) => {
  const guardrail = notesCompletionGuardrailByCaseId.get(caseId);
  assert(guardrail, `${caseId} must have a notes completion guardrail`);
  return guardrail;
};
assert(
  resultEntryCaseSummaries.every(
    (manualCase) => {
      const guardrail = notesCompletionGuardrailFor(manualCase.id);
      return (
        guardrail.templateFile === manualCase.notesTemplate &&
        guardrail.canonicalNotesFile === manualCase.canonicalNotesFile &&
        guardrail.candidateEvidenceUsesCanonicalNotes === true &&
        guardrail.candidateEvidenceUsesTemplate === false &&
        manualCase.missingEvidenceRecoveryInstructions.every(
          (instruction) =>
            instruction.action === "wait_for_real_native_execution" &&
            instruction.notesTemplate === manualCase.notesTemplate &&
            instruction.canonicalNotesFile === manualCase.canonicalNotesFile &&
            instruction.rule.includes("Do not pre-create"),
        )
      );
    },
  ),
  "session script result-entry handoff must carry canonical-notes guardrails from the checklist report",
);
assert.deepEqual(
  resultEntryCaseSummaries.map((manualCase) => manualCase.id),
  capturePhase.cases.map((manualCase) => manualCase.id),
  "session script result-entry cases must match capture phase case order",
);
assert.deepEqual(
  resultEntryCaseSummaries.map((manualCase) => ({
    id: manualCase.id,
    readyForResultEntry: manualCase.readyForResultEntry,
    candidateCheckStatus: manualCase.candidateCheckStatus,
    candidateBlockedWhileCaseReports: manualCase.readyForResultEntry,
    candidateCheckBlockedReason: manualCase.candidateCheckBlockedReason,
    canonicalNotesFile: manualCase.canonicalNotesFile,
    initializationCommand: manualCase.initializationCommand,
    readinessCommand: manualCase.readinessCommand,
    applyCommand: manualCase.applyCommand,
  })),
  capturePhase.cases.map((manualCase) => ({
    id: manualCase.id,
    readyForResultEntry: manualCase.readyForResultEntry,
    candidateCheckStatus: manualCase.candidateCheckStatus,
    candidateBlockedWhileCaseReports: manualCase.candidateBlockedWhileCaseReports,
    candidateCheckBlockedReason: manualCase.candidateCheckBlockedReason,
    canonicalNotesFile: manualCase.canonicalNotesFile,
    initializationCommand: manualCase.initializationCommand,
    readinessCommand: manualCase.readinessCommand,
    applyCommand: manualCase.applyCommand,
  })),
  "session script result-entry candidate guidance must match next-actions capture phase",
);
assert.deepEqual(
  capturePhase.captureProvenanceChecklist,
  [
    "1. Confirm ANDROID_SERIAL or the selected adb serial matches the device used for every artifact.",
    "2. Confirm com.anonymous.bead_count is installed and foregrounded on the exact screen/action state for this capture.",
    "3. Confirm the capture label matches the current manual step and expected artifact list before pressing Enter.",
    "4. After capture, copy concrete observations into the canonical case notes file, not the notes template.",
    "5. Canonical notes must include App source fingerprint, App source fingerprint files, Evidence reviewed, and Reviewed evidence files for the captured artifacts.",
    "6. Run native result readiness before apply; capture output alone is not completion evidence.",
  ],
  "session script requires next-actions to expose capture provenance checklist",
);
assert.deepEqual(
  captureFilterConsistency,
  {
    filters: captureCommandsReport.script.filters,
    dryRunCommand: `CAPTURE_CASE_ID=<case-id> CAPTURE_LABEL_FILTER=<label> bash ${captureCommandsReport.script.file}`,
    executionPreflightCommand:
      `CAPTURE_CASE_ID=<case-id> CAPTURE_LABEL_FILTER=<label> ${captureCommandsReport.script.executionPreflightOnlyGate} bash ${captureCommandsReport.script.file}`,
    interactiveExecutionCommand:
      `CAPTURE_CASE_ID=<case-id> CAPTURE_LABEL_FILTER=<label> ${captureCommandsReport.script.perCaptureConfirmationGate} bash ${captureCommandsReport.script.file}`,
    continuousExecutionCommand:
      `CAPTURE_CASE_ID=<case-id> CAPTURE_LABEL_FILTER=<label> ${captureCommandsReport.script.executionGate} bash ${captureCommandsReport.script.file}`,
    rule:
      "Use identical CAPTURE_CASE_ID and CAPTURE_LABEL_FILTER values for dry run, execution preflight, and adb-backed capture; rerun dry run and preflight whenever either filter changes.",
  },
  "session script requires next-actions to expose consistent capture-filter command variants",
);
assert.deepEqual(
  staleSourceOnlyCapture,
  {
    gate: captureCommandsReport.staleSourceFilter.gate,
    source: captureCommandsReport.staleSourceFilter.source,
    caseIds: captureCommandsReport.staleSourceFilter.caseIds,
    caseCount: captureCommandsReport.staleSourceFilter.caseCount,
    commandCount: captureCommandsReport.staleSourceFilter.commandCount,
    dryRunCommand: `${captureCommandsReport.staleSourceFilter.gate} bash ${captureCommandsReport.script.file}`,
    executionPreflightCommand:
      `${captureCommandsReport.staleSourceFilter.gate} ${captureCommandsReport.script.executionPreflightOnlyGate} bash ${captureCommandsReport.script.file}`,
    interactiveExecutionCommand:
      `${captureCommandsReport.staleSourceFilter.gate} ${captureCommandsReport.script.perCaptureConfirmationGate} bash ${captureCommandsReport.script.file}`,
    continuousExecutionCommand:
      `${captureCommandsReport.staleSourceFilter.gate} ${captureCommandsReport.script.executionGate} bash ${captureCommandsReport.script.file}`,
    rule:
      "Use STALE_SOURCE_ONLY=1 to limit the capture helper to queue cases whose readyForResultEntry is stale_app_source_evidence_needs_recapture; rerun dry run and preflight before adb-backed capture.",
  },
  "session script requires next-actions to expose stale-source-only capture guidance",
);
assert.deepEqual(
  nextActionsReport.recommendedSession.shortcutExcludedCapture,
  shortcutExcludedCapture,
  "session script requires recommended session shortcut-excluded guidance to match the capture phase",
);
assert(
  shortcutExcludedCapture.cases.every(
    (manualCase) =>
      !staleSourceOnlyCapture.caseIds.includes(manualCase.caseId) &&
      manualCase.invalidArtifactCount > 0 &&
      manualCase.invalidArtifactDetails.length === manualCase.invalidArtifactCount &&
      manualCase.invalidArtifactDetails.every((detail) => detail.artifact.length > 0 && detail.reason.length > 0) &&
      manualCase.reason.includes(`not covered by ${staleSourceOnlyCapture.gate}`),
  ),
  "session script shortcut-excluded capture guidance must only include invalid cases outside STALE_SOURCE_ONLY=1",
);
assert.equal(
  staleAppSourceRecoveryInstructions.length,
  evidenceGapsReport.totals.staleAppSourceFingerprintRecoveryInstructions,
  "session script expects the current artifact-level stale app-source recovery instruction count",
);
assert(
  staleAppSourceRecoveryInstructions.every(
    (instruction) =>
      instruction.action === "recapture_on_current_app_source" &&
      instruction.currentFingerprint === manualPlanReport.appSourceFingerprint.value &&
      instruction.observedFingerprints.length > 0 &&
      instruction.nextCaptureCommand.length > 0 &&
      instruction.canonicalNotesFile.endsWith(`${instruction.caseId}-notes.txt`) &&
      instruction.rule.includes("Do not edit the fingerprint") &&
      instruction.rule.includes("real device or stable simulator") &&
      instruction.rule.includes("completed-candidate evidence"),
  ),
  "session script artifact-level stale app-source recovery instructions must preserve recapture guardrails",
);
const candidateCommandPrefix = `MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidatePlaceholder} `;
const forbiddenFinalizationCandidatePatterns = [
  nativeManualResultArtifacts.liveResults,
  `"$REPO_ROOT"/${nativeManualResultArtifacts.liveResults}`,
  nativeManualResultArtifacts.templateResults,
  `"$REPO_ROOT"/${nativeManualResultArtifacts.templateResults}`,
  nativeManualResultArtifacts.deviceDraft,
  `"$REPO_ROOT"/${nativeManualResultArtifacts.deviceDraft}`,
  nativeManualResultArtifacts.completedCandidateSkeleton,
  `"$REPO_ROOT"/${nativeManualResultArtifacts.completedCandidateSkeleton}`,
  "docs/test-cases/native-manual-result-readiness-report.json",
  "\"$REPO_ROOT\"/docs/test-cases/native-manual-result-readiness-report.json",
  "docs/test-cases/native-manual-result-apply-report.json",
  "\"$REPO_ROOT\"/docs/test-cases/native-manual-result-apply-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "\"$REPO_ROOT\"/docs/test-cases/native-manual-execution-queue-report.json",
] as const;
const sessionLines = [
  "#!/usr/bin/env bash",
  "set -euo pipefail",
  "",
  "# Generated by npm run test:native-manual-session-script.",
  "# Default mode prints the session plan only. Set RUN_NATIVE_SESSION=1 to execute selected phases.",
  "# This helper does not edit manual-native-results.json and must not be treated as completion evidence.",
  "",
  'REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"',
  'cd "$REPO_ROOT"',
  "",
  `ANDROID_SDK_ROOT="\${ANDROID_SDK_ROOT:-${SDK_ROOT}}"`,
  'ANDROID_HOME="${ANDROID_HOME:-$ANDROID_SDK_ROOT}"',
  "export ANDROID_SDK_ROOT ANDROID_HOME",
  'if [[ -d "$ANDROID_SDK_ROOT/platform-tools" ]]; then',
  '  case ":${PATH:-}:" in',
  '    *:"$ANDROID_SDK_ROOT/platform-tools":*) ;;',
  '    *) export PATH="$ANDROID_SDK_ROOT/platform-tools:${PATH:-}" ;;',
  "  esac",
  "fi",
  "",
  'PHASE="${NATIVE_SESSION_PHASE:-plan}"',
  "",
  "validate_optional_session_gate() {",
  "  local name=\"$1\"",
  "  local value=\"${!name:-}\"",
  "  if [[ -n \"$value\" && \"$value\" != \"0\" && \"$value\" != \"1\" ]]; then",
  "    echo \"Native/manual session gate must be unset, 0, or 1: $name=$value\" >&2",
  "    return 1",
  "  fi",
  "}",
  "",
  "validate_session_gates() {",
  "  validate_optional_session_gate RUN_NATIVE_SESSION",
  "  validate_optional_session_gate RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE",
  "  validate_optional_session_gate STALE_SOURCE_ONLY",
  "}",
  "",
  "run_command() {",
  "  local command=\"$1\"",
  "  shift || true",
  "  if [[ \"${RUN_NATIVE_SESSION:-0}\" != \"1\" ]]; then",
  "    printf '[dry-run] %s\\n' \"$command\"",
  "    return 0",
  "  fi",
  "  run_parsed_command \"$command\" \"$@\"",
  "}",
  "",
  "allowed_session_env_name() {",
  "  case \"$1\" in",
  "    RUN_NATIVE_CAPTURE_COMMANDS|RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY|RUN_NATIVE_CAPTURE_CONFIRM_EACH|MANUAL_NATIVE_RESULTS_PATH|STALE_SOURCE_ONLY)",
  "      return 0",
  "      ;;",
  "    *)",
  "      return 1",
  "      ;;",
  "  esac",
  "}",
  "",
  "parse_session_env_assignment() {",
  "  local token=\"$1\"",
  "  if [[ \"$token\" != *=* ]]; then",
  "    return 1",
  "  fi",
  "  local name=\"${token%%=*}\"",
  "  local value=\"${token#*=}\"",
  "  if [[ ! \"$name\" =~ ^[A-Z_][A-Z0-9_]*$ || -z \"$value\" ]]; then",
  "    return 1",
  "  fi",
  "  if ! allowed_session_env_name \"$name\"; then",
  "    return 1",
  "  fi",
  "  return 0",
  "}",
  "",
  "run_parsed_command() {",
  "  local command=\"$1\"",
  "  shift || true",
  "  local tokens=()",
  "  read -r -a tokens <<< \"$command\"",
  "  local env_args=(\"$@\")",
  "  local body_start=0",
  "  local token",
  "  local name",
  "  declare -A seen_env=()",
  "  for token in \"${env_args[@]}\"; do",
  "    if ! parse_session_env_assignment \"$token\"; then",
  "      echo \"Session command extra env assignment is not allowed: $token\" >&2",
  "      return 1",
  "    fi",
  "    name=\"${token%%=*}\"",
  "    seen_env[\"$name\"]=1",
  "  done",
  "  while [[ \"$body_start\" -lt \"${#tokens[@]}\" ]]; do",
  "    token=\"${tokens[$body_start]}\"",
  "    if [[ \"$token\" != *=* ]]; then",
  "      break",
  "    fi",
  "    if ! parse_session_env_assignment \"$token\"; then",
  "      echo \"Session command env assignment is not allowed: $command\" >&2",
  "      return 1",
  "    fi",
  "    name=\"${token%%=*}\"",
  "    if [[ -n \"${seen_env[$name]:-}\" ]]; then",
  "      echo \"Session command env assignment is duplicated: $name\" >&2",
  "      return 1",
  "    fi",
  "    seen_env[\"$name\"]=1",
  "    env_args+=(\"$token\")",
  "    body_start=$((body_start + 1))",
  "  done",
  "  local body=(\"${tokens[@]:$body_start}\")",
  "  if [[ \"${#body[@]}\" -eq 3 && \"${body[0]}\" == \"npm\" && \"${body[1]}\" == \"run\" ]]; then",
  "    env \"${env_args[@]}\" npm run \"${body[2]}\"",
  "    return $?",
  "  fi",
  "  if [[ \"${#body[@]}\" -eq 2 && \"${body[0]}\" == \"bash\" && \"${body[1]}\" == \"docs/test-cases/native-manual-capture-commands.sh\" ]]; then",
  "    env \"${env_args[@]}\" bash \"${body[1]}\"",
  "    return $?",
  "  fi",
  "  if [[ \"${#body[@]}\" -eq 3 && \"${body[0]}\" == \"git\" && \"${body[1]}\" == \"diff\" && \"${body[2]}\" == \"--check\" ]]; then",
  "    env \"${env_args[@]}\" git diff --check",
  "    return $?",
  "  fi",
  "  echo \"Unsupported session command body: $command\" >&2",
  "  return 1",
  "}",
  "",
  "run_candidate_command() {",
  "  local command=\"$1\"",
  "  if [[ \"${RUN_NATIVE_SESSION:-0}\" != \"1\" ]]; then",
  "    run_command \"MANUAL_NATIVE_RESULTS_PATH=<candidate> $command\"",
  "    return 0",
  "  fi",
  "  if [[ -z \"${MANUAL_NATIVE_RESULTS_PATH:-}\" ]]; then",
  "    echo \"Set MANUAL_NATIVE_RESULTS_PATH to the completed native/manual result candidate before finalization.\" >&2",
  "    return 1",
  "  fi",
  "  reject_forbidden_finalization_candidate \"$MANUAL_NATIVE_RESULTS_PATH\"",
  "  require_existing_finalization_candidate \"$MANUAL_NATIVE_RESULTS_PATH\"",
  "  run_command \"$command\" \"MANUAL_NATIVE_RESULTS_PATH=$MANUAL_NATIVE_RESULTS_PATH\"",
  "}",
  "",
  "reject_forbidden_finalization_candidate() {",
  "  local candidate=\"$1\"",
  "  case \"$candidate\" in",
  `    ${nativeManualResultArtifacts.completedCandidatePlaceholder})`,
  "      echo \"MANUAL_NATIVE_RESULTS_PATH must be replaced with a real completed candidate path, not the example placeholder.\" >&2",
  "      return 1",
  "      ;;",
  `    ${forbiddenFinalizationCandidatePatterns.join("|")})`,
  "      echo \"MANUAL_NATIVE_RESULTS_PATH must point to a separate completed candidate, not $candidate.\" >&2",
  "      return 1",
  "      ;;",
  "  esac",
  "}",
  "",
  "require_existing_finalization_candidate() {",
  "  local candidate=\"$1\"",
  "  if [[ ! -f \"$candidate\" ]]; then",
  "    echo \"MANUAL_NATIVE_RESULTS_PATH must point to an existing completed candidate file: $candidate\" >&2",
  "    return 1",
  "  fi",
  "}",
  "",
  "require_finalization_candidate() {",
  "  if [[ \"${RUN_NATIVE_SESSION:-0}\" == \"1\" && -z \"${MANUAL_NATIVE_RESULTS_PATH:-}\" ]]; then",
  "    echo \"Set MANUAL_NATIVE_RESULTS_PATH to the completed native/manual result candidate before finalization.\" >&2",
  "    return 1",
  "  fi",
  "  if [[ \"${RUN_NATIVE_SESSION:-0}\" == \"1\" ]]; then",
  "    reject_forbidden_finalization_candidate \"$MANUAL_NATIVE_RESULTS_PATH\"",
  "    require_existing_finalization_candidate \"$MANUAL_NATIVE_RESULTS_PATH\"",
  "  fi",
  "}",
  "",
  "require_all_phase_finalization_confirmation() {",
  "  if [[ \"${RUN_NATIVE_SESSION:-0}\" == \"1\" && \"${RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE:-0}\" != \"1\" ]]; then",
  "    echo \"Set RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 to run finalization after all-phase capture.\" >&2",
  "    return 1",
  "  fi",
  "}",
  "",
  "require_native_rerun_gate_open() {",
  "  if [[ \"${RUN_NATIVE_SESSION:-0}\" != \"1\" ]]; then",
  "    return 0",
  "  fi",
  `  node - ${shellQuote(NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT)} <<'NODE'`,
  "const fs = require('node:fs');",
  "const path = require('node:path');",
  "const { spawnSync } = require('node:child_process');",
  "const reportPath = process.argv[2];",
  "let report;",
  "try {",
  "  report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));",
  "} catch (error) {",
  "  console.error(`Native rerun gate report is unreadable: ${reportPath}`);",
  "  console.error(error instanceof Error ? error.message : String(error));",
  "  process.exit(1);",
  "}",
  "const gate = report.rerunGate || {};",
  "if (gate.shouldRepeatBlockedNativeAttempts === true) {",
  `  const sdkRoot = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME || ${JSON.stringify(SDK_ROOT)};`,
  "  const runProbe = (command, args) => spawnSync(command, args, { encoding: 'utf8', timeout: 15000 });",
  "  const adbResult = runProbe(path.join(sdkRoot, 'platform-tools', 'adb'), ['devices', '-l']);",
  "  const adbLines = String(adbResult.stdout || '').split(/\\r?\\n/).map((line) => line.trim()).filter(Boolean);",
  "  const onlineAdbDevices = adbLines.filter((line) => !line.startsWith('List of devices') && /\\sdevice(?:\\s|$)/.test(line));",
  "  const devKvmExists = fs.existsSync('/dev/kvm');",
  "  const accelResult = runProbe(path.join(sdkRoot, 'emulator', 'emulator'), ['-accel-check']);",
  "  const hardwareAcceleratedEmulatorAvailable = devKvmExists && accelResult.status === 0;",
  "  if (onlineAdbDevices.length > 0 || hardwareAcceleratedEmulatorAvailable) {",
  "    process.exit(0);",
  "  }",
  "  console.error('Native rerun gate report is open but no live native target signal is currently available.');",
  "  console.error(`Live adb online devices: ${onlineAdbDevices.length}`);",
  "  console.error(`Live /dev/kvm exists: ${devKvmExists}`);",
  "  console.error(`Live emulator acceleration available: ${hardwareAcceleratedEmulatorAvailable}`);",
  "  console.error('Acceptable new native target signals:');",
  "  const openGateSignals = Array.isArray(gate.acceptableNewSignals) ? gate.acceptableNewSignals : [];",
  "  for (const signal of openGateSignals) {",
  "    console.error(`- ${signal}`);",
  "  }",
  "  console.error(`Refresh command: npm run test:native-target-signal`);",
  "  process.exit(1);",
  "}",
  "console.error(`Native rerun gate is closed: ${gate.status || 'unknown'}`);",
  "console.error(`Native rerun gate reason: ${gate.reason || 'Refresh npm run test:native-target-signal before native/manual execution.'}`);",
  "console.error('Acceptable new native target signals:');",
  "const signals = Array.isArray(gate.acceptableNewSignals) ? gate.acceptableNewSignals : [];",
  "for (const signal of signals) {",
  "  console.error(`- ${signal}`);",
  "}",
  "console.error(`Refresh command: npm run test:native-target-signal`);",
  "process.exit(1);",
  "NODE",
  "}",
  "",
  "print_current_adb_state() {",
  "  if ! command -v adb >/dev/null 2>&1; then",
  "    echo \"Live adb online devices: unavailable (adb not on PATH)\"",
  "    return 0",
  "  fi",
  "  local adb_output",
  "  if ! adb_output=\"$(adb devices -l 2>/dev/null)\"; then",
  "    echo \"Live adb online devices: unavailable (adb devices failed)\"",
  "    return 0",
  "  fi",
  "  local online_count",
  "  online_count=\"$(printf '%s\\n' \"$adb_output\" | awk 'NR > 1 && $2 == \"device\" { count += 1 } END { print count + 0 }')\"",
  "  echo \"Live adb online devices: $online_count\"",
  "  if [[ \"$online_count\" != \"0\" ]]; then",
  "    printf '%s\\n' \"$adb_output\" | awk 'NR > 1 && $2 == \"device\" { print \"  - \" $0 }'",
  "  fi",
  "}",
  "",
  "print_plan() {",
  `  echo "Native/manual status: ${nextActionsReport.status}"`,
  `  echo "Generated report online adb devices: ${nextActionsReport.currentBlockers.onlineDeviceCount}"`,
  "  print_current_adb_state",
  `  echo "Missing evidence files: ${nextActionsReport.totals.missingEvidence}"`,
  '  echo "Missing evidence file paths:"',
  ...(nextActionsReport.totals.missingEvidenceFiles.length
    ? nextActionsReport.totals.missingEvidenceFiles.map(
      (evidence) => `  echo ${shellQuote(`  - ${evidence.path} (${evidence.caseId}, ${evidence.kind})`)}`,
    )
    : ['  echo "  - None"']),
  `  echo "Required cases: ${nextActionsReport.totals.caseCount}"`,
  `  echo "Capture commands: ${nextActionsReport.totals.captureCommandCount}"`,
  `  echo "Recommended adb command: ${connectPhase.recommendedAdbCommand} (resolved from ${connectPhase.recommendedAdbCommandSource})"`,
  `  echo "Fallback adb command: ${connectPhase.fallbackAdbCommand} (${connectPhase.fallbackAdbCommandSource})"`,
  `  echo "Current app source fingerprint (${manualPlanReport.appSourceFingerprint.algorithm}): ${manualPlanReport.appSourceFingerprint.value}"`,
  `  echo "App source fingerprint files: ${manualPlanReport.appSourceFingerprint.files.join(", ")}"`,
  `  echo "Device-readiness blockers: device_evidence=${deviceReadinessSummary.deviceEvidenceStatus}, fixture_staging=${deviceReadinessSummary.fixtureStagingStatus}, app_launch=${deviceReadinessSummary.appLaunchPrepStatus}"`,
  `  echo "Native rerun gate: ${deviceReadinessSummary.rerunGate.status}"`,
  `  echo "Repeat blocked native attempts: ${String(deviceReadinessSummary.rerunGate.shouldRepeatBlockedNativeAttempts)}"`,
  `  echo "Native rerun gate reason: ${deviceReadinessSummary.rerunGate.reason}"`,
  '  echo "Acceptable new native target signals:"',
  ...deviceReadinessSummary.rerunGate.acceptableNewSignals.map((signal) => `  echo ${shellQuote(`- ${signal}`)}`),
  `  echo "Session preflight gate: ${deviceReadinessSummary.preflightCommand}"`,
  `  echo "Capture device-evidence gate: ${deviceReadinessSummary.captureDeviceEvidenceGate}"`,
  `  echo "Capture device-evidence ready check: ${deviceReadinessSummary.captureDeviceEvidenceReadyCheck}"`,
  "  echo",
  "  echo \"Connected-device quick start:\"",
  ...connectedDeviceQuickStartLines.map((line) => `  echo ${shellQuote(line)}`),
  "  echo \"  Do not run blocked emulator/package-reuse attempts again until the native target signal changes.\"",
  "  echo",
  "  echo \"Next recommended capture:\"",
  `  echo ${shellQuote(`  Case: ${nextRecommendedCapture.caseId}`)}`,
  `  echo ${shellQuote(`  Label: ${nextRecommendedCapture.captureLabel}`)}`,
  `  echo ${shellQuote(`  Queue command: ${nextRecommendedCapture.nextCaptureCommand}`)}`,
  `  echo ${shellQuote(`  Filtered dry run: ${nextRecommendedCapture.filteredDryRunCommand}`)}`,
  `  echo ${shellQuote(`  Filtered preflight: ${nextRecommendedCapture.filteredPreflightCommand}`)}`,
  `  echo ${shellQuote(`  Filtered interactive capture: ${nextRecommendedCapture.filteredInteractiveCommand}`)}`,
  `  echo ${shellQuote(`  Canonical notes: ${nextRecommendedCapture.canonicalNotesFile}`)}`,
  `  echo ${shellQuote(`  Notes template: ${nextRecommendedCapture.notesTemplate}`)}`,
  `  echo ${shellQuote(`  Completed candidate: ${nextRecommendedCapture.suggestedCandidateFile}`)}`,
  `  echo ${shellQuote(`  Result-entry status: ${nextRecommendedCapture.readyForResultEntry}`)}`,
  `  echo ${shellQuote(`  Candidate checks: ${nextRecommendedCapture.candidateCheckStatus}`)}`,
  `  echo ${shellQuote(`  Candidate blocked reason: ${nextRecommendedCapture.candidateCheckBlockedReason}`)}`,
  `  echo ${shellQuote(`  Capture artifacts ready: ${String(nextRecommendedCapture.artifactStatus.ready)}`)}`,
  `  echo ${shellQuote(`  Capture artifacts expected: ${nextRecommendedCapture.artifactStatus.expectedArtifactCount}`)}`,
  `  echo ${shellQuote(`  Capture artifacts present: ${nextRecommendedCapture.artifactStatus.presentArtifactCount}`)}`,
  `  echo ${shellQuote(`  Capture artifacts missing: ${nextRecommendedCapture.artifactStatus.missingArtifactCount}`)}`,
  `  echo ${shellQuote(`  Capture artifacts invalid: ${nextRecommendedCapture.artifactStatus.invalidArtifactCount}`)}`,
  '  echo "  Expected artifact paths:"',
  ...nextRecommendedCapture.artifactStatus.expectedArtifacts.map((artifact) => `  echo ${shellQuote(`    - ${artifact}`)}`),
  '  echo "  Missing artifact paths:"',
  ...(nextRecommendedCapture.artifactStatus.missingArtifacts.length
    ? nextRecommendedCapture.artifactStatus.missingArtifacts.map((artifact) => `  echo ${shellQuote(`    - ${artifact}`)}`)
    : ['  echo "    - None"']),
  '  echo "  Invalid artifact paths:"',
  ...(nextRecommendedCapture.artifactStatus.invalidArtifacts.length
    ? nextRecommendedCapture.artifactStatus.invalidArtifacts.map((artifact) => `  echo ${shellQuote(`    - ${artifact}`)}`)
    : ['  echo "    - None"']),
  '  echo "  Invalid artifact reasons:"',
  ...(nextRecommendedCapture.artifactStatus.invalidArtifactDetails.length
    ? nextRecommendedCapture.artifactStatus.invalidArtifactDetails.map(
      (detail) => `  echo ${shellQuote(`    - ${detail.artifact}: ${detail.reason}`)}`,
    )
    : ['  echo "    - None"']),
  "  echo \"  Keep the same case and label across dry run, preflight, and interactive capture.\"",
  "  echo",
  "  echo \"Phases:\"",
  "  echo \"  NATIVE_SESSION_PHASE=connect-target bash docs/test-cases/native-manual-device-session.sh\"",
  "  echo \"  NATIVE_SESSION_PHASE=post-signal-check RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh\"",
  "  echo \"  NATIVE_SESSION_PHASE=prepare  RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh\"",
  "  echo \"  NATIVE_SESSION_PHASE=capture-dry-run bash docs/test-cases/native-manual-device-session.sh\"",
  "  echo \"  NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh\"",
  "  echo \"  NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh\"",
  "  echo \"  NATIVE_SESSION_PHASE=capture-continuous RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh\"",
  "  echo \"  STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-dry-run bash docs/test-cases/native-manual-device-session.sh\"",
  "  echo \"  STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh\"",
  "  echo \"  STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh\"",
  `  echo ${shellQuote(`  ${finalizationHandoff.finalizeSessionCommand}`)}`,
  `  echo ${shellQuote(`  ${finalizationHandoff.allInOneSessionCommand}`)}`,
  "  echo",
  "  echo \"Finalization handoff:\"",
  `  echo ${shellQuote(`  Completed candidate path: ${finalizationHandoff.candidatePath}`)}`,
  `  echo ${shellQuote(`  Candidate path placeholder: ${finalizationHandoff.candidatePathPlaceholder}`)}`,
  `  echo ${shellQuote(`  Candidate initialization command: ${finalizationHandoff.candidateInitializationCommand}`)}`,
  `  echo ${shellQuote(`  Candidate readiness command: ${finalizationHandoff.candidateReadinessCommand}`)}`,
  `  echo ${shellQuote(`  Candidate apply command: ${finalizationHandoff.candidateApplyCommand}`)}`,
  `  echo ${shellQuote(`  Finalize session command: ${finalizationHandoff.finalizeSessionCommand}`)}`,
  `  echo ${shellQuote(`  All-in-one session command: ${finalizationHandoff.allInOneSessionCommand}`)}`,
  `  echo ${shellQuote(`  Completion audit command: ${finalizationHandoff.completionAuditCommand}`)}`,
  "  echo \"  Pre-finalize checklist:\"",
  ...finalizationHandoff.preFinalizeChecklist.map((item) => `  echo ${shellQuote(`    - ${item}`)}`),
  `  echo ${shellQuote(`  Candidate must exist: ${String(finalizationHandoff.guardrails.candidateMustExist)}`)}`,
  `  echo ${shellQuote(`  Candidate separate from live results: ${String(finalizationHandoff.guardrails.candidateMustBeSeparateFromLiveResults)}`)}`,
  `  echo ${shellQuote(`  Candidate must not be placeholder: ${String(finalizationHandoff.guardrails.candidateMustNotBePlaceholder)}`)}`,
  `  echo ${shellQuote(`  Initialization is completion evidence: ${String(!finalizationHandoff.guardrails.initializationDoesNotCreateCompletionEvidence)}`)}`,
  `  echo ${shellQuote(`  Readiness required before apply: ${String(finalizationHandoff.guardrails.readinessRequiredBeforeApply)}`)}`,
  `  echo ${shellQuote(`  Apply required before completion audit: ${String(finalizationHandoff.guardrails.applyRequiredBeforeCompletionAudit)}`)}`,
  `  echo ${shellQuote(`  Completion evidence requires zero-blocker audit: ${String(finalizationHandoff.guardrails.completionEvidenceRequiresZeroBlockerAudit)}`)}`,
  "  echo",
  `  echo "Result-entry checklist: ${resultEntryChecklist.command}"`,
  `  echo "Result-entry checklist markdown: ${resultEntryChecklist.markdown}"`,
  `  echo "Result-entry checklist report: ${resultEntryChecklist.report}"`,
  `  echo "Completed-candidate initialization: ${candidateInitialization.command}"`,
  `  echo "Completed-candidate initialization report: ${candidateInitialization.report}"`,
  `  echo "Completed-candidate initialization note: ${candidateInitialization.purpose}"`,
  `  echo "Completed-candidate readiness: ${candidateReadiness.command}"`,
  `  echo "Completed-candidate readiness report: ${candidateReadiness.report}"`,
  `  echo "Completed-candidate readiness note: ${candidateReadiness.purpose}"`,
  `  echo "Completed-candidate apply: ${candidateApply.command}"`,
  `  echo "Completed-candidate apply report: ${candidateApply.report}"`,
  `  echo "Completed-candidate apply note: ${candidateApply.purpose}"`,
  `  echo "Result-entry pending skeleton cases: ${resultEntrySummary.pendingSkeletonCaseCount}"`,
  `  echo "Result-entry blocked cases: ${resultEntrySummary.blockedResultEntryCaseCount}"`,
  `  echo "Result-entry required fields to update: ${resultEntrySummary.requiredFieldCount}"`,
  `  echo "Result-entry required evidence prompts: ${resultEntrySummary.requiredEvidencePromptCount}"`,
  `  echo "Result-entry required step prompts: ${resultEntrySummary.requiredStepPromptCount}"`,
  `  echo "Result-entry expected result prompts: ${resultEntrySummary.expectedResultPromptCount}"`,
  `  echo "Result-entry required outcome notes: ${resultEntrySummary.requiredOutcomeNoteCount}"`,
  `  echo "Result-entry evidence paths to list: ${resultEntrySummary.evidenceToListCount}"`,
  `  echo "Result-entry queue artifact paths to list: ${resultEntrySummary.queueArtifactEvidenceCount}"`,
  `  echo "Result-entry ready capture commands: ${resultEntrySummary.captureManifestReadyCommandCount}"`,
  `  echo "Result-entry missing capture artifacts: ${resultEntrySummary.captureManifestMissingArtifactCount}"`,
  `  echo "Result-entry invalid capture artifacts: ${resultEntrySummary.captureManifestInvalidArtifactCount}"`,
  "  echo \"Use the checklist while filling the completed candidate; it is not completion evidence.\"",
  "  echo",
  "  echo \"Result-entry case handoff:\"",
  ...resultEntryCaseSummaries.flatMap((manualCase) => {
    const guardrail = notesCompletionGuardrailFor(manualCase.id);
    return [
      `  echo ${shellQuote(`  Case: ${manualCase.id}`)}`,
      `  echo ${shellQuote(`    Completion blockers covered when passed: ${manualCase.completionBlockersCoveredWhenPassed.join(", ")}`)}`,
      `  echo ${shellQuote(`    Next capture: ${manualCase.nextCaptureCommand}`)}`,
      `  echo ${shellQuote(`    Notes template: ${manualCase.notesTemplate}`)}`,
      `  echo ${shellQuote(`    Canonical notes: ${manualCase.canonicalNotesFile}`)}`,
      `  echo ${shellQuote(`    Notes replacement rule: ${guardrail.rule}`)}`,
      `  echo ${shellQuote(`    Candidate evidence uses canonical notes: ${guardrail.candidateEvidenceUsesCanonicalNotes ? "yes" : "no"}`)}`,
      `  echo ${shellQuote(`    Candidate evidence uses notes template: ${guardrail.candidateEvidenceUsesTemplate ? "yes" : "no"}`)}`,
      `  echo ${shellQuote(`    Suggested completed candidate: ${manualCase.suggestedCandidateFile}`)}`,
      `  echo ${shellQuote(`    Result-entry status: ${manualCase.readyForResultEntry}`)}`,
      `  echo ${shellQuote(`    Candidate checks: ${manualCase.candidateCheckStatus}`)}`,
      `  echo ${shellQuote(`    Candidate checks blocked while case reports: ${manualCase.candidateBlockedWhileCaseReports}`)}`,
      `  echo ${shellQuote(`    Candidate blocked reason: ${manualCase.candidateCheckBlockedReason}`)}`,
      ...(manualCase.missingEvidenceRecoveryInstructions.length
        ? [
            `  echo ${shellQuote("    Missing evidence recovery:")}`,
            ...manualCase.missingEvidenceRecoveryInstructions.map(
              (instruction) => `  echo ${shellQuote(`      - ${instruction.path}: ${instruction.rule}`)}`,
            ),
          ]
        : [`  echo ${shellQuote("    Missing evidence recovery: none")}`]),
      `  echo ${shellQuote(`    Evidence paths to list: ${manualCase.evidenceToListCount}`)}`,
      `  echo ${shellQuote(`    Queue artifact paths expected: ${manualCase.queueArtifactEvidenceCount}`)}`,
      `  echo ${shellQuote(`    Missing capture artifacts: ${manualCase.captureManifestMissingArtifactCount}`)}`,
      `  echo ${shellQuote(`    Invalid capture artifacts: ${manualCase.captureManifestInvalidArtifactCount}`)}`,
      `  echo ${shellQuote(`    Candidate init: ${manualCase.initializationCommand}`)}`,
      `  echo ${shellQuote(`    Candidate readiness: ${manualCase.readinessCommand}`)}`,
      `  echo ${shellQuote(`    Candidate apply: ${manualCase.applyCommand}`)}`,
    ];
  }),
  "  echo",
  "  echo \"Capture filters are passed through to the capture helper: CAPTURE_CASE_ID and CAPTURE_LABEL_FILTER.\"",
  `  echo ${shellQuote(`Capture filter consistency rule: ${captureFilterConsistency.rule}`)}`,
  `  echo ${shellQuote(`Filtered dry run example: ${captureFilterConsistency.dryRunCommand}`)}`,
  `  echo ${shellQuote(`Filtered preflight example: ${captureFilterConsistency.executionPreflightCommand}`)}`,
  `  echo ${shellQuote(`Filtered interactive capture example: ${captureFilterConsistency.interactiveExecutionCommand}`)}`,
  `  echo ${shellQuote(`Stale-source-only capture gate: ${staleSourceOnlyCapture.gate}`)}`,
  `  echo ${shellQuote(`Stale-source-only cases: ${staleSourceOnlyCapture.caseCount}`)}`,
  `  echo ${shellQuote(`Stale-source-only commands: ${staleSourceOnlyCapture.commandCount}`)}`,
  `  echo ${shellQuote(`Stale-source-only rule: ${staleSourceOnlyCapture.rule}`)}`,
  `  echo ${shellQuote(`Stale-source-only dry run example: ${staleSourceOnlyCapture.dryRunCommand}`)}`,
  `  echo ${shellQuote(`Stale-source-only preflight example: ${staleSourceOnlyCapture.executionPreflightCommand}`)}`,
  `  echo ${shellQuote(`Stale-source-only interactive capture example: ${staleSourceOnlyCapture.interactiveExecutionCommand}`)}`,
  `  echo ${shellQuote(`Shortcut-excluded stale/invalid cases: ${shortcutExcludedCapture.caseCount}`)}`,
  `  echo ${shellQuote(`Shortcut-excluded commands: ${shortcutExcludedCapture.commandCount}`)}`,
  `  echo ${shellQuote(`Shortcut-excluded rule: ${shortcutExcludedCapture.rule}`)}`,
  ...shortcutExcludedCapture.cases.flatMap((manualCase) => [
    `  echo ${shellQuote(`  Case: ${manualCase.caseId}`)}`,
    `  echo ${shellQuote(`    Not covered by ${shortcutExcludedCapture.gate}: yes`)}`,
    `  echo ${shellQuote(`    Result-entry status: ${manualCase.readyForResultEntry}`)}`,
    `  echo ${shellQuote(`    Command count: ${manualCase.commandCount}`)}`,
    `  echo ${shellQuote(`    Invalid capture artifacts: ${manualCase.invalidArtifactCount}`)}`,
    `  echo ${shellQuote("    Invalid artifact reasons:")}`,
    ...manualCase.invalidArtifactDetails.map(
      (detail) => `  echo ${shellQuote(`      - ${detail.label}: ${detail.artifact}: ${detail.reason}`)}`,
    ),
    `  echo ${shellQuote(`    Next capture: ${manualCase.nextCaptureCommand}`)}`,
    `  echo ${shellQuote(`    Filtered dry run: ${manualCase.filteredDryRunCommand}`)}`,
    `  echo ${shellQuote(`    Filtered preflight: ${manualCase.filteredPreflightCommand}`)}`,
    `  echo ${shellQuote(`    Filtered interactive capture: ${manualCase.filteredInteractiveCommand}`)}`,
    `  echo ${shellQuote(`    Canonical notes: ${manualCase.canonicalNotesFile}`)}`,
    `  echo ${shellQuote(`    Reason: ${manualCase.reason}`)}`,
  ]),
  `  echo ${shellQuote(`Artifact-level stale app-source recapture actions: ${staleAppSourceRecoveryInstructions.length}`)}`,
  `  echo ${shellQuote("Artifact-level recapture rule: Do not edit stale fingerprints by hand; rerun each listed command on a real device or stable simulator and refresh canonical notes from observed results before completed-candidate evidence.")}`,
  ...staleAppSourceRecoveryInstructions.map(
    (instruction) =>
      `  echo ${shellQuote(`  ${instruction.caseId}: ${instruction.path} -> ${instruction.nextCaptureCommand}; notes ${instruction.canonicalNotesFile}`)}`,
  ),
  "  echo \"Capture provenance checklist:\"",
  ...capturePhase.captureProvenanceChecklist.map((item) => `  echo ${shellQuote(item)}`),
  "}",
  "",
  "run_connect_target_guidance() {",
  "  if [[ \"${RUN_NATIVE_SESSION:-0}\" == \"1\" ]]; then",
  "    echo \"connect-target is guidance-only; run the printed commands yourself after replacing any wireless adb placeholders.\" >&2",
  "    return 1",
  "  fi",
  "  echo \"Connect-target guidance only.\"",
  `  echo ${shellQuote(`Recommended adb command: ${connectPhase.recommendedAdbCommand} (resolved from ${connectPhase.recommendedAdbCommandSource})`)}`,
  `  echo ${shellQuote(`Fallback adb command: ${connectPhase.fallbackAdbCommand} (${connectPhase.fallbackAdbCommandSource})`)}`,
  `  echo ${shellQuote(`Native rerun gate: ${deviceReadinessSummary.rerunGate.status}`)}`,
  `  echo ${shellQuote(`Repeat blocked native attempts: ${String(deviceReadinessSummary.rerunGate.shouldRepeatBlockedNativeAttempts)}`)}`,
  `  echo ${shellQuote(`Native rerun gate reason: ${deviceReadinessSummary.rerunGate.reason}`)}`,
  "  echo \"Connected-device quick start:\"",
  ...connectedDeviceQuickStartLines.map((line) => `  echo ${shellQuote(line)}`),
  "  echo \"Replace <device-ip:pair-port>, <pair-code>, and <device-ip:connect-port> before running wireless adb commands.\"",
  "  echo \"This phase does not execute adb, does not collect native evidence, and does not create completion evidence.\"",
  "}",
  "",
  "run_post_signal_check() {",
  "  echo \"Refreshing post-signal native/manual gates.\"",
  "  run_command 'npm run test:native-target-signal'",
  "  require_native_rerun_gate_open",
  "  run_command 'npm run test:native-unblocker'",
  "  run_command 'npm run test:native-target-signal'",
  "  require_native_rerun_gate_open",
  "  run_command 'npm run test:native-readiness'",
  "  run_command 'npm run test:native-manual-next-actions'",
  "  run_command 'npm run test:native-manual-runbook'",
  "  run_command 'npm run test:native-manual-session-preflight'",
  "  run_command 'npm run test:native-manual-handoff'",
  "}",
  "",
  "run_prepare() {",
  "  require_native_rerun_gate_open",
  "  echo \"Preparing connected native target.\"",
  ...prepareCommands.map((command) => `  run_command ${shellQuote(command)}`),
  "}",
  "",
  "run_capture_dry_run() {",
  `  bash ${shellQuote(captureCommandsReport.script.file)}`,
  "}",
  "",
  "run_capture_preflight() {",
  "  require_native_rerun_gate_open",
  `  run_command ${shellQuote(`RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 bash ${captureCommandsReport.script.file}`)}`,
  "}",
  "",
  "run_capture_interactive() {",
  "  require_native_rerun_gate_open",
  `  run_command ${shellQuote(`RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 bash ${captureCommandsReport.script.file}`)}`,
  "}",
  "",
  "run_capture_continuous() {",
  "  require_native_rerun_gate_open",
  `  run_command ${shellQuote(`RUN_NATIVE_CAPTURE_COMMANDS=1 bash ${captureCommandsReport.script.file}`)}`,
  "}",
  "",
  "run_finalize() {",
  "  echo \"Refreshing native/manual reports and applying only a validated completed candidate.\"",
  "  require_finalization_candidate",
  ...finalizationCommands.map((command) =>
    command.startsWith(candidateCommandPrefix)
      ? `  run_candidate_command ${shellQuote(command.slice(candidateCommandPrefix.length))}`
      : `  run_command ${shellQuote(command)}`,
  ),
  "}",
  "",
  "validate_session_gates",
  "",
  "case \"$PHASE\" in",
  "  plan)",
  "    print_plan",
  "    ;;",
  "  connect-target)",
  "    run_connect_target_guidance",
  "    ;;",
  "  post-signal-check)",
  "    run_post_signal_check",
  "    ;;",
  "  prepare)",
  "    run_prepare",
  "    ;;",
  "  capture-dry-run)",
  "    run_capture_dry_run",
  "    ;;",
  "  capture-preflight)",
  "    run_capture_preflight",
  "    ;;",
  "  capture-interactive)",
  "    run_capture_interactive",
  "    ;;",
  "  capture-continuous)",
  "    run_capture_continuous",
  "    ;;",
  "  finalize)",
  "    run_finalize",
  "    ;;",
  "  all)",
  "    require_all_phase_finalization_confirmation",
  "    run_post_signal_check",
  "    run_prepare",
  "    run_command 'npm run test:native-manual-session-preflight'",
  "    run_capture_preflight",
  "    run_capture_interactive",
  "    run_finalize",
  "    ;;",
  "  *)",
  "    echo \"Unknown NATIVE_SESSION_PHASE: $PHASE\" >&2",
  "    exit 1",
  "    ;;",
  "esac",
  "",
];
const sessionScript = sessionLines.join("\n");

assert(sessionScript.includes("RUN_NATIVE_SESSION:-0"), "session script must default to dry-run mode");
assert(sessionScript.includes("NATIVE_SESSION_PHASE"), "session script must expose phase control");
assert(sessionScript.includes(captureCommandsReport.script.file), "session script must delegate to capture helper");
assert(sessionScript.includes("manual-native-results.json"), "session script must keep result boundary visible");
assert(sessionScript.includes(resultEntryChecklist.command), "session script must print the result-entry checklist command");
assert(sessionScript.includes(resultEntryChecklist.markdown), "session script must print the result-entry checklist markdown path");
assert(sessionScript.includes(resultEntryChecklist.report), "session script must print the result-entry checklist report path");
assert(sessionScript.includes("must not be treated as completion evidence"), "session script must keep completion boundary visible");
assert(sessionScript.includes("run_parsed_command"), "session script must parse known command forms before execution");
assert(
  sessionScript.includes(NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT) &&
    sessionScript.includes("Refresh command: npm run test:native-target-signal") &&
    sessionScript.includes("gate.shouldRepeatBlockedNativeAttempts === true"),
  "session script must read the current native target signal report at execution time",
);
assert(sessionScript.includes(`ANDROID_SDK_ROOT="\${ANDROID_SDK_ROOT:-${SDK_ROOT}}"`), "session script must default Android SDK root");
assert(
  sessionScript.includes('export PATH="$ANDROID_SDK_ROOT/platform-tools:${PATH:-}"'),
  "session script must prepend Android platform-tools when present",
);
assert(!sessionScript.includes('bash -lc "$command"'), "session script must not execute command strings through bash -lc");

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(SESSION_SCRIPT_PATH, sessionScript);
chmodSync(SESSION_SCRIPT_PATH, 0o755);
const sessionScriptExecutable = Boolean(statSync(SESSION_SCRIPT_PATH).mode & 0o111);
assert(sessionScriptExecutable, "session script must be executable for direct native/manual use");
const sessionScriptRelativePath = path.relative(process.cwd(), SESSION_SCRIPT_PATH);

const dryRun = runSessionScript();
assert.equal(dryRun.status, 0, `session script plan dry-run must pass: ${dryRun.stderr}`);
const directExecutablePlanDryRun = spawnSync(sessionScriptRelativePath, [], {
  cwd: process.cwd(),
  encoding: "utf8",
  timeout: 30000,
  env: { ...process.env, RUN_NATIVE_SESSION: "0" },
});
assert.equal(
  directExecutablePlanDryRun.status,
  0,
  `session script direct executable plan dry-run must pass: ${directExecutablePlanDryRun.stderr}`,
);
assert.equal(directExecutablePlanDryRun.stderr.trim(), "", "session script direct executable plan dry-run must not write stderr");
assert(
  directExecutablePlanDryRun.stdout.includes("Native/manual status: missing_native_manual_evidence") &&
    directExecutablePlanDryRun.stdout.includes("Connected-device quick start:") &&
    directExecutablePlanDryRun.stdout.includes("Finalization handoff:") &&
    !directExecutablePlanDryRun.stdout.includes("[dry-run] npm run test:native-device-evidence"),
  "session script direct executable entrypoint must print the default plan without executing device phases",
);
const npmSessionDryRun = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "native-manual-session"], {
  cwd: process.cwd(),
  encoding: "utf8",
  timeout: 30000,
  env: { ...process.env, RUN_NATIVE_SESSION: "0" },
});
assert.equal(npmSessionDryRun.status, 0, `native-manual-session npm dry-run must pass: ${npmSessionDryRun.stderr}`);
assert(
  npmSessionDryRun.stdout.includes("Native/manual status: missing_native_manual_evidence") &&
    npmSessionDryRun.stdout.includes("Connected-device quick start:") &&
    npmSessionDryRun.stdout.includes("Finalization handoff:") &&
    !npmSessionDryRun.stdout.includes("[dry-run] npm run test:native-device-evidence"),
  "native-manual-session npm entry must print the default plan without executing device phases",
);
const planSummaryLines = outputLines(dryRun.stdout);
const expectedConnectedDeviceQuickStartLines = connectedDeviceQuickStartLines;
let previousQuickStartLineIndex = -1;
for (const line of expectedConnectedDeviceQuickStartLines) {
  const lineIndex = planSummaryLines.indexOf(line);
  assert(lineIndex > previousQuickStartLineIndex, `session script quick start is missing or misordered: ${line}`);
  previousQuickStartLineIndex = lineIndex;
}
assert(
  dryRun.stdout.includes("Native/manual status: missing_native_manual_evidence") &&
    dryRun.stdout.includes(`Generated report online adb devices: ${nextActionsReport.currentBlockers.onlineDeviceCount}`) &&
    /Live adb online devices: (?:\d+|unavailable \()/.test(dryRun.stdout) &&
    dryRun.stdout.includes("Missing evidence file paths:") &&
    nextActionsReport.totals.missingEvidenceFiles.every((evidence) =>
      dryRun.stdout.includes(`  - ${evidence.path} (${evidence.caseId}, ${evidence.kind})`),
    ) &&
    dryRun.stdout.includes(
      `Recommended adb command: ${connectPhase.recommendedAdbCommand} (resolved from ${connectPhase.recommendedAdbCommandSource})`,
    ) &&
    dryRun.stdout.includes(`Fallback adb command: ${connectPhase.fallbackAdbCommand} (${connectPhase.fallbackAdbCommandSource})`) &&
    dryRun.stdout.includes("NATIVE_SESSION_PHASE=prepare") &&
    dryRun.stdout.includes(`MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidatePlaceholder}`) &&
    dryRun.stdout.includes("Finalization handoff:") &&
    dryRun.stdout.includes(`  Completed candidate path: ${finalizationHandoff.candidatePath}`) &&
    dryRun.stdout.includes(`  Candidate path placeholder: ${finalizationHandoff.candidatePathPlaceholder}`) &&
    dryRun.stdout.includes(`  Candidate initialization command: ${finalizationHandoff.candidateInitializationCommand}`) &&
    dryRun.stdout.includes(`  Candidate readiness command: ${finalizationHandoff.candidateReadinessCommand}`) &&
    dryRun.stdout.includes(`  Candidate apply command: ${finalizationHandoff.candidateApplyCommand}`) &&
    dryRun.stdout.includes(`  Finalize session command: ${finalizationHandoff.finalizeSessionCommand}`) &&
    dryRun.stdout.includes(`  All-in-one session command: ${finalizationHandoff.allInOneSessionCommand}`) &&
    dryRun.stdout.includes(`  Completion audit command: ${finalizationHandoff.completionAuditCommand}`) &&
    finalizationHandoff.preFinalizeChecklist.every((item) => dryRun.stdout.includes(`    - ${item}`)) &&
    dryRun.stdout.includes(`  Candidate must exist: ${String(finalizationHandoff.guardrails.candidateMustExist)}`) &&
    dryRun.stdout.includes(
      `  Candidate separate from live results: ${String(finalizationHandoff.guardrails.candidateMustBeSeparateFromLiveResults)}`,
    ) &&
    dryRun.stdout.includes(`  Candidate must not be placeholder: ${String(finalizationHandoff.guardrails.candidateMustNotBePlaceholder)}`) &&
    dryRun.stdout.includes(
      `  Initialization is completion evidence: ${String(!finalizationHandoff.guardrails.initializationDoesNotCreateCompletionEvidence)}`,
    ) &&
    dryRun.stdout.includes(`  Readiness required before apply: ${String(finalizationHandoff.guardrails.readinessRequiredBeforeApply)}`) &&
    dryRun.stdout.includes(
      `  Apply required before completion audit: ${String(finalizationHandoff.guardrails.applyRequiredBeforeCompletionAudit)}`,
    ) &&
    dryRun.stdout.includes(
      `  Completion evidence requires zero-blocker audit: ${String(finalizationHandoff.guardrails.completionEvidenceRequiresZeroBlockerAudit)}`,
    ) &&
    dryRun.stdout.includes(`Current app source fingerprint (${manualPlanReport.appSourceFingerprint.algorithm}): ${manualPlanReport.appSourceFingerprint.value}`) &&
    dryRun.stdout.includes(`App source fingerprint files: ${manualPlanReport.appSourceFingerprint.files.join(", ")}`) &&
    dryRun.stdout.includes(
      `Device-readiness blockers: device_evidence=${deviceReadinessSummary.deviceEvidenceStatus}, fixture_staging=${deviceReadinessSummary.fixtureStagingStatus}, app_launch=${deviceReadinessSummary.appLaunchPrepStatus}`,
    ) &&
    dryRun.stdout.includes(`Native rerun gate: ${deviceReadinessSummary.rerunGate.status}`) &&
    dryRun.stdout.includes(`Repeat blocked native attempts: ${String(deviceReadinessSummary.rerunGate.shouldRepeatBlockedNativeAttempts)}`) &&
    dryRun.stdout.includes(`Native rerun gate reason: ${deviceReadinessSummary.rerunGate.reason}`) &&
    dryRun.stdout.includes("Acceptable new native target signals:") &&
    deviceReadinessSummary.rerunGate.acceptableNewSignals.every((signal) => dryRun.stdout.includes(`- ${signal}`)) &&
    dryRun.stdout.includes(`Session preflight gate: ${deviceReadinessSummary.preflightCommand}`) &&
    dryRun.stdout.includes(`Capture device-evidence gate: ${deviceReadinessSummary.captureDeviceEvidenceGate}`) &&
    dryRun.stdout.includes(`Capture device-evidence ready check: ${deviceReadinessSummary.captureDeviceEvidenceReadyCheck}`) &&
    dryRun.stdout.includes("Connected-device quick start:") &&
    expectedConnectedDeviceQuickStartLines.every((line) => planSummaryLines.includes(line)) &&
    dryRun.stdout.includes("  NATIVE_SESSION_PHASE=connect-target bash docs/test-cases/native-manual-device-session.sh") &&
    dryRun.stdout.includes(
      "  STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-dry-run bash docs/test-cases/native-manual-device-session.sh",
    ) &&
    dryRun.stdout.includes(
      "  STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    ) &&
    dryRun.stdout.includes(
      "  STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    ) &&
    dryRun.stdout.includes("  Do not run blocked emulator/package-reuse attempts again until the native target signal changes.") &&
    dryRun.stdout.includes("Next recommended capture:") &&
    dryRun.stdout.includes("npm run native-manual-post-signal-check") &&
    dryRun.stdout.includes(
      "  NATIVE_SESSION_PHASE=post-signal-check RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    ) &&
    dryRun.stdout.includes(`  Case: ${nextRecommendedCapture.caseId}`) &&
    dryRun.stdout.includes(`  Label: ${nextRecommendedCapture.captureLabel}`) &&
    dryRun.stdout.includes(`  Queue command: ${nextRecommendedCapture.nextCaptureCommand}`) &&
    dryRun.stdout.includes(`  Filtered dry run: ${nextRecommendedCapture.filteredDryRunCommand}`) &&
    dryRun.stdout.includes(`  Filtered preflight: ${nextRecommendedCapture.filteredPreflightCommand}`) &&
    dryRun.stdout.includes(`  Filtered interactive capture: ${nextRecommendedCapture.filteredInteractiveCommand}`) &&
    dryRun.stdout.includes(`  Canonical notes: ${nextRecommendedCapture.canonicalNotesFile}`) &&
    dryRun.stdout.includes(`  Notes template: ${nextRecommendedCapture.notesTemplate}`) &&
    dryRun.stdout.includes(`  Completed candidate: ${nextRecommendedCapture.suggestedCandidateFile}`) &&
    dryRun.stdout.includes(`  Result-entry status: ${nextRecommendedCapture.readyForResultEntry}`) &&
    dryRun.stdout.includes(`  Candidate checks: ${nextRecommendedCapture.candidateCheckStatus}`) &&
    dryRun.stdout.includes(`  Candidate blocked reason: ${nextRecommendedCapture.candidateCheckBlockedReason}`) &&
    dryRun.stdout.includes(`  Capture artifacts ready: ${String(nextRecommendedCapture.artifactStatus.ready)}`) &&
    dryRun.stdout.includes(`  Capture artifacts expected: ${nextRecommendedCapture.artifactStatus.expectedArtifactCount}`) &&
    dryRun.stdout.includes(`  Capture artifacts present: ${nextRecommendedCapture.artifactStatus.presentArtifactCount}`) &&
    dryRun.stdout.includes(`  Capture artifacts missing: ${nextRecommendedCapture.artifactStatus.missingArtifactCount}`) &&
    dryRun.stdout.includes(`  Capture artifacts invalid: ${nextRecommendedCapture.artifactStatus.invalidArtifactCount}`) &&
    nextRecommendedCapture.artifactStatus.expectedArtifacts.every((artifact) => dryRun.stdout.includes(`    - ${artifact}`)) &&
    nextRecommendedCapture.artifactStatus.missingArtifacts.every((artifact) => dryRun.stdout.includes(`    - ${artifact}`)) &&
    nextRecommendedCapture.artifactStatus.invalidArtifacts.every((artifact) => dryRun.stdout.includes(`    - ${artifact}`)) &&
    nextRecommendedCapture.artifactStatus.invalidArtifactDetails.every((detail) =>
      dryRun.stdout.includes(`    - ${detail.artifact}: ${detail.reason}`),
    ) &&
    dryRun.stdout.includes("  Keep the same case and label across dry run, preflight, and interactive capture.") &&
    dryRun.stdout.includes("npm run test:native-manual-result-entry-checklist") &&
    dryRun.stdout.includes("docs/test-cases/native-manual-result-entry-checklist.md") &&
    dryRun.stdout.includes(`Completed-candidate initialization: ${nativeManualResultArtifactCommands.completedCandidateInit}`) &&
    dryRun.stdout.includes("Completed-candidate initialization report: docs/test-cases/native-manual-result-candidate-init-report.json") &&
    dryRun.stdout.includes(`Result-entry required evidence prompts: ${resultEntrySummary.requiredEvidencePromptCount}`) &&
    dryRun.stdout.includes(`Result-entry required step prompts: ${resultEntrySummary.requiredStepPromptCount}`) &&
    dryRun.stdout.includes(`Result-entry expected result prompts: ${resultEntrySummary.expectedResultPromptCount}`) &&
    dryRun.stdout.includes(`Result-entry required outcome notes: ${resultEntrySummary.requiredOutcomeNoteCount}`) &&
    dryRun.stdout.includes(`Result-entry missing capture artifacts: ${resultEntrySummary.captureManifestMissingArtifactCount}`) &&
    dryRun.stdout.includes(`Result-entry invalid capture artifacts: ${resultEntrySummary.captureManifestInvalidArtifactCount}`) &&
    dryRun.stdout.includes("Candidate checks blocked while case reports: stale_app_source_evidence_needs_recapture") &&
    dryRun.stdout.includes("Candidate checks blocked while case reports: missing_evidence_files") &&
    resultEntryCaseSummaries.every(
      (manualCase) => {
        const guardrail = notesCompletionGuardrailFor(manualCase.id);
        return (
          dryRun.stdout.includes(`  Case: ${manualCase.id}`) &&
          dryRun.stdout.includes(
            `    Completion blockers covered when passed: ${manualCase.completionBlockersCoveredWhenPassed.join(", ")}`,
          ) &&
          dryRun.stdout.includes(`    Next capture: ${manualCase.nextCaptureCommand}`) &&
          dryRun.stdout.includes(`    Notes template: ${manualCase.notesTemplate}`) &&
          dryRun.stdout.includes(`    Canonical notes: ${manualCase.canonicalNotesFile}`) &&
          dryRun.stdout.includes(`    Notes replacement rule: ${guardrail.rule}`) &&
          (manualCase.missingEvidenceRecoveryInstructions.length === 0 ||
            manualCase.missingEvidenceRecoveryInstructions.every(
              (instruction) => dryRun.stdout.includes(`      - ${instruction.path}: ${instruction.rule}`),
            )) &&
          dryRun.stdout.includes(
            `    Candidate evidence uses canonical notes: ${guardrail.candidateEvidenceUsesCanonicalNotes ? "yes" : "no"}`,
          ) &&
          dryRun.stdout.includes(
            `    Candidate evidence uses notes template: ${guardrail.candidateEvidenceUsesTemplate ? "yes" : "no"}`,
          ) &&
          dryRun.stdout.includes(`    Suggested completed candidate: ${manualCase.suggestedCandidateFile}`) &&
          dryRun.stdout.includes(`    Candidate init: ${manualCase.initializationCommand}`) &&
          dryRun.stdout.includes(`    Candidate readiness: ${manualCase.readinessCommand}`) &&
          dryRun.stdout.includes(`    Candidate apply: ${manualCase.applyCommand}`)
        );
      },
    ) &&
    dryRun.stdout.includes("CAPTURE_CASE_ID") &&
    dryRun.stdout.includes(`Capture filter consistency rule: ${captureFilterConsistency.rule}`) &&
    dryRun.stdout.includes(`Filtered dry run example: ${captureFilterConsistency.dryRunCommand}`) &&
    dryRun.stdout.includes(`Filtered preflight example: ${captureFilterConsistency.executionPreflightCommand}`) &&
    dryRun.stdout.includes(`Filtered interactive capture example: ${captureFilterConsistency.interactiveExecutionCommand}`) &&
    dryRun.stdout.includes(`Stale-source-only capture gate: ${staleSourceOnlyCapture.gate}`) &&
    dryRun.stdout.includes(`Stale-source-only commands: ${staleSourceOnlyCapture.commandCount}`) &&
    dryRun.stdout.includes(`Stale-source-only dry run example: ${staleSourceOnlyCapture.dryRunCommand}`) &&
    dryRun.stdout.includes(`Stale-source-only preflight example: ${staleSourceOnlyCapture.executionPreflightCommand}`) &&
    dryRun.stdout.includes(`Stale-source-only interactive capture example: ${staleSourceOnlyCapture.interactiveExecutionCommand}`) &&
    dryRun.stdout.includes(`Shortcut-excluded stale/invalid cases: ${shortcutExcludedCapture.caseCount}`) &&
    dryRun.stdout.includes(`Shortcut-excluded commands: ${shortcutExcludedCapture.commandCount}`) &&
    dryRun.stdout.includes(`Shortcut-excluded rule: ${shortcutExcludedCapture.rule}`) &&
    shortcutExcludedCapture.cases.every(
      (manualCase) =>
        dryRun.stdout.includes(`  Case: ${manualCase.caseId}`) &&
        dryRun.stdout.includes(`    Not covered by ${shortcutExcludedCapture.gate}: yes`) &&
        dryRun.stdout.includes(`    Result-entry status: ${manualCase.readyForResultEntry}`) &&
        dryRun.stdout.includes(`    Command count: ${manualCase.commandCount}`) &&
        dryRun.stdout.includes(`    Invalid capture artifacts: ${manualCase.invalidArtifactCount}`) &&
        dryRun.stdout.includes("    Invalid artifact reasons:") &&
        manualCase.invalidArtifactDetails.every((detail) =>
          dryRun.stdout.includes(`      - ${detail.label}: ${detail.artifact}: ${detail.reason}`),
        ) &&
        dryRun.stdout.includes(`    Next capture: ${manualCase.nextCaptureCommand}`) &&
        dryRun.stdout.includes(`    Filtered dry run: ${manualCase.filteredDryRunCommand}`) &&
        dryRun.stdout.includes(`    Filtered preflight: ${manualCase.filteredPreflightCommand}`) &&
        dryRun.stdout.includes(`    Filtered interactive capture: ${manualCase.filteredInteractiveCommand}`) &&
        dryRun.stdout.includes(`    Canonical notes: ${manualCase.canonicalNotesFile}`) &&
        dryRun.stdout.includes(`    Reason: ${manualCase.reason}`),
    ) &&
    dryRun.stdout.includes(`Artifact-level stale app-source recapture actions: ${staleAppSourceRecoveryInstructions.length}`) &&
    dryRun.stdout.includes("Artifact-level recapture rule: Do not edit stale fingerprints by hand") &&
    staleAppSourceRecoveryInstructions.every((instruction) =>
      dryRun.stdout.includes(`  ${instruction.caseId}: ${instruction.path} -> ${instruction.nextCaptureCommand}; notes ${instruction.canonicalNotesFile}`),
    ) &&
    dryRun.stdout.includes("Capture provenance checklist:") &&
    dryRun.stdout.includes("Confirm ANDROID_SERIAL or the selected adb serial matches the device used for every artifact.") &&
    dryRun.stdout.includes("Run native result readiness before apply; capture output alone is not completion evidence."),
  "session script plan dry-run must print status, bootstrapped adb guidance, phase examples, result candidate placeholder, result-entry checklist, capture filters, and provenance checklist",
);

const connectTargetDryRun = runSessionScript({ NATIVE_SESSION_PHASE: "connect-target" });
assert.equal(connectTargetDryRun.status, 0, `session script connect-target guidance must pass: ${connectTargetDryRun.stderr}`);
const connectTargetGuidanceLines = outputLines(connectTargetDryRun.stdout);
assert(
  connectTargetDryRun.stdout.includes("Connect-target guidance only.") &&
    connectTargetDryRun.stdout.includes(
      `Recommended adb command: ${connectPhase.recommendedAdbCommand} (resolved from ${connectPhase.recommendedAdbCommandSource})`,
    ) &&
    connectTargetDryRun.stdout.includes(`Fallback adb command: ${connectPhase.fallbackAdbCommand} (${connectPhase.fallbackAdbCommandSource})`) &&
    connectTargetDryRun.stdout.includes(`Native rerun gate: ${deviceReadinessSummary.rerunGate.status}`) &&
    connectTargetDryRun.stdout.includes("Connected-device quick start:") &&
    expectedConnectedDeviceQuickStartLines.every((line) => connectTargetGuidanceLines.includes(line)) &&
    connectTargetDryRun.stdout.includes("Replace <device-ip:pair-port>, <pair-code>, and <device-ip:connect-port>") &&
    connectTargetDryRun.stdout.includes("does not execute adb") &&
    !connectTargetDryRun.stdout.includes("[dry-run]"),
  "session script connect-target guidance must print the canonical connection handoff without executing commands",
);

const connectTargetExecution = spawnSync("bash", [SESSION_SCRIPT_PATH], {
  cwd: process.cwd(),
  encoding: "utf8",
  timeout: 30000,
  env: {
    ...process.env,
    NATIVE_SESSION_PHASE: "connect-target",
    RUN_NATIVE_SESSION: "1",
  },
});
assert.notEqual(connectTargetExecution.status, 0, "session script connect-target execution must fail closed");
assert(
  connectTargetExecution.stderr.includes("connect-target is guidance-only") &&
    !connectTargetExecution.stdout.includes("[dry-run]") &&
    !connectTargetExecution.stdout.includes("Connect-target guidance only."),
  "session script connect-target execution must reject RUN_NATIVE_SESSION=1 before printing runnable guidance",
);

const captureDryRun = runSessionScript({ NATIVE_SESSION_PHASE: "capture-dry-run" });
assert.equal(captureDryRun.status, 0, `session script capture dry-run must pass: ${captureDryRun.stderr}`);
assert(
  captureDryRun.stdout.includes("Dry run: set RUN_NATIVE_CAPTURE_COMMANDS=1") &&
    captureDryRun.stdout.includes(`Command count: ${captureCommandsReport.commandCount}`),
  "session script capture dry-run must delegate to the capture helper dry-run",
);

const staleSourceCaptureDryRun = runSessionScript({ NATIVE_SESSION_PHASE: "capture-dry-run", STALE_SOURCE_ONLY: "1" });
assert.equal(
  staleSourceCaptureDryRun.status,
  0,
  `session script stale-source capture dry-run must pass: ${staleSourceCaptureDryRun.stderr}`,
);
const staleSourceDryRunCheck = {
  name: "stale-source-capture-dry-run",
  exitCode: staleSourceCaptureDryRun.status,
  activeFilterPrinted: staleSourceCaptureDryRun.stdout.includes(
    "Active filters: CAPTURE_CASE_ID=all CAPTURE_LABEL_FILTER=all STALE_SOURCE_ONLY=1",
  ),
  matchedCommandCountPrinted: staleSourceCaptureDryRun.stdout.includes(
    `Matched command count: ${staleSourceOnlyCapture.commandCount}`,
  ),
  expectedCaseIdsPrinted: staleSourceOnlyCapture.caseIds.every((caseId) =>
    staleSourceCaptureDryRun.stdout.includes(`Case: ${caseId}`),
  ),
  shortcutExcludedCasesOmitted: shortcutExcludedCapture.cases.every(
    (manualCase) =>
      !staleSourceCaptureDryRun.stdout.includes(`Case: ${manualCase.caseId}`) &&
      !staleSourceCaptureDryRun.stdout.includes(`CASE_ID=${manualCase.caseId} `),
  ),
  expectedCommandCount: staleSourceOnlyCapture.commandCount,
  shortcutExcludedCaseIds: shortcutExcludedCapture.cases.map((manualCase) => manualCase.caseId),
};
assert(
  staleSourceDryRunCheck.activeFilterPrinted &&
    staleSourceDryRunCheck.matchedCommandCountPrinted &&
    staleSourceDryRunCheck.expectedCaseIdsPrinted &&
    staleSourceDryRunCheck.shortcutExcludedCasesOmitted,
  "session script stale-source capture dry-run must forward STALE_SOURCE_ONLY=1 to the capture helper and exclude shortcut-excluded cases",
);

const postSignalCheckDryRun = runSessionScript({ NATIVE_SESSION_PHASE: "post-signal-check" });
assert.equal(postSignalCheckDryRun.status, 0, `session script post-signal dry-run must pass: ${postSignalCheckDryRun.stderr}`);
assert(
  postSignalCheckDryRun.stdout.includes("Refreshing post-signal native/manual gates.") &&
    postSignalCheckDryRun.stdout.includes("[dry-run] npm run test:native-target-signal") &&
    postSignalCheckDryRun.stdout.includes("[dry-run] npm run test:native-unblocker") &&
    postSignalCheckDryRun.stdout.includes("[dry-run] npm run test:native-readiness") &&
    postSignalCheckDryRun.stdout.includes("[dry-run] npm run test:native-manual-next-actions") &&
    postSignalCheckDryRun.stdout.includes("[dry-run] npm run test:native-manual-runbook") &&
    postSignalCheckDryRun.stdout.includes("[dry-run] npm run test:native-manual-session-preflight") &&
    postSignalCheckDryRun.stdout.includes("[dry-run] npm run test:native-manual-handoff"),
  "session script post-signal dry-run must show the ordered post-signal refresh gates",
);

const postSignalCheckExecutionCheck = (() => {
  if (deviceReadinessSummary.rerunGate.shouldRepeatBlockedNativeAttempts) {
    return {
      name: "post-signal-check-open-gate-generation-skip",
      skipped: true,
      reason:
        "post-signal execution is covered by npm run native-manual-post-signal-check after this generator writes its refreshed session report",
      exitCode: null,
      signal: null,
      stdoutTail: [],
      stderrTail: [],
    };
  }
  const result = spawnSync("bash", [SESSION_SCRIPT_PATH], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      NATIVE_SESSION_PHASE: "post-signal-check",
      RUN_NATIVE_SESSION: "1",
    },
  });
  assert.notEqual(result.status, 0, "session script post-signal execution must fail closed while rerun gate is blocked");
  assert(
    result.stdout.includes("Refreshing post-signal native/manual gates.") &&
      result.stderr.includes("Native rerun gate is closed: blocked_until_new_native_target_signal") &&
      result.stderr.includes("Refresh command: npm run test:native-target-signal"),
    "session script post-signal execution must refresh target signal then stop on the closed rerun gate",
  );
  return {
    name: "post-signal-check-closed-gate",
    skipped: false,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: outputTail(result.stdout),
    stderrTail: outputTail(result.stderr),
  };
})();

const capturePreflightDryRun = runSessionScript({ NATIVE_SESSION_PHASE: "capture-preflight" });
assert.equal(capturePreflightDryRun.status, 0, `session script capture preflight dry-run must pass: ${capturePreflightDryRun.stderr}`);
assert(
  capturePreflightDryRun.stdout.includes("[dry-run] RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1") &&
    !capturePreflightDryRun.stdout.includes("Native/manual capture command list finished"),
  "session script capture preflight must require RUN_NATIVE_SESSION=1 before delegating to capture helper",
);

const captureInteractiveDryRun = runSessionScript({ NATIVE_SESSION_PHASE: "capture-interactive" });
assert.equal(captureInteractiveDryRun.status, 0, `session script capture interactive dry-run must pass: ${captureInteractiveDryRun.stderr}`);
assert(
  captureInteractiveDryRun.stdout.includes("[dry-run] RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1") &&
    !captureInteractiveDryRun.stdout.includes("Native/manual capture command list finished"),
  "session script capture interactive must require RUN_NATIVE_SESSION=1 before delegating to capture helper",
);

const finalizeDryRun = runSessionScript({ NATIVE_SESSION_PHASE: "finalize" });
assert.equal(finalizeDryRun.status, 0, `session script finalize dry-run must pass: ${finalizeDryRun.stderr}`);
assert(
  finalizeDryRun.stdout.includes("[dry-run] npm run test:native-manual-result-entry-checklist") &&
    finalizeDryRun.stdout.includes("[dry-run] MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-readiness") &&
    finalizeDryRun.stdout.includes("[dry-run] MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply"),
  "session script finalize dry-run must refresh the result-entry checklist and keep result candidate path explicit without executing apply",
);

const finalizeMissingCandidate = spawnSync(
  "bash",
  [SESSION_SCRIPT_PATH],
  {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      NATIVE_SESSION_PHASE: "finalize",
      RUN_NATIVE_SESSION: "1",
    },
  },
);
assert.notEqual(finalizeMissingCandidate.status, 0, "session script finalize execution must require a candidate path");
assert(
  finalizeMissingCandidate.stderr.includes("Set MANUAL_NATIVE_RESULTS_PATH"),
  "session script finalize execution must fail with a candidate-path message",
);

const finalizeForbiddenCandidate = spawnSync(
  "bash",
  [SESSION_SCRIPT_PATH],
  {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      NATIVE_SESSION_PHASE: "finalize",
      RUN_NATIVE_SESSION: "1",
      MANUAL_NATIVE_RESULTS_PATH: nativeManualResultArtifacts.liveResults,
    },
  },
);
assert.notEqual(finalizeForbiddenCandidate.status, 0, "session script finalize execution must reject the live result path");
assert(
  finalizeForbiddenCandidate.stderr.includes("MANUAL_NATIVE_RESULTS_PATH must point to a separate completed candidate") &&
    finalizeForbiddenCandidate.stderr.includes(nativeManualResultArtifacts.liveResults),
  "session script finalize execution must fail early with a forbidden-candidate-path message",
);

const finalizeExamplePlaceholderCandidate = spawnSync(
  "bash",
  [SESSION_SCRIPT_PATH],
  {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      NATIVE_SESSION_PHASE: "finalize",
      RUN_NATIVE_SESSION: "1",
      MANUAL_NATIVE_RESULTS_PATH: nativeManualResultArtifacts.completedCandidatePlaceholder,
    },
  },
);
assert.notEqual(
  finalizeExamplePlaceholderCandidate.status,
  0,
  "session script finalize execution must reject the example placeholder candidate path",
);
assert(
  finalizeExamplePlaceholderCandidate.stderr.includes("must be replaced with a real completed candidate path"),
  "session script finalize execution must fail early with an example-placeholder-candidate message",
);

const finalizeDefaultCandidateMissingFile = spawnSync(
  "bash",
  [SESSION_SCRIPT_PATH],
  {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      NATIVE_SESSION_PHASE: "finalize",
      RUN_NATIVE_SESSION: "1",
      MANUAL_NATIVE_RESULTS_PATH: nativeManualResultArtifacts.completedCandidate,
    },
  },
);
assert.notEqual(
  finalizeDefaultCandidateMissingFile.status,
  0,
  "session script finalize execution must reject the default candidate path until candidate-init has created it",
);
assert(
  finalizeDefaultCandidateMissingFile.stderr.includes("must point to an existing completed candidate file") &&
    finalizeDefaultCandidateMissingFile.stderr.includes(nativeManualResultArtifacts.completedCandidate),
  "session script finalize execution must fail early with a missing-default-candidate-file message",
);

const finalizeMissingFileCandidate = spawnSync(
  "bash",
  [SESSION_SCRIPT_PATH],
  {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      NATIVE_SESSION_PHASE: "finalize",
      RUN_NATIVE_SESSION: "1",
      MANUAL_NATIVE_RESULTS_PATH: nativeManualResultArtifacts.missingCompletedCandidate,
    },
  },
);
assert.notEqual(
  finalizeMissingFileCandidate.status,
  0,
  "session script finalize execution must reject a missing completed candidate file",
);
assert(
  finalizeMissingFileCandidate.stderr.includes("must point to an existing completed candidate file") &&
    finalizeMissingFileCandidate.stderr.includes(nativeManualResultArtifacts.missingCompletedCandidate),
  "session script finalize execution must fail early with a missing-candidate-file message",
);

const allDryRun = runSessionScript({ NATIVE_SESSION_PHASE: "all" });
assert.equal(allDryRun.status, 0, `session script all dry-run must pass: ${allDryRun.stderr}`);
assert(
  allDryRun.stdout.includes("[dry-run] npm run test:native-device-evidence") &&
    allDryRun.stdout.includes("[dry-run] npm run test:native-manual-session-preflight") &&
    allDryRun.stdout.includes("[dry-run] RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1") &&
    allDryRun.stdout.includes("[dry-run] RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1") &&
    allDryRun.stdout.includes("[dry-run] npm run test:native-manual-result-entry-checklist") &&
    allDryRun.stdout.includes("[dry-run] MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply"),
  "session script all dry-run must show prepare, post-prepare preflight, capture preflight, interactive capture, result-entry checklist, and finalization commands without execution",
);

const allMissingFinalizeConfirmation = spawnSync(
  "bash",
  [SESSION_SCRIPT_PATH],
  {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      NATIVE_SESSION_PHASE: "all",
      RUN_NATIVE_SESSION: "1",
    },
  },
);
assert.notEqual(allMissingFinalizeConfirmation.status, 0, "session script all execution must require explicit finalization confirmation");
assert(
  allMissingFinalizeConfirmation.stderr.includes("RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1"),
  "session script all execution must fail with a finalization confirmation message",
);

const buildRerunGateClosedPhaseCheck = (
  phase: "prepare" | "capture-preflight" | "capture-interactive" | "capture-continuous",
  blockedOutputNeedles: string[],
) => {
  if (deviceReadinessSummary.rerunGate.shouldRepeatBlockedNativeAttempts) {
    return {
      name: `${phase}-rerun-gate-open`,
      phase,
      skipped: true,
      exitCode: null,
      signal: null,
      stdoutTail: [] as string[],
      stderrTail: [] as string[],
      stderrIncludesClosedGateReason: false,
      stoppedBeforePhaseWork: true,
      acceptableNewSignalsPrinted: false,
    };
  }
  const result = spawnSync("bash", [SESSION_SCRIPT_PATH], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      NATIVE_SESSION_PHASE: phase,
      RUN_NATIVE_SESSION: "1",
    },
  });
  return {
    name: `${phase}-rerun-gate-closed`,
    phase,
    skipped: false,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: outputTail(result.stdout),
    stderrTail: outputTail(result.stderr),
    stderrIncludesClosedGateReason:
      result.stderr.includes("Native rerun gate is closed") &&
      result.stderr.includes(`Native rerun gate reason: ${deviceReadinessSummary.rerunGate.reason}`),
    stoppedBeforePhaseWork: blockedOutputNeedles.every((needle) => !result.stdout.includes(needle)),
    acceptableNewSignalsPrinted:
      deviceReadinessSummary.rerunGate.acceptableNewSignals.every((signal) =>
        result.stderr.includes(`- ${signal}`),
      ) && result.stderr.includes("Refresh command: npm run test:native-target-signal"),
  };
};
const rerunGateExecutionBlockChecks = [
  buildRerunGateClosedPhaseCheck("prepare", ["Preparing connected native target."]),
  buildRerunGateClosedPhaseCheck("capture-preflight", [
    "Native/manual capture command list",
    "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1",
  ]),
  buildRerunGateClosedPhaseCheck("capture-interactive", [
    "Native/manual capture command list",
    "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1",
  ]),
  buildRerunGateClosedPhaseCheck("capture-continuous", [
    "Native/manual capture command list",
    "RUN_NATIVE_CAPTURE_COMMANDS=1 bash",
  ]),
];
const rerunGateExecutionBlockCheck = {
  ...rerunGateExecutionBlockChecks[0],
  stoppedBeforePrepareMessage: rerunGateExecutionBlockChecks[0].stoppedBeforePhaseWork,
};
const capturePreflightRerunGateBlockCheck = {
  ...rerunGateExecutionBlockChecks[1],
  stoppedBeforeCaptureHelper: rerunGateExecutionBlockChecks[1].stoppedBeforePhaseWork,
};
const staleOpenRerunGateReportBlockCheck = (() => {
  const tempReportPath = path.join(ARTIFACT_DIR, `.tmp-native-target-signal-open-${process.pid}.json`);
  const tempScriptPath = path.join(ARTIFACT_DIR, `.tmp-native-manual-device-session-open-gate-${process.pid}.sh`);
  try {
    const openReport = {
      rerunGate: {
        ...deviceReadinessSummary.rerunGate,
        status: "native_target_signal_available",
        shouldRepeatBlockedNativeAttempts: true,
      },
    };
    writeFileSync(tempReportPath, `${JSON.stringify(openReport, null, 2)}\n`);
    const mutatedScript = sessionScript.replace(NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT, path.relative(process.cwd(), tempReportPath));
    writeFileSync(tempScriptPath, mutatedScript);
    chmodSync(tempScriptPath, 0o755);
    const result = runSessionScriptPath(tempScriptPath, {
      NATIVE_SESSION_PHASE: "prepare",
      RUN_NATIVE_SESSION: "1",
    });
    const liveTargetCurrentlyUnavailable =
      !deviceReadinessSummary.rerunGate.hasOnlineAdbDevice && !deviceReadinessSummary.rerunGate.hasHardwareAcceleratedEmulator;
    return {
      name: "stale-open-rerun-gate-report",
      skipped: !liveTargetCurrentlyUnavailable,
      exitCode: result.status,
      signal: result.signal,
      stdoutTail: outputTail(result.stdout),
      stderrTail: outputTail(result.stderr),
      staleOpenReportRejected:
        liveTargetCurrentlyUnavailable &&
        result.status !== 0 &&
        result.stderr.includes("Native rerun gate report is open but no live native target signal is currently available.") &&
        result.stderr.includes("Refresh command: npm run test:native-target-signal"),
      stoppedBeforePrepareMessage: !result.stdout.includes("Preparing connected native target."),
    };
  } finally {
    rmSync(tempReportPath, { force: true });
    rmSync(tempScriptPath, { force: true });
  }
})();
if (!staleOpenRerunGateReportBlockCheck.skipped) {
  assert.equal(
    staleOpenRerunGateReportBlockCheck.staleOpenReportRejected,
    true,
    "session script must reject an open rerun gate report when live native target probes are unavailable",
  );
  assert.equal(
    staleOpenRerunGateReportBlockCheck.stoppedBeforePrepareMessage,
    true,
    "session script stale-open rerun gate check must stop before adb-backed prepare output",
  );
}
for (const check of rerunGateExecutionBlockChecks) {
  if (!deviceReadinessSummary.rerunGate.shouldRepeatBlockedNativeAttempts) {
    assert.equal(
      check.exitCode,
      1,
      `session script ${check.phase} execution must fail fast while native rerun gate is closed`,
    );
    assert.equal(
      check.stderrIncludesClosedGateReason,
      true,
      `session script ${check.phase} execution must print the closed native rerun gate reason`,
    );
    assert.equal(
      check.stoppedBeforePhaseWork,
      true,
      `session script ${check.phase} execution must stop before adb-backed phase work`,
    );
    assert.equal(
      check.acceptableNewSignalsPrinted,
      true,
      `session script ${check.phase} execution must print acceptable native target signals when blocked`,
    );
  }
}

const unknownPhase = runSessionScript({ NATIVE_SESSION_PHASE: "unknown" });
assert.notEqual(unknownPhase.status, 0, "session script must reject unknown phases");
assert(unknownPhase.stderr.includes("Unknown NATIVE_SESSION_PHASE"), "session script unknown phase error changed");

const invalidSessionGate = runSessionScript({ RUN_NATIVE_SESSION: "true" });
assert.notEqual(invalidSessionGate.status, 0, "session script must reject malformed RUN_NATIVE_SESSION values");
assert(
  invalidSessionGate.stderr.includes("Native/manual session gate must be unset, 0, or 1: RUN_NATIVE_SESSION=true"),
  "session script malformed RUN_NATIVE_SESSION rejection message changed",
);

const invalidFinalizeGate = runSessionScript({ RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE: "true" });
assert.notEqual(
  invalidFinalizeGate.status,
  0,
  "session script must reject malformed RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE values",
);
assert(
  invalidFinalizeGate.stderr.includes(
    "Native/manual session gate must be unset, 0, or 1: RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=true",
  ),
  "session script malformed RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE rejection message changed",
);

const invalidStaleSourceGate = runSessionScript({ STALE_SOURCE_ONLY: "true" });
assert.notEqual(invalidStaleSourceGate.status, 0, "session script must reject malformed STALE_SOURCE_ONLY values");
assert(
  invalidStaleSourceGate.stderr.includes("Native/manual session gate must be unset, 0, or 1: STALE_SOURCE_ONLY=true"),
  "session script malformed STALE_SOURCE_ONLY rejection message changed",
);

const runMutatedSessionScript = (
  name: string,
  mutate: (script: string) => string,
  env: Record<string, string>,
) => {
  const tempScriptPath = path.join(ARTIFACT_DIR, `.tmp-native-manual-device-session-${name}-${process.pid}.sh`);
  try {
    writeFileSync(tempScriptPath, mutate(sessionScript));
    chmodSync(tempScriptPath, 0o755);
    return runSessionScriptPath(tempScriptPath, env);
  } finally {
    rmSync(tempScriptPath, { force: true });
  }
};
const unsupportedCommand = runMutatedSessionScript(
  "unsupported-command",
  (script) =>
    script.replace(
      "bash 'docs/test-cases/native-manual-capture-commands.sh'",
      "run_command 'RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 node scripts/not-supported-by-session-parser.js'",
    ),
  {
    NATIVE_SESSION_PHASE: "capture-dry-run",
    RUN_NATIVE_SESSION: "1",
  },
);
assert.notEqual(unsupportedCommand.status, 0, "session parser must reject unsupported command bodies before execution");
assert(
  unsupportedCommand.stderr.includes("Unsupported session command body"),
  "session parser unsupported-command rejection message changed",
);
const duplicateEnvAssignment = runMutatedSessionScript(
  "duplicate-env",
  (script) =>
    script.replace(
      "bash 'docs/test-cases/native-manual-capture-commands.sh'",
      "run_command 'RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_COMMANDS=1 bash docs/test-cases/native-manual-capture-commands.sh'",
    ),
  {
    NATIVE_SESSION_PHASE: "capture-dry-run",
    RUN_NATIVE_SESSION: "1",
  },
);
assert.notEqual(duplicateEnvAssignment.status, 0, "session parser must reject duplicate env assignments before execution");
assert(
  duplicateEnvAssignment.stderr.includes("Session command env assignment is duplicated: RUN_NATIVE_CAPTURE_COMMANDS"),
  "session parser duplicate-env rejection message changed",
);

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status: nextActionsReport.status,
  rerunGate: deviceReadinessSummary.rerunGate,
  manualPlanReport: manualPlanReportGate,
  script: {
    file: path.relative(process.cwd(), SESSION_SCRIPT_PATH),
    sha256: sha256Text(sessionScript),
    executable: sessionScriptExecutable,
    lineCount: sessionLines.length,
    defaultMode: "plan-only",
    executionGate: "RUN_NATIVE_SESSION=1",
    phaseVariable: "NATIVE_SESSION_PHASE",
    commandExecution: "parse session commands and run npm/bash/git directly without bash -lc",
    runtimeRerunGate: {
      report: NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT,
      commandBeforeExecution: "npm run test:native-target-signal",
      field: "rerunGate.shouldRepeatBlockedNativeAttempts",
      liveSignalRecheck: "online adb device or hardware-accelerated emulator",
      behavior:
        "adb-backed session phases read the current native target signal report at execution time, then recheck live adb/KVM target availability before trusting an open rerun gate report",
    },
    androidSdkPathBootstrap: {
      defaultAndroidSdkRoot: SDK_ROOT,
      defaultPlatformToolsPath: PLATFORM_TOOLS_PATH,
      behavior:
        "preserve caller-provided ANDROID_SDK_ROOT/ANDROID_HOME when set, otherwise default to the local SDK and prepend platform-tools to PATH if present",
    },
    recommendedAdbCommand: connectPhase.recommendedAdbCommand,
    recommendedAdbCommandSource: connectPhase.recommendedAdbCommandSource,
    fallbackAdbCommand: connectPhase.fallbackAdbCommand,
    fallbackAdbCommandSource: connectPhase.fallbackAdbCommandSource,
    phases: [
      "plan",
      "connect-target",
      "post-signal-check",
      "prepare",
      "capture-dry-run",
      "capture-preflight",
      "capture-interactive",
      "capture-continuous",
      "finalize",
      "all",
    ],
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    resultEntryChecklist,
    candidateInitialization,
    captureFilterConsistency,
    staleSourceOnlyCapture,
    shortcutExcludedCapture,
    staleAppSourceRecoveryInstructionCount: staleAppSourceRecoveryInstructions.length,
    staleAppSourceRecoveryInstructions,
    nextRecommendedCapture,
  },
  deviceReadinessSummary,
  rerunGateExecutionBlockCheck,
  rerunGateExecutionBlockChecks,
  staleOpenRerunGateReportBlockCheck,
  capturePreflightRerunGateBlockCheck,
  resultEntrySummary,
  resultEntryCompletionBoundary: resultEntryChecklistReport.completionBoundary,
  completionBoundary: {
    isCompletionEvidence: false,
    resultEntryAidOnly: false,
    connectsToDevice: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil: nativeManualCompletionBlockedUntil,
  },
  resultEntryCaseSummaries,
  planSummaryLines,
  staleSourceDryRunCheck,
  directExecutablePlanDryRun: {
    name: "direct-executable-plan",
    command: sessionScriptRelativePath,
    env: { RUN_NATIVE_SESSION: "0" },
    exitCode: directExecutablePlanDryRun.status,
    signal: directExecutablePlanDryRun.signal,
    planOutputPrinted: directExecutablePlanDryRun.stdout.includes("Native/manual status: missing_native_manual_evidence"),
    connectedDeviceQuickStartPrinted: directExecutablePlanDryRun.stdout.includes("Connected-device quick start:"),
    finalizationHandoffPrinted: directExecutablePlanDryRun.stdout.includes("Finalization handoff:"),
    completionAuditGuidancePrinted: directExecutablePlanDryRun.stdout.includes("Completion audit command: npm run test:completion-audit"),
    skippedDevicePhaseExecution: !directExecutablePlanDryRun.stdout.includes("[dry-run] npm run test:native-device-evidence"),
    stdoutTail: outputTail(directExecutablePlanDryRun.stdout),
    stderrTail: outputTail(directExecutablePlanDryRun.stderr),
  },
  commandSummary: {
    prepareCommandCount: prepareCommands.length,
    captureCommandCount: captureCommandsReport.commandCount,
    finalizationCommandCount: finalizationCommands.length,
    caseCount: nextActionsReport.totals.caseCount,
    missingEvidenceFileCount: nextActionsReport.totals.missingEvidenceFiles.length,
  },
  dryRunChecks: [
    {
      name: "npm-native-manual-session",
      exitCode: npmSessionDryRun.status,
      stdoutTail: outputTail(npmSessionDryRun.stdout),
      stderrTail: outputTail(npmSessionDryRun.stderr),
    },
    {
      name: "plan",
      exitCode: dryRun.status,
      stdoutTail: outputTail(dryRun.stdout),
      stderrTail: outputTail(dryRun.stderr),
    },
    {
      name: "capture-dry-run",
      exitCode: captureDryRun.status,
      stdoutTail: outputTail(captureDryRun.stdout),
      stderrTail: outputTail(captureDryRun.stderr),
    },
    {
      name: "stale-source-capture-dry-run",
      exitCode: staleSourceCaptureDryRun.status,
      stdoutTail: outputTail(staleSourceCaptureDryRun.stdout),
      stderrTail: outputTail(staleSourceCaptureDryRun.stderr),
    },
    postSignalCheckExecutionCheck,
    {
      name: "capture-preflight-gated-dry-run",
      exitCode: capturePreflightDryRun.status,
      stdoutTail: outputTail(capturePreflightDryRun.stdout),
      stderrTail: outputTail(capturePreflightDryRun.stderr),
    },
    {
      name: "capture-interactive-gated-dry-run",
      exitCode: captureInteractiveDryRun.status,
      stdoutTail: outputTail(captureInteractiveDryRun.stdout),
      stderrTail: outputTail(captureInteractiveDryRun.stderr),
    },
    {
      name: "finalize-dry-run",
      exitCode: finalizeDryRun.status,
      stdoutTail: outputTail(finalizeDryRun.stdout),
      stderrTail: outputTail(finalizeDryRun.stderr),
    },
    {
      name: "finalize-missing-candidate",
      exitCode: finalizeMissingCandidate.status,
      stdoutTail: outputTail(finalizeMissingCandidate.stdout),
      stderrTail: outputTail(finalizeMissingCandidate.stderr),
    },
    {
      name: "finalize-forbidden-candidate",
      exitCode: finalizeForbiddenCandidate.status,
      stdoutTail: outputTail(finalizeForbiddenCandidate.stdout),
      stderrTail: outputTail(finalizeForbiddenCandidate.stderr),
    },
    {
      name: "finalize-example-placeholder-candidate",
      exitCode: finalizeExamplePlaceholderCandidate.status,
      stdoutTail: outputTail(finalizeExamplePlaceholderCandidate.stdout),
      stderrTail: outputTail(finalizeExamplePlaceholderCandidate.stderr),
    },
    {
      name: "finalize-default-candidate-missing-file",
      exitCode: finalizeDefaultCandidateMissingFile.status,
      stdoutTail: outputTail(finalizeDefaultCandidateMissingFile.stdout),
      stderrTail: outputTail(finalizeDefaultCandidateMissingFile.stderr),
    },
    {
      name: "finalize-missing-file-candidate",
      exitCode: finalizeMissingFileCandidate.status,
      stdoutTail: outputTail(finalizeMissingFileCandidate.stdout),
      stderrTail: outputTail(finalizeMissingFileCandidate.stderr),
    },
    {
      name: "all-dry-run",
      exitCode: allDryRun.status,
      stdoutTail: outputTail(allDryRun.stdout),
      stderrTail: outputTail(allDryRun.stderr),
    },
    {
      name: "all-missing-finalize-confirmation",
      exitCode: allMissingFinalizeConfirmation.status,
      stdoutTail: outputTail(allMissingFinalizeConfirmation.stdout),
      stderrTail: outputTail(allMissingFinalizeConfirmation.stderr),
    },
    {
      name: "unknown-phase",
      exitCode: unknownPhase.status,
      stdoutTail: outputTail(unknownPhase.stdout),
      stderrTail: outputTail(unknownPhase.stderr),
    },
  ],
  parserNegativeChecks: [
    {
      name: "unsupported-command",
      exitCode: unsupportedCommand.status,
      stdoutTail: outputTail(unsupportedCommand.stdout),
      stderrTail: outputTail(unsupportedCommand.stderr),
    },
    {
      name: "duplicate-env-assignment",
      exitCode: duplicateEnvAssignment.status,
      stdoutTail: outputTail(duplicateEnvAssignment.stdout),
      stderrTail: outputTail(duplicateEnvAssignment.stderr),
    },
    {
      name: "invalid-session-gate",
      exitCode: invalidSessionGate.status,
      stdoutTail: outputTail(invalidSessionGate.stdout),
      stderrTail: outputTail(invalidSessionGate.stderr),
    },
    {
      name: "invalid-finalize-gate",
      exitCode: invalidFinalizeGate.status,
      stdoutTail: outputTail(invalidFinalizeGate.stdout),
      stderrTail: outputTail(invalidFinalizeGate.stderr),
    },
  ],
  assertions,
  limitation:
    "This verifier writes and dry-runs a native/manual device session shell for later connected-device execution. It does not execute adb-backed preparation, capture, picker, document-picker, share-sheet, gesture, responsiveness, visual-review, result application, or native/manual completion workflows unless a user explicitly runs the generated shell with RUN_NATIVE_SESSION=1, and the generated report must not be treated as completion evidence.",
};

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);

writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Native manual session script generated: ${report.commandSummary.prepareCommandCount} prepare commands, ${report.commandSummary.captureCommandCount} capture commands, ${report.commandSummary.finalizationCommandCount} finalization commands.`,
);
