import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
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

type PackageJson = {
  scripts: Record<string, string>;
};

type NextActionsRecommendedPhase = {
  phase: string;
  [key: string]: any;
};

type NextActionsConnectPhase = NextActionsRecommendedPhase & {
  phase: "connect-target";
  rerunGate: NativeRerunGate;
  fallbackAdbCommand: string;
  diagnosticAdbCommand: string;
};

type NextActionsCapturePhase = NextActionsRecommendedPhase & {
  phase: "capture-evidence";
  cases: Array<{
    id: string;
    nextCaptureCommand: string;
    notesTemplate: string;
    readyForResultEntry: string;
    candidateCheckStatus: string;
    candidateBlockedWhileCaseReports: string;
    candidateCheckBlockedReason: string;
    canonicalNotesFile: string;
  }>;
};

type NextActionsReport = {
  passed: boolean;
  status: string;
  currentBlockers: {
    onlineDeviceCount: number;
    manualCasesStillRequired: boolean;
  };
  totals: {
    caseCount: number;
    captureCommandCount: number;
    missingEvidence: number;
  };
  recommendedSession: {
    helper: {
      file: string;
      generatorCommand: string;
      preflightCommand: string;
      executionGate: string;
      phaseVariable: string;
      resultCandidateVariable: string;
      allPhaseFinalizationGate: string;
    };
    commands: Array<{
      phase: string;
      command: string;
      requiresConnectedDevice: boolean;
      purpose: string;
    }>;
    recommendedConnectedDeviceSequence: string[];
    guardedAllInOneCommand: string;
    dryRunCommands: string[];
    preflightCommand: string;
    captureFilterConsistency: {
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
    limitation: string;
  };
  recommendedSequence: NextActionsRecommendedPhase[];
};

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type SessionScriptReport = {
  passed: boolean;
  status: string;
  script: {
    file: string;
    sha256: string;
    lineCount: number;
    defaultMode: string;
    executionGate: string;
    phaseVariable: string;
    androidSdkPathBootstrap: {
      defaultAndroidSdkRoot: string;
      defaultPlatformToolsPath: string;
      behavior: string;
    };
    recommendedAdbCommand: string;
    recommendedAdbCommandSource: string;
    fallbackAdbCommand: string;
    fallbackAdbCommandSource: string;
    runtimeRerunGate: {
      report: string;
      commandBeforeExecution: string;
      field: string;
      behavior: string;
    };
    phases: string[];
    appSourceFingerprint: {
      algorithm: "sha256";
      value: string;
      files: string[];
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
  };
  commandSummary: {
    prepareCommandCount: number;
    captureCommandCount: number;
    finalizationCommandCount: number;
    caseCount: number;
  };
  resultEntrySummary: {
    status: string;
    caseCount: number;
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
  };
  resultEntryCompletionBoundary: CompletionBoundary;
  deviceReadinessSummary: {
    rerunGate: NativeRerunGate;
  };
  rerunGateExecutionBlockCheck: {
    name: string;
    phase?: string;
    skipped: boolean;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
    stderrIncludesClosedGateReason: boolean;
    stoppedBeforePhaseWork?: boolean;
    stoppedBeforePrepareMessage: boolean;
    acceptableNewSignalsPrinted: boolean;
  };
  rerunGateExecutionBlockChecks?: Array<{
    name: string;
    phase: "prepare" | "capture-preflight" | "capture-interactive" | "capture-continuous";
    skipped: boolean;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
    stderrIncludesClosedGateReason: boolean;
    stoppedBeforePhaseWork: boolean;
    acceptableNewSignalsPrinted: boolean;
  }>;
  capturePreflightRerunGateBlockCheck: {
    name: string;
    phase?: string;
    skipped: boolean;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
    stderrIncludesClosedGateReason: boolean;
    stoppedBeforePhaseWork?: boolean;
    stoppedBeforeCaptureHelper: boolean;
    acceptableNewSignalsPrinted: boolean;
  };
  parserNegativeChecks: Array<{
    name: string;
    exitCode: number | null;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  limitation: string;
};

type CompletionBoundary = {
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

type CaptureCommandsReport = {
  passed: boolean;
  script: {
    file: string;
    defaultMode: string;
    executionGate: string;
    executionPreflightOnlyGate: string;
    perCaptureConfirmationGate: string;
    runtimeRerunGate: {
      report: string;
      commandBeforeExecution: string;
      field: string;
      behavior: string;
    };
    androidSdkPathBootstrap: {
      defaultAndroidSdkRoot: string;
      defaultPlatformToolsPath: string;
      behavior: string;
    };
    deviceEvidenceGate: string;
    deviceEvidenceReadyCheck: string;
  };
  commandCount: number;
};

type FixtureStagingReport = {
  passed: boolean;
  status: "blocked" | "staged";
  adb: {
    onlineDeviceCount: number;
    selectedSerial: string;
  };
  localFixtures: Array<{
    id: string;
    localPath: string;
    present: boolean;
    bytes: number;
    sha256: string;
    devicePath: string;
  }>;
  assessment: {
    fixturesReadyOnDevice: boolean;
    result: string;
  };
  manualCasesStillRequired: boolean;
};

type AppSourceFingerprint = {
  algorithm: "sha256";
  value: string;
  files: string[];
};

type AppLaunchPrepReport = {
  passed: boolean;
  status: "blocked" | "launched";
  apk: {
    path: string;
    source: "APK_PATH" | "native-direct-build-attempt-report";
    present: boolean;
    bytes: number;
    appSourceFingerprint: AppSourceFingerprint;
    currentAppSourceFingerprint?: AppSourceFingerprint;
    matchesCurrentSource?: boolean | null;
    rebuildRequired?: boolean | null;
  };
  adb: {
    onlineDeviceCount: number;
    selectedSerial: string;
  };
  app: {
    packageInstalled: boolean;
    mainActivityForeground: boolean;
  };
  assessment: {
    launchReady: boolean;
    result: string;
  };
  manualCasesStillRequired: boolean;
};

type DeviceEvidenceReport = {
  passed: boolean;
  status: "blocked" | "evidence_collected";
  appSourceFingerprint: AppSourceFingerprint;
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  adb: {
    onlineDeviceCount: number;
    selectedSerial: string;
  };
  assessment: {
    deviceEvidenceReady: boolean;
    result: string;
  };
  manualCasesStillRequired: boolean;
};

type CleanStateReport = {
  passed: boolean;
  defaultCandidate: {
    path: string;
    exists: boolean;
  };
  knownTempEntries: Array<{ path: string; exists: boolean }>;
  residualTempEntries: Array<{ path: string }>;
  guardrailReports: {
    readiness: {
      readyForApply: boolean;
      missingEvidence: number;
      captureManifestMissingArtifactCount: number;
      captureManifestInvalidArtifactCount?: number;
    };
    apply: {
      applied: boolean;
      missingEvidence: number;
      captureManifestMissingArtifactCount: number;
      captureManifestInvalidArtifactCount?: number;
    };
  };
};

type DirectBuildReport = {
  passed: boolean;
  appSourceFreshness?: {
    currentAppSourceFingerprint: AppSourceFingerprint;
    builtAppSourceFingerprint: AppSourceFingerprint;
    debugApkMatchesCurrentSource: boolean;
    releaseApkMatchesCurrentSource: boolean;
    rebuildRequired: boolean;
    rule: string;
  };
  observedAttempt?: {
    gradleBuild?: {
      apk?: {
        path: string;
        presentAtGeneration: boolean;
        bytes: number;
        appSourceFingerprint: AppSourceFingerprint;
        applicationId: string;
      };
    };
  };
};

type ManualPlanReport = {
  appSourceFingerprint: AppSourceFingerprint;
  sourceSnapshots: SourceSnapshot[];
  manualCompletionAchieved: boolean;
};

type ManualPlanReportGate = {
  path: string;
  appSourceFingerprint: AppSourceFingerprint;
  appSourceFingerprintCurrent: boolean;
  sourceSnapshotsCurrent: boolean;
  manualCompletionAchieved: boolean;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-session-preflight-report.json");
const CANDIDATE_SKELETON_PATH = path.join(ARTIFACT_DIR, "manual-native-results.completed-candidate.skeleton.json");
const DEFAULT_CANDIDATE_PATH = path.join(ARTIFACT_DIR, "manual-native-results.completed-candidate.json");
const NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT = "docs/test-cases/native-target-signal-report.json";
const SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const PLATFORM_TOOLS = path.join(SDK_ROOT, "platform-tools");
const ADB = path.join(PLATFORM_TOOLS, "adb");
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
  "scripts/verify-native-manual-session-preflight.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "package.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-manual-device-session.sh",
  "docs/test-cases/native-manual-session-script-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-manual-capture-commands-report.json",
  "docs/test-cases/native-fixture-staging-report.json",
  "docs/test-cases/native-app-launch-prep-report.json",
  "docs/test-cases/native-device-evidence-report.json",
  "docs/test-cases/native-manual-clean-state-report.json",
  "docs/test-cases/native-direct-build-attempt-report.json",
] as const;
const assertions = [
  "device session preflight records current adb online-device state",
  "device session preflight preserves the native rerun gate from the generated session plan",
  "device session preflight requires the phase-gated session shell file and capture helper gates",
  "device session preflight requires connect-target to remain a guidance-only phase",
  "device session preflight requires session parser negative checks before device execution",
  "device session preflight requires capture preflight to fail closed before the capture helper while the native rerun gate is closed",
  "device session preflight verifies the APK and local fixture inputs exist before device execution",
  "device session preflight mirrors the recommended phase-gated session commands from next actions",
  "device session preflight mirrors the next recommended capture summary from the generated session plan",
  "device session preflight verifies generated session and capture helpers bootstrap Android SDK platform-tools",
  "device session preflight verifies bootstrapped adb is runnable before device execution",
  "device session preflight verifies the manual plan report app source fingerprint matches current app source before device execution",
  "device session preflight verifies the session app source fingerprint matches manual plan report before device execution",
  "device session preflight verifies the direct-build APK app source fingerprint matches manual plan report before device execution",
  "device session preflight keeps prepare, capture, finalization, and result application unexecuted",
  "device session preflight keeps completed-candidate and temporary result boundaries explicit",
  "device session preflight labels default candidate init, readiness, and apply as blocked until capture artifacts and canonical notes exist",
  "device session preflight exposes per-case candidate readiness blockers from next actions",
  "device session preflight mirrors result-entry checklist prompt counts from the session script report",
  "device session preflight reports blocked status while no adb device is online",
] as const;

const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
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
const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
const commandString = (command: string, args: string[]) =>
  [command, ...args.map((arg) => (/\s|;|\||&|>|<|\(|\)|'|"/.test(arg) ? shellQuote(arg) : arg))].join(" ");
const bootstrappedAdbEnv = {
  ANDROID_HOME: SDK_ROOT,
  ANDROID_SDK_ROOT: SDK_ROOT,
  PATH: `${PLATFORM_TOOLS}:${process.env.PATH ?? ""}`,
};
const runCommand = (command: string, args: string[], timeout = 15000, envOverrides: Record<string, string> = {}) =>
  spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout,
    env: {
      ...process.env,
      ANDROID_HOME: SDK_ROOT,
      ANDROID_SDK_ROOT: SDK_ROOT,
      ...envOverrides,
    },
  });
const readJson = <T>(relativePath: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;
const requireRecommendedPhase = (report: NextActionsReport, phase: string) => {
  const entry = report.recommendedSequence.find((candidate) => candidate.phase === phase);
  assert(entry, `next-actions recommended sequence must include phase: ${phase}`);
  return entry;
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

const packageJson = readJson<PackageJson>("package.json");
const sessionScriptReport = readJson<SessionScriptReport>("docs/test-cases/native-manual-session-script-report.json");
const nextActionsReport = readJson<NextActionsReport>("docs/test-cases/native-manual-next-actions-report.json");
const nextActionConnectPhase = requireRecommendedPhase(nextActionsReport, "connect-target") as NextActionsConnectPhase;
const nextActionCapturePhase = requireRecommendedPhase(nextActionsReport, "capture-evidence") as NextActionsCapturePhase;
const captureCommandsReport = readJson<CaptureCommandsReport>("docs/test-cases/native-manual-capture-commands-report.json");
const fixtureStagingReport = readJson<FixtureStagingReport>("docs/test-cases/native-fixture-staging-report.json");
const appLaunchPrepReport = readJson<AppLaunchPrepReport>("docs/test-cases/native-app-launch-prep-report.json");
const deviceEvidenceReport = readJson<DeviceEvidenceReport>("docs/test-cases/native-device-evidence-report.json");
const cleanStateReport = readJson<CleanStateReport>("docs/test-cases/native-manual-clean-state-report.json");
const directBuildReport = readJson<DirectBuildReport>("docs/test-cases/native-direct-build-attempt-report.json");
const manualPlanReport = readJson<ManualPlanReport>("docs/test-cases/manual-native-plan-report.json");
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const manualPlanReportGate: ManualPlanReportGate = {
  path: "docs/test-cases/manual-native-plan-report.json",
  appSourceFingerprint: manualPlanReport.appSourceFingerprint,
  appSourceFingerprintCurrent: JSON.stringify(manualPlanReport.appSourceFingerprint) === JSON.stringify(currentAppSourceFingerprint),
  sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
};

assert.equal(packageJson.scripts["test:native-manual-session-script"], "tsx scripts/verify-native-manual-session-script.ts");
assert.equal(packageJson.scripts["test:native-manual-session-preflight"], "tsx scripts/verify-native-manual-session-preflight.ts");
assert.equal(
  packageJson.scripts["native-manual-post-signal-check"],
  "NATIVE_SESSION_PHASE=post-signal-check RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  "session preflight requires a short npm entry for the post-signal native/manual gate refresh",
);
assert.equal(sessionScriptReport.passed, true, "session preflight requires a passing session script report");
assert.equal(nextActionsReport.passed, true, "session preflight requires a passing next-actions report");
assert.equal(captureCommandsReport.passed, true, "session preflight requires a passing capture command report");
assert.equal(fixtureStagingReport.passed, true, "session preflight requires a generated fixture staging report");
assert.equal(appLaunchPrepReport.passed, true, "session preflight requires a generated app launch prep report");
assert.equal(deviceEvidenceReport.passed, true, "session preflight requires a generated device evidence report");
assert.equal(cleanStateReport.passed, true, "session preflight requires a passing clean-state report");
assert.equal(directBuildReport.passed, true, "session preflight requires a passing native direct build report");
assert(
  manualPlanReportGate.appSourceFingerprintCurrent,
  "session preflight requires manual-native-plan-report.json app source fingerprint to match current app source before device execution",
);
assert.deepEqual(
  sessionScriptReport.script.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "session preflight requires session script app source fingerprint to match manual plan report",
);
assert.deepEqual(
  deviceEvidenceReport.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "session preflight requires device evidence app source fingerprint to match manual plan report",
);
assert.deepEqual(
  deviceEvidenceReport.manualPlanReport,
  {
    path: manualPlanReportGate.path,
    appSourceFingerprint: manualPlanReportGate.appSourceFingerprint,
    sourceSnapshotsCurrent: manualPlanReportGate.sourceSnapshotsCurrent,
    manualCompletionAchieved: manualPlanReportGate.manualCompletionAchieved,
  },
  "session preflight requires device evidence to expose the current manual plan report gate",
);
assert(
  manualPlanReportGate.sourceSnapshotsCurrent,
  "session preflight requires current manual-native-plan-report.json source snapshots before device execution",
);
assert.match(
  manualPlanReport.appSourceFingerprint.value,
  /^[a-f0-9]{64}$/,
  "session preflight requires a concrete sha256 app source fingerprint",
);
assert.equal(sessionScriptReport.status, nextActionsReport.status, "session and next-action statuses must stay aligned");
assert.deepEqual(
  sessionScriptReport.deviceReadinessSummary.rerunGate,
  nextActionConnectPhase.rerunGate,
  "session preflight requires the session script rerun gate to mirror next-actions",
);
assert.equal(
  sessionScriptReport.deviceReadinessSummary.rerunGate.shouldRepeatBlockedNativeAttempts,
  sessionScriptReport.deviceReadinessSummary.rerunGate.status === "native_target_signal_available",
  "session preflight rerun flag must follow current target availability",
);
assert(
  sessionScriptReport.deviceReadinessSummary.rerunGate.status === "native_target_signal_available"
    ? /native\/manual capture sequence can be attempted/.test(sessionScriptReport.deviceReadinessSummary.rerunGate.reason)
    : /Do not repeat prior blocked/.test(sessionScriptReport.deviceReadinessSummary.rerunGate.reason),
  "session preflight rerun gate reason must match current target availability",
);
assert.equal(
  sessionScriptReport.resultEntrySummary.status,
  nextActionsReport.status,
  "session preflight requires session script result-entry status to match next-actions",
);
assert.equal(
  sessionScriptReport.resultEntrySummary.caseCount,
  nextActionsReport.totals.caseCount,
  "session preflight requires session script result-entry case count to match next-actions",
);
assert.equal(
  sessionScriptReport.resultEntrySummary.captureManifestMissingArtifactCount,
  cleanStateReport.guardrailReports.readiness.captureManifestMissingArtifactCount,
  "session preflight result-entry missing capture artifacts must match readiness clean-state snapshot",
);
assert.equal(
  sessionScriptReport.resultEntrySummary.captureManifestInvalidArtifactCount ?? 0,
  cleanStateReport.guardrailReports.readiness.captureManifestInvalidArtifactCount ?? 0,
  "session preflight result-entry invalid capture artifacts must match readiness clean-state snapshot",
);
assert.equal(
  sessionScriptReport.resultEntrySummary.captureManifestMissingArtifactCount,
  cleanStateReport.guardrailReports.apply.captureManifestMissingArtifactCount,
  "session preflight result-entry missing capture artifacts must match apply clean-state snapshot",
);
assert.equal(
  sessionScriptReport.resultEntrySummary.captureManifestInvalidArtifactCount ?? 0,
  cleanStateReport.guardrailReports.apply.captureManifestInvalidArtifactCount ?? 0,
  "session preflight result-entry invalid capture artifacts must match apply clean-state snapshot",
);
assert.equal(
  sessionScriptReport.resultEntrySummary.defaultCandidateExists,
  cleanStateReport.defaultCandidate.exists,
  "session preflight result-entry default candidate state must match clean-state report",
);
assert.equal(sessionScriptReport.script.file, "docs/test-cases/native-manual-device-session.sh");
const firstCaptureCase = nextActionCapturePhase.cases[0];
assert(firstCaptureCase, "session preflight requires at least one capture case");
const firstCaptureLabelMatch = /\bCAPTURE_LABEL=([^\s]+)/.exec(firstCaptureCase.nextCaptureCommand);
assert(firstCaptureLabelMatch, "session preflight requires the first capture command to include CAPTURE_LABEL");
const firstCaptureLabel = firstCaptureLabelMatch[1];
assert.deepEqual(
  sessionScriptReport.script.nextRecommendedCapture,
  {
    caseId: firstCaptureCase.id,
    captureLabel: firstCaptureLabel,
    nextCaptureCommand: firstCaptureCase.nextCaptureCommand,
    filteredDryRunCommand: nextActionsReport.recommendedSession.captureFilterConsistency.dryRunCommand
      .replace("<case-id>", firstCaptureCase.id)
      .replace("<label>", firstCaptureLabel),
    filteredPreflightCommand: nextActionsReport.recommendedSession.captureFilterConsistency.executionPreflightCommand
      .replace("<case-id>", firstCaptureCase.id)
      .replace("<label>", firstCaptureLabel),
    filteredInteractiveCommand: nextActionsReport.recommendedSession.captureFilterConsistency.interactiveExecutionCommand
      .replace("<case-id>", firstCaptureCase.id)
      .replace("<label>", firstCaptureLabel),
    notesTemplate: firstCaptureCase.notesTemplate,
    canonicalNotesFile: firstCaptureCase.canonicalNotesFile,
    suggestedCandidateFile: "docs/test-cases/manual-native-results.completed-candidate.json",
    readyForResultEntry: firstCaptureCase.readyForResultEntry,
    candidateCheckStatus: firstCaptureCase.candidateCheckStatus,
    candidateCheckBlockedReason: firstCaptureCase.candidateCheckBlockedReason,
    artifactStatus: nextActionsReport.recommendedSession.nextRecommendedCapture.artifactStatus,
  },
  "session preflight requires the session script next recommended capture summary to mirror next-actions",
);
assert.deepEqual(
  nextActionsReport.recommendedSession.nextRecommendedCapture,
  sessionScriptReport.script.nextRecommendedCapture,
  "session preflight requires next-actions and the generated session script to share the same next recommended capture summary",
);
assert(
  sessionScriptReport.script.nextRecommendedCapture.filteredDryRunCommand.includes("CAPTURE_CASE_ID=") &&
    sessionScriptReport.script.nextRecommendedCapture.filteredPreflightCommand.includes("RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1") &&
    sessionScriptReport.script.nextRecommendedCapture.filteredInteractiveCommand.includes("RUN_NATIVE_CAPTURE_CONFIRM_EACH=1"),
  "session preflight requires next recommended capture commands to cover dry run, preflight, and interactive capture",
);
assert.deepEqual(
  nextActionsReport.recommendedSession.helper,
  {
    file: sessionScriptReport.script.file,
    generatorCommand: "npm run test:native-manual-session-script",
    preflightCommand: "npm run test:native-manual-session-preflight",
    executionGate: sessionScriptReport.script.executionGate,
    phaseVariable: sessionScriptReport.script.phaseVariable,
    resultCandidateVariable: "MANUAL_NATIVE_RESULTS_PATH",
    allPhaseFinalizationGate: "RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1",
  },
  "session preflight requires next-actions to expose the phase-gated session helper controls",
);
assert.deepEqual(
  nextActionsReport.recommendedSession.commands.map(({ phase, command, requiresConnectedDevice }) => ({
    phase,
    command,
    requiresConnectedDevice,
  })),
  [
    {
      phase: "plan",
      command: "bash docs/test-cases/native-manual-device-session.sh",
      requiresConnectedDevice: false,
    },
    {
      phase: "post-signal-check",
      command: "npm run native-manual-post-signal-check",
      requiresConnectedDevice: true,
    },
    {
      phase: "prepare",
      command: "NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
      requiresConnectedDevice: true,
    },
    {
      phase: "capture-preflight",
      command: "NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
      requiresConnectedDevice: true,
    },
    {
      phase: "capture-interactive",
      command: "NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
      requiresConnectedDevice: true,
    },
    {
      phase: "finalize",
      command:
        "NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
      requiresConnectedDevice: false,
    },
    {
      phase: "all",
      command:
        "NATIVE_SESSION_PHASE=all RUN_NATIVE_SESSION=1 RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
      requiresConnectedDevice: true,
    },
  ],
  "session preflight requires next-actions to expose the expected session phase commands",
);
assert(
  nextActionsReport.recommendedSession.commands.every((command) => command.purpose.length > 0),
  "session preflight requires next-actions session commands to include purpose text",
);
assert.deepEqual(
  nextActionsReport.recommendedSession.recommendedConnectedDeviceSequence,
  [
    "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait",
    "npm run test:wireless-adb-target",
    "WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
    "WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
    "WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
    "npm run test:native-target-signal",
    "npm run test:native-unblocker",
    "npm run test:native-target-signal",
    "npm run test:native-manual-session-script",
    "npm run native-manual-post-signal-check",
    "NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "npm run test:native-manual-session-preflight",
    "NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "npm run test:native-manual-result-entry-checklist",
    "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init",
    "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness",
    "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply",
    "NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
    "npm run test:completion-audit",
  ],
  "session preflight requires next-actions to expose the phase-by-phase connected-device, candidate initialization, and completion audit sequence",
);
assert.deepEqual(
  nextActionsReport.recommendedSession.resultEntryChecklist,
  {
    command: "npm run test:native-manual-result-entry-checklist",
    markdown: "docs/test-cases/native-manual-result-entry-checklist.md",
    report: "docs/test-cases/native-manual-result-entry-checklist-report.json",
    purpose:
      "Use this checklist while copying real-device observations into a completed result candidate so every required field, evidence path, capture command, checklist prompt, and outcome note is covered before readiness/apply.",
  },
  "session preflight requires next-actions to expose result-entry checklist artifacts",
);
assert.equal(
  nextActionsReport.recommendedSession.guardedAllInOneCommand,
  "NATIVE_SESSION_PHASE=all RUN_NATIVE_SESSION=1 RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
  "session preflight requires next-actions to expose the guarded all-in-one command",
);
assert.deepEqual(
  nextActionsReport.recommendedSession.captureProvenanceChecklist,
  [
    "1. Confirm ANDROID_SERIAL or the selected adb serial matches the device used for every artifact.",
    "2. Confirm com.anonymous.bead_count is installed and foregrounded on the exact screen/action state for this capture.",
    "3. Confirm the capture label matches the current manual step and expected artifact list before pressing Enter.",
    "4. After capture, copy concrete observations into the canonical case notes file, not the notes template.",
    "5. Canonical notes must include App source fingerprint, App source fingerprint files, Evidence reviewed, and Reviewed evidence files for the captured artifacts.",
    "6. Run native result readiness before apply; capture output alone is not completion evidence.",
  ],
  "session preflight requires next-actions to expose capture provenance checklist",
);
assert.deepEqual(
  nextActionsReport.recommendedSession.captureFilterConsistency,
  {
    filters: ["CAPTURE_CASE_ID", "CAPTURE_LABEL_FILTER"],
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
  "session preflight requires next-actions to expose filtered capture command consistency guidance",
);
assert(
  /before prepare as a local\/session gate/.test(nextActionsReport.recommendedSession.limitation) &&
    /after prepare as the device-readiness gate before capture/.test(nextActionsReport.recommendedSession.limitation),
  "session preflight requires next-actions to distinguish local/session and device-readiness preflight uses",
);
const sessionShellPath = path.join(process.cwd(), sessionScriptReport.script.file);
assert(existsSync(sessionShellPath), "session shell must exist");
const sessionShell = readFileSync(sessionShellPath, "utf8");
const captureShellPath = path.join(process.cwd(), captureCommandsReport.script.file);
assert(existsSync(captureShellPath), "capture helper shell must exist");
const captureShell = readFileSync(captureShellPath, "utf8");
assert.equal(
  createHash("sha256").update(sessionShell).digest("hex"),
  sessionScriptReport.script.sha256,
  "session shell file hash must match session script report",
);
assert.equal(
  sessionShell.split(/\r?\n/).length,
  sessionScriptReport.script.lineCount,
  "session shell line count must match session script report",
);
const expectedAndroidSdkPathBootstrap = {
  defaultAndroidSdkRoot: SDK_ROOT,
  defaultPlatformToolsPath: PLATFORM_TOOLS,
  behavior:
    "preserve caller-provided ANDROID_SDK_ROOT/ANDROID_HOME when set, otherwise default to the local SDK and prepend platform-tools to PATH if present",
};
assert.deepEqual(
  sessionScriptReport.script.androidSdkPathBootstrap,
  expectedAndroidSdkPathBootstrap,
  "session preflight requires the session helper Android SDK PATH bootstrap report",
);
assert.deepEqual(
  captureCommandsReport.script.androidSdkPathBootstrap,
  expectedAndroidSdkPathBootstrap,
  "session preflight requires the capture helper Android SDK PATH bootstrap report",
);
for (const [label, shellText] of [
  ["session shell", sessionShell],
  ["capture helper", captureShell],
] as const) {
  assert(
    shellText.includes(`ANDROID_SDK_ROOT="\${ANDROID_SDK_ROOT:-${SDK_ROOT}}"`) &&
      shellText.includes('ANDROID_HOME="${ANDROID_HOME:-$ANDROID_SDK_ROOT}"') &&
      shellText.includes('export PATH="$ANDROID_SDK_ROOT/platform-tools:${PATH:-}"'),
    `${label} must bootstrap Android SDK platform-tools onto PATH`,
  );
}
assert(
  captureShell.includes(NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT) &&
    captureShell.includes("Refresh command: npm run test:native-target-signal") &&
    captureShell.includes("gate.shouldRepeatBlockedNativeAttempts === true"),
  "session preflight requires capture helper execution to read the current native target signal report",
);
const adbBootstrapProbe = runCommand("adb", ["version"], 15000, bootstrappedAdbEnv);
assert.equal(adbBootstrapProbe.status, 0, "bootstrapped adb version probe must succeed");
assert.equal(adbBootstrapProbe.signal, null, "bootstrapped adb version probe must not be interrupted");
assert(
  /Android Debug Bridge version/.test(adbBootstrapProbe.stdout),
  "bootstrapped adb version probe must report Android Debug Bridge version",
);
const finalizeFunction = sessionShell.match(/run_finalize\(\) \{\n(?<body>[\s\S]*?)\n\}/)?.groups?.body ?? "";
const requireFinalizationCandidateFunction =
  sessionShell.match(/require_finalization_candidate\(\) \{\n(?<body>[\s\S]*?)\n\}/)?.groups?.body ?? "";
const runCandidateCommandFunction = sessionShell.match(/run_candidate_command\(\) \{\n(?<body>[\s\S]*?)\n\}/)?.groups?.body ?? "";
const allPhase = sessionShell.match(/\n  all\)\n(?<body>[\s\S]*?)\n    ;;/)?.groups?.body ?? "";
assert(
  sessionShell.includes("RUN_NATIVE_SESSION:-0") &&
    sessionShell.includes("NATIVE_SESSION_PHASE") &&
    sessionShell.includes("validate_session_gates") &&
    sessionShell.includes("validate_optional_session_gate RUN_NATIVE_SESSION") &&
    sessionShell.includes(NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT) &&
    sessionShell.includes("Refresh command: npm run test:native-target-signal") &&
    sessionShell.includes("gate.shouldRepeatBlockedNativeAttempts === true") &&
    sessionShell.includes("validate_optional_session_gate RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE") &&
    sessionShell.includes("Native/manual session gate must be unset, 0, or 1") &&
    sessionShell.includes("manual-native-results.json") &&
    sessionShell.includes("npm run test:native-manual-result-entry-checklist") &&
    sessionShell.includes("docs/test-cases/native-manual-result-entry-checklist.md") &&
    sessionShell.includes("run_candidate_command") &&
    sessionShell.includes("run_post_signal_check") &&
    sessionShell.includes("require_finalization_candidate") &&
    sessionShell.includes("reject_forbidden_finalization_candidate") &&
    sessionShell.includes("require_all_phase_finalization_confirmation") &&
    sessionShell.includes("run_connect_target_guidance") &&
    sessionShell.includes("connect-target is guidance-only") &&
    sessionShell.includes("does not execute adb") &&
    sessionShell.includes("RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE") &&
    sessionShell.includes("Set MANUAL_NATIVE_RESULTS_PATH") &&
    sessionShell.includes("MANUAL_NATIVE_RESULTS_PATH must point to a separate completed candidate") &&
    sessionShell.includes("MANUAL_NATIVE_RESULTS_PATH=<candidate>") &&
    sessionShell.includes("run_command 'RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1") &&
    sessionShell.includes("run_command 'RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1") &&
    sessionShell.includes("run_command 'RUN_NATIVE_CAPTURE_COMMANDS=1 bash") &&
    /require_finalization_candidate/.test(finalizeFunction) &&
    /reject_forbidden_finalization_candidate "\$MANUAL_NATIVE_RESULTS_PATH"/.test(requireFinalizationCandidateFunction) &&
    /reject_forbidden_finalization_candidate "\$MANUAL_NATIVE_RESULTS_PATH"/.test(runCandidateCommandFunction) &&
    /run_candidate_command 'npm run test:native-result-readiness'/.test(finalizeFunction) &&
    /run_candidate_command 'npm run test:native-result-apply'/.test(finalizeFunction) &&
    /require_all_phase_finalization_confirmation/.test(allPhase) &&
    /run_post_signal_check/.test(allPhase) &&
    /run_capture_interactive/.test(allPhase) &&
    /run_finalize/.test(allPhase),
  "session shell must keep capture execution phases behind RUN_NATIVE_SESSION and finalization behind MANUAL_NATIVE_RESULTS_PATH",
);
assert.equal(sessionScriptReport.script.defaultMode, "plan-only");
assert.equal(
  sessionScriptReport.script.executionGate,
  "RUN_NATIVE_SESSION=1",
  "session preflight requires session script execution gate to remain RUN_NATIVE_SESSION=1",
);
assert.deepEqual(
  sessionScriptReport.script.runtimeRerunGate,
  {
    report: NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT,
    commandBeforeExecution: "npm run test:native-target-signal",
    field: "rerunGate.shouldRepeatBlockedNativeAttempts",
    behavior:
      "adb-backed session phases read the current native target signal report at execution time instead of relying on the generation-time rerun gate snapshot",
  },
  "session preflight requires session execution to read the current native target signal report",
);
assert.equal(sessionScriptReport.script.phaseVariable, "NATIVE_SESSION_PHASE");
assert.deepEqual(sessionScriptReport.script.phases, [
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
]);
assert.deepEqual(
  sessionScriptReport.parserNegativeChecks.map((check) => check.name),
  ["unsupported-command", "duplicate-env-assignment", "invalid-session-gate", "invalid-finalize-gate"],
  "session preflight requires session parser negative checks",
);
assert(
  sessionScriptReport.parserNegativeChecks
    .find((check) => check.name === "unsupported-command")
    ?.stderrTail.some((line) => line.includes("Unsupported session command body")),
  "session preflight requires unsupported-command parser rejection evidence",
);
assert(
  sessionScriptReport.parserNegativeChecks
    .find((check) => check.name === "duplicate-env-assignment")
    ?.stderrTail.some((line) => line.includes("Session command env assignment is duplicated")),
  "session preflight requires duplicate-env parser rejection evidence",
);
assert(
  sessionScriptReport.parserNegativeChecks
    .find((check) => check.name === "invalid-session-gate")
    ?.stderrTail.some((line) =>
      line.includes("Native/manual session gate must be unset, 0, or 1: RUN_NATIVE_SESSION=true"),
    ),
  "session preflight requires invalid RUN_NATIVE_SESSION gate rejection evidence",
);
assert(
  sessionScriptReport.parserNegativeChecks
    .find((check) => check.name === "invalid-finalize-gate")
    ?.stderrTail.some((line) =>
      line.includes("Native/manual session gate must be unset, 0, or 1: RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=true"),
    ),
  "session preflight requires invalid finalization gate rejection evidence",
);
for (const check of sessionScriptReport.parserNegativeChecks) {
  assert.notEqual(check.exitCode, 0, `session preflight parser negative check must fail: ${check.name}`);
}
assert.equal(
  sessionScriptReport.rerunGateExecutionBlockCheck.skipped,
  sessionScriptReport.deviceReadinessSummary.rerunGate.shouldRepeatBlockedNativeAttempts,
  "session preflight requires rerun gate execution block check to follow native rerun gate status",
);
if (!sessionScriptReport.deviceReadinessSummary.rerunGate.shouldRepeatBlockedNativeAttempts) {
  assert.deepEqual(
    sessionScriptReport.rerunGateExecutionBlockChecks?.map((check) => check.name),
    [
      "prepare-rerun-gate-closed",
      "capture-preflight-rerun-gate-closed",
      "capture-interactive-rerun-gate-closed",
      "capture-continuous-rerun-gate-closed",
    ],
    "session preflight requires every adb-backed session phase to check the closed native rerun gate",
  );
  for (const check of sessionScriptReport.rerunGateExecutionBlockChecks ?? []) {
    assert.equal(check.skipped, false, `session preflight requires ${check.phase} closed-gate check to run`);
    assert.equal(check.exitCode, 1, `session preflight requires ${check.phase} to fail while native rerun gate is closed`);
    assert.equal(
      check.stderrIncludesClosedGateReason,
      true,
      `session preflight requires ${check.phase} to print the closed native rerun gate reason`,
    );
    assert.equal(
      check.stoppedBeforePhaseWork,
      true,
      `session preflight requires ${check.phase} to stop before adb-backed phase work`,
    );
    assert.equal(
      check.acceptableNewSignalsPrinted,
      true,
      `session preflight requires ${check.phase} block to print acceptable target signals`,
    );
  }
  assert.equal(
    sessionScriptReport.rerunGateExecutionBlockCheck.name,
    "prepare-rerun-gate-closed",
    "session preflight requires prepare execution to check the closed native rerun gate",
  );
  assert.equal(
    sessionScriptReport.rerunGateExecutionBlockCheck.exitCode,
    1,
    "session preflight requires prepare execution to fail while native rerun gate is closed",
  );
  assert.equal(
    sessionScriptReport.rerunGateExecutionBlockCheck.stderrIncludesClosedGateReason,
    true,
    "session preflight requires prepare execution to print the closed native rerun gate reason",
  );
  assert.equal(
    sessionScriptReport.rerunGateExecutionBlockCheck.stoppedBeforePrepareMessage,
    true,
    "session preflight requires prepare execution to stop before adb-backed prepare output",
  );
  assert.equal(
    sessionScriptReport.rerunGateExecutionBlockCheck.acceptableNewSignalsPrinted,
    true,
    "session preflight requires prepare execution block to print acceptable target signals",
  );
  assert.equal(
    sessionScriptReport.capturePreflightRerunGateBlockCheck.name,
    "capture-preflight-rerun-gate-closed",
    "session preflight requires capture-preflight execution to check the closed native rerun gate",
  );
  assert.equal(
    sessionScriptReport.capturePreflightRerunGateBlockCheck.exitCode,
    1,
    "session preflight requires capture-preflight execution to fail while native rerun gate is closed",
  );
  assert.equal(
    sessionScriptReport.capturePreflightRerunGateBlockCheck.stderrIncludesClosedGateReason,
    true,
    "session preflight requires capture-preflight execution to print the closed native rerun gate reason",
  );
  assert.equal(
    sessionScriptReport.capturePreflightRerunGateBlockCheck.stoppedBeforeCaptureHelper,
    true,
    "session preflight requires capture-preflight execution to stop before capture helper delegation",
  );
  assert.equal(
    sessionScriptReport.capturePreflightRerunGateBlockCheck.acceptableNewSignalsPrinted,
    true,
    "session preflight requires capture-preflight execution to print acceptable target signals",
  );
} else {
  assert(
    (sessionScriptReport.rerunGateExecutionBlockChecks ?? []).every((check) => check.skipped === true),
    "session preflight requires closed-gate phase checks to skip when a native target signal is available",
  );
}
assert.equal(captureCommandsReport.script.defaultMode, "dry-run");
assert.equal(captureCommandsReport.script.executionGate, "RUN_NATIVE_CAPTURE_COMMANDS=1");
assert.equal(captureCommandsReport.script.executionPreflightOnlyGate, "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1");
assert.equal(captureCommandsReport.script.perCaptureConfirmationGate, "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1");
assert.deepEqual(
  captureCommandsReport.script.runtimeRerunGate,
  {
    report: NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT,
    commandBeforeExecution: "npm run test:native-target-signal",
    field: "rerunGate.shouldRepeatBlockedNativeAttempts",
    behavior:
      "adb-backed capture execution reads the current native target signal report at execution time instead of relying on the generation-time rerun gate snapshot",
  },
  "session preflight requires capture helper execution to read the current native target signal report",
);
assert.equal(captureCommandsReport.script.deviceEvidenceGate, "npm run test:native-device-evidence");
assert.equal(
  captureCommandsReport.script.deviceEvidenceReadyCheck,
  "docs/test-cases/native-device-evidence-report.json assessment.deviceEvidenceReady",
);
assert.equal(sessionScriptReport.commandSummary.caseCount, nextActionsReport.totals.caseCount);
assert.equal(sessionScriptReport.commandSummary.captureCommandCount, captureCommandsReport.commandCount);
assert.equal(nextActionsReport.currentBlockers.manualCasesStillRequired, true);
assert.equal(cleanStateReport.defaultCandidate.exists, false, "default completed candidate must remain absent before real execution");
assert.equal(cleanStateReport.guardrailReports.readiness.readyForApply, false, "readiness must remain false before real execution");
assert.equal(cleanStateReport.guardrailReports.apply.applied, false, "apply must remain a no-op before real execution");
assert.deepEqual(cleanStateReport.knownTempEntries.filter((entry) => entry.exists), [], "known native/manual temp entries must be absent");
assert.deepEqual(cleanStateReport.residualTempEntries, [], "residual native/manual temp entries must be absent");
const candidateSkeletonExists = existsSync(CANDIDATE_SKELETON_PATH);
const candidateSkeletonBytes = candidateSkeletonExists ? statSync(CANDIDATE_SKELETON_PATH).size : 0;
const defaultCandidateExistsNow = existsSync(DEFAULT_CANDIDATE_PATH);
assert(candidateSkeletonExists && candidateSkeletonBytes > 0, "completed-candidate skeleton must exist for later result entry");
assert.equal(defaultCandidateExistsNow, false, "default completed candidate file must remain absent until real execution");

const directBuildApk = directBuildReport.observedAttempt?.gradleBuild?.apk;
assert(directBuildApk?.path, "direct build report must expose an APK path");
assert(
  directBuildReport.appSourceFreshness?.currentAppSourceFingerprint?.value &&
    directBuildReport.appSourceFreshness.builtAppSourceFingerprint?.value,
  "direct build report must expose APK source freshness before session preflight",
);
assert.deepEqual(
  directBuildReport.appSourceFreshness.currentAppSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "direct build source freshness current fingerprint must match manual plan report",
);
assert.equal(
  directBuildReport.appSourceFreshness.rebuildRequired,
  !directBuildReport.appSourceFreshness.debugApkMatchesCurrentSource ||
    !directBuildReport.appSourceFreshness.releaseApkMatchesCurrentSource,
  "direct build APK rebuild flag must follow debug/release source freshness",
);
const apkPresentNow = existsSync(directBuildApk.path);
const apkBytesNow = apkPresentNow ? statSync(directBuildApk.path).size : 0;
assert(apkPresentNow, "direct build APK must still exist for a future device session");
assert(apkBytesNow > 0, "direct build APK must be non-empty for a future device session");
const directBuildApkMatchesManualPlan =
  JSON.stringify(directBuildApk.appSourceFingerprint) === JSON.stringify(manualPlanReport.appSourceFingerprint);
const appLaunchPrepApkMatchesManualPlan =
  JSON.stringify(appLaunchPrepReport.apk.appSourceFingerprint) === JSON.stringify(manualPlanReport.appSourceFingerprint);
const appLaunchPrepUsesFreshApk =
  appLaunchPrepReport.apk.source === "APK_PATH" ? appLaunchPrepApkMatchesManualPlan : appLaunchPrepReport.apk.matchesCurrentSource === true;
const currentApkSourceReady =
  directBuildApkMatchesManualPlan &&
  appLaunchPrepApkMatchesManualPlan &&
  appLaunchPrepUsesFreshApk &&
  directBuildReport.appSourceFreshness.rebuildRequired === false;
const localFixtureInputs = fixtureStagingReport.localFixtures.map((fixture) => {
  const presentNow = existsSync(path.join(process.cwd(), fixture.localPath));
  const bytesNow = presentNow ? statSync(path.join(process.cwd(), fixture.localPath)).size : 0;
  return {
    id: fixture.id,
    localPath: fixture.localPath,
    devicePath: fixture.devicePath,
    presentInReport: fixture.present,
    presentNow,
    bytesInReport: fixture.bytes,
    bytesNow,
    sha256InReport: fixture.sha256,
    sha256Now: presentNow ? sha256File(fixture.localPath) : "",
  };
});
assert(localFixtureInputs.length > 0, "session preflight must list local fixture inputs");
assert(localFixtureInputs.every((fixture) => fixture.presentNow && fixture.bytesNow > 0), "all local fixture inputs must exist");
assert(
  localFixtureInputs.every((fixture) => fixture.sha256Now === fixture.sha256InReport),
  "local fixture inputs must match the fixture staging report",
);

const adbProbe = runCommand("adb", ["devices", "-l"], 15000, bootstrappedAdbEnv);
const adbDevices = parseAdbDevices(adbProbe.stdout);
const onlineDevices = adbDevices.filter((device) => device.state === "device");
const adbStateConsistentWithReports =
  onlineDevices.length === fixtureStagingReport.adb.onlineDeviceCount &&
  onlineDevices.length === appLaunchPrepReport.adb.onlineDeviceCount &&
  onlineDevices.length === deviceEvidenceReport.adb.onlineDeviceCount &&
  onlineDevices.length === nextActionsReport.currentBlockers.onlineDeviceCount;
const reportOnlineDeviceCounts = {
  fixtureStaging: fixtureStagingReport.adb.onlineDeviceCount,
  appLaunchPrep: appLaunchPrepReport.adb.onlineDeviceCount,
  deviceEvidence: deviceEvidenceReport.adb.onlineDeviceCount,
  nextActions: nextActionsReport.currentBlockers.onlineDeviceCount,
};
const currentTargetStillAvailable =
  onlineDevices.length > 0 &&
  nextActionConnectPhase.rerunGate.status === "native_target_signal_available" &&
  nextActionConnectPhase.rerunGate.shouldRepeatBlockedNativeAttempts;
assert.equal(nextActionCapturePhase.phase, "capture-evidence", "session preflight requires next-actions capture phase case guidance");
const resultCandidateCaseReadinessBlockers = nextActionCapturePhase.cases.map((manualCase) => ({
  id: manualCase.id,
  readyForResultEntry: manualCase.readyForResultEntry,
  candidateCheckStatus: manualCase.candidateCheckStatus,
  candidateBlockedWhileCaseReports: manualCase.candidateBlockedWhileCaseReports,
  candidateCheckBlockedReason: manualCase.candidateCheckBlockedReason,
  canonicalNotesFile: manualCase.canonicalNotesFile,
}));
const devicePreparationComplete =
  onlineDevices.length > 0 &&
  fixtureStagingReport.status === "staged" &&
  appLaunchPrepReport.status === "launched" &&
  deviceEvidenceReport.status === "evidence_collected" &&
  deviceEvidenceReport.assessment.deviceEvidenceReady;
const status =
  !currentApkSourceReady
    ? "blocked_stale_apk_source"
    : onlineDevices.length === 0
    ? "blocked_no_adb_device"
    : devicePreparationComplete
      ? "ready_for_native_manual_capture"
      : "device_connected_prepare_required";

const topLevelTempEntries = readdirSync(ARTIFACT_DIR)
  .filter((entry) => entry.startsWith(".tmp-") || entry.startsWith("manual-native-results.json.tmp-"))
  .sort();

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status,
  rerunGate: nextActionConnectPhase.rerunGate,
  adb: {
    command: commandString("adb", ["devices", "-l"]),
    pathPrefix: PLATFORM_TOOLS,
    usesBootstrappedPath: true,
    exitCode: adbProbe.status,
    signal: adbProbe.signal,
    stdoutTail: tail(adbProbe.stdout),
    stderrTail: tail(adbProbe.stderr),
    devices: adbDevices,
    onlineDeviceCount: onlineDevices.length,
    reportOnlineDeviceCounts,
    reportCountsAligned: adbStateConsistentWithReports,
    currentTargetStillAvailable,
  },
  gates: {
    sessionExecutionGate: sessionScriptReport.script.executionGate,
    sessionPhaseVariable: sessionScriptReport.script.phaseVariable,
    sessionPhases: sessionScriptReport.script.phases,
    captureExecutionGate: captureCommandsReport.script.executionGate,
    capturePreflightGate: captureCommandsReport.script.executionPreflightOnlyGate,
    captureConfirmationGate: captureCommandsReport.script.perCaptureConfirmationGate,
    captureDeviceEvidenceGate: captureCommandsReport.script.deviceEvidenceGate,
    captureDeviceEvidenceReadyCheck: captureCommandsReport.script.deviceEvidenceReadyCheck,
  },
  androidSdkPathBootstrap: {
    sessionHelper: sessionScriptReport.script.androidSdkPathBootstrap,
    captureHelper: captureCommandsReport.script.androidSdkPathBootstrap,
    sessionShellContainsBootstrap: true,
    captureShellContainsBootstrap: true,
    bootstrappedAdbVersionProbe: {
      command: commandString("adb", ["version"]),
      pathPrefix: PLATFORM_TOOLS,
      exitCode: adbBootstrapProbe.status,
      signal: adbBootstrapProbe.signal,
      stdoutTail: tail(adbBootstrapProbe.stdout),
      stderrTail: tail(adbBootstrapProbe.stderr),
      runnable: adbBootstrapProbe.status === 0 && /Android Debug Bridge version/.test(adbBootstrapProbe.stdout),
    },
  },
  appSourceFingerprint: {
    ...manualPlanReport.appSourceFingerprint,
    sourceReport: "docs/test-cases/manual-native-plan-report.json",
    sessionScriptMatchesManualPlan: true,
    directBuildApkMatchesManualPlan,
    appLaunchPrepApkMatchesManualPlan,
    deviceEvidenceMatchesManualPlan: true,
    directBuildFreshness: directBuildReport.appSourceFreshness,
    appLaunchPrepMatchesCurrentSource: appLaunchPrepReport.apk.matchesCurrentSource ?? appLaunchPrepApkMatchesManualPlan,
    appLaunchPrepRebuildRequired: appLaunchPrepReport.apk.rebuildRequired ?? !appLaunchPrepApkMatchesManualPlan,
    currentApkSourceReady,
  },
  manualPlanReport: manualPlanReportGate,
  sessionCommands: nextActionsReport.recommendedSession,
  resultEntrySummary: sessionScriptReport.resultEntrySummary,
  resultEntryCompletionBoundary: sessionScriptReport.resultEntryCompletionBoundary,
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
    blockedUntil: "native-target-signal",
  },
  resultCandidateSafety: {
    skeleton: {
      path: path.relative(process.cwd(), CANDIDATE_SKELETON_PATH),
      exists: candidateSkeletonExists,
      bytes: candidateSkeletonBytes,
      sha256: sha256File("docs/test-cases/manual-native-results.completed-candidate.skeleton.json"),
      status: "template_only",
    },
    defaultCandidate: {
      path: path.relative(process.cwd(), DEFAULT_CANDIDATE_PATH),
      existsInCleanStateReport: cleanStateReport.defaultCandidate.exists,
      existsNow: defaultCandidateExistsNow,
      mustRemainAbsentBeforeRealExecution: true,
    },
    commands: {
      initCommand:
        "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init",
      readinessCommand: "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-readiness",
      applyCommand: "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply",
    },
    candidateCheckStatus: "blocked_missing_evidence_files",
    candidateCheckBlockedReason:
      "Default candidate init, readiness, and apply are blocked until every native/manual capture artifact exists and every canonical notes file is completed.",
    caseReadinessBlockerCount: resultCandidateCaseReadinessBlockers.length,
    caseReadinessBlockers: resultCandidateCaseReadinessBlockers,
    requiresRealNativeExecution: true,
    requiresSeparateCompletedCandidate: true,
    requiresReadinessBeforeApply: true,
    notCompletionEvidence: true,
  },
  inputs: {
    apk: {
      path: directBuildApk.path,
      applicationId: directBuildApk.applicationId,
      appSourceFingerprint: directBuildApk.appSourceFingerprint,
      currentAppSourceFingerprint: directBuildReport.appSourceFreshness.currentAppSourceFingerprint,
      matchesCurrentSource: directBuildApkMatchesManualPlan,
      rebuildRequired: !directBuildApkMatchesManualPlan,
      appLaunchPrepSource: appLaunchPrepReport.apk.source,
      appLaunchPrepFingerprint: appLaunchPrepReport.apk.appSourceFingerprint,
      appLaunchPrepMatchesCurrentSource: appLaunchPrepReport.apk.matchesCurrentSource ?? appLaunchPrepApkMatchesManualPlan,
      appLaunchPrepRebuildRequired: appLaunchPrepReport.apk.rebuildRequired ?? !appLaunchPrepApkMatchesManualPlan,
      presentInReport: directBuildApk.presentAtGeneration,
      presentNow: apkPresentNow,
      bytesInReport: directBuildApk.bytes,
      bytesNow: apkBytesNow,
    },
    localFixtureCount: localFixtureInputs.length,
    localFixtures: localFixtureInputs,
  },
  dependencyReports: {
    nextActions: {
      status: nextActionsReport.status,
      caseCount: nextActionsReport.totals.caseCount,
      captureCommandCount: nextActionsReport.totals.captureCommandCount,
      missingEvidence: nextActionsReport.totals.missingEvidence,
      rerunGate: nextActionConnectPhase.rerunGate,
    },
    sessionScript: {
      file: sessionScriptReport.script.file,
      sha256: sessionScriptReport.script.sha256,
      lineCount: sessionScriptReport.script.lineCount,
      defaultMode: sessionScriptReport.script.defaultMode,
      androidSdkPathBootstrap: sessionScriptReport.script.androidSdkPathBootstrap,
      recommendedAdbCommand: sessionScriptReport.script.recommendedAdbCommand,
      recommendedAdbCommandSource: sessionScriptReport.script.recommendedAdbCommandSource,
      fallbackAdbCommand: sessionScriptReport.script.fallbackAdbCommand,
      fallbackAdbCommandSource: sessionScriptReport.script.fallbackAdbCommandSource,
      appSourceFingerprint: sessionScriptReport.script.appSourceFingerprint,
      prepareCommandCount: sessionScriptReport.commandSummary.prepareCommandCount,
      captureCommandCount: sessionScriptReport.commandSummary.captureCommandCount,
      finalizationCommandCount: sessionScriptReport.commandSummary.finalizationCommandCount,
      rerunGate: sessionScriptReport.deviceReadinessSummary.rerunGate,
      rerunGateExecutionBlockCheck: sessionScriptReport.rerunGateExecutionBlockCheck,
      rerunGateExecutionBlockChecks: sessionScriptReport.rerunGateExecutionBlockChecks ?? [],
      resultEntrySummary: sessionScriptReport.resultEntrySummary,
      parserNegativeChecks: sessionScriptReport.parserNegativeChecks.map((check) => ({
        name: check.name,
        exitCode: check.exitCode,
        stderrTail: check.stderrTail,
      })),
    },
    captureHelper: {
      file: captureCommandsReport.script.file,
      defaultMode: captureCommandsReport.script.defaultMode,
      androidSdkPathBootstrap: captureCommandsReport.script.androidSdkPathBootstrap,
    },
    fixtureStaging: {
      status: fixtureStagingReport.status,
      fixturesReadyOnDevice: fixtureStagingReport.assessment.fixturesReadyOnDevice,
      result: fixtureStagingReport.assessment.result,
    },
    appLaunchPrep: {
      status: appLaunchPrepReport.status,
      launchReady: appLaunchPrepReport.assessment.launchReady,
      packageInstalled: appLaunchPrepReport.app.packageInstalled,
      mainActivityForeground: appLaunchPrepReport.app.mainActivityForeground,
      result: appLaunchPrepReport.assessment.result,
    },
    deviceEvidence: {
      status: deviceEvidenceReport.status,
      deviceEvidenceReady: deviceEvidenceReport.assessment.deviceEvidenceReady,
      result: deviceEvidenceReport.assessment.result,
      appSourceFingerprint: deviceEvidenceReport.appSourceFingerprint,
    },
    cleanState: {
      defaultCandidateExists: cleanStateReport.defaultCandidate.exists,
      knownTempEntryCount: cleanStateReport.knownTempEntries.length,
      residualTempEntryCount: cleanStateReport.residualTempEntries.length,
      readyForApply: cleanStateReport.guardrailReports.readiness.readyForApply,
      applied: cleanStateReport.guardrailReports.apply.applied,
      topLevelTempEntries,
    },
  },
  nextAction:
    status === "blocked_no_adb_device"
      ? "Connect a real Android device or stable emulator, run this preflight as the local/session gate before prepare, execute the prepare phase, then rerun this preflight as the device-readiness gate before capture."
      : status === "blocked_stale_apk_source"
        ? "Rebuild or provide a native APK whose app source fingerprint matches docs/test-cases/manual-native-plan-report.json, then rerun native app launch prep and this preflight before adb-backed execution."
        : status === "device_connected_prepare_required"
        ? "Execute the prepare phase or rerun native device evidence, fixture staging, and app launch prep for the selected device, then rerun this preflight before capture execution."
        : "Use the generated session shell with matching NATIVE_SESSION_PHASE and RUN_NATIVE_SESSION gates, then fill and validate a completed manual result candidate.",
  assertions,
  manualCasesStillRequired: true,
  limitation:
    "This preflight only checks current adb visibility, local APK and fixture inputs, generated session gates, and clean-state boundaries. It does not execute preparation, adb capture, native picker, document-picker, share-sheet, gesture, responsiveness, visual-review, result application, or native/manual completion workflows, and it must not be treated as completion evidence.",
};

assert.equal(report.passed, true, "native manual session preflight report must pass");
assert.equal(report.manualCasesStillRequired, true, "session preflight must not replace manual native cases");
assert.equal(report.dependencyReports.nextActions.caseCount, 8, "session preflight must preserve all required native/manual cases");
assert.equal(report.dependencyReports.nextActions.captureCommandCount, 31, "session preflight must preserve all native/manual capture commands");
assert.equal(
  report.dependencyReports.nextActions.missingEvidence,
  cleanStateReport.guardrailReports.readiness.missingEvidence,
  "session preflight next-action missing evidence must match readiness clean-state snapshot",
);
assert.equal(
  report.dependencyReports.nextActions.missingEvidence,
  cleanStateReport.guardrailReports.apply.missingEvidence,
  "session preflight next-action missing evidence must match apply clean-state snapshot",
);
assert.equal(report.dependencyReports.cleanState.defaultCandidateExists, false, "session preflight must keep default candidate absent");
assert.deepEqual(report.dependencyReports.cleanState.topLevelTempEntries, [], "session preflight must keep temp files absent");
assert.equal(report.resultCandidateSafety.skeleton.exists, true, "session preflight must expose the candidate skeleton");
assert(report.resultCandidateSafety.skeleton.bytes > 0, "session preflight candidate skeleton must be non-empty");
assert.equal(report.resultCandidateSafety.defaultCandidate.existsNow, false, "session preflight must verify the default candidate is absent now");
assert.equal(
  report.resultCandidateSafety.defaultCandidate.existsInCleanStateReport,
  false,
  "session preflight must verify the clean-state report keeps the default candidate absent",
);
assert.deepEqual(
  {
    candidateCheckStatus: report.resultCandidateSafety.candidateCheckStatus,
    candidateCheckBlockedReason: report.resultCandidateSafety.candidateCheckBlockedReason,
    caseReadinessBlockerCount: report.resultCandidateSafety.caseReadinessBlockerCount,
    caseReadinessBlockers: report.resultCandidateSafety.caseReadinessBlockers,
    requiresRealNativeExecution: report.resultCandidateSafety.requiresRealNativeExecution,
    requiresSeparateCompletedCandidate: report.resultCandidateSafety.requiresSeparateCompletedCandidate,
    requiresReadinessBeforeApply: report.resultCandidateSafety.requiresReadinessBeforeApply,
    notCompletionEvidence: report.resultCandidateSafety.notCompletionEvidence,
  },
  {
    candidateCheckStatus: "blocked_missing_evidence_files",
    candidateCheckBlockedReason:
      "Default candidate init, readiness, and apply are blocked until every native/manual capture artifact exists and every canonical notes file is completed.",
    caseReadinessBlockerCount: 8,
    caseReadinessBlockers: nextActionCapturePhase.cases.map((manualCase) => ({
      id: manualCase.id,
      readyForResultEntry: manualCase.readyForResultEntry,
      candidateCheckStatus: manualCase.candidateCheckStatus,
      candidateBlockedWhileCaseReports: manualCase.candidateBlockedWhileCaseReports,
      candidateCheckBlockedReason: manualCase.candidateCheckBlockedReason,
      canonicalNotesFile: manualCase.canonicalNotesFile,
    })),
    requiresRealNativeExecution: true,
    requiresSeparateCompletedCandidate: true,
    requiresReadinessBeforeApply: true,
    notCompletionEvidence: true,
  },
  "session preflight must keep result candidate safety boundaries explicit",
);
assert(
  report.resultCandidateSafety.caseReadinessBlockers.every(
    (manualCase) => manualCase.candidateBlockedWhileCaseReports === manualCase.readyForResultEntry,
  ),
  "session preflight per-case candidate blockers must mirror result-entry readiness state",
);
assert.equal(report.inputs.apk.presentNow, true, "session preflight must keep APK input available");
assert(report.inputs.localFixtures.every((fixture) => fixture.presentNow), "session preflight must keep fixture inputs available");
assert(
  report.adb.reportCountsAligned ||
    (report.adb.onlineDeviceCount === 0 &&
      nextActionsReport.currentBlockers.onlineDeviceCount > 0 &&
      nextActionConnectPhase.rerunGate.status === "native_target_signal_available") ||
    (report.status === "device_connected_prepare_required" &&
      report.adb.currentTargetStillAvailable &&
      fixtureStagingReport.status === "staged" &&
      appLaunchPrepReport.status === "launched" &&
      deviceEvidenceReport.status === "blocked"),
  "session preflight adb count must match dependency reports, expose a disconnected prior target, or expose a connected target that still needs refreshed device evidence",
);
assert.deepEqual(report.sessionCommands, nextActionsReport.recommendedSession, "session preflight must mirror next-actions session commands");
assert.deepEqual(
  report.appSourceFingerprint,
  {
    ...manualPlanReport.appSourceFingerprint,
    sourceReport: "docs/test-cases/manual-native-plan-report.json",
    sessionScriptMatchesManualPlan: true,
    directBuildApkMatchesManualPlan,
    appLaunchPrepApkMatchesManualPlan,
    deviceEvidenceMatchesManualPlan: true,
    directBuildFreshness: directBuildReport.appSourceFreshness,
    appLaunchPrepMatchesCurrentSource: appLaunchPrepReport.apk.matchesCurrentSource ?? appLaunchPrepApkMatchesManualPlan,
    appLaunchPrepRebuildRequired: appLaunchPrepReport.apk.rebuildRequired ?? !appLaunchPrepApkMatchesManualPlan,
    currentApkSourceReady,
  },
  "session preflight must expose the current app source fingerprint gate",
);
assert.deepEqual(
  report.resultEntrySummary,
  sessionScriptReport.resultEntrySummary,
  "session preflight must expose result-entry prompt counts from the session script report",
);
assert.deepEqual(
  report.androidSdkPathBootstrap,
  {
    sessionHelper: expectedAndroidSdkPathBootstrap,
    captureHelper: expectedAndroidSdkPathBootstrap,
    sessionShellContainsBootstrap: true,
    captureShellContainsBootstrap: true,
    bootstrappedAdbVersionProbe: {
      command: "adb version",
      pathPrefix: PLATFORM_TOOLS,
      exitCode: 0,
      signal: null,
      stdoutTail: tail(adbBootstrapProbe.stdout),
      stderrTail: tail(adbBootstrapProbe.stderr),
      runnable: true,
    },
  },
  "session preflight must expose Android SDK PATH bootstrap readiness",
);
if (report.status === "blocked_no_adb_device") {
  assert.equal(report.adb.onlineDeviceCount, 0, "blocked_no_adb_device must mean no current online adb devices");
}
if (report.status === "blocked_stale_apk_source") {
  assert.equal(report.appSourceFingerprint.currentApkSourceReady, false, "stale APK source status must mean current APK source is not ready");
  assert(
    report.appSourceFingerprint.directBuildApkMatchesManualPlan === false ||
      report.appSourceFingerprint.appLaunchPrepApkMatchesManualPlan === false ||
      report.appSourceFingerprint.appLaunchPrepRebuildRequired === true,
    "stale APK source status must expose a stale direct-build or launch-prep fingerprint",
  );
}
assert(
  /does not execute preparation/.test(report.limitation) &&
    /does not execute.*capture/.test(report.limitation) &&
    /does not execute.*result application/.test(report.limitation) &&
    /must not be treated as completion evidence/.test(report.limitation),
  "session preflight limitation must keep execution and completion boundaries explicit",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native manual session preflight generated: ${report.status}.`);
