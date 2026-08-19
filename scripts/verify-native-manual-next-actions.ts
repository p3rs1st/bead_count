import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  nativeManualCompletionBlockedUntil,
  nativeManualResultEntryCompletionBoundary,
} from "./nativeManualCompletionBoundary";
import {
  nativeManualResultArtifactCommands,
  nativeManualResultArtifacts,
} from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

const NATIVE_HOST_CAPABILITY_COMMAND = "npm run test:native-host-capability";
const NATIVE_HOST_CAPABILITY_REPORT = "docs/test-cases/native-host-capability-report.json";

type SourceSnapshot = {
  file: string;
  sha256: string;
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

type QueueReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  totals: {
    caseCount: number;
    missingEvidence: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
    captureCommandCount: number;
    nextActionCount: number;
  };
  allCaptureCommands: string[];
  captureEvidenceManifestSummary: {
    commandCount: number;
    readyCommandCount: number;
    notReadyCommandCount: number;
    expectedArtifactCount: number;
    presentArtifactCount: number;
    missingArtifactCount: number;
    invalidArtifactCount?: number;
    allCommandsReady: boolean;
  };
  nextActions: Array<{
    id: string;
    category: string;
    missingEvidenceCount: number;
    missingEvidenceRecoveryInstructions: MissingEvidenceRecoveryInstruction[];
    missingRequiredEvidenceCount: number;
    missingRequiredStepCount: number;
    missingExpectedResultCount: number;
    missingRequiredOutcomeNoteCount: number;
    allCaptureCommands: string[];
    captureEvidenceManifest: Array<{
      command: string;
      label: string;
      expectedArtifacts: string[];
      presentArtifacts: string[];
      missingArtifacts: string[];
      invalidArtifacts?: string[];
      invalidArtifactDetails?: Array<{
        artifact: string;
        reason: string;
      }>;
      ready: boolean;
    }>;
    captureEvidenceManifestSummary: {
      commandCount: number;
      readyCommandCount: number;
      notReadyCommandCount: number;
      expectedArtifactCount: number;
      presentArtifactCount: number;
      missingArtifactCount: number;
      invalidArtifactCount?: number;
      allCommandsReady: boolean;
    };
    nextCaptureCommand: string;
    notesTemplate: string;
    resultEntry: {
      canonicalNotesFile: string;
      initializationCommand: string;
      readinessCommand: string;
      applyCommand: string;
    };
    readyForResultEntry: string;
  }>;
  preparationCommands: string[];
  finalizationCommands: string[];
  manualCasesStillRequired: boolean;
  limitation: string;
};

type EvidenceGapsReport = {
  passed: boolean;
  status: string;
  totals: {
    missingEvidence: number;
    staleAppSourceFingerprintEvidence: number;
    staleAppSourceFingerprintRecoveryInstructions: number;
  };
  caseGaps: Array<{
    id: string;
    missingEvidenceCount: number;
    missingEvidence: Array<{
      path: string;
      kind: string;
    }>;
    missingEvidenceRecoveryInstructions: MissingEvidenceRecoveryInstruction[];
    staleAppSourceFingerprintRecoveryInstructions: StaleAppSourceFingerprintRecoveryInstruction[];
  }>;
};

type CaptureCommandsReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  script: {
    file: string;
    defaultMode: string;
    executionGate: string;
    executionPreflightOnlyGate: string;
    perCaptureConfirmationGate: string;
    deviceEvidenceGate: string;
    deviceEvidenceReadyCheck: string;
    filters: string[];
    captureProvenanceChecklist: string[];
  };
  caseCount: number;
  commandCount: number;
  firstCommand: string;
  lastCommand: string;
  staleSourceFilter: {
    gate: "STALE_SOURCE_ONLY=1";
    source: string;
    caseIds: string[];
    caseCount: number;
    commandCount: number;
  };
  limitation: string;
};

type NativeUnblockerReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  adb: {
    onlineDeviceCount: number;
  };
  rerunGate: {
    status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
    shouldRepeatBlockedNativeAttempts: boolean;
    hasOnlineAdbDevice: boolean;
    hasHardwareAcceleratedEmulator: boolean;
    acceptableNewSignals: string[];
    reason: string;
  };
  assessment: {
    localUnblockerAvailable: boolean;
    result: string;
    reason: string;
  };
  currentEnvironment: {
    recommendedAdbCommand: string;
  };
  verificationCommandsAfterNewSignal: string[];
  limitation: string;
};

type NativeTargetUnblockStep = {
  id: string;
  action: string;
  command: string;
  evidence: string;
  executableNow: boolean;
};

type NativeTargetSignalReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: NativeUnblockerReport["rerunGate"]["status"];
  mirrorsNativeUnblocker: boolean;
  rerunGate: NativeUnblockerReport["rerunGate"];
  observedSignals: {
    onlineAdbDeviceCount: number;
    devKvmExists: boolean;
    localTargetSignalAvailable: boolean;
  };
  nextCommands: string[];
  unblockSequence: NativeTargetUnblockStep[];
  completionBoundary: {
    isCompletionEvidence: boolean;
    requiresRealNativeManualEvidence: boolean;
  };
  limitation: string;
};

type HostCapabilitySummary = {
  command: typeof NATIVE_HOST_CAPABILITY_COMMAND;
  report: typeof NATIVE_HOST_CAPABILITY_REPORT;
  localNativeTargetSignalAvailable: boolean;
  onlineAdbDeviceCount: number;
  devKvmExists: boolean;
  hardwareAcceleratedEmulatorAvailable: boolean;
  usb: {
    sysfsRoot: string;
    sysfsExists: boolean;
    devBusUsbExists: boolean;
    lsusbPath: string;
    deviceCount: number;
    androidLikeDeviceCount: number;
  };
  completionEvidence: boolean;
};

type NativeHostCapabilityReport = {
  passed: boolean;
  adb: {
    onlineDeviceCount: number;
  };
  kvm: {
    devKvmExists: boolean;
    hardwareAcceleratedEmulatorAvailable: boolean;
  };
  usb: HostCapabilitySummary["usb"];
  localNativeTargetSignalAvailable: boolean;
  completionBoundary: {
    isCompletionEvidence: boolean;
  };
};

type WirelessAdbTargetReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  executionGate: {
    enabled: boolean;
    variable: "RUN_WIRELESS_ADB=1";
    defaultMode: "guidance_only_no_pair_or_connect";
    missingInputs: string[];
  };
  after: {
    adbDevices: {
      onlineDeviceCount: number;
    };
    adbMdns: {
      discoveredServiceCount: number;
      connectServiceCount: number;
      pairingServiceCount: number;
    };
  };
  localNativeTargetSignalAvailable: boolean;
  recommendedCommands: {
    discover: string;
    wait: string;
    connect: string;
    pair: string;
    refreshAfterSignal: string[];
  };
  completionBoundary: {
    isCompletionEvidence: boolean;
    launchesApp: boolean;
    runsPicker: boolean;
    runsShareSheet: boolean;
    recordsManualCaseEvidence: boolean;
    requiresRealNativeManualEvidence: boolean;
    requiresZeroBlockerCompletionAudit: boolean;
  };
  limitation: string;
};

type BlockedNativeReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  adb?: {
    onlineDeviceCount: number;
  };
  assessment: Record<string, boolean | string>;
  manualCasesStillRequired: boolean;
  limitation: string;
};

type CleanStateReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  defaultCandidate: {
    path: string;
    exists: boolean;
  };
  residualTempEntries: unknown[];
  guardrailReports: {
    readiness: {
      status: string;
      readyForApply: boolean;
    };
    apply: {
      status: string;
      applied: boolean;
    };
  };
  limitation: string;
};

type PackageJson = {
  scripts: Record<string, string>;
};

type FinalizationHandoff = {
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

type ManualPlanReport = {
  appSourceFingerprint: {
    algorithm: "sha256";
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

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-next-actions-report.json");
const RECOMMENDED_ADB_COMMAND = "adb";
const RECOMMENDED_ADB_COMMAND_SOURCE = "bootstrapped Android SDK platform-tools PATH";
const FALLBACK_ADB_COMMAND_SOURCE = "absolute Android SDK platform-tools path for shells that do not bootstrap PATH";
const WIRELESS_ADB_TARGET_REPORT = "docs/test-cases/wireless-adb-target-report.json";
const WIRELESS_ADB_TARGET_MARKDOWN = "docs/test-cases/wireless-adb-target.md";
const WIRELESS_ADB_DISCOVER_COMMAND = "npm run test:wireless-adb-target";
const WIRELESS_ADB_PAIR_COMMAND =
  "WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const WIRELESS_ADB_CONNECT_COMMAND =
  "WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const WIRELESS_ADB_RETRY_HISTORICAL_COMMAND =
  "WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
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
  "scripts/verify-native-manual-next-actions.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "package.json",
  "docs/test-cases/native-manual-evidence-gaps-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-manual-capture-commands-report.json",
  "docs/test-cases/manual-native-plan-report.json",
  NATIVE_HOST_CAPABILITY_REPORT,
  "docs/test-cases/native-unblocker-report.json",
  "docs/test-cases/native-target-signal-report.json",
  WIRELESS_ADB_TARGET_REPORT,
  "docs/test-cases/native-device-evidence-report.json",
  "docs/test-cases/native-fixture-staging-report.json",
  "docs/test-cases/native-app-launch-prep-report.json",
  "docs/test-cases/native-manual-clean-state-report.json",
] as const;
const assertions = [
  "next action report preserves the generated native/manual execution queue case order",
  "every capture command in the next action report comes from the generated queue",
  "every capture case exposes which completion blockers can be closed after passed native/manual evidence",
  "native target wait, unblocker refresh, and target-signal confirmation are surfaced before session execution",
  "wireless adb discovery and guarded pair/connect/historical retry commands are surfaced before connected-device execution",
  "preparation, capture, and finalization npm scripts exist in package.json",
  "capture command shell helper remains dry-run gated before adb-backed execution",
  "capture provenance checklist is surfaced in the capture phase before connected-device execution",
  "capture provenance checklist is surfaced in the recommended session entrypoint",
  "phase-gated native/manual session helper commands are exposed for connected-device execution",
  "next recommended capture summary is surfaced in the recommended session entrypoint",
  "result-entry checklist command and artifacts are surfaced before guarded finalization",
  "current local native execution remains blocked by the no-device/no-local-unblocker state",
  "default completed result candidate and temporary result artifacts remain absent",
  "this report is a device-execution handoff aid and not native/manual completion evidence",
] as const;
const sessionHelperFile = "docs/test-cases/native-manual-device-session.sh";
const resultEntryChecklist = {
  command: "npm run test:native-manual-result-entry-checklist",
  markdown: "docs/test-cases/native-manual-result-entry-checklist.md",
  report: "docs/test-cases/native-manual-result-entry-checklist-report.json",
  purpose:
    "Use this checklist while copying real-device observations into a completed result candidate so every required field, evidence path, capture command, checklist prompt, and outcome note is covered before readiness/apply.",
} as const;
const candidateInitialization = {
  command: nativeManualResultArtifactCommands.completedCandidateInit,
  candidate: nativeManualResultArtifacts.completedCandidate,
  report: "docs/test-cases/native-manual-result-candidate-init-report.json",
  purpose:
    "Initialize the separate completed-candidate file only after every native/manual capture artifact and canonical notes file exists; then replace every TODO with real execution data before readiness/apply.",
} as const;
const candidateReadiness = {
  command: nativeManualResultArtifactCommands.completedCandidateReadiness,
  candidate: nativeManualResultArtifacts.completedCandidate,
  report: "docs/test-cases/native-manual-result-readiness-report.json",
  purpose: "Verify the completed candidate is ready before applying it to the live manual-native-results.json file.",
} as const;
const candidateApply = {
  command: nativeManualResultArtifactCommands.completedCandidateApply,
  candidate: nativeManualResultArtifacts.completedCandidate,
  report: "docs/test-cases/native-manual-result-apply-report.json",
  purpose: "Apply the readiness-accepted completed candidate to the live manual-native-results.json file.",
} as const;
const completionAuditCommand = "npm run test:completion-audit";
const candidatePathPlaceholder = nativeManualResultArtifacts.completedCandidatePlaceholder;
const requiredCaseIds = [
  "native-pattern-generated-grid",
  "native-pattern-downloaded-webp",
  "native-excel-import",
  "native-backup-import",
  "native-export-share-sheets",
  "native-runtime-responsiveness",
  "native-zoom-gesture",
  "human-visual-review",
] as const;
const completionBlockerCaseIdsByRequirement: Record<string, Array<(typeof requiredCaseIds)[number]>> = {
  "方便使用：常用流程可快捷完成且状态清晰": [...requiredCaseIds],
  "导入拼豆图纸并自动识别数量": ["native-pattern-generated-grid", "native-pattern-downloaded-webp"],
  "支持导入导出账号内容": ["native-backup-import", "native-export-share-sheets"],
  "使用功能按钮时不能无提示卡住，长操作完成时提示": ["native-runtime-responsiveness"],
  "UI 符合现代审美且可读": ["native-zoom-gesture", "human-visual-review"],
  "多次测试并保证功能正确性": [...requiredCaseIds],
  "测试所有功能": [...requiredCaseIds],
  "测试所有 UI": [...requiredCaseIds],
  "测试用例尽可能覆盖": [...requiredCaseIds],
};
const completionBlockerRequirementsByCaseId = requiredCaseIds.reduce(
  (requirementsByCase, caseId) => ({
    ...requirementsByCase,
    [caseId]: Object.entries(completionBlockerCaseIdsByRequirement)
      .filter(([, caseIds]) => caseIds.includes(caseId))
      .map(([requirement]) => requirement),
  }),
  {} as Record<(typeof requiredCaseIds)[number], string[]>,
);
const sessionCommands = [
  {
    phase: "plan",
    command: `bash ${sessionHelperFile}`,
    requiresConnectedDevice: false,
    purpose: "Print the current native/manual status, session phases, and capture filters without executing device commands.",
  },
  {
    phase: "post-signal-check",
    command: "npm run native-manual-post-signal-check",
    requiresConnectedDevice: true,
    purpose:
      "After a new native target signal appears, refresh target-signal, unblocker, readiness, handoff, and session preflight gates before prepare.",
  },
  {
    phase: "prepare",
    command: `NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash ${sessionHelperFile}`,
    requiresConnectedDevice: true,
    purpose: "Refresh device evidence, stage fixtures, launch the app, and refresh native/manual blocker reports after a device is connected.",
  },
  {
    phase: "capture-preflight",
    command: `NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash ${sessionHelperFile}`,
    requiresConnectedDevice: true,
    purpose: "Run adb-backed capture preflight without collecting the full evidence set.",
  },
  {
    phase: "capture-interactive",
    command: `NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash ${sessionHelperFile}`,
    requiresConnectedDevice: true,
    purpose: "Collect native/manual evidence with per-capture confirmation prompts.",
  },
  {
    phase: "capture-continuous",
    command: `NATIVE_SESSION_PHASE=capture-continuous RUN_NATIVE_SESSION=1 bash ${sessionHelperFile}`,
    requiresConnectedDevice: true,
    purpose: "Collect native/manual evidence without per-capture prompts only after a filtered command set is known to be safe.",
  },
  {
    phase: "finalize",
    command:
      `NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 ` +
      `MANUAL_NATIVE_RESULTS_PATH=${candidatePathPlaceholder} bash ${sessionHelperFile}`,
    requiresConnectedDevice: false,
    purpose: "Validate and apply a completed native/manual result candidate after real device execution.",
  },
  {
    phase: "all",
    command:
      `NATIVE_SESSION_PHASE=all RUN_NATIVE_SESSION=1 RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 ` +
      `MANUAL_NATIVE_RESULTS_PATH=${candidatePathPlaceholder} bash ${sessionHelperFile}`,
    requiresConnectedDevice: true,
    purpose: "Run prepare, interactive capture, and guarded finalization in one connected-device session.",
  },
] as const;
const sessionCommandByPhase = <Phase extends (typeof sessionCommands)[number]["phase"]>(phase: Phase) => {
  const command = sessionCommands.find((sessionCommand) => sessionCommand.phase === phase);
  assert(command, `missing session command for phase: ${phase}`);
  return command;
};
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
const isRepoRelativePath = (value: string) =>
  value.length > 0 && !path.isAbsolute(value) && !value.split(/[\\/]/).includes("..");
const sourceSnapshotsCurrent = (snapshots: SourceSnapshot[]) =>
  snapshots.every(
    (snapshot) =>
      isRepoRelativePath(snapshot.file) &&
      existsSync(path.join(process.cwd(), snapshot.file)) &&
      sha256File(snapshot.file) === snapshot.sha256,
  );
const readJson = <T>(relativePath: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;
const npmRunScriptNames = (command: string) =>
  Array.from(command.matchAll(/(?:^|\s)npm run ([^\s]+)/g)).map((match) => match[1]);
const assertCommandsHavePackageScripts = (label: string, commands: readonly string[], packageJson: PackageJson) => {
  for (const command of commands) {
    const scriptNames = npmRunScriptNames(command);
    for (const scriptName of scriptNames) {
      assert(packageJson.scripts[scriptName], `${label} command references missing package script ${scriptName}: ${command}`);
    }
  }
};
const caseIdFromCommand = (command: string) => {
  const match = /\bCASE_ID=([^\s]+)/.exec(command);
  assert(match, `capture command must include CASE_ID: ${command}`);
  return match[1];
};
const captureLabelFromCommand = (command: string) => {
  const match = /\bCAPTURE_LABEL=([^\s]+)/.exec(command);
  assert(match, `capture command must include CAPTURE_LABEL: ${command}`);
  return match[1];
};

const packageJson = readJson<PackageJson>("package.json");
const evidenceGapsReport = readJson<EvidenceGapsReport>("docs/test-cases/native-manual-evidence-gaps-report.json");
const queueReport = readJson<QueueReport>("docs/test-cases/native-manual-execution-queue-report.json");
const manualPlanReport = readJson<ManualPlanReport>("docs/test-cases/manual-native-plan-report.json");
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const manualPlanReportGate: ManualPlanReportGate = {
  path: "docs/test-cases/manual-native-plan-report.json",
  appSourceFingerprint: manualPlanReport.appSourceFingerprint,
  appSourceFingerprintCurrent: JSON.stringify(manualPlanReport.appSourceFingerprint) === JSON.stringify(currentAppSourceFingerprint),
  sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
};
const captureCommandsReport = readJson<CaptureCommandsReport>("docs/test-cases/native-manual-capture-commands-report.json");
const captureFilterConsistency = {
  filters: captureCommandsReport.script.filters,
  dryRunCommand:
    `CAPTURE_CASE_ID=<case-id> CAPTURE_LABEL_FILTER=<label> bash ${captureCommandsReport.script.file}`,
  executionPreflightCommand:
    `CAPTURE_CASE_ID=<case-id> CAPTURE_LABEL_FILTER=<label> ${captureCommandsReport.script.executionPreflightOnlyGate} bash ${captureCommandsReport.script.file}`,
  interactiveExecutionCommand:
    `CAPTURE_CASE_ID=<case-id> CAPTURE_LABEL_FILTER=<label> ${captureCommandsReport.script.perCaptureConfirmationGate} bash ${captureCommandsReport.script.file}`,
  continuousExecutionCommand:
    `CAPTURE_CASE_ID=<case-id> CAPTURE_LABEL_FILTER=<label> ${captureCommandsReport.script.executionGate} bash ${captureCommandsReport.script.file}`,
  rule:
    "Use identical CAPTURE_CASE_ID and CAPTURE_LABEL_FILTER values for dry run, execution preflight, and adb-backed capture; rerun dry run and preflight whenever either filter changes.",
} as const;
const staleSourceOnlyCapture = {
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
} as const;
const staleSourceOnlyCaseIdSet = new Set(staleSourceOnlyCapture.caseIds);
const nativeHostCapabilityReport = readJson<NativeHostCapabilityReport>(NATIVE_HOST_CAPABILITY_REPORT);
const nativeUnblockerReport = readJson<NativeUnblockerReport>("docs/test-cases/native-unblocker-report.json");
const nativeTargetSignalReport = readJson<NativeTargetSignalReport>("docs/test-cases/native-target-signal-report.json");
const wirelessAdbTargetReport = readJson<WirelessAdbTargetReport>(WIRELESS_ADB_TARGET_REPORT);
const nativeDeviceEvidenceReport = readJson<BlockedNativeReport>("docs/test-cases/native-device-evidence-report.json");
const nativeFixtureStagingReport = readJson<BlockedNativeReport>("docs/test-cases/native-fixture-staging-report.json");
const nativeAppLaunchPrepReport = readJson<BlockedNativeReport>("docs/test-cases/native-app-launch-prep-report.json");
const cleanStateReport = readJson<CleanStateReport>("docs/test-cases/native-manual-clean-state-report.json");

assert.equal(queueReport.passed, true, "next action report requires a passing execution queue report");
assert.equal(evidenceGapsReport.passed, true, "next action report requires a passing evidence gaps report");
assert.equal(
  evidenceGapsReport.status,
  queueReport.status,
  "next action report evidence gaps status must match execution queue status",
);
assert.equal(
  evidenceGapsReport.totals.missingEvidence,
  queueReport.totals.missingEvidence,
  "next action report evidence gaps missing evidence total must match execution queue total",
);
assert.equal(
  nativeManualResultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "next action report must keep result-entry checklist out of completion evidence",
);
assert.equal(manualPlanReport.appSourceFingerprint.algorithm, "sha256", "next action report requires a sha256 app source fingerprint");
assert.match(
  manualPlanReport.appSourceFingerprint.value,
  /^[a-f0-9]{64}$/,
  "next action report requires a current 64-character app source fingerprint",
);
assert(
  manualPlanReportGate.appSourceFingerprintCurrent,
  "next action report requires manual-native-plan-report.json app source fingerprint to match current app source before printing execution guidance",
);
assert(
  manualPlanReportGate.sourceSnapshotsCurrent,
  "next action report requires current manual-native-plan-report.json source snapshots before printing execution guidance",
);
assert.equal(queueReport.status, "missing_native_manual_evidence", "next action report must preserve missing evidence status");
assert.equal(queueReport.manualCasesStillRequired, true, "next action report must keep manual cases required");
assert.equal(queueReport.nextActions.length, queueReport.totals.nextActionCount, "next action count must match queue totals");
assert.equal(queueReport.allCaptureCommands.length, queueReport.totals.captureCommandCount, "capture command count must match queue totals");
assert.equal(
  queueReport.captureEvidenceManifestSummary.commandCount,
  queueReport.totals.captureCommandCount,
  "capture manifest command count must match queue totals",
);
const outstandingManualCompletionWork =
  queueReport.totals.missingEvidence +
  queueReport.totals.missingRequiredEvidence +
  queueReport.totals.missingRequiredSteps +
  queueReport.totals.missingExpectedResults +
  queueReport.totals.missingRequiredOutcomeNotes +
  evidenceGapsReport.totals.staleAppSourceFingerprintEvidence;
assert(
  outstandingManualCompletionWork > 0,
  "current queue must still expose missing manual/native completion work before completion evidence exists",
);
assert.equal(queueReport.manualCasesStillRequired, true, "current queue must keep manual cases required");
assert(
  /must not be treated as completion evidence/.test(queueReport.limitation),
  "source queue limitation must keep completion boundary explicit",
);

assert.equal(captureCommandsReport.passed, true, "next action report requires a passing capture command report");
assert.equal(captureCommandsReport.commandCount, queueReport.totals.captureCommandCount, "capture helper command count mismatch");
assert.equal(captureCommandsReport.caseCount, queueReport.totals.caseCount, "capture helper case count mismatch");
assert.equal(captureCommandsReport.firstCommand, queueReport.allCaptureCommands[0], "capture helper first command mismatch");
assert.equal(
  captureCommandsReport.lastCommand,
  queueReport.allCaptureCommands[queueReport.allCaptureCommands.length - 1],
  "capture helper last command mismatch",
);
assert.equal(captureCommandsReport.script.defaultMode, "dry-run", "capture helper must default to dry-run");
assert.equal(captureCommandsReport.script.executionGate, "RUN_NATIVE_CAPTURE_COMMANDS=1", "capture helper execution gate changed");
assert.equal(
  captureCommandsReport.script.deviceEvidenceGate,
  "npm run test:native-device-evidence",
  "capture helper device evidence gate changed",
);
assert.equal(
  captureCommandsReport.script.deviceEvidenceReadyCheck,
  "docs/test-cases/native-device-evidence-report.json assessment.deviceEvidenceReady",
  "capture helper device evidence readiness check changed",
);
assert.deepEqual(
  captureCommandsReport.script.filters,
  ["CAPTURE_CASE_ID", "CAPTURE_LABEL_FILTER"],
  "capture helper filters changed unexpectedly",
);
assert.deepEqual(
  staleSourceOnlyCapture.caseIds,
  queueReport.nextActions
    .filter((action) => action.readyForResultEntry === "stale_app_source_evidence_needs_recapture")
    .map((action) => action.id),
  "stale-source-only capture cases must follow queue readyForResultEntry status",
);
assert.equal(
  staleSourceOnlyCapture.commandCount,
  queueReport.nextActions
    .filter((action) => action.readyForResultEntry === "stale_app_source_evidence_needs_recapture")
    .reduce((total, action) => total + action.allCaptureCommands.length, 0),
  "stale-source-only capture command count must match queue stale-source commands",
);
assert(
  staleSourceOnlyCapture.commandCount > 0 && staleSourceOnlyCapture.commandCount < captureCommandsReport.commandCount,
  "stale-source-only capture shortcut must narrow the full capture command list",
);
assert.deepEqual(
  captureCommandsReport.script.captureProvenanceChecklist,
  [
    "1. Confirm ANDROID_SERIAL or the selected adb serial matches the device used for every artifact.",
    "2. Confirm com.anonymous.bead_count is installed and foregrounded on the exact screen/action state for this capture.",
    "3. Confirm the capture label matches the current manual step and expected artifact list before pressing Enter.",
    "4. After capture, copy concrete observations into the canonical case notes file, not the notes template.",
    "5. Canonical notes must include App source fingerprint, App source fingerprint files, Evidence reviewed, and Reviewed evidence files for the captured artifacts.",
    "6. Run native result readiness before apply; capture output alone is not completion evidence.",
  ],
  "capture helper provenance checklist changed unexpectedly",
);
assert(
  /must not be treated as completion evidence/.test(captureCommandsReport.limitation),
  "capture helper limitation must keep completion boundary explicit",
);

assert.equal(nativeHostCapabilityReport.passed, true, "native host capability report must pass before next-action summary");
assert.equal(
  nativeHostCapabilityReport.completionBoundary.isCompletionEvidence,
  false,
  "native host capability report must remain diagnostic-only before next-action summary",
);
assert.equal(
  nativeHostCapabilityReport.localNativeTargetSignalAvailable,
  nativeHostCapabilityReport.adb.onlineDeviceCount > 0 ||
    nativeHostCapabilityReport.kvm.hardwareAcceleratedEmulatorAvailable,
  "native host capability target signal must derive from adb or accelerated emulator signals",
);
assert.equal(
  nativeHostCapabilityReport.usb.androidLikeDeviceCount <= nativeHostCapabilityReport.usb.deviceCount,
  true,
  "native host capability Android-like USB count cannot exceed visible USB devices",
);
assert.equal(nativeUnblockerReport.passed, true, "native unblocker report must pass before next-action summary");
assert.equal(nativeTargetSignalReport.passed, true, "native target signal report must pass before next-action summary");
assert.equal(
  nativeTargetSignalReport.mirrorsNativeUnblocker,
  true,
  "native target signal report must mirror native unblocker before next-action summary",
);
assert.deepEqual(
  nativeTargetSignalReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native target signal rerun gate must mirror native unblocker before next-action summary",
);
assert.equal(
  nativeTargetSignalReport.observedSignals.onlineAdbDeviceCount,
  nativeUnblockerReport.adb.onlineDeviceCount,
  "native target signal adb count must mirror native unblocker before next-action summary",
);
assert.equal(
  nativeTargetSignalReport.observedSignals.localTargetSignalAvailable,
  nativeUnblockerReport.assessment.localUnblockerAvailable,
  "native target signal availability must mirror native unblocker before next-action summary",
);
assert.equal(
  nativeTargetSignalReport.unblockSequence.length,
  nativeTargetSignalReport.observedSignals.localTargetSignalAvailable ? 4 : 6,
  "native target signal report must expose the target wait/refresh steps plus the post-signal session gate before next-action summary",
);
assert(
  nativeTargetSignalReport.unblockSequence.some((step) => step.command === "npm run test:native-manual-session-script") &&
    nativeTargetSignalReport.unblockSequence.some((step) => step.command === "npm run native-manual-post-signal-check"),
  "native target signal report must expose the session helper refresh and post-signal native/manual gate before next-action summary",
);
assert.equal(
  nativeTargetSignalReport.completionBoundary.isCompletionEvidence,
  false,
  "native target signal report must not be completion evidence before next-action summary",
);
assert.equal(
  nativeTargetSignalReport.completionBoundary.requiresRealNativeManualEvidence,
  true,
  "native target signal report must keep real native/manual evidence requirement explicit",
);
assert.equal(wirelessAdbTargetReport.passed, true, "wireless adb target report must pass before next-action summary");
assert.equal(
  wirelessAdbTargetReport.executionGate.defaultMode,
  "guidance_only_no_pair_or_connect",
  "wireless adb helper must default to guidance-only mode",
);
assert.equal(
  wirelessAdbTargetReport.completionBoundary.isCompletionEvidence,
  false,
  "wireless adb helper must not be completion evidence before next-action summary",
);
assert.equal(
  wirelessAdbTargetReport.completionBoundary.requiresRealNativeManualEvidence,
  true,
  "wireless adb helper must keep native/manual evidence required before next-action summary",
);
assert.equal(
  wirelessAdbTargetReport.localNativeTargetSignalAvailable,
  wirelessAdbTargetReport.after.adbDevices.onlineDeviceCount > 0,
  "wireless adb helper target signal must derive from online adb devices",
);
assert.deepEqual(
  wirelessAdbTargetReport.recommendedCommands.refreshAfterSignal,
  nativeUnblockerReport.verificationCommandsAfterNewSignal.slice(0, 5),
  "wireless adb helper post-signal refresh commands must mirror native unblocker post-signal commands",
);
assert.equal(
  nativeUnblockerReport.assessment.localUnblockerAvailable,
  nativeUnblockerReport.adb.onlineDeviceCount > 0 || nativeUnblockerReport.rerunGate.hasHardwareAcceleratedEmulator,
  "current next-action summary local unblocker state must follow current native target signals",
);
assert.equal(
  nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  nativeUnblockerReport.rerunGate.status === "native_target_signal_available",
  "current next-action summary rerun flag must follow current target availability",
);
assert.equal(
  nativeUnblockerReport.rerunGate.hasOnlineAdbDevice,
  nativeUnblockerReport.adb.onlineDeviceCount > 0,
  "next-action rerun gate must mirror online adb availability",
);
assert.equal(
  nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  nativeUnblockerReport.assessment.localUnblockerAvailable,
  "next-action rerun gate must mirror local unblocker availability",
);
const hostCapabilitySummary: HostCapabilitySummary = {
  command: NATIVE_HOST_CAPABILITY_COMMAND,
  report: NATIVE_HOST_CAPABILITY_REPORT,
  localNativeTargetSignalAvailable: nativeHostCapabilityReport.localNativeTargetSignalAvailable,
  onlineAdbDeviceCount: nativeHostCapabilityReport.adb.onlineDeviceCount,
  devKvmExists: nativeHostCapabilityReport.kvm.devKvmExists,
  hardwareAcceleratedEmulatorAvailable: nativeHostCapabilityReport.kvm.hardwareAcceleratedEmulatorAvailable,
  usb: {
    sysfsRoot: nativeHostCapabilityReport.usb.sysfsRoot,
    sysfsExists: nativeHostCapabilityReport.usb.sysfsExists,
    devBusUsbExists: nativeHostCapabilityReport.usb.devBusUsbExists,
    lsusbPath: nativeHostCapabilityReport.usb.lsusbPath,
    deviceCount: nativeHostCapabilityReport.usb.deviceCount,
    androidLikeDeviceCount: nativeHostCapabilityReport.usb.androidLikeDeviceCount,
  },
  completionEvidence: nativeHostCapabilityReport.completionBoundary.isCompletionEvidence,
};
assert.equal(
  hostCapabilitySummary.completionEvidence,
  false,
  "next-actions host capability summary must not be completion evidence",
);
assert.equal(
  hostCapabilitySummary.report,
  NATIVE_HOST_CAPABILITY_REPORT,
  "next-actions host capability summary must point at the native host capability report",
);
assert.equal(nativeDeviceEvidenceReport.manualCasesStillRequired, true, "device evidence report must keep manual cases required");
assert.equal(nativeFixtureStagingReport.manualCasesStillRequired, true, "fixture staging report must keep manual cases required");
assert.equal(nativeAppLaunchPrepReport.manualCasesStillRequired, true, "app launch prep report must keep manual cases required");
assert.equal(cleanStateReport.passed, true, "clean-state report must pass before next-action summary");
assert.equal(cleanStateReport.defaultCandidate.exists, false, "next-action summary must keep default completed candidate absent");
assert.equal(cleanStateReport.residualTempEntries.length, 0, "next-action summary must keep temp result entries absent");
assert.equal(cleanStateReport.guardrailReports.readiness.readyForApply, false, "next-action summary must not claim ready for apply");
assert.equal(cleanStateReport.guardrailReports.apply.applied, false, "next-action summary must not claim applied results");

assertCommandsHavePackageScripts("preparation", queueReport.preparationCommands, packageJson);
assertCommandsHavePackageScripts("capture", queueReport.allCaptureCommands, packageJson);
assertCommandsHavePackageScripts("finalization", queueReport.finalizationCommands, packageJson);
assert.equal(
  packageJson.scripts["test:native-manual-session-script"],
  "tsx scripts/verify-native-manual-session-script.ts",
  "next-action report requires the phase-gated session helper generator script",
);
assert.equal(
  packageJson.scripts["test:native-target-signal"],
  "tsx scripts/verify-native-target-signal.ts",
  "next-action report requires the lightweight native target-signal gate script",
);
assert.equal(
  packageJson.scripts["test:wireless-adb-target"],
  "tsx scripts/verify-wireless-adb-target.ts",
  "next-action report requires the guarded wireless adb target helper script",
);
assert.equal(
  packageJson.scripts["test:native-manual-session-preflight"],
  "tsx scripts/verify-native-manual-session-preflight.ts",
  "next-action report requires the phase-gated session preflight script",
);
assert.equal(
  packageJson.scripts["native-manual-post-signal-check"],
  nativeManualResultArtifactCommands.sessionPostSignalCheck,
  "next-action report requires a short npm entry for the post-signal native/manual gate refresh",
);
assert.equal(
  packageJson.scripts["test:native-manual-result-entry-checklist"],
  "tsx scripts/verify-native-manual-result-entry-checklist.ts",
  "next-action report requires the native/manual result-entry checklist script",
);
assert(
  queueReport.preparationCommands.every((command) => npmRunScriptNames(command).length > 0) &&
    queueReport.allCaptureCommands.every((command) => npmRunScriptNames(command).length > 0) &&
    queueReport.finalizationCommands.some((command) => command === "git diff --check"),
  "next-action report must keep npm-backed preparation/capture commands and git diff final verification explicit",
);

const captureCommandSet = new Set(queueReport.allCaptureCommands);
const evidenceGapByCaseId = new Map(evidenceGapsReport.caseGaps.map((caseGap) => [caseGap.id, caseGap]));
const cases = queueReport.nextActions.map((action) => {
  const evidenceGap = evidenceGapByCaseId.get(action.id);
  assert(evidenceGap, `${action.id} must exist in evidence gaps report`);
  assert.equal(
    evidenceGap.missingEvidenceCount,
    action.missingEvidenceCount,
    `${action.id} missing evidence count must match evidence gaps report`,
  );
  assert.deepEqual(
    evidenceGap.missingEvidenceRecoveryInstructions,
    action.missingEvidenceRecoveryInstructions,
    `${action.id} missing evidence recovery instructions must match execution queue`,
  );
  assert.equal(
    action.missingEvidenceRecoveryInstructions.length,
    action.missingEvidenceCount,
    `${action.id} missing evidence recovery instruction count must match missing evidence count`,
  );
  assert.equal(
    evidenceGap.staleAppSourceFingerprintRecoveryInstructions.length,
    evidenceGap.staleAppSourceFingerprintRecoveryInstructions.filter(
      (instruction) => instruction.action === "recapture_on_current_app_source",
    ).length,
    `${action.id} stale app-source recovery instructions must all require recapture`,
  );
  assert(
    evidenceGap.staleAppSourceFingerprintRecoveryInstructions.every(
      (instruction) =>
        instruction.nextCaptureCommand.includes(`CASE_ID=${action.id}`) &&
        instruction.rule.includes("Do not edit the fingerprint") &&
        instruction.rule.includes("real device or stable simulator") &&
        instruction.rule.includes("completed-candidate evidence"),
    ),
    `${action.id} stale app-source recovery instructions must preserve recapture guardrails`,
  );
  assert(action.allCaptureCommands.length > 0, `${action.id} must expose capture commands`);
  assert(captureCommandSet.has(action.nextCaptureCommand), `${action.id} next capture command must come from queue commands`);
  const candidateCheckStatus = "blocked_missing_evidence_files";
  const candidateCheckBlockedReason = `Candidate init, readiness, and apply are blocked for ${action.id} until every listed capture artifact exists and ${action.resultEntry.canonicalNotesFile} is completed.`;
  assert(
    candidateCheckBlockedReason.includes(action.resultEntry.canonicalNotesFile),
    `${action.id} candidate check blocked reason must name the canonical notes file`,
  );
  for (const command of action.allCaptureCommands) {
    assert(captureCommandSet.has(command), `${action.id} capture command must come from queue commands: ${command}`);
    assert.equal(caseIdFromCommand(command), action.id, `${action.id} capture command CASE_ID mismatch`);
  }
  return {
    id: action.id,
    category: action.category,
    completionBlockersCoveredWhenPassed:
      completionBlockerRequirementsByCaseId[action.id as (typeof requiredCaseIds)[number]] ?? [],
    readyForResultEntry: action.readyForResultEntry,
    candidateCheckStatus,
    candidateBlockedWhileCaseReports: action.readyForResultEntry,
    candidateCheckBlockedReason,
    missingEvidenceCount: action.missingEvidenceCount,
    missingEvidence: evidenceGap.missingEvidence,
    missingEvidenceRecoveryInstructions: action.missingEvidenceRecoveryInstructions,
    staleAppSourceFingerprintRecoveryInstructionCount: evidenceGap.staleAppSourceFingerprintRecoveryInstructions.length,
    staleAppSourceFingerprintRecoveryInstructions: evidenceGap.staleAppSourceFingerprintRecoveryInstructions,
    missingRequiredEvidenceCount: action.missingRequiredEvidenceCount,
    missingRequiredStepCount: action.missingRequiredStepCount,
    missingExpectedResultCount: action.missingExpectedResultCount,
    missingRequiredOutcomeNoteCount: action.missingRequiredOutcomeNoteCount,
    captureCommandCount: action.allCaptureCommands.length,
    captureManifestMissingArtifactCount: action.captureEvidenceManifestSummary.missingArtifactCount,
    nextCaptureCommand: action.nextCaptureCommand,
    nextCaptureLabel: captureLabelFromCommand(action.nextCaptureCommand),
    allCaptureCommands: action.allCaptureCommands,
    notesTemplate: action.notesTemplate,
    canonicalNotesFile: action.resultEntry.canonicalNotesFile,
    initializationCommand: action.resultEntry.initializationCommand,
    readinessCommand: action.resultEntry.readinessCommand,
    applyCommand: action.resultEntry.applyCommand,
  };
});
assert(cases.length > 0, "next action report requires at least one native/manual capture case");
const missingEvidenceFiles = cases.flatMap((manualCase) =>
  manualCase.missingEvidence.map((evidence) => ({
    caseId: manualCase.id,
    ...evidence,
  })),
);
const staleAppSourceFingerprintRecoveryInstructions = cases.flatMap((manualCase) =>
  manualCase.staleAppSourceFingerprintRecoveryInstructions.map((instruction) => ({
    caseId: manualCase.id,
    ...instruction,
  })),
);
assert.equal(
  missingEvidenceFiles.length,
  queueReport.totals.missingEvidence,
  "next action report missing evidence file list must match queue total",
);
assert.equal(
  staleAppSourceFingerprintRecoveryInstructions.length,
  evidenceGapsReport.totals.staleAppSourceFingerprintRecoveryInstructions,
  "next action report stale recovery instruction list must match evidence-gaps total",
);
assert.equal(
  staleAppSourceFingerprintRecoveryInstructions.length,
  evidenceGapsReport.totals.staleAppSourceFingerprintEvidence,
  "next action report must expose one stale recovery instruction per stale app-source fingerprint evidence file",
);
assert(
  missingEvidenceFiles.every((evidence) => isRepoRelativePath(evidence.path) && evidence.kind.length > 0),
  "next action report missing evidence file entries must use repo-relative paths and non-empty kinds",
);
assert(
  staleAppSourceFingerprintRecoveryInstructions.every(
    (instruction) =>
      isRepoRelativePath(instruction.path) &&
      instruction.kind.length > 0 &&
      instruction.currentFingerprint === manualPlanReport.appSourceFingerprint.value &&
      instruction.observedFingerprints.length > 0,
  ),
  "next action report stale recovery entries must use repo-relative paths and preserve fingerprint evidence",
);
const firstCaptureCase = cases[0];
const fillCaptureFilterCommand = (command: string, caseId: string, label: string) =>
  command.replace("<case-id>", caseId).replace("<label>", label);
const nextRecommendedCapture = {
  caseId: firstCaptureCase.id,
  captureLabel: firstCaptureCase.nextCaptureLabel,
  nextCaptureCommand: firstCaptureCase.nextCaptureCommand,
  filteredDryRunCommand: fillCaptureFilterCommand(
    captureFilterConsistency.dryRunCommand,
    firstCaptureCase.id,
    firstCaptureCase.nextCaptureLabel,
  ),
  filteredPreflightCommand: fillCaptureFilterCommand(
    captureFilterConsistency.executionPreflightCommand,
    firstCaptureCase.id,
    firstCaptureCase.nextCaptureLabel,
  ),
  filteredInteractiveCommand: fillCaptureFilterCommand(
    captureFilterConsistency.interactiveExecutionCommand,
    firstCaptureCase.id,
    firstCaptureCase.nextCaptureLabel,
  ),
  notesTemplate: firstCaptureCase.notesTemplate,
  canonicalNotesFile: firstCaptureCase.canonicalNotesFile,
  suggestedCandidateFile: cleanStateReport.defaultCandidate.path,
  readyForResultEntry: firstCaptureCase.readyForResultEntry,
  candidateCheckStatus: firstCaptureCase.candidateCheckStatus,
  candidateCheckBlockedReason: firstCaptureCase.candidateCheckBlockedReason,
  artifactStatus: (() => {
    const manifest = queueReport.nextActions
      .find((action) => action.id === firstCaptureCase.id)
      ?.captureEvidenceManifest.find((entry) => entry.command === firstCaptureCase.nextCaptureCommand);
    assert(manifest, "next recommended capture must expose its capture artifact manifest");
    return {
      ready: manifest.ready,
      expectedArtifactCount: manifest.expectedArtifacts.length,
      presentArtifactCount: manifest.presentArtifacts.length,
      missingArtifactCount: manifest.missingArtifacts.length,
      invalidArtifactCount: manifest.invalidArtifacts?.length ?? 0,
      expectedArtifacts: manifest.expectedArtifacts,
      presentArtifacts: manifest.presentArtifacts,
      missingArtifacts: manifest.missingArtifacts,
      invalidArtifacts: manifest.invalidArtifacts ?? [],
      invalidArtifactDetails: manifest.invalidArtifactDetails ?? [],
    };
  })(),
} as const;
const shortcutExcludedCaptureCases = cases
  .filter((manualCase) => {
    const queueAction = queueReport.nextActions.find((action) => action.id === manualCase.id);
    assert(queueAction, `${manualCase.id} must exist in queue next actions`);
    return (
      !staleSourceOnlyCaseIdSet.has(manualCase.id) &&
      (queueAction.captureEvidenceManifestSummary.invalidArtifactCount ?? 0) > 0
    );
  })
  .map((manualCase) => {
    const queueAction = queueReport.nextActions.find((action) => action.id === manualCase.id);
    assert(queueAction, `${manualCase.id} must exist in queue next actions`);
    const invalidArtifactDetails = queueAction.captureEvidenceManifest.flatMap((entry) =>
      (entry.invalidArtifactDetails ?? []).map((detail) => ({
        command: entry.command,
        label: entry.label,
        artifact: detail.artifact,
        reason: detail.reason,
      })),
    );
    return {
      caseId: manualCase.id,
      readyForResultEntry: manualCase.readyForResultEntry,
      commandCount: manualCase.allCaptureCommands.length,
      invalidArtifactCount: queueAction.captureEvidenceManifestSummary.invalidArtifactCount ?? 0,
      invalidArtifactDetails,
      nextCaptureCommand: manualCase.nextCaptureCommand,
      filteredDryRunCommand: fillCaptureFilterCommand(
        captureFilterConsistency.dryRunCommand,
        manualCase.id,
        manualCase.nextCaptureLabel,
      ),
      filteredPreflightCommand: fillCaptureFilterCommand(
        captureFilterConsistency.executionPreflightCommand,
        manualCase.id,
        manualCase.nextCaptureLabel,
      ),
      filteredInteractiveCommand: fillCaptureFilterCommand(
        captureFilterConsistency.interactiveExecutionCommand,
        manualCase.id,
        manualCase.nextCaptureLabel,
      ),
      canonicalNotesFile: manualCase.canonicalNotesFile,
      notesTemplate: manualCase.notesTemplate,
      reason:
        `${manualCase.id} is not covered by ${staleSourceOnlyCapture.gate} because readyForResultEntry is ${manualCase.readyForResultEntry}; run the full capture helper or these filtered commands separately after the shortcut.`,
    };
  });
const shortcutExcludedCapture = {
  gate: staleSourceOnlyCapture.gate,
  caseCount: shortcutExcludedCaptureCases.length,
  commandCount: shortcutExcludedCaptureCases.reduce((total, manualCase) => total + manualCase.commandCount, 0),
  cases: shortcutExcludedCaptureCases,
  rule:
    "Do not stop after STALE_SOURCE_ONLY=1 when this list is non-empty; these cases still have invalid capture artifacts but are excluded from the stale-source-only shortcut by a stronger result-entry blocker.",
} as const;
assert(
  shortcutExcludedCapture.cases.every((manualCase) => !staleSourceOnlyCaseIdSet.has(manualCase.caseId)),
  "shortcut-excluded capture cases must not be covered by the stale-source-only shortcut",
);
assert(
  shortcutExcludedCapture.cases.every((manualCase) => manualCase.invalidArtifactCount > 0),
  "shortcut-excluded capture cases must have invalid capture artifacts to justify extra guidance",
);
assert(
  shortcutExcludedCapture.cases.every(
    (manualCase) =>
      manualCase.invalidArtifactDetails.length === manualCase.invalidArtifactCount &&
      manualCase.invalidArtifactDetails.every((detail) => detail.artifact.length > 0 && detail.reason.length > 0),
  ),
  "shortcut-excluded capture cases must expose one invalid artifact reason for every invalid artifact",
);
const finalizationHandoff: FinalizationHandoff = {
  candidatePath: candidateInitialization.candidate,
  candidatePathPlaceholder,
  candidateInitializationCommand: candidateInitialization.command,
  candidateReadinessCommand: candidateReadiness.command,
  candidateApplyCommand: candidateApply.command,
  finalizeSessionCommand: sessionCommandByPhase("finalize").command,
  allInOneSessionCommand: sessionCommandByPhase("all").command,
  completionAuditCommand,
  preFinalizeChecklist: [
    "Run the result-entry checklist while reviewing every native/manual case.",
    `Create ${candidateInitialization.candidate} only with the candidate initialization command after all capture artifacts and canonical notes exist.`,
    "Replace every TODO in the completed candidate with observed real-device or stable-simulator results.",
    "Set MANUAL_NATIVE_RESULTS_PATH to the completed candidate path before running session finalization.",
    "Run readiness and apply before relying on the completion audit.",
    "Treat the final zero-blocker completion audit as the only completion evidence.",
  ],
  guardrails: {
    candidateMustExist: true,
    candidateMustBeSeparateFromLiveResults: true,
    candidateMustNotBePlaceholder: true,
    initializationDoesNotCreateCompletionEvidence: true,
    readinessRequiredBeforeApply: true,
    applyRequiredBeforeCompletionAudit: true,
    completionEvidenceRequiresZeroBlockerAudit: true,
  },
};
assert.equal(
  finalizationHandoff.candidatePath,
  cleanStateReport.defaultCandidate.path,
  "finalization handoff candidate path must mirror clean-state default candidate",
);
assert.equal(
  finalizationHandoff.candidateInitializationCommand,
  candidateInitialization.command,
  "finalization handoff must expose the candidate initialization command",
);
assert.equal(
  finalizationHandoff.candidateReadinessCommand,
  candidateReadiness.command,
  "finalization handoff must expose the candidate readiness command",
);
assert.equal(
  finalizationHandoff.candidateApplyCommand,
  candidateApply.command,
  "finalization handoff must expose the candidate apply command",
);
assert(
  finalizationHandoff.finalizeSessionCommand.includes(finalizationHandoff.candidatePathPlaceholder) &&
    finalizationHandoff.allInOneSessionCommand.includes(finalizationHandoff.candidatePathPlaceholder),
  "finalization handoff session commands must keep the candidate path placeholder visible",
);
assert.equal(
  finalizationHandoff.completionAuditCommand,
  completionAuditCommand,
  "finalization handoff must expose the completion audit command",
);
assert(
  finalizationHandoff.preFinalizeChecklist.every((item) => item.length > 0) &&
    finalizationHandoff.preFinalizeChecklist.some((item) => item.includes(candidateInitialization.candidate)) &&
    finalizationHandoff.preFinalizeChecklist.some((item) => item.includes("MANUAL_NATIVE_RESULTS_PATH")) &&
    finalizationHandoff.preFinalizeChecklist.some((item) => item.includes("zero-blocker completion audit")),
  "finalization handoff checklist must cover candidate creation, MANUAL_NATIVE_RESULTS_PATH, and completion audit",
);

const recommendedSequence = [
  {
    phase: "connect-target",
    status: nativeUnblockerReport.assessment.result,
    detail: nativeUnblockerReport.assessment.reason,
    recommendedAdbCommand: RECOMMENDED_ADB_COMMAND,
    recommendedAdbCommandSource: RECOMMENDED_ADB_COMMAND_SOURCE,
    fallbackAdbCommand: nativeUnblockerReport.currentEnvironment.recommendedAdbCommand,
    fallbackAdbCommandSource: FALLBACK_ADB_COMMAND_SOURCE,
    diagnosticAdbCommand: nativeUnblockerReport.currentEnvironment.recommendedAdbCommand,
    hostCapabilityCommand: NATIVE_HOST_CAPABILITY_COMMAND,
    hostCapabilityReport: NATIVE_HOST_CAPABILITY_REPORT,
    hostCapability: hostCapabilitySummary,
    rerunGate: nativeUnblockerReport.rerunGate,
    unblockSequence: nativeTargetSignalReport.unblockSequence,
  },
  {
    phase: "wireless-adb-target",
    status: wirelessAdbTargetReport.status,
    report: WIRELESS_ADB_TARGET_REPORT,
    markdown: WIRELESS_ADB_TARGET_MARKDOWN,
    executionGate: wirelessAdbTargetReport.executionGate,
    localNativeTargetSignalAvailable: wirelessAdbTargetReport.localNativeTargetSignalAvailable,
    onlineDeviceCount: wirelessAdbTargetReport.after.adbDevices.onlineDeviceCount,
    mdnsServiceCount: wirelessAdbTargetReport.after.adbMdns.discoveredServiceCount,
    connectServiceCount: wirelessAdbTargetReport.after.adbMdns.connectServiceCount,
    pairingServiceCount: wirelessAdbTargetReport.after.adbMdns.pairingServiceCount,
    recommendedCommands: wirelessAdbTargetReport.recommendedCommands,
    completionBoundary: wirelessAdbTargetReport.completionBoundary,
    limitation: wirelessAdbTargetReport.limitation,
  },
  {
    phase: "prepare-device",
    commands: queueReport.preparationCommands,
  },
  {
    phase: "capture-evidence",
    dryRunCommand: `bash ${captureCommandsReport.script.file}`,
    executionPreflightCommand: `${captureCommandsReport.script.executionPreflightOnlyGate} bash ${captureCommandsReport.script.file}`,
    interactiveExecutionCommand: `${captureCommandsReport.script.perCaptureConfirmationGate} bash ${captureCommandsReport.script.file}`,
    continuousExecutionCommand: `${captureCommandsReport.script.executionGate} bash ${captureCommandsReport.script.file}`,
    deviceEvidenceGate: captureCommandsReport.script.deviceEvidenceGate,
    deviceEvidenceReadyCheck: captureCommandsReport.script.deviceEvidenceReadyCheck,
    filters: captureCommandsReport.script.filters,
    filterConsistency: captureFilterConsistency,
    staleSourceOnlyCapture,
    shortcutExcludedCapture,
    captureProvenanceChecklist: captureCommandsReport.script.captureProvenanceChecklist,
    commandCount: captureCommandsReport.commandCount,
    cases,
  },
  {
    phase: "record-and-apply-results",
    defaultCandidate: cleanStateReport.defaultCandidate.path,
    defaultCandidateExists: cleanStateReport.defaultCandidate.exists,
    resultEntryChecklist,
    candidateInitialization,
    candidateReadiness,
    candidateApply,
    finalizationHandoff,
    resultEntryCompletionBoundary: nativeManualResultEntryCompletionBoundary,
    finalizationCommands: queueReport.finalizationCommands,
  },
] as const;
assert.deepEqual(
  {
    recommendedAdbCommand: recommendedSequence[0].recommendedAdbCommand,
    recommendedAdbCommandSource: recommendedSequence[0].recommendedAdbCommandSource,
    fallbackAdbCommand: recommendedSequence[0].fallbackAdbCommand,
    fallbackAdbCommandSource: recommendedSequence[0].fallbackAdbCommandSource,
    diagnosticAdbCommand: recommendedSequence[0].diagnosticAdbCommand,
    hostCapabilityCommand: recommendedSequence[0].hostCapabilityCommand,
    hostCapabilityReport: recommendedSequence[0].hostCapabilityReport,
    hostCapability: recommendedSequence[0].hostCapability,
    unblockSequence: recommendedSequence[0].unblockSequence,
  },
  {
    recommendedAdbCommand: RECOMMENDED_ADB_COMMAND,
    recommendedAdbCommandSource: RECOMMENDED_ADB_COMMAND_SOURCE,
    fallbackAdbCommand: nativeUnblockerReport.currentEnvironment.recommendedAdbCommand,
    fallbackAdbCommandSource: FALLBACK_ADB_COMMAND_SOURCE,
    diagnosticAdbCommand: nativeUnblockerReport.currentEnvironment.recommendedAdbCommand,
    hostCapabilityCommand: NATIVE_HOST_CAPABILITY_COMMAND,
    hostCapabilityReport: NATIVE_HOST_CAPABILITY_REPORT,
    hostCapability: hostCapabilitySummary,
    unblockSequence: nativeTargetSignalReport.unblockSequence,
  },
  "connect phase must recommend bootstrapped adb while preserving host diagnostics",
);
assert(
  recommendedSequence[0].fallbackAdbCommand.endsWith("/platform-tools/adb"),
  "connect phase fallback adb command must expose the absolute platform-tools adb path",
);
assert.equal(
  recommendedSequence[0].hostCapabilityCommand,
  NATIVE_HOST_CAPABILITY_COMMAND,
  "connect phase must expose the host capability diagnostic command",
);
assert.equal(
  recommendedSequence[0].hostCapabilityReport,
  NATIVE_HOST_CAPABILITY_REPORT,
  "connect phase must expose the host capability diagnostic report",
);
assert.deepEqual(
  recommendedSequence[0].hostCapability,
  hostCapabilitySummary,
  "connect phase must expose the current host capability USB and local target signal summary",
);
assert.equal(
  recommendedSequence[0].unblockSequence[0].id,
  nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts ? "refresh-native-unblocker" : "wait-for-native-target",
  "connect phase must start with the currently required native target unblock step",
);
assert(
  nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts
    ? recommendedSequence[0].unblockSequence.every((step) => step.executableNow)
    : recommendedSequence[0].unblockSequence.every((step) => !step.executableNow),
  "connect phase unblock sequence executable flags must mirror the native rerun gate",
);
assert(
  recommendedSequence[0].unblockSequence.every((step) => step.action && step.evidence),
  "connect phase unblock sequence must expose an action and evidence artifact for every step",
);
const nativeTargetConnectCommands = recommendedSequence[0].unblockSequence.map((step) => step.command);
assert.deepEqual(
  nativeTargetConnectCommands,
  nativeTargetSignalReport.unblockSequence.map((step) => step.command),
  "recommended native target connect commands must mirror the target-signal unblock sequence",
);
assert(
  nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts ||
    nativeTargetConnectCommands.includes("NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait"),
  "recommended native target connect commands must include the long-running native-target wait helper while the native rerun gate is closed",
);
assert(
  !nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts ||
    (nativeTargetConnectCommands.includes("npm run test:native-unblocker") &&
      nativeTargetConnectCommands.includes("npm run test:native-target-signal") &&
      nativeTargetConnectCommands.includes("npm run test:native-manual-session-script") &&
      nativeTargetConnectCommands.includes("npm run native-manual-post-signal-check")),
  "recommended native target connect commands must include the post-signal refresh sequence while the native rerun gate is open",
);
assert(
  nativeTargetConnectCommands.includes("npm run test:native-manual-session-script") &&
    nativeTargetConnectCommands.includes("npm run native-manual-post-signal-check"),
  "recommended native target connect commands must include the session helper refresh and post-signal native/manual gate",
);
assert.equal(
  recommendedSequence[1].recommendedCommands.discover,
  WIRELESS_ADB_DISCOVER_COMMAND,
  "wireless adb phase must expose the guidance-only discovery command",
);
assert(
  recommendedSequence[1].recommendedCommands.connect.includes("RUN_WIRELESS_ADB=1") &&
    recommendedSequence[1].recommendedCommands.pair.includes("RUN_WIRELESS_ADB=1"),
  "wireless adb phase must keep pair/connect behind RUN_WIRELESS_ADB",
);
assert.equal(
  recommendedSequence[1].completionBoundary.isCompletionEvidence,
  false,
  "wireless adb phase must not be completion evidence",
);
assert.equal(
  recommendedSequence[3].deviceEvidenceGate,
  captureCommandsReport.script.deviceEvidenceGate,
  "capture phase must expose the capture helper device evidence gate",
);
assert.equal(
  recommendedSequence[3].deviceEvidenceReadyCheck,
  captureCommandsReport.script.deviceEvidenceReadyCheck,
  "capture phase must expose the capture helper device evidence readiness check",
);
assert.deepEqual(
  recommendedSequence[3].captureProvenanceChecklist,
  captureCommandsReport.script.captureProvenanceChecklist,
  "capture phase must expose the capture helper provenance checklist",
);
const recommendedSession = {
  helper: {
    file: sessionHelperFile,
    generatorCommand: "npm run test:native-manual-session-script",
    preflightCommand: "npm run test:native-manual-session-preflight",
    executionGate: "RUN_NATIVE_SESSION=1",
    phaseVariable: "NATIVE_SESSION_PHASE",
    resultCandidateVariable: "MANUAL_NATIVE_RESULTS_PATH",
    allPhaseFinalizationGate: "RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1",
  },
  commands: sessionCommands,
  recommendedConnectedDeviceSequence: [
    nativeTargetConnectCommands[0],
    WIRELESS_ADB_DISCOVER_COMMAND,
    WIRELESS_ADB_PAIR_COMMAND,
    WIRELESS_ADB_CONNECT_COMMAND,
    WIRELESS_ADB_RETRY_HISTORICAL_COMMAND,
    ...nativeTargetConnectCommands.slice(1),
    sessionCommandByPhase("prepare").command,
    "npm run test:native-manual-session-preflight",
    sessionCommandByPhase("capture-preflight").command,
    sessionCommandByPhase("capture-interactive").command,
    resultEntryChecklist.command,
    candidateInitialization.command,
    candidateReadiness.command,
    candidateApply.command,
    sessionCommandByPhase("finalize").command,
    completionAuditCommand,
  ],
  optionalContinuousCaptureCommand: sessionCommandByPhase("capture-continuous").command,
  guardedAllInOneCommand: sessionCommandByPhase("all").command,
  finalizationHandoff,
  dryRunCommands: ["npm run test:native-manual-session-script", sessionCommands[0].command],
  preflightCommand: "npm run test:native-manual-session-preflight",
  captureFilterConsistency,
  nextRecommendedCapture,
  staleSourceOnlyCapture,
  shortcutExcludedCapture,
  captureProvenanceChecklist: captureCommandsReport.script.captureProvenanceChecklist,
  resultEntryChecklist,
  candidateInitialization,
  candidateReadiness,
  candidateApply,
  resultEntryCompletionBoundary: nativeManualResultEntryCompletionBoundary,
  limitation:
    "These commands require a real connected native device or stable simulator for execution phases. Leave the native-target wait helper running while connecting a target, refresh the unblocker and target-signal reports after a signal appears, then run the session preflight before prepare as a local/session gate and rerun it after prepare as the device-readiness gate before capture. Keep CAPTURE_CASE_ID and CAPTURE_LABEL_FILTER identical across dry run, execution preflight, and adb-backed capture when collecting a filtered subset. The result-entry checklist is a recording aid only; it does not replace the required native/manual evidence files or completed result candidate.",
} as const;
assert(
  recommendedSession.recommendedConnectedDeviceSequence.includes(WIRELESS_ADB_DISCOVER_COMMAND) &&
    recommendedSession.recommendedConnectedDeviceSequence.includes(WIRELESS_ADB_PAIR_COMMAND) &&
    recommendedSession.recommendedConnectedDeviceSequence.includes(WIRELESS_ADB_CONNECT_COMMAND) &&
    recommendedSession.recommendedConnectedDeviceSequence.includes(WIRELESS_ADB_RETRY_HISTORICAL_COMMAND),
  "recommended connected-device sequence must surface wireless adb discovery, pairing, connection, and historical retry commands",
);
assert(
  recommendedSession.recommendedConnectedDeviceSequence.indexOf(WIRELESS_ADB_DISCOVER_COMMAND) >
    recommendedSession.recommendedConnectedDeviceSequence.indexOf(nativeTargetConnectCommands[0]) &&
    recommendedSession.recommendedConnectedDeviceSequence.indexOf(WIRELESS_ADB_RETRY_HISTORICAL_COMMAND) <
      recommendedSession.recommendedConnectedDeviceSequence.indexOf("npm run test:native-target-signal"),
  "recommended connected-device sequence must place wireless adb commands between target wait and target-signal refresh",
);

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  manualPlanReport: manualPlanReportGate,
  passed: true,
  status: queueReport.status,
  rerunGate: nativeUnblockerReport.rerunGate,
  currentBlockers: {
    localUnblockerAvailable: nativeUnblockerReport.assessment.localUnblockerAvailable,
    onlineDeviceCount: nativeUnblockerReport.adb.onlineDeviceCount,
    deviceEvidenceStatus: nativeDeviceEvidenceReport.status,
    fixtureStagingStatus: nativeFixtureStagingReport.status,
    appLaunchPrepStatus: nativeAppLaunchPrepReport.status,
    manualCasesStillRequired:
      queueReport.manualCasesStillRequired &&
      nativeDeviceEvidenceReport.manualCasesStillRequired &&
      nativeFixtureStagingReport.manualCasesStillRequired &&
      nativeAppLaunchPrepReport.manualCasesStillRequired,
  },
  totals: {
    caseCount: queueReport.totals.caseCount,
    missingEvidence: queueReport.totals.missingEvidence,
    missingEvidenceFiles,
    staleAppSourceFingerprintRecoveryInstructions,
    missingRequiredEvidence: queueReport.totals.missingRequiredEvidence,
    missingRequiredSteps: queueReport.totals.missingRequiredSteps,
    missingExpectedResults: queueReport.totals.missingExpectedResults,
    missingRequiredOutcomeNotes: queueReport.totals.missingRequiredOutcomeNotes,
    captureCommandCount: queueReport.totals.captureCommandCount,
    captureManifestReadyCommandCount: queueReport.captureEvidenceManifestSummary.readyCommandCount,
    captureManifestMissingArtifactCount: queueReport.captureEvidenceManifestSummary.missingArtifactCount,
    captureManifestInvalidArtifactCount: queueReport.captureEvidenceManifestSummary.invalidArtifactCount ?? 0,
  },
  recommendedSession,
  recommendedSequence,
  assertions,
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
    "This report summarizes the next native/manual device execution actions from existing queue and blocker reports. It does not connect to a device, execute native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows, edit manual-native-results.json, create a completed result candidate, or provide native/manual completion evidence.",
};
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native manual next-actions report generated: ${cases.length} cases, ${queueReport.totals.captureCommandCount} capture commands.`);
