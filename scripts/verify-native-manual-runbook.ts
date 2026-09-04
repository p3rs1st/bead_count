import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nativeManualResultArtifactCommands, nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type ManualCase = {
  id: string;
  category: string;
  required: boolean;
  fixtures: string[];
  steps: string[];
  expectedResults: string[];
  requiredEvidence: string[];
};

type ManualPlan = {
  schemaVersion: number;
  fixtures: Array<{ id: string; path: string; required: boolean }>;
  cases: ManualCase[];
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

type NativeAppLaunchPrepCompletionBoundary = {
  isCompletionEvidence: boolean;
  launchPrepOnly: boolean;
  connectsToDevice: boolean;
  installsOrLaunchesApp: boolean;
  collectsNativeEvidence: boolean;
  executesNativeManualCases: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

type CandidateInitCompletionBoundary = {
  isCompletionEvidence: boolean;
  candidateInitOnly: boolean;
  createsCompletedCandidate: boolean;
  createdCandidateIsPendingSkeleton: boolean;
  connectsToDevice: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  replacesTodoPlaceholders: boolean;
  validatesCandidateReadiness: boolean;
  appliesCandidate: boolean;
  editsLiveManualResults: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

type StaleSourceOnlyCapture = {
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

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type NativeTargetSignalWaitReport = {
  status: "native_target_signal_available" | "still_blocked";
  currentRun: {
    status: "native_target_signal_available" | "still_blocked";
    attemptCount: number;
    maxAttempts: number;
    intervalSeconds: number;
    finalProbe: {
      adb: {
        onlineDeviceCount: number;
      };
      acceleration: {
        devKvmExists: boolean;
        hardwareAcceleratedEmulatorAvailable: boolean;
      };
    };
    isCompletionEvidence: boolean;
    requiresFreshTargetSignalReport: boolean;
  };
  preservedLatestRun?: {
    currentRunStatus: "native_target_signal_available" | "still_blocked";
    currentRunAttemptCount: number;
    currentRunMaxAttempts: number;
    currentRunIntervalSeconds: number;
    currentRunFinalProbe: {
      adb: {
        onlineDeviceCount: number;
      };
      acceleration: {
        devKvmExists: boolean;
        hardwareAcceleratedEmulatorAvailable: boolean;
      };
    };
    currentRunIsCompletionEvidence: boolean;
    requiresFreshTargetSignalReport: boolean;
  };
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const PLAN_PATH = path.join(ARTIFACT_DIR, "manual-native-plan.json");
const PLAN_REPORT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-report.json");
const RUNBOOK_PATH = path.join(ARTIFACT_DIR, "native-manual-runbook.md");
const TEMPLATE_PATH = path.join(process.cwd(), nativeManualResultArtifacts.templateResults);
const DRAFT_PATH = path.join(process.cwd(), nativeManualResultArtifacts.deviceDraft);
const TEMPLATE_BASENAME = path.basename(nativeManualResultArtifacts.templateResults);
const DRAFT_BASENAME = path.basename(nativeManualResultArtifacts.deviceDraft);
const DRAFT_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-draft-report.json");
const EVIDENCE_GAPS_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-evidence-gaps-report.json");
const NEXT_ACTIONS_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-next-actions-report.json");
const NATIVE_TARGET_SIGNAL_WAIT_REPORT_PATH = path.join(ARTIFACT_DIR, "native-target-signal-wait-report.json");
const CANDIDATE_INIT_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-candidate-init-report.json");
const APPLY_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-apply-report.json");
const APPLY_NEGATIVE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-apply-negative-report.json");
const FIXTURE_STAGING_REPORT_PATH = path.join(ARTIFACT_DIR, "native-fixture-staging-report.json");
const APP_LAUNCH_PREP_REPORT_PATH = path.join(ARTIFACT_DIR, "native-app-launch-prep-report.json");
const CASE_EVIDENCE_CAPTURE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-case-evidence-capture-report.json");
const RESULT_ENTRY_CHECKLIST_PATH = path.join(ARTIFACT_DIR, "native-manual-result-entry-checklist.md");
const RESULT_ENTRY_CHECKLIST_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-entry-checklist-report.json");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-runbook-report.json");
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
const DEVICE_EVIDENCE_DIR = "docs/test-cases/native-device-evidence";
const NATIVE_TARGET_WAIT_COMMAND =
  "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait";
const WIRELESS_ADB_DISCOVER_COMMAND = "npm run test:wireless-adb-target";
const WIRELESS_ADB_PAIR_COMMAND =
  "WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const WIRELESS_ADB_CONNECT_COMMAND =
  "WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const WIRELESS_ADB_RETRY_HISTORICAL_COMMAND =
  "WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const FINALIZE_SESSION_COMMAND = nativeManualResultArtifactCommands.placeholderSessionFinalize;
const ALL_IN_ONE_SESSION_COMMAND = nativeManualResultArtifactCommands.placeholderSessionAllInOne;
const BASE_DEVICE_EVIDENCE = [
  `${DEVICE_EVIDENCE_DIR}/adb-devices.txt`,
  `${DEVICE_EVIDENCE_DIR}/device-props.txt`,
  `${DEVICE_EVIDENCE_DIR}/screenshot-status.txt`,
  `${DEVICE_EVIDENCE_DIR}/current-screen.png`,
  `${DEVICE_EVIDENCE_DIR}/ui-hierarchy-status.txt`,
  `${DEVICE_EVIDENCE_DIR}/current-ui.xml`,
];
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
const REQUIRED_CASE_IDS = [
  "native-pattern-generated-grid",
  "native-pattern-downloaded-webp",
  "native-excel-import",
  "native-backup-import",
  "native-export-share-sheets",
  "native-runtime-responsiveness",
  "native-zoom-gesture",
  "human-visual-review",
] as const;
const COMPLETION_BLOCKER_CASE_IDS_BY_REQUIREMENT: Record<string, Array<(typeof REQUIRED_CASE_IDS)[number]>> = {
  "方便使用：常用流程可快捷完成且状态清晰": [...REQUIRED_CASE_IDS],
  "导入拼豆图纸并自动识别数量": ["native-pattern-generated-grid", "native-pattern-downloaded-webp"],
  "支持导入导出账号内容": ["native-backup-import", "native-export-share-sheets"],
  "使用功能按钮时不能无提示卡住，长操作完成时提示": ["native-runtime-responsiveness"],
  "UI 符合现代审美且可读": ["native-zoom-gesture", "human-visual-review"],
  "多次测试并保证功能正确性": [...REQUIRED_CASE_IDS],
  "测试所有功能": [...REQUIRED_CASE_IDS],
  "测试所有 UI": [...REQUIRED_CASE_IDS],
  "测试用例尽可能覆盖": [...REQUIRED_CASE_IDS],
};
const COMPLETION_BLOCKER_REQUIREMENTS_BY_CASE_ID = REQUIRED_CASE_IDS.reduce(
  (requirementsByCase, caseId) => ({
    ...requirementsByCase,
    [caseId]: Object.entries(COMPLETION_BLOCKER_CASE_IDS_BY_REQUIREMENT)
      .filter(([, caseIds]) => caseIds.includes(caseId))
      .map(([requirement]) => requirement),
  }),
  {} as Record<(typeof REQUIRED_CASE_IDS)[number], string[]>,
);

const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const existsInRepo = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));
const countMatches = (text: string, needle: string) => text.split(needle).length - 1;
const includesCommandSequence = (text: string, commands: readonly string[], startIndex = 0) => {
  let cursor = startIndex;
  for (const command of commands) {
    const index = text.indexOf(command, cursor);
    if (index < cursor) {
      return false;
    }
    cursor = index + command.length;
  }
  return true;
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
const isRepoRelativePath = (value: string) =>
  value.length > 0 && !path.isAbsolute(value) && !value.split(/[\\/]/).includes("..");
const sourceSnapshotsCurrent = (snapshots: SourceSnapshot[]) =>
  snapshots.every(
    (snapshot) =>
      isRepoRelativePath(snapshot.file) &&
      existsSync(path.join(process.cwd(), snapshot.file)) &&
      sha256File(snapshot.file) === snapshot.sha256,
  );
const draftOutcomePromptPatterns: Record<string, RegExp[]> = {
  "native-pattern-generated-grid": [/grid-color-count/i, /F2=40/, /B2=30/, /C5=15/, /busy state/i, /responsiveness/i],
  "native-pattern-downloaded-webp": [/WebP/, /picker/i, /success or failure/i, /no silent hang/i, /responsiveness/i],
  "native-excel-import": [
    /target inventory/i,
    /completion notice/i,
    /three processed bead colors/i,
    /F2 \+11/,
    /B2 \+4/,
    /C5 -2/,
    /missing, zero, and fractional/i,
    /B2 \+6/,
    /empty Excel import/i,
    /DocumentPicker/i,
    /busy labels/i,
    /responsiveness/i,
  ],
  "native-backup-import": [
    /target account/i,
    /completion notice/i,
    /inventory or pattern/i,
    /isolated/i,
    /missing-pattern-image/i,
    /malformed-pattern-image-map/i,
    /pattern detail/i,
    /zoom/i,
    /dirty backup/i,
    /filtered/i,
    /valid dirty backup pattern/i,
    /invalid non-ZIP backup/i,
    /corrupt-manifest backup/i,
    /missing-manifest backup/i,
    /incompatible-version backup/i,
    /incomplete backup/i,
    /unchanged/i,
  ],
  "native-export-share-sheets": [
    /inventory export/i,
    /backup export/i,
    /pattern export/i,
    /inventory export native share sheet/i,
    /backup export native share sheet/i,
    /pattern export native share sheet/i,
    /completion notice/i,
  ],
  "native-runtime-responsiveness": [/recognition/i, /backup import/i, /backup export/i, /busy state/i, /disabled/i, /delay|duration/i],
  "native-zoom-gesture": [/pinch zoom/i, /drag/i, /close control/i, /clipping or overlap/i],
  "human-visual-review": [/reviewer identity/i, /review date/i, /saved Web screenshots/i, /native inventory/i, /pattern detail/i, /account\/export/i, /clipping/i, /long-action state clarity/i],
};
const buildSourceSnapshots = () =>
  [
    "scripts/verify-native-manual-runbook.ts",
    "scripts/stableGeneratedReport.ts",
    "scripts/verify-manual-plan.ts",
    "scripts/nativeManualCaptureProvenance.ts",
    "scripts/nativeManualMediaEvidence.ts",
    "scripts/nativeManualResultArtifacts.ts",
    "docs/test-cases/native-manual-runbook.md",
    "docs/test-cases/manual-native-plan.json",
    nativeManualResultArtifacts.deviceDraft,
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

assert(existsSync(PLAN_PATH), "manual-native-plan.json is missing");
assert(existsSync(RUNBOOK_PATH), "native-manual-runbook.md is missing");
assert(existsSync(TEMPLATE_PATH), `${TEMPLATE_BASENAME} is missing`);
assert(existsSync(DRAFT_PATH), `${DRAFT_BASENAME} is missing`);
assert(existsSync(DRAFT_REPORT_PATH), "native-manual-result-draft-report.json is missing");
assert(existsSync(EVIDENCE_GAPS_REPORT_PATH), "native-manual-evidence-gaps-report.json is missing");
assert(existsSync(NEXT_ACTIONS_REPORT_PATH), "native-manual-next-actions-report.json is missing");
assert(existsSync(NATIVE_TARGET_SIGNAL_WAIT_REPORT_PATH), "native-target-signal-wait-report.json is missing");
assert(existsSync(CANDIDATE_INIT_REPORT_PATH), "native-manual-result-candidate-init-report.json is missing");
assert(existsSync(APPLY_REPORT_PATH), "native-manual-result-apply-report.json is missing");
assert(existsSync(APPLY_NEGATIVE_REPORT_PATH), "native-manual-result-apply-negative-report.json is missing");
assert(existsSync(FIXTURE_STAGING_REPORT_PATH), "native-fixture-staging-report.json is missing");
assert(existsSync(APP_LAUNCH_PREP_REPORT_PATH), "native-app-launch-prep-report.json is missing");
assert(existsSync(CASE_EVIDENCE_CAPTURE_REPORT_PATH), "native-case-evidence-capture-report.json is missing");
assert(existsSync(RESULT_ENTRY_CHECKLIST_PATH), "native-manual-result-entry-checklist.md is missing");
assert(existsSync(RESULT_ENTRY_CHECKLIST_REPORT_PATH), "native-manual-result-entry-checklist-report.json is missing");

const plan = readJson<ManualPlan>(PLAN_PATH);
const manualPlanReport = readJson<ManualPlanReport>(PLAN_REPORT_PATH);
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const manualPlanReportGate: ManualPlanReportGate = {
  path: "docs/test-cases/manual-native-plan-report.json",
  appSourceFingerprint: manualPlanReport.appSourceFingerprint,
  appSourceFingerprintCurrent: JSON.stringify(manualPlanReport.appSourceFingerprint) === JSON.stringify(currentAppSourceFingerprint),
  sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
};
const runbook = readFileSync(RUNBOOK_PATH, "utf8");
const template = readJson<{
  schemaVersion: number;
  summary: {
    overallStatus: string;
    completionClaim: string;
  };
  results: Array<{
    caseId: string;
    status: string;
    evidence: string[];
    captureCommands: string[];
    requiredEvidenceChecklist: string[];
    requiredStepChecklist: string[];
    expectedResultChecklist: string[];
    requiredOutcomeNotes: string[];
    observations: string;
  }>;
}>(TEMPLATE_PATH);
const draft = readJson<{
  schemaVersion: number;
  summary: {
    overallStatus: string;
    completionClaim: string;
  };
  results: Array<{
    caseId: string;
    status: string;
    evidence: string[];
    captureCommands: string[];
    requiredEvidenceChecklist: string[];
    requiredStepChecklist: string[];
    expectedResultChecklist: string[];
    requiredOutcomeNotes: string[];
    observations: string;
  }>;
}>(DRAFT_PATH);
const resultEntryChecklistReport = readJson<{
  completionBoundary: CompletionBoundary;
}>(RESULT_ENTRY_CHECKLIST_REPORT_PATH);
const draftReport = readJson<{
  passed: boolean;
  draft: string;
  template: string;
  plan: string;
  caseCount: number;
  resultStatus: {
    overallStatus: string;
    pending: number;
  };
  evidenceCounts: Record<string, number>;
  evidence: Record<string, string[]>;
  captureCommands: Record<string, string[]>;
  requiredEvidenceChecklist: Record<string, string[]>;
  requiredStepChecklist: Record<string, string[]>;
  expectedResultChecklist: Record<string, string[]>;
  requiredOutcomeNotes: Record<string, string[]>;
  observations: Record<string, string>;
  limitation: string;
}>(DRAFT_REPORT_PATH);
const evidenceGapsReport = readJson<{
  sourceSnapshots: Array<{ file: string; sha256: string }>;
  passed: boolean;
  status: string;
  plan: string;
  draft: string;
  caseCount: number;
  totals: {
    draftEvidence: number;
    presentEvidence: number;
    missingEvidence: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
    staleAppSourceFingerprintEvidence: number;
    staleAppSourceFingerprintRecoveryInstructions: number;
    localFixtureFilesReady: number;
  };
  fixtureStaging: {
    file: string;
    status: string;
    result: string;
    deviceDirectory: string;
    fixturesReadyOnDevice: boolean;
  };
  appLaunchPrep: {
    file: string;
    status: string;
    result: string;
    packageName: string;
    mainActivity: string;
    launchReady: boolean;
  };
  caseEvidenceCapture: {
    file: string;
    result: string;
    commandExamples: Record<string, string>;
    captureCommands: Record<string, string[]>;
    notesTemplates: Record<string, string>;
  };
  caseGaps: Array<{
    id: string;
    category: string;
    requiredEvidenceCount: number;
    draftEvidenceCount: number;
    presentEvidenceCount: number;
    missingEvidenceCount: number;
    missingRequiredEvidence: Array<{ checklistItem: string; status: string }>;
    missingRequiredSteps: Array<{ checklistItem: string; status: string }>;
    missingExpectedResults: Array<{ checklistItem: string; status: string }>;
    nextCaptureCommand: string;
    notesTemplate: string;
    resultDraftStatus: string;
    readyForResultEntry: string;
  }>;
  nextCommands: string[];
  manualCasesStillRequired: boolean;
  limitation: string;
}>(EVIDENCE_GAPS_REPORT_PATH);
const nextActionsReport = readJson<{
  passed: boolean;
  totals: {
    staleAppSourceFingerprintRecoveryInstructions: StaleAppSourceFingerprintRecoveryInstruction[];
  };
  recommendedSession: {
    commands: Array<{
      phase: string;
      command: string;
      requiresConnectedDevice: boolean;
      purpose: string;
    }>;
    recommendedConnectedDeviceSequence: string[];
    guardedAllInOneCommand: string;
    preflightCommand: string;
    captureFilterConsistency: {
      filters: string[];
      dryRunCommand: string;
      executionPreflightCommand: string;
      interactiveExecutionCommand: string;
      continuousExecutionCommand: string;
      rule: string;
    };
    captureProvenanceChecklist: string[];
    resultEntryChecklist: {
      command: string;
      markdown: string;
      report: string;
      purpose: string;
    };
    staleSourceOnlyCapture: StaleSourceOnlyCapture;
    candidateInitialization: {
      command: string;
      candidate: string;
      report: string;
      purpose: string;
    };
    resultEntryCompletionBoundary: CompletionBoundary;
    limitation: string;
  };
  recommendedSequence: [
    {
      phase: "connect-target";
      rerunGate: NativeRerunGate;
    },
    ...unknown[],
  ];
}>(NEXT_ACTIONS_REPORT_PATH);
const nativeTargetSignalWaitReport = readJson<NativeTargetSignalWaitReport>(NATIVE_TARGET_SIGNAL_WAIT_REPORT_PATH);
const applyReport = readJson<{
  passed: boolean;
  status: "not_requested" | "rejected" | "applied";
  applied: boolean;
  candidate: string | null;
  target: string;
  validationCommand: string;
  applyCommand: string;
  limitation: string;
}>(APPLY_REPORT_PATH);
const candidateInitReport = readJson<{
  passed: boolean;
  skeleton: string;
  suggestedCandidate: string;
  defaultCandidateExists: boolean;
  defaultSuggestedCandidateBlocked: boolean;
  defaultSuggestedCandidateBlockedReport: {
    candidate: string;
    rejectionReason: string;
  };
  overwriteRejected: boolean;
  disallowedTargetCases: Array<{ id: string; candidate: string; exitCode: number | null }>;
  candidateSafety: {
    skeletonOverallStatus: string;
    skeletonCompletionClaim: string;
    skeletonRequiredCaseCount: number;
    skeletonPendingCaseCount: number;
    skeletonTodoCount: number;
    createdCandidateIsSkeletonCopy: boolean;
    requiresRealNativeExecution: boolean;
    requiresTodoReplacement: boolean;
    requiresReadinessBeforeApply: boolean;
    notCompletionEvidence: boolean;
  };
  completionBoundary: CandidateInitCompletionBoundary;
  commands: {
    initCommand: string;
    readinessCommand: string;
    applyCommand: string;
  };
  limitation: string;
}>(CANDIDATE_INIT_REPORT_PATH);
const applyNegativeReport = readJson<{
  passed: boolean;
  caseCount: number;
  cases: Array<{ id: string; passed: boolean }>;
  finalApplyReport: string;
  limitation: string;
}>(APPLY_NEGATIVE_REPORT_PATH);
const fixtureStagingReport = readJson<{
  passed: boolean;
  deviceDirectory: string;
  localFixtures: Array<{ id: string; localPath: string; devicePath: string; present: boolean; bytes: number }>;
  assessment: {
    fixturesReadyOnDevice: boolean;
    result: string;
  };
  manualCasesStillRequired: boolean;
  limitation: string;
}>(FIXTURE_STAGING_REPORT_PATH);
const appLaunchPrepReport = readJson<{
  passed: boolean;
  status: string;
  apk: {
    path: string;
    present: boolean;
    bytes: number;
  };
  app: {
    packageName: string;
    mainActivity: string;
    packageInstalled: boolean;
    mainActivityForeground: boolean;
  };
  assessment: {
    launchReady: boolean;
    result: string;
  };
  manualCasesStillRequired: boolean;
  completionBoundary: NativeAppLaunchPrepCompletionBoundary;
  limitation: string;
}>(APP_LAUNCH_PREP_REPORT_PATH);
const caseEvidenceCaptureReport = readJson<{
  sourceSnapshots: Array<{ file: string; sha256: string }>;
  passed: boolean;
  status: string;
  plan: string;
  caseCount: number;
  commandExamples: Record<string, string>;
  captureCommands: Record<string, string[]>;
  notesTemplates: Record<string, string>;
  capturedArtifacts: Record<string, string>;
  assessment: {
    captureReady: boolean;
    result: string;
  };
  manualCasesStillRequired: boolean;
  limitation: string;
}>(CASE_EVIDENCE_CAPTURE_REPORT_PATH);

assert.equal(plan.schemaVersion, 1, "manual plan schema version changed unexpectedly");
assert.equal(manualPlanReport.appSourceFingerprint.algorithm, "sha256", "manual plan report must expose a sha256 app source fingerprint");
assert.match(
  manualPlanReport.appSourceFingerprint.value,
  /^[a-f0-9]{64}$/,
  "manual plan report app source fingerprint must be a sha256 hex string",
);
assert(
  manualPlanReportGate.appSourceFingerprintCurrent,
  "native manual runbook guidance requires manual-native-plan-report.json app source fingerprint to match current app source before printing guidance",
);
assert(
  manualPlanReportGate.sourceSnapshotsCurrent,
  "native manual runbook guidance requires current manual-native-plan-report.json source snapshots",
);
assert(plan.cases.length >= 7, "manual plan must cover all native/manual cases");
assert.equal(
  plan.cases.filter((manualCase) => manualCase.required).length,
  plan.cases.length,
  "all manual/native cases should stay required until final completion",
);

const requiredFiles = [
  "docs/test-cases/manual-native-plan.json",
  nativeManualResultArtifacts.completedCandidate,
  nativeManualResultArtifacts.liveResults,
  nativeManualResultArtifacts.templateResults,
  nativeManualResultArtifacts.deviceDraft,
  "docs/test-cases/native-manual-result-draft-report.json",
  "docs/test-cases/native-manual-result-entry-checklist.md",
  "docs/test-cases/native-manual-result-entry-checklist-report.json",
  "docs/test-cases/native-manual-result-candidate-init-report.json",
  "docs/test-cases/native-manual-result-apply-report.json",
  "docs/test-cases/native-manual-result-readiness-report.json",
  "docs/test-cases/native-manual-result-readiness-negative-report.json",
  "docs/test-cases/native-manual-result-apply-negative-report.json",
  "docs/test-cases/native-device-evidence/",
  "docs/test-cases/native-target-signal-report.json",
  "docs/test-cases/native-unblocker-report.json",
  "docs/test-cases/native-device-evidence-report.json",
  "docs/test-cases/native-fixture-staging-report.json",
  "docs/test-cases/native-app-launch-prep-report.json",
  "docs/test-cases/native-case-evidence-capture-report.json",
  "docs/test-cases/native-manual-evidence-gaps-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-manual-device-session.sh",
  "docs/test-cases/native-manual-session-script-report.json",
  "docs/test-cases/native-manual-session-preflight-report.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/completion-audit-report.json",
];
for (const relativePath of requiredFiles) {
  assert(runbook.includes(relativePath), `runbook does not reference ${relativePath}`);
  if (!relativePath.endsWith("/") && relativePath !== nativeManualResultArtifacts.completedCandidate) {
    assert(existsInRepo(relativePath), `${relativePath} is missing`);
  }
}

for (const fixture of plan.fixtures) {
  if (fixture.required) {
    assert(existsInRepo(fixture.path), `required fixture is missing: ${fixture.path}`);
    assert(runbook.includes(fixture.path), `runbook does not reference required fixture ${fixture.path}`);
  }
}

const requiredCommands = [
  "adb devices -l",
  "npm run test:native-device-evidence",
  "npm run test:native-fixture-staging",
  "npm run test:native-app-launch-prep",
  "npm run test:native-case-evidence",
  "npm run test:native-manual-evidence-gaps",
  "npm run test:native-manual-capture-commands",
  "bash docs/test-cases/native-manual-capture-commands.sh",
  "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 bash docs/test-cases/native-manual-capture-commands.sh",
  "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 bash docs/test-cases/native-manual-capture-commands.sh",
  "RUN_NATIVE_CAPTURE_COMMANDS=1 bash docs/test-cases/native-manual-capture-commands.sh",
  NATIVE_TARGET_WAIT_COMMAND,
  WIRELESS_ADB_DISCOVER_COMMAND,
  WIRELESS_ADB_PAIR_COMMAND,
  WIRELESS_ADB_CONNECT_COMMAND,
  WIRELESS_ADB_RETRY_HISTORICAL_COMMAND,
  "npm run test:native-target-signal",
  "npm run test:native-unblocker",
  "npm run test:native-manual-session-script",
  "npm run native-manual-post-signal-check",
  nativeManualResultArtifactCommands.sessionPlan,
  nativeManualResultArtifactCommands.sessionPrepare,
  nativeManualResultArtifactCommands.sessionCapturePreflight,
  nativeManualResultArtifactCommands.sessionCaptureInteractive,
  nativeManualResultArtifactCommands.sessionCaptureContinuous,
  FINALIZE_SESSION_COMMAND,
  ALL_IN_ONE_SESSION_COMMAND,
  "STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-dry-run bash docs/test-cases/native-manual-device-session.sh",
  "STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  "STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  "npm run test:native-manual-session-preflight",
  "npm run test:native-result-draft",
  "npm run test:native-manual-result-entry-checklist",
  nativeManualResultArtifactCommands.completedCandidateInit,
  nativeManualResultArtifactCommands.completedCandidateReadiness,
  nativeManualResultArtifactCommands.completedCandidateApply,
  nativeManualResultArtifactCommands.placeholderReadiness,
  nativeManualResultArtifactCommands.placeholderApply,
  "npm run test:native-result-readiness",
  "npm run test:native-result-readiness-negative",
  "npm run test:native-result-apply-negative",
  "npm run test:native-manual-handoff",
  "npm run test:native-manual-execution-queue",
  "npm run typecheck",
  "npm run test:manual-plan",
  "npm run test:local-audit",
  "npm run test:completion-audit",
  "git diff --check",
];
for (const command of requiredCommands) {
  assert(runbook.includes(command), `runbook does not reference required command: ${command}`);
}
assert.equal(nextActionsReport.passed, true, "native manual next-actions report must pass before runbook verification");
assert.equal(
  nextActionsReport.recommendedSequence[0].phase,
  "connect-target",
  "native manual next-actions first phase must remain the connect-target rerun gate source",
);
assert(
  runbook.includes(`Native rerun gate: \`${nextActionsReport.recommendedSequence[0].rerunGate.status}\``),
  "runbook must expose the current native rerun gate status",
);
assert(
  runbook.includes(
    `Repeat blocked native attempts: \`${String(nextActionsReport.recommendedSequence[0].rerunGate.shouldRepeatBlockedNativeAttempts)}\``,
  ),
  "runbook must expose whether blocked native attempts may be repeated",
);
assert(
  runbook.includes(`Rerun gate reason: ${nextActionsReport.recommendedSequence[0].rerunGate.reason}`),
  "runbook must expose the current native rerun gate reason",
);
assert(
  !runbook.includes("- Native rerun gate: `native_target_signal_available`\n- Repeat blocked native attempts: `true`") ||
    nextActionsReport.recommendedSequence[0].rerunGate.status === "native_target_signal_available",
  "runbook must not present historical available rerun gates as the current native rerun gate",
);
assert(
  runbook.includes("Saved wait-report context from `docs/test-cases/native-target-signal-wait-report.json`:") &&
    runbook.includes(`- Saved wait report status: \`${nativeTargetSignalWaitReport.status}\``) &&
    runbook.includes(`- Current wait run: \`${nativeTargetSignalWaitReport.currentRun.status}\``) &&
    runbook.includes(
      `- Current wait attempts: \`${nativeTargetSignalWaitReport.currentRun.attemptCount}/${nativeTargetSignalWaitReport.currentRun.maxAttempts}\``,
    ) &&
    runbook.includes(`- Current wait interval: \`${nativeTargetSignalWaitReport.currentRun.intervalSeconds}s\``) &&
    runbook.includes(
      `- Current wait signals: onlineAdb=\`${nativeTargetSignalWaitReport.currentRun.finalProbe.adb.onlineDeviceCount}\`; devKvm=\`${nativeTargetSignalWaitReport.currentRun.finalProbe.acceleration.devKvmExists}\`; accel=\`${nativeTargetSignalWaitReport.currentRun.finalProbe.acceleration.hardwareAcceleratedEmulatorAvailable}\``,
    ) &&
    runbook.includes(`- Current wait completion evidence: \`${nativeTargetSignalWaitReport.currentRun.isCompletionEvidence}\``) &&
    runbook.includes(
      `- Current wait requires fresh target signal report: \`${nativeTargetSignalWaitReport.currentRun.requiresFreshTargetSignalReport}\``,
    ) &&
    runbook.includes("The saved wait report status is historical gate context only.") &&
    runbook.includes("The current run above is still blocked, is not completion evidence"),
  "runbook must separate saved wait-report status from the current native target wait run",
);
if (nativeTargetSignalWaitReport.preservedLatestRun) {
  assert(
    runbook.includes("Preserved latest blocked wait-run context:") &&
      runbook.includes(`- Preserved latest wait run: \`${nativeTargetSignalWaitReport.preservedLatestRun.currentRunStatus}\``) &&
      runbook.includes(
        `- Preserved latest wait attempts: \`${nativeTargetSignalWaitReport.preservedLatestRun.currentRunAttemptCount}/${nativeTargetSignalWaitReport.preservedLatestRun.currentRunMaxAttempts}\``,
      ) &&
      runbook.includes(`- Preserved latest wait interval: \`${nativeTargetSignalWaitReport.preservedLatestRun.currentRunIntervalSeconds}s\``) &&
      runbook.includes(
        `- Preserved latest wait signals: onlineAdb=\`${nativeTargetSignalWaitReport.preservedLatestRun.currentRunFinalProbe.adb.onlineDeviceCount}\`; devKvm=\`${nativeTargetSignalWaitReport.preservedLatestRun.currentRunFinalProbe.acceleration.devKvmExists}\`; accel=\`${nativeTargetSignalWaitReport.preservedLatestRun.currentRunFinalProbe.acceleration.hardwareAcceleratedEmulatorAvailable}\``,
      ) &&
      runbook.includes(`- Preserved latest wait completion evidence: \`${nativeTargetSignalWaitReport.preservedLatestRun.currentRunIsCompletionEvidence}\``) &&
      runbook.includes(
        `- Preserved latest wait requires fresh target signal report: \`${nativeTargetSignalWaitReport.preservedLatestRun.requiresFreshTargetSignalReport}\``,
      ) &&
      runbook.includes("The preserved latest blocked run is diagnostic context only."),
    "runbook must expose preserved wait-run context separately from the current single-probe wait run",
  );
}
assert(
  runbook.includes("- Acceptable new native target signals:") &&
    nextActionsReport.recommendedSequence[0].rerunGate.acceptableNewSignals.every((signal) =>
      runbook.includes(`  - ${signal}`),
    ),
  "runbook must expose acceptable new native target signals as an explicit list",
);
assert(
  runbook.includes(
    "Do not repeat prior blocked emulator, package-reuse, quick-capture, picker, share-sheet, gesture, responsiveness, or visual-review attempts before a new native target signal exists.",
  ),
  "runbook must warn against repeating blocked native attempts without a new target signal",
);
assert(
  nextActionsReport.recommendedSequence[0].rerunGate.acceptableNewSignals.every((signal) => {
    if (/adb device/.test(signal)) {
      return runbook.includes("state=device");
    }
    if (/\/dev\/kvm|KVM/.test(signal)) {
      return runbook.includes("/dev/kvm");
    }
    if (/stable simulator/.test(signal)) {
      return runbook.includes("stable simulator session");
    }
    return true;
  }),
  "runbook must summarize acceptable new native target signals",
);
assert(
  runbook.includes("If only stale App source fingerprint evidence needs recapture") &&
    runbook.includes("STALE_SOURCE_ONLY=1") &&
    runbook.includes("stale_app_source_evidence_needs_recapture") &&
    runbook.includes("does not create completion evidence") &&
    runbook.includes("Do not stop after `STALE_SOURCE_ONLY=1` if the handoff or session helper lists shortcut-excluded cases") &&
    runbook.includes("Those cases have stronger non-stale-only blockers such as missing evidence files") &&
    runbook.includes("run their filtered dry run, preflight, and interactive capture commands separately or run the full capture helper after the shortcut"),
  "runbook must explain stale-source-only session capture as a non-completion-evidence aid",
);
assert(
  runbook.includes("STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-dry-run bash docs/test-cases/native-manual-device-session.sh") &&
    runbook.includes(
      "STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    ) &&
    runbook.includes(
      "STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    ),
  "runbook must include stale-source-only session dry-run, preflight, and interactive commands",
);
assert(
  nextActionsReport.recommendedSession.staleSourceOnlyCapture.gate === "STALE_SOURCE_ONLY=1" &&
    nextActionsReport.recommendedSession.staleSourceOnlyCapture.commandCount > 0,
  "runbook stale-source-only guidance must mirror an active next-actions shortcut",
);
assert(
  runbook.includes("Artifact-level stale App source recapture actions") &&
    runbook.includes("Do not edit the fingerprint inside stale provenance or notes files by hand") &&
    runbook.includes("rerun each listed command on a real device or stable simulator") &&
    runbook.includes("replace canonical notes from observed results before using them in the completed candidate"),
  "runbook must explain artifact-level stale app-source recapture guardrails",
);
assert.equal(
  nextActionsReport.totals.staleAppSourceFingerprintRecoveryInstructions.length,
  evidenceGapsReport.totals.staleAppSourceFingerprintRecoveryInstructions,
  "runbook verification expects the current artifact-level stale app-source recapture action count",
);
for (const instruction of nextActionsReport.totals.staleAppSourceFingerprintRecoveryInstructions) {
  assert.equal(instruction.action, "recapture_on_current_app_source", `${instruction.path} recapture action changed unexpectedly`);
  assert.equal(
    instruction.currentFingerprint,
    manualPlanReport.appSourceFingerprint.value,
    `${instruction.path} recapture instruction must target the current app source fingerprint`,
  );
  assert(
    runbook.includes(`- ${instruction.caseId}: \`${instruction.path}\` -> \`${instruction.nextCaptureCommand}\`; notes \`${instruction.canonicalNotesFile}\``),
    `${instruction.path} artifact-level recapture instruction is missing from the runbook`,
  );
}
const sessionPreflightIndex = runbook.indexOf("npm run test:native-manual-session-preflight");
assert(sessionPreflightIndex > -1, "runbook must reference the native/manual session preflight command");
const nativeTargetWaitIndex = runbook.indexOf(NATIVE_TARGET_WAIT_COMMAND);
assert(nativeTargetWaitIndex > -1, "runbook must reference the bounded native-target wait command");
const wirelessAdbDiscoverIndex = runbook.indexOf(WIRELESS_ADB_DISCOVER_COMMAND, nativeTargetWaitIndex);
assert(wirelessAdbDiscoverIndex > -1, "runbook must discover wireless adb targets after the native-target wait helper");
const wirelessAdbPairIndex = runbook.indexOf(WIRELESS_ADB_PAIR_COMMAND, wirelessAdbDiscoverIndex);
assert(wirelessAdbPairIndex > -1, "runbook must expose the guarded wireless adb pair command after discovery");
const wirelessAdbConnectIndex = runbook.indexOf(WIRELESS_ADB_CONNECT_COMMAND, wirelessAdbPairIndex);
assert(wirelessAdbConnectIndex > -1, "runbook must expose the guarded wireless adb connect command after pairing guidance");
const wirelessAdbRetryHistoricalIndex = runbook.indexOf(WIRELESS_ADB_RETRY_HISTORICAL_COMMAND, wirelessAdbConnectIndex);
assert(
  wirelessAdbRetryHistoricalIndex > -1,
  "runbook must expose the guarded historical wireless adb retry command after direct connect guidance",
);
const targetSignalRefreshIndex = runbook.indexOf("npm run test:native-target-signal", wirelessAdbRetryHistoricalIndex);
assert(targetSignalRefreshIndex > -1, "runbook must refresh the target-signal report after the native-target wait helper");
const nativeUnblockerIndex = runbook.indexOf("npm run test:native-unblocker", targetSignalRefreshIndex);
assert(nativeUnblockerIndex > -1, "runbook must refresh the full native unblocker after the target-signal report");
const targetSignalConfirmIndex = runbook.indexOf("npm run test:native-target-signal", nativeUnblockerIndex);
assert(targetSignalConfirmIndex > -1, "runbook must confirm the target-signal report after the native unblocker refresh");
const sessionScriptIndex = runbook.indexOf("npm run test:native-manual-session-script", targetSignalConfirmIndex);
assert(sessionScriptIndex > -1, "runbook must regenerate the session helper after confirming the target signal");
const postSignalCheckIndex = runbook.indexOf("npm run native-manual-post-signal-check");
assert(postSignalCheckIndex > -1, "runbook must reference the post-signal native/manual gate refresh command");
const sessionPrepareIndex = runbook.indexOf(nativeManualResultArtifactCommands.sessionPrepare);
const sessionCapturePreflightIndex = runbook.indexOf(nativeManualResultArtifactCommands.sessionCapturePreflight);
assert(
  nativeTargetWaitIndex < targetSignalRefreshIndex &&
    nativeTargetWaitIndex < wirelessAdbDiscoverIndex &&
    wirelessAdbDiscoverIndex < wirelessAdbPairIndex &&
    wirelessAdbPairIndex < wirelessAdbConnectIndex &&
    wirelessAdbConnectIndex < wirelessAdbRetryHistoricalIndex &&
    wirelessAdbRetryHistoricalIndex < targetSignalRefreshIndex &&
    targetSignalRefreshIndex < nativeUnblockerIndex &&
    nativeUnblockerIndex < targetSignalConfirmIndex &&
    targetSignalConfirmIndex < sessionScriptIndex &&
    sessionScriptIndex < postSignalCheckIndex &&
    postSignalCheckIndex < sessionPrepareIndex,
  "runbook must place wait, wireless adb setup, target-signal, unblocker, target-signal confirmation, session helper, and post-signal gate before prepare",
);
assert(
  sessionPreflightIndex > sessionPrepareIndex && sessionPreflightIndex < sessionCapturePreflightIndex,
  "runbook must place a session preflight after prepare and before capture preflight",
);
const finalizationSequenceHeaderIndex = runbook.indexOf("## Finalization Sequence");
assert(finalizationSequenceHeaderIndex > -1, "runbook must include a native/manual finalization sequence section");
const postSignalVerificationHeaderIndex = runbook.indexOf("## Verification Commands After A New Signal");
assert(postSignalVerificationHeaderIndex > -1, "runbook must include a post-signal verification command section");
const postSignalVerificationCommands = [
  "npm run test:native-target-signal",
  "npm run test:native-unblocker",
  "npm run test:native-target-signal",
  "npm run test:native-manual-session-script",
  "npm run native-manual-post-signal-check",
  nativeManualResultArtifactCommands.sessionPrepare,
  "npm run test:native-manual-session-preflight",
  nativeManualResultArtifactCommands.sessionCapturePreflight,
  nativeManualResultArtifactCommands.sessionCaptureInteractive,
  "npm run test:native-manual-result-entry-checklist",
  nativeManualResultArtifactCommands.completedCandidateInit,
  nativeManualResultArtifactCommands.completedCandidateReadiness,
  nativeManualResultArtifactCommands.completedCandidateApply,
  "npm run test:completion-audit",
] as const;
assert(
  postSignalVerificationHeaderIndex < finalizationSequenceHeaderIndex,
  "runbook post-signal verification section must appear before the finalization sequence",
);
assert(
  includesCommandSequence(runbook, postSignalVerificationCommands, postSignalVerificationHeaderIndex),
  "runbook post-signal verification commands must include the full ordered sequence",
);
const finalizationSequenceItems = [
  "1. Check the lightweight native target signal.",
  "2. Confirm native/manual execution may continue.",
  "3. Run the session preflight before capture.",
  "4. Capture every required native/manual artifact and canonical notes file.",
  "5. Initialize the completed-candidate result file after the capture artifacts and canonical notes exist.",
  "6. Verify the completed candidate is ready to apply.",
  "7. Apply the completed candidate to the live result file.",
  "8. Run the zero-blocker completion audit.",
] as const;
const finalizationSequenceIndexes = finalizationSequenceItems.map((item) => {
  const index = runbook.indexOf(item, finalizationSequenceHeaderIndex);
  assert(index > -1, `runbook finalization sequence is missing ${item}`);
  return index;
});
assert.deepEqual(
  [...finalizationSequenceIndexes].sort((left, right) => left - right),
  finalizationSequenceIndexes,
  "runbook finalization sequence steps must stay in gate order",
);
const finalizationSequenceCommands = [
  "npm run test:native-target-signal",
  "npm run test:native-unblocker",
  "npm run test:native-manual-session-preflight",
  nativeManualResultArtifactCommands.sessionCaptureInteractive,
  nativeManualResultArtifactCommands.completedCandidateInit,
  nativeManualResultArtifactCommands.completedCandidateReadiness,
  nativeManualResultArtifactCommands.completedCandidateApply,
  "npm run test:completion-audit",
] as const;
for (const command of finalizationSequenceCommands) {
  assert(runbook.includes(`Command: \`${command}\``), `runbook finalization sequence must include command: ${command}`);
}
const finalizationSequenceArtifacts = [
  "docs/test-cases/native-target-signal-report.json",
  "docs/test-cases/native-unblocker-report.json",
  "docs/test-cases/native-manual-session-preflight-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-device-evidence/",
  "docs/test-cases/native-manual-result-entry-checklist.md",
  nativeManualResultArtifacts.completedCandidate,
  "docs/test-cases/native-manual-result-candidate-init-report.json",
  "docs/test-cases/native-manual-result-readiness-report.json",
  nativeManualResultArtifacts.liveResults,
  "docs/test-cases/native-manual-result-apply-report.json",
  "docs/test-cases/completion-audit-report.json",
] as const;
for (const artifact of finalizationSequenceArtifacts) {
  assert(runbook.includes(artifact), `runbook finalization sequence must include artifact: ${artifact}`);
}

const requiredLiterals = [
  "com.anonymous.bead_count",
  "com.anonymous.bead_count/.MainActivity",
  "does not execute native picker, share-sheet, gesture, responsiveness, or visual-review cases by itself",
  "does not execute the manual cases",
  "APK_PATH=/absolute/path/to/app.apk",
  "does not execute picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows",
  "The dry run prints the matched command set without adb capture",
  "The preflight-only mode runs `CAPTURE_VALIDATE_ONLY=1` for every matched command and exits before adb capture",
  "invalid `CASE_ID`, `CAPTURE_LABEL`, or missing required `CAPTURE_VIDEO=1` settings fail before any partial device evidence is collected",
  "The helper also supports `CAPTURE_CASE_ID=<case-id>` and `CAPTURE_LABEL_FILTER=<label>`",
  "keep the same filters for dry run, preflight-only, and execution so the command set you validate is the command set you capture",
  "For full-device capture, prefer `RUN_NATIVE_CAPTURE_CONFIRM_EACH=1` unless a filtered command set is known to be safe to run continuously",
  "waits for Enter so the tester can put the native app on the matching screen before each adb-backed capture",
  "Use the phase-gated session helper when you want one resumable entry point for preparation, capture, and result finalization",
  "The default session helper invocation prints the current plan without running adb commands",
  "Run the bounded native-target wait helper while connecting the target",
  "refresh `npm run test:native-target-signal` after a target signal appears",
  "run `npm run test:native-unblocker`",
  "rerun `npm run test:native-target-signal` to confirm the refreshed unblocker signal",
  "Run `npm run native-manual-post-signal-check` after regenerating the session helper and before the `prepare` phase",
  "target-signal, unblocker, readiness, handoff, and session preflight gates refresh together before device execution starts",
  "After `prepare` refreshes device evidence, fixture staging, and app launch reports for the selected target",
  "rerun `npm run test:native-manual-session-preflight` before capture",
  "that second pass is the device-readiness gate and should report `ready_for_native_manual_capture` before `capture-preflight` or `capture-interactive`",
  "The generated native/manual helper scripts bootstrap `/data00/home/liucaiyu/Android/Sdk/platform-tools` onto `PATH` before adb-backed phases",
  "this runbook uses `adb` as the execution command",
  "The session plan also prints the result-entry checklist command and artifact paths",
  "Do not stop after `STALE_SOURCE_ONLY=1` if the handoff or session helper lists shortcut-excluded cases",
  "Those cases have stronger non-stale-only blockers such as missing evidence files",
  "run their filtered dry run, preflight, and interactive capture commands separately or run the full capture helper after the shortcut",
  "review `docs/test-cases/native-manual-result-entry-checklist.md` before finalization",
  "The checklist is a result-entry aid only; it does not execute native workflows, create or apply a completed candidate, edit `manual-native-results.json`, or provide completion evidence",
  "After native/manual capture is complete, use this ordered sequence to move from collected evidence to a completion audit",
  "Do not skip ahead: each later command depends on the earlier gate being satisfied",
  `It is only complete when every required case in \`manual-native-plan.json\` is executed on a real device or stable simulator, recorded in \`${nativeManualResultArtifacts.completedCandidate}\`, accepted by readiness, written to \`${nativeManualResultArtifacts.liveResults}\` by the apply helper, and confirmed by \`npm run test:completion-audit\``,
  "Completed candidate to fill after capture:",
  "Live result written by apply helper:",
  "records the current adb/KVM/simulator signal without launching or repeating blocked native attempts",
  "a real adb device, KVM-capable host, or stable simulator can launch the app UI and collect native picker, share-sheet, gesture, responsiveness, and visual artifacts",
  "every capture command in the execution queue has the required screenshot, video when requested, UI hierarchy, foreground/focus, gfxinfo where required, and canonical notes artifacts",
  "the candidate exists outside the live result file and every TODO has been replaced with real execution data",
  "readiness reports `readyForApply=true` after validating evidence completeness, source fingerprints, reviewed evidence, capture provenance, foreground artifacts, notes, and `npm run test:manual-plan`",
  "apply reports `applied=true` and the live `manual-native-results.json` contains the accepted completed native/manual results",
  "`completionAchieved=true`, `blockerCount=0`, and every completion exit criterion is satisfied",
  "Only the final zero-blocker completion audit can be treated as completion evidence for the overall objective",
  "Candidate initialization, readiness, apply, runbook, queue, handoff, and capture-helper reports are guardrails or handoff aids until the final audit passes",
  "`RUN_NATIVE_SESSION=1` is required before preparation, capture execution, or finalization commands run",
  "`NATIVE_SESSION_PHASE=finalize` requires `MANUAL_NATIVE_RESULTS_PATH`",
  "`NATIVE_SESSION_PHASE=all` additionally requires `RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1`",
  "only sequences the existing preparation, capture-helper, and result-application guardrails",
  "For responsiveness or visual-review evidence that is clearer as motion, set `CAPTURE_VIDEO=1`",
  "set `CAPTURE_VIDEO_SECONDS=1..30`",
  "never updates `manual-native-results.json` or marks a case as passed",
  "also refreshes case-specific notes templates",
  "Do not list a `.template.txt` file as `passed` evidence",
  "copy the completed observations into the canonical notes file",
  "Evidence reviewed:",
  "Reviewed evidence files",
  "replace every TODO line with the real tester or reviewer, ISO-like timestamp, native environment including app package `com.anonymous.bead_count`, the `Evidence reviewed:` summary, the `Reviewed evidence files` list, required evidence notes, execution step notes, expected result notes, outcome notes, and observations",
  "The required notes must keep the exact numbered checklist prefixes generated from `manual-native-plan.json`",
  "A `passed` result is rejected unless its notes or observations explicitly answer every `E*:` required-evidence item, every `S*:` execution step, and every `R*:` expected result for that case",
  `Use \`${nativeManualResultArtifacts.templateResults}\` for shape reference, but do not update \`${nativeManualResultArtifacts.liveResults}\` directly`,
  "The live file is only written by the apply helper after readiness accepts a separate completed-candidate JSON",
  `For each case, follow the \`steps\` and \`expectedResults\` in \`manual-native-plan.json\`, then record the executed result in \`${nativeManualResultArtifacts.completedCandidate}\``,
  `Copy the executed case data into \`${nativeManualResultArtifacts.completedCandidate}\`, not the live result file, only after replacing every TODO with real tester or reviewer, ISO-like timestamp, native environment including app package \`com.anonymous.bead_count\`, reviewed evidence, required evidence notes, execution step notes, expected result notes, outcome notes, and observations`,
  "It refuses to create the default suggested candidate until all native/manual capture artifacts and canonical notes exist",
  "Keep the exact `E*`, `S*`, and `R*` prefixes when transferring completed notes into the completed candidate",
  "current `App source fingerprint` value from `docs/test-cases/manual-native-plan-report.json`",
  "For case-specific `.png` screenshots, keep the matching `-screenshot-status.txt` artifact from the capture helper and list both files when marking a case as `passed`",
  "For `.mp4` videos, keep the matching `-screenrecord-status.txt` artifact that records the adb `screenrecord` and `pull` commands, output byte count, and output sha256",
  "For `native-runtime-responsiveness`, keep the case-specific `-gfxinfo.txt` artifact from the capture helper",
  "Every capture label in a `passed` result must include matching `-focus.txt` and `-activity-top.txt` foreground artifacts from the same online adb device serial",
  "Case-specific notes evidence must live under `docs/test-cases/native-device-evidence/` and must not contain TODO placeholders or the generated notes-template warning",
  "UI hierarchy XML evidence must have an XML declaration, a `<hierarchy>` root, at least one `<node>`, and at least one `text`, `content-desc`, or `resource-id` attribute",
  "Every `passed` result must list base device evidence with the saved `adb devices -l` command output, a successful adb exit code, an online adb device row, saved `getprop` command output from the same online adb device serial with non-placeholder populated device properties, a successful `adb exec-out screencap -p` status from the same online adb device serial writing to `current-screen.png`, a successful `uiautomator dump` plus `adb pull` status from the same online adb device serial writing to `current-ui.xml`, `outputBytes`, `outputSha256`, the current native screen capture, and the current UI hierarchy XML. Every non-visual-review `passed` result must also include at least one case-specific native image or video evidence file and at least one case-specific UI hierarchy XML evidence file under `docs/test-cases/native-device-evidence/`",
  "Every case-specific `.png` evidence file in a non-visual-review `passed` result must have a matching `-screenshot-status.txt` artifact showing a successful `adb exec-out screencap -p` command from the same online adb device serial writing to that `.png`, with `outputBytes` and `outputSha256` matching the saved PNG file",
  "Every visual-review `.png` evidence file in a `human-visual-review` `passed` result must also have a matching `-screenshot-status.txt` artifact from the same online adb device serial writing to that `.png`, with `outputBytes` and `outputSha256` matching the saved PNG file",
  "Every `.mp4` evidence file in a `passed` result must have a matching `-screenrecord-status.txt` artifact showing successful adb `screenrecord` and `pull` commands from the same online adb device serial, pulling to that `.mp4`, with `outputBytes` and `outputSha256` matching the saved MP4 file",
  "Every case-specific `-ui.xml` evidence file in a `passed` result must have a matching `-ui-hierarchy-status.txt` artifact showing successful adb `uiautomator dump` and `pull` commands from the same online adb device serial, pulling to that XML file, with `outputBytes` and `outputSha256` matching the saved XML file",
  "those artifacts must show `com.anonymous.bead_count` in the current focus or top activity at capture time",
  "A `passed` `native-pattern-generated-grid` result must include native media and UI hierarchy XML evidence for busy and detail states",
  "A `passed` `native-pattern-downloaded-webp` result must include native media and UI hierarchy XML evidence for picker and result states",
  "A `passed` `native-excel-import` result must include native media and UI hierarchy XML evidence for before, after-main, filtered-rows, and empty-failure states",
  "A `passed` `native-backup-import` result must include native media and UI hierarchy XML evidence for before, after, missing-image-warning, dirty-sanitized, invalid-nonzip, corrupt-manifest, missing-manifest, incompatible-version, and incomplete-failure states",
  "A `passed` `native-export-share-sheets` result must include native media and UI hierarchy XML evidence for inventory-share-sheet, backup-share-sheet, pattern-share-sheet, and completion states",
  "A `passed` `native-runtime-responsiveness` result must include case-specific media, UI hierarchy XML, and `-gfxinfo.txt` artifacts for recognition, backup import, and backup export",
  "A `passed` `native-zoom-gesture` result must include native media and UI hierarchy XML evidence for viewer-open, pinch-zoomed, dragged-zoomed, and viewer-closed states",
  "A `passed` `human-visual-review` result must include the saved Web visual review reports and native visual-review media plus UI hierarchy XML evidence for inventory, pattern detail, and account/export screens under `docs/test-cases/native-device-evidence/`, using the `native-visual-review-inventory`, `native-visual-review-pattern-detail`, and `native-visual-review-account-export` evidence groups",
  "CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence",
  "CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=detail npm run test:native-case-evidence",
  "CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence",
  "CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=result npm run test:native-case-evidence",
  "CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence",
  "CASE_ID=native-excel-import CAPTURE_LABEL=after-main npm run test:native-case-evidence",
  "CASE_ID=native-excel-import CAPTURE_LABEL=filtered-rows npm run test:native-case-evidence",
  "CASE_ID=native-excel-import CAPTURE_LABEL=empty-failure npm run test:native-case-evidence",
  "CASE_ID=native-backup-import CAPTURE_LABEL=invalid-nonzip npm run test:native-case-evidence",
  "CASE_ID=native-backup-import CAPTURE_LABEL=corrupt-manifest npm run test:native-case-evidence",
  "CASE_ID=native-backup-import CAPTURE_LABEL=missing-manifest npm run test:native-case-evidence",
  "CASE_ID=native-backup-import CAPTURE_LABEL=incompatible-version npm run test:native-case-evidence",
  "CASE_ID=native-backup-import CAPTURE_LABEL=incomplete-failure npm run test:native-case-evidence",
  "CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence",
  "CASE_ID=native-export-share-sheets CAPTURE_LABEL=backup-share-sheet npm run test:native-case-evidence",
  "CASE_ID=native-export-share-sheets CAPTURE_LABEL=pattern-share-sheet npm run test:native-case-evidence",
  "CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence",
  "CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-import npm run test:native-case-evidence",
  "CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-export CAPTURE_VIDEO=1 npm run test:native-case-evidence",
  "CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence",
  "CASE_ID=native-zoom-gesture CAPTURE_LABEL=pinch-zoomed npm run test:native-case-evidence",
  "CASE_ID=native-zoom-gesture CAPTURE_LABEL=dragged-zoomed npm run test:native-case-evidence",
  "CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-closed npm run test:native-case-evidence",
  "CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence",
  "CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-pattern-detail npm run test:native-case-evidence",
  "CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-account-export npm run test:native-case-evidence",
  "/sdcard/Download/bead-count-test-fixtures/",
  "Do not mark a case as `passed` from collector output alone",
  "the generated draft must include the base device evidence paths",
  "Every non-visual-review case must also include at least one case-specific image or video evidence path, one case-specific UI hierarchy XML path with its `-ui-hierarchy-status.txt` artifact, and one case-specific notes file",
  "Evidence paths must be supported repo-relative paths under `docs/`, `src/`, or `scripts/`, or the root `App.tsx`",
  "absolute paths and ad-hoc relative paths are rejected",
  "valid PNG signature and positive width and height",
  "must not be visually flat, mostly blank white, or mostly blank dark",
  "parseable JSON",
  "nonblank text",
  "at least 1024 bytes",
  "start with an MP4 `ftyp` box",
  "For `passed` cases, the verifier also checks the case-specific notes or observations for required evidence checklist coverage, plan step coverage, expected result coverage, and required outcome details",
  "Record the literal required-evidence checklist entries with their `E*:` prefixes, execution steps with their `S*:` prefixes, expected results with their `R*:` prefixes",
  "grid-color-count",
  "F2=40",
  "native share sheet",
  "busy state",
  "pinch zoom",
  "native inventory",
  "Use an ISO-like timestamp for `executedAt`",
  "any `blocked` case means `blocked`",
  "summary.executionWindow` must be a start/end ISO-like timestamp range",
  "the start must not be after the end",
  "every executed case `executedAt` must fall inside that window",
  "summary.overallStatus",
  "summary.completionClaim",
  "A `passed` summary must not retain blocked-runtime language",
  "requiredEvidenceChecklist",
  "requiredStepChecklist",
  "expectedResultChecklist",
  path.basename(nativeManualResultArtifacts.deviceDraft),
  "native-manual-evidence-gaps-report.json",
  "npm run test:native-manual-evidence-gaps",
  "native-manual-result-candidate-init-report.json",
  "native-manual-result-entry-checklist.md",
  "native-manual-result-entry-checklist-report.json",
  "Use it while filling the candidate so every case updates `status`, `tester`, `executedAt`, `environment`, `evidence`, `captureCommands`, `requiredEvidenceChecklist`, `requiredStepChecklist`, `expectedResultChecklist`, `requiredOutcomeNotes`, and `observations`",
  "the canonical notes file plus every queue artifact evidence file are listed",
  "The checklist remains blocked while evidence files are missing and must not be treated as completion evidence",
  "pending TODO skeleton",
  "initialized candidate is still not completion evidence",
  "overallStatus: pending",
  "refuses to overwrite files",
  "refuses to overwrite files, symlinks, hardlinks to protected sources, or directories",
  nativeManualResultArtifactCommands.candidatePlaceholderManualPlan,
  `rejects symlink or directory candidates, \`${path.basename(nativeManualResultArtifacts.templateResults)}\`, \`${path.basename(nativeManualResultArtifacts.deviceDraft)}\`, \`${path.basename(nativeManualResultArtifacts.completedCandidateSkeleton)}\`, the live \`${path.basename(nativeManualResultArtifacts.liveResults)}\`, candidate-init/apply/queue/readiness report-shaped files, and malformed manual summaries or result objects as direct sources`,
  "rejects live, template, generated-draft, candidate-skeleton, candidate-init/apply/queue/readiness report path",
  "invalid-JSON, symlink, hardlink-to-disallowed-source, directory, report-shaped",
  "missing or wrong schema version",
  "non-object candidate",
  "missing or non-object summary",
  "missing or non-array result entries",
  "duplicate-case, unknown-case, missing-required-case, passed-evidence, passed stale app source fingerprint, passed blocked runtime language, passed missing capture commands, passed duplicate capture commands, passed mismatched capture commands, passed environment missing app package, passed invalid capture provenance evidence, passed missing reviewed evidence files, passed missing reviewed base device evidence files, passed reviewed evidence mentioned only in notes prose, passed missing reviewed notes evidence files, passed undeclared reviewed evidence files, duplicate result evidence paths, passed duplicate reviewed evidence file paths, passed duplicate reviewed evidence sections, passed missing evidence review summary, passed thin evidence review summary, passed missing notes app source fingerprint, passed flat screenshot evidence, passed invalid video evidence, passed wrong output video status evidence, passed serial mismatch video status evidence, passed pull serial mismatch video status evidence, passed stale video status evidence, passed missing human review native screen evidence, passed human review notes missing reviewed Web report evidence, passed missing human review account/export UI status evidence, passed invalid gfxinfo evidence, passed invalid UI hierarchy evidence, passed invalid device props evidence, passed stale base screenshot status evidence, passed stale base UI hierarchy status evidence, passed stale case screenshot status evidence, passed wrong output case screenshot status evidence, passed serial mismatch case screenshot status evidence, passed wrong app foreground evidence, passed missing foreground focus evidence, missing, queue-incomplete, capture-manifest-incomplete, and capture-artifact-file-missing candidates",
  "duplicate-case, unknown-case, missing-required-case, passed-evidence, passed stale app source fingerprint, passed blocked runtime language, passed missing capture commands, passed duplicate capture commands, passed mismatched capture commands, passed environment missing app package, passed invalid capture provenance evidence, passed missing reviewed evidence files, passed missing reviewed base device evidence files, passed reviewed evidence mentioned only in notes prose, passed missing reviewed notes evidence files, passed undeclared reviewed evidence files, duplicate result evidence paths, passed duplicate reviewed evidence file paths, passed duplicate reviewed evidence sections, passed missing evidence review summary, passed thin evidence review summary, passed missing notes app source fingerprint, passed flat screenshot evidence, passed invalid video evidence, passed wrong output video status evidence, passed serial mismatch video status evidence, passed pull serial mismatch video status evidence, passed stale video status evidence, passed missing human review native screen evidence, passed human review notes missing reviewed Web report evidence, passed missing human review account/export UI status evidence, passed invalid gfxinfo evidence, passed invalid UI hierarchy evidence, passed invalid device props evidence, passed stale base screenshot status evidence, passed stale base UI hierarchy status evidence, passed stale case screenshot status evidence, passed wrong output case screenshot status evidence, passed serial mismatch case screenshot status evidence, passed wrong app foreground evidence, passed missing foreground focus evidence, queue-incomplete, capture-manifest-incomplete, capture-artifact-file-missing, incomplete, and missing candidates",
  "report-shaped",
  "malformed-summary",
  "malformed-result",
  "verifies post-apply verification failures roll back",
  "manualCompletionAchieved",
  "completionAchieved",
];
for (const literal of requiredLiterals) {
  assert(runbook.includes(literal), `runbook does not include required boundary text: ${literal}`);
}
assert(
  !runbook.includes(
    "For each case, follow the `steps` and `expectedResults` in `manual-native-plan.json`, then record the result in `manual-native-results.json`.",
  ),
  "runbook must not instruct testers to record native/manual case results directly in the live manual-native-results.json file",
);
assert(
  !runbook.includes("Result file to update:") &&
    runbook.includes("Completed candidate to fill after capture:") &&
    runbook.includes("Live result written by apply helper:"),
  "runbook scope must distinguish completed-candidate entry from the live apply-helper target",
);

const caseCoverage = plan.cases.map((manualCase) => {
  const occurrences = countMatches(runbook, manualCase.id);
  assert(occurrences >= 2, `${manualCase.id} must appear in the evidence table and execution checklist`);
  const completionBlockersCoveredWhenPassed =
    COMPLETION_BLOCKER_REQUIREMENTS_BY_CASE_ID[manualCase.id as (typeof REQUIRED_CASE_IDS)[number]] ?? [];
  assert(
    completionBlockersCoveredWhenPassed.length > 0,
    `${manualCase.id} must map to at least one completion blocker`,
  );
  assert(
    runbook.includes(
      `Completion blockers covered when passed: ${completionBlockersCoveredWhenPassed.map((requirement) => `\`${requirement}\``).join(", ")}.`,
    ),
    `${manualCase.id} runbook section must list completion blockers covered when passed`,
  );
  assert(
    runbook.includes(`${manualCase.id}-notes.txt`),
    `${manualCase.id} must have a suggested notes evidence file`,
  );
  assert(
    runbook.includes(`CASE_ID=${manualCase.id}`) && runbook.includes("CAPTURE_LABEL="),
    `${manualCase.id} must include a case-specific evidence capture command`,
  );
  assert(
    manualCase.requiredEvidence.length >= 3,
    `${manualCase.id} must keep concrete required evidence in the plan`,
  );
  return {
    id: manualCase.id,
    category: manualCase.category,
    completionBlockersCoveredWhenPassed,
    fixtureCount: manualCase.fixtures.length,
    requiredEvidenceCount: manualCase.requiredEvidence.length,
    runbookOccurrences: occurrences,
  };
});

const requiredCategories = [
  "native-pattern-import",
  "native-backup",
  "native-export",
  "native-responsiveness",
  "native-gesture",
  "manual-visual-review",
];
const categories = Array.from(new Set(plan.cases.map((manualCase) => manualCase.category))).sort();
for (const category of requiredCategories) {
  assert(categories.includes(category), `manual plan is missing category ${category}`);
}

assert.equal(draft.schemaVersion, 1, "native manual result draft schema version changed unexpectedly");
assert.equal(draft.summary.overallStatus, "pending", "native manual result draft must stay pending");
assert(
  /Draft only/.test(draft.summary.completionClaim),
  "native manual result draft must clearly state it is not execution evidence",
);
assert.equal(draft.results.length, plan.cases.length, "native manual result draft must include every case");
assert.deepEqual(
  draft.results.map((result) => result.status),
  plan.cases.map(() => "pending"),
  "native manual result draft must not mark any case passed, blocked, or failed",
);
assert.equal(template.schemaVersion, 1, "native manual result template schema version changed unexpectedly");
assert.equal(template.summary.overallStatus, "pending", "native manual result template must stay pending");
assert(
  /Template only/.test(template.summary.completionClaim),
  "native manual result template must clearly state it is not execution evidence",
);
assert.equal(template.results.length, plan.cases.length, "native manual result template must include every case");
assert.deepEqual(
  template.results.map((result) => result.status),
  plan.cases.map(() => "pending"),
  "native manual result template must not mark any case passed, blocked, or failed",
);
const draftResultByCase = new Map(draft.results.map((result) => [result.caseId, result]));
const templateResultByCase = new Map(template.results.map((result) => [result.caseId, result]));
const draftEvidenceCoverage = plan.cases.map((manualCase) => {
  const result = draftResultByCase.get(manualCase.id);
  const templateResult = templateResultByCase.get(manualCase.id);
  assert(result, `${manualCase.id} is missing from native manual result draft`);
  assert(templateResult, `${manualCase.id} is missing from native manual result template`);
  assert.deepEqual(templateResult.evidence, [], `${manualCase.id} template must not predeclare execution evidence`);
  assert.deepEqual(
    templateResult.captureCommands,
    result.captureCommands,
    `${manualCase.id} template capture commands must match the generated device draft`,
  );
  assert.deepEqual(
    templateResult.requiredEvidenceChecklist,
    result.requiredEvidenceChecklist,
    `${manualCase.id} template required evidence checklist must match the generated device draft`,
  );
  assert.deepEqual(
    templateResult.requiredStepChecklist,
    result.requiredStepChecklist,
    `${manualCase.id} template required step checklist must match the generated device draft`,
  );
  assert.deepEqual(
    templateResult.expectedResultChecklist,
    result.expectedResultChecklist,
    `${manualCase.id} template expected result checklist must match the generated device draft`,
  );
  assert.deepEqual(
    templateResult.requiredOutcomeNotes,
    result.requiredOutcomeNotes,
    `${manualCase.id} template required outcome prompts must match the generated device draft`,
  );
  assert.equal(new Set(result.evidence).size, result.evidence.length, `${manualCase.id} draft evidence has duplicates`);
  assert(
    result.evidence.every((evidencePath) => evidencePath.startsWith("docs/test-cases/")),
    `${manualCase.id} draft evidence must use repo-relative docs/test-cases paths`,
  );
  assert(
    result.evidence.some((evidencePath) => evidencePath.endsWith(`${manualCase.id}-notes.txt`)),
    `${manualCase.id} draft evidence must include case-specific notes`,
  );
  assert(
    result.observations.includes("Evidence reviewed"),
    `${manualCase.id} draft observations must prompt for evidence reviewed summary`,
  );
  assert(
    result.observations.includes("Reviewed evidence files"),
    `${manualCase.id} draft observations must prompt for reviewed evidence files`,
  );
  assert(result.captureCommands.length > 0, `${manualCase.id} draft must include capture commands`);
  for (const command of result.captureCommands) {
    assert(command.includes(`CASE_ID=${manualCase.id}`), `${manualCase.id} draft capture command must set CASE_ID`);
    assert(command.includes("CAPTURE_LABEL="), `${manualCase.id} draft capture command must set CAPTURE_LABEL`);
    assert(
      command.includes("npm run test:native-case-evidence"),
      `${manualCase.id} draft capture command must use the native case evidence helper`,
    );
  }
  if (manualCase.id === "native-runtime-responsiveness") {
    assert(
      result.captureCommands.some((command) => command.includes("CAPTURE_VIDEO=1")),
      `${manualCase.id} draft capture commands must include required video capture`,
    );
  }
  assert(
    result.requiredEvidenceChecklist.length === manualCase.requiredEvidence.length,
    `${manualCase.id} draft must include one required evidence checklist item per plan evidence item`,
  );
  assert.deepEqual(
    result.requiredEvidenceChecklist,
    manualCase.requiredEvidence.map((requiredEvidence, index) => `E${index + 1}: ${requiredEvidence}`),
    `${manualCase.id} draft required evidence checklist must mirror the plan`,
  );
  assert(
    result.requiredStepChecklist.length === manualCase.steps.length,
    `${manualCase.id} draft must include one required step checklist item per plan step`,
  );
  assert.deepEqual(
    result.requiredStepChecklist,
    manualCase.steps.map((step, index) => `S${index + 1}: ${step}`),
    `${manualCase.id} draft required step checklist must mirror the plan`,
  );
  assert(
    result.expectedResultChecklist.length === manualCase.expectedResults.length,
    `${manualCase.id} draft must include one expected result checklist item per plan expected result`,
  );
  assert.deepEqual(
    result.expectedResultChecklist,
    manualCase.expectedResults.map((expectedResult, index) => `R${index + 1}: ${expectedResult}`),
    `${manualCase.id} draft expected result checklist must mirror the plan`,
  );
  assert(
    result.requiredOutcomeNotes.length >= 2,
    `${manualCase.id} draft must include required outcome note prompts`,
  );
  const promptText = result.requiredOutcomeNotes.join("\n");
  for (const pattern of draftOutcomePromptPatterns[manualCase.id] ?? []) {
    assert(pattern.test(promptText), `${manualCase.id} draft required outcome prompts are missing ${pattern}`);
  }
  for (const note of result.requiredOutcomeNotes) {
    assert(note.length > 20, `${manualCase.id} required outcome note is too thin`);
  }
  const baseEvidencePresent = BASE_DEVICE_EVIDENCE.every((evidencePath) => result.evidence.includes(evidencePath));
  assert(baseEvidencePresent, `${manualCase.id} draft evidence must include base adb/device/current-screen/current-ui evidence`);
  if (manualCase.id === "human-visual-review") {
    assert(
      result.evidence.includes("docs/test-cases/visual-review-report.json") &&
        result.evidence.includes("docs/test-cases/web-visual-review-report.json"),
      "human visual review draft evidence must include existing Web visual review reports",
    );
    assert(
      result.evidence.some(
        (evidencePath) =>
          evidencePath.startsWith("docs/test-cases/native-device-evidence/") &&
          (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
      ),
      "human visual review draft evidence must include native screen image or video evidence",
    );
    for (const label of VISUAL_REVIEW_SCREEN_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-visual-review-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `human visual review draft evidence must include native-visual-review-${label} media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-visual-review-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `human visual review draft evidence must include native-visual-review-${label} UI hierarchy evidence`,
      );
    }
  } else {
    assert(
      result.evidence.some((evidencePath) => evidencePath.includes(manualCase.id)),
      `${manualCase.id} draft evidence must include a case-specific path`,
    );
  }
  const nativePngEvidence = result.evidence.filter(
    (evidencePath) =>
      evidencePath.startsWith("docs/test-cases/native-device-evidence/") &&
      evidencePath !== `${DEVICE_EVIDENCE_DIR}/current-screen.png` &&
      evidencePath.endsWith(".png"),
  );
  for (const evidencePath of nativePngEvidence) {
    const statusPath = `${evidencePath.slice(0, -".png".length)}-screenshot-status.txt`;
    const focusPath = `${evidencePath.slice(0, -".png".length)}-focus.txt`;
    const activityPath = `${evidencePath.slice(0, -".png".length)}-activity-top.txt`;
    assert(result.evidence.includes(statusPath), `${manualCase.id} draft PNG evidence must include ${statusPath}`);
    assert(result.evidence.includes(focusPath), `${manualCase.id} draft PNG evidence must include ${focusPath}`);
    assert(result.evidence.includes(activityPath), `${manualCase.id} draft PNG evidence must include ${activityPath}`);
  }
  const nativeMp4Evidence = result.evidence.filter(
    (evidencePath) => evidencePath.startsWith("docs/test-cases/native-device-evidence/") && evidencePath.endsWith(".mp4"),
  );
  for (const evidencePath of nativeMp4Evidence) {
    const statusPath = `${evidencePath.slice(0, -".mp4".length)}-screenrecord-status.txt`;
    const focusPath = `${evidencePath.slice(0, -".mp4".length)}-focus.txt`;
    const activityPath = `${evidencePath.slice(0, -".mp4".length)}-activity-top.txt`;
    assert(result.evidence.includes(statusPath), `${manualCase.id} draft MP4 evidence must include ${statusPath}`);
    assert(result.evidence.includes(focusPath), `${manualCase.id} draft MP4 evidence must include ${focusPath}`);
    assert(result.evidence.includes(activityPath), `${manualCase.id} draft MP4 evidence must include ${activityPath}`);
  }
  const nativeUiHierarchyEvidence = result.evidence.filter(
    (evidencePath) =>
      evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
      evidencePath !== `${DEVICE_EVIDENCE_DIR}/current-ui.xml` &&
      evidencePath.endsWith("-ui.xml"),
  );
  assert(
    nativeUiHierarchyEvidence.length > 0,
    `${manualCase.id} draft evidence must include native UI hierarchy XML evidence`,
  );
  for (const evidencePath of nativeUiHierarchyEvidence) {
    const statusPath = `${evidencePath.slice(0, -"-ui.xml".length)}-ui-hierarchy-status.txt`;
    const focusPath = `${evidencePath.slice(0, -"-ui.xml".length)}-focus.txt`;
    const activityPath = `${evidencePath.slice(0, -"-ui.xml".length)}-activity-top.txt`;
    assert(result.evidence.includes(statusPath), `${manualCase.id} UI hierarchy evidence must include ${statusPath}`);
    assert(result.evidence.includes(focusPath), `${manualCase.id} UI hierarchy evidence must include ${focusPath}`);
    assert(result.evidence.includes(activityPath), `${manualCase.id} UI hierarchy evidence must include ${activityPath}`);
  }
  if (manualCase.id === "native-runtime-responsiveness") {
    for (const label of ["recognition", "backup-import", "backup-export"]) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-runtime-responsiveness-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-runtime-responsiveness draft evidence must include ${label} native media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-runtime-responsiveness-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-runtime-responsiveness draft evidence must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-runtime-responsiveness-${label}`) &&
            evidencePath.endsWith("-gfxinfo.txt"),
        ),
        `native-runtime-responsiveness draft evidence must include ${label} gfxinfo performance evidence`,
      );
    }
    assert(
      result.evidence.some(
        (evidencePath) => evidencePath.startsWith(DEVICE_EVIDENCE_DIR) && evidencePath.endsWith("-gfxinfo.txt"),
      ),
      "native-runtime-responsiveness draft evidence must include gfxinfo performance evidence",
    );
  }
  if (manualCase.id === "native-pattern-generated-grid") {
    for (const label of GENERATED_GRID_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-pattern-generated-grid-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-pattern-generated-grid draft evidence must include ${label} native media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-pattern-generated-grid-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-pattern-generated-grid draft evidence must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-pattern-generated-grid draft capture commands must include ${label}`,
      );
    }
  }
  if (manualCase.id === "native-pattern-downloaded-webp") {
    for (const label of DOWNLOADED_WEBP_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-pattern-downloaded-webp-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-pattern-downloaded-webp draft evidence must include ${label} native media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-pattern-downloaded-webp-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-pattern-downloaded-webp draft evidence must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-pattern-downloaded-webp draft capture commands must include ${label}`,
      );
    }
  }
  if (manualCase.id === "native-excel-import") {
    for (const label of EXCEL_IMPORT_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-excel-import-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-excel-import draft evidence must include ${label} native media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-excel-import-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-excel-import draft evidence must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-excel-import draft capture commands must include ${label}`,
      );
    }
  }
  if (manualCase.id === "native-backup-import") {
    for (const label of BACKUP_IMPORT_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-backup-import-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-backup-import draft evidence must include ${label} native media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-backup-import-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-backup-import draft evidence must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-backup-import draft capture commands must include ${label}`,
      );
    }
  }
  if (manualCase.id === "native-export-share-sheets") {
    for (const label of EXPORT_SHARE_SHEET_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-export-share-sheets-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-export-share-sheets draft evidence must include ${label} native media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-export-share-sheets-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-export-share-sheets draft evidence must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-export-share-sheets draft capture commands must include ${label}`,
      );
    }
  }
  if (manualCase.id === "native-zoom-gesture") {
    for (const label of ZOOM_GESTURE_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-zoom-gesture-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-zoom-gesture draft evidence must include ${label} native media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(DEVICE_EVIDENCE_DIR) &&
            evidencePath.includes(`native-zoom-gesture-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-zoom-gesture draft evidence must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-zoom-gesture draft capture commands must include ${label}`,
      );
    }
  }
  return {
    id: manualCase.id,
    evidenceCount: result.evidence.length,
    baseEvidencePresent,
    caseSpecificEvidenceCount: result.evidence.filter((evidencePath) => evidencePath.includes(manualCase.id)).length,
  };
});
assert.equal(draftReport.passed, true, "native manual result draft report must pass");
assert.equal(
  draftReport.draft,
  nativeManualResultArtifacts.deviceDraft,
  "native manual result draft report path changed unexpectedly",
);
assert.equal(
  draftReport.template,
  nativeManualResultArtifacts.templateResults,
  "native manual result draft report template path changed unexpectedly",
);
assert.equal(
  draftReport.plan,
  "docs/test-cases/manual-native-plan.json",
  "native manual result draft report plan path changed unexpectedly",
);
assert.equal(draftReport.caseCount, plan.cases.length, "native manual result draft report case count mismatch");
assert.equal(draftReport.resultStatus.overallStatus, "pending", "native manual result draft report must stay pending");
assert.equal(
  draftReport.resultStatus.pending,
  plan.cases.length,
  "native manual result draft report must keep all cases pending",
);
for (const manualCase of plan.cases) {
  assert.deepEqual(
    draftReport.requiredEvidenceChecklist[manualCase.id],
    draftResultByCase.get(manualCase.id)?.requiredEvidenceChecklist,
    `${manualCase.id} draft report must expose the same required evidence checklist as the draft`,
  );
  assert.deepEqual(
    draftReport.requiredStepChecklist[manualCase.id],
    draftResultByCase.get(manualCase.id)?.requiredStepChecklist,
    `${manualCase.id} draft report must expose the same required step checklist as the draft`,
  );
  assert.deepEqual(
    draftReport.expectedResultChecklist[manualCase.id],
    draftResultByCase.get(manualCase.id)?.expectedResultChecklist,
    `${manualCase.id} draft report must expose the same expected result checklist as the draft`,
  );
  assert(
    draftReport.observations[manualCase.id]?.includes("Evidence reviewed"),
    `${manualCase.id} draft report observations must prompt for evidence reviewed summary`,
  );
  assert(
    draftReport.observations[manualCase.id]?.includes("Reviewed evidence files"),
    `${manualCase.id} draft report observations must prompt for reviewed evidence files`,
  );
  assert(
    draftReport.requiredOutcomeNotes[manualCase.id]?.length >= 2,
    `${manualCase.id} draft report must expose required outcome note prompts`,
  );
  assert.deepEqual(
    draftReport.captureCommands[manualCase.id],
    draftResultByCase.get(manualCase.id)?.captureCommands,
    `${manualCase.id} draft report must expose the same capture commands as the draft`,
  );
  assert.deepEqual(
    draftReport.evidence[manualCase.id],
    draftResultByCase.get(manualCase.id)?.evidence,
    `${manualCase.id} draft report must expose the same evidence paths as the draft`,
  );
  assert.equal(
    draftReport.evidenceCounts[manualCase.id],
    draftReport.evidence[manualCase.id]?.length,
    `${manualCase.id} draft report evidence count must match exposed evidence paths`,
  );
  const promptText = draftReport.requiredOutcomeNotes[manualCase.id].join("\n");
  for (const pattern of draftOutcomePromptPatterns[manualCase.id] ?? []) {
    assert(pattern.test(promptText), `${manualCase.id} draft report required outcome prompts are missing ${pattern}`);
  }
}
assert(
  /requiredOutcomeNotes are prompts for the human tester, not execution evidence/.test(draftReport.limitation) &&
    /requiredEvidenceChecklist/.test(draftReport.limitation) &&
    /requiredStepChecklist/.test(draftReport.limitation) &&
    /expectedResultChecklist/.test(draftReport.limitation) &&
    /must not be treated as completion evidence/.test(draftReport.limitation),
  "native manual result draft report limitation must keep completion boundary explicit",
);
assert.equal(evidenceGapsReport.passed, true, "native manual evidence gap report must pass");
assert.equal(evidenceGapsReport.plan, "docs/test-cases/manual-native-plan.json", "evidence gap report plan path changed");
assert.equal(
  evidenceGapsReport.draft,
  nativeManualResultArtifacts.deviceDraft,
  "evidence gap report draft path changed",
);
assert.equal(evidenceGapsReport.caseCount, plan.cases.length, "evidence gap report case count mismatch");
assert.equal(evidenceGapsReport.manualCasesStillRequired, true, "evidence gap report must keep manual cases required");
assert.equal(
  evidenceGapsReport.fixtureStaging.result,
  fixtureStagingReport.assessment.result,
  "evidence gap report fixture staging result mismatch",
);
assert.equal(
  evidenceGapsReport.appLaunchPrep.result,
  appLaunchPrepReport.assessment.result,
  "evidence gap report app launch prep result mismatch",
);
assert.equal(
  evidenceGapsReport.caseEvidenceCapture.result,
  caseEvidenceCaptureReport.assessment.result,
  "evidence gap report case capture result mismatch",
);
assert(evidenceGapsReport.totals.draftEvidence > 0, "evidence gap report must inspect draft evidence");
assert(
  evidenceGapsReport.totals.missingEvidence > 0,
  "evidence gap report must keep missing native/manual evidence explicit until device execution completes",
);
assert(evidenceGapsReport.totals.missingRequiredEvidence > 0, "evidence gap report must expose missing E prompts");
assert(evidenceGapsReport.totals.missingRequiredSteps > 0, "evidence gap report must expose missing S prompts");
assert(evidenceGapsReport.totals.missingExpectedResults > 0, "evidence gap report must expose missing R prompts");
assert.deepEqual(
  evidenceGapsReport.caseGaps.map((manualCase) => manualCase.id),
  plan.cases.map((manualCase) => manualCase.id),
  "evidence gap report must preserve case order",
);
for (const caseGap of evidenceGapsReport.caseGaps) {
  const manualCase = plan.cases.find((candidate) => candidate.id === caseGap.id);
  assert(manualCase, `${caseGap.id} evidence gap case is not in the plan`);
  assert.equal(
    caseGap.requiredEvidenceCount,
    manualCase.requiredEvidence.length,
    `${caseGap.id} evidence gap required evidence count mismatch`,
  );
  assert(caseGap.draftEvidenceCount >= caseGap.requiredEvidenceCount, `${caseGap.id} gap report draft evidence is too thin`);
  assert(caseGap.missingEvidenceCount >= 0, `${caseGap.id} gap report missing evidence count must be non-negative`);
  assert.equal(caseGap.resultDraftStatus, "pending", `${caseGap.id} gap report must keep draft result pending`);
  assert(
    caseGap.readyForResultEntry === "missing_evidence_files" ||
      caseGap.readyForResultEntry === "stale_app_source_evidence_needs_recapture" ||
      caseGap.readyForResultEntry === "needs_manual_observations_and_candidate_apply",
    `${caseGap.id} gap report result-entry readiness is unexpected`,
  );
  assert(
    caseGap.nextCaptureCommand.includes(`CASE_ID=${caseGap.id}`) &&
      caseGap.nextCaptureCommand.includes("npm run test:native-case-evidence"),
    `${caseGap.id} gap report must expose a next capture command`,
  );
  assert.equal(
    caseGap.notesTemplate,
    `${DEVICE_EVIDENCE_DIR}/${caseGap.id}-notes.template.txt`,
    `${caseGap.id} gap report notes template mismatch`,
  );
  assert.equal(
    caseGap.missingRequiredEvidence.length,
    manualCase.requiredEvidence.length,
    `${caseGap.id} gap report must expose every required evidence prompt`,
  );
  assert(
    caseGap.missingRequiredEvidence.every((item, index) => item.checklistItem.startsWith(`E${index + 1}: `)),
    `${caseGap.id} gap report required evidence prompts must keep E-number prefixes`,
  );
  assert.equal(
    caseGap.missingRequiredSteps.length,
    manualCase.steps.length,
    `${caseGap.id} gap report must expose every required step prompt`,
  );
  assert(
    caseGap.missingRequiredSteps.every((item, index) => item.checklistItem.startsWith(`S${index + 1}: `)),
    `${caseGap.id} gap report required step prompts must keep S-number prefixes`,
  );
  assert.equal(
    caseGap.missingExpectedResults.length,
    manualCase.expectedResults.length,
    `${caseGap.id} gap report must expose every expected result prompt`,
  );
  assert(
    caseGap.missingExpectedResults.every((item, index) => item.checklistItem.startsWith(`R${index + 1}: `)),
    `${caseGap.id} gap report expected result prompts must keep R-number prefixes`,
  );
}
assert(
  evidenceGapsReport.nextCommands.includes("npm run test:native-manual-evidence-gaps") &&
    evidenceGapsReport.nextCommands.includes(nativeManualResultArtifactCommands.placeholderApply),
  "evidence gap report must expose rerun and safe apply commands",
);
assert(
  /does not execute native picker/.test(evidenceGapsReport.limitation) &&
    /does not edit manual-native-results\.json/.test(evidenceGapsReport.limitation) &&
    /must not be treated as completion evidence/.test(evidenceGapsReport.limitation),
  "evidence gap report limitation must keep completion boundary explicit",
);
assert.equal(candidateInitReport.passed, true, "native manual candidate init report must pass");
assert.equal(
  candidateInitReport.skeleton,
  nativeManualResultArtifacts.completedCandidateSkeleton,
  "native manual candidate init skeleton path changed unexpectedly",
);
assert.equal(
  candidateInitReport.suggestedCandidate,
  nativeManualResultArtifacts.completedCandidate,
  "native manual candidate init suggested candidate path changed unexpectedly",
);
assert.equal(candidateInitReport.defaultCandidateExists, false, "candidate init verifier must not leave the real suggested candidate behind");
assert.equal(
  candidateInitReport.defaultSuggestedCandidateBlocked,
  true,
  "candidate init verifier must block the default suggested candidate until capture artifacts and notes exist",
);
assert.equal(
  candidateInitReport.defaultSuggestedCandidateBlockedReport.candidate,
  nativeManualResultArtifacts.completedCandidate,
  "candidate init verifier default-target rejection candidate mismatch",
);
assert(
  /requires all current native\/manual capture artifacts|requires canonical native\/manual notes|requires every required manual\/native case/.test(
    candidateInitReport.defaultSuggestedCandidateBlockedReport.rejectionReason,
  ),
  "candidate init verifier default-target rejection must explain the default-candidate gate",
);
assert.equal(candidateInitReport.overwriteRejected, true, "candidate init verifier must cover overwrite rejection");
assert(
  candidateInitReport.disallowedTargetCases.length >= 4 &&
    candidateInitReport.disallowedTargetCases.every((testCase) => testCase.exitCode !== 0),
  "candidate init verifier must reject unsafe target paths",
);
assert.equal(candidateInitReport.candidateSafety.skeletonOverallStatus, "pending", "candidate init verifier must preserve pending skeleton status");
assert.equal(
  candidateInitReport.candidateSafety.skeletonRequiredCaseCount,
  plan.cases.length,
  "candidate init verifier must preserve required native/manual case count",
);
assert.equal(
  candidateInitReport.candidateSafety.skeletonPendingCaseCount,
  plan.cases.length,
  "candidate init verifier must keep initialized skeleton cases pending",
);
assert(candidateInitReport.candidateSafety.skeletonTodoCount > plan.cases.length, "candidate init verifier must record unresolved TODO placeholders");
assert.deepEqual(
  {
    createdCandidateIsSkeletonCopy: candidateInitReport.candidateSafety.createdCandidateIsSkeletonCopy,
    requiresRealNativeExecution: candidateInitReport.candidateSafety.requiresRealNativeExecution,
    requiresTodoReplacement: candidateInitReport.candidateSafety.requiresTodoReplacement,
    requiresReadinessBeforeApply: candidateInitReport.candidateSafety.requiresReadinessBeforeApply,
    notCompletionEvidence: candidateInitReport.candidateSafety.notCompletionEvidence,
  },
  {
    createdCandidateIsSkeletonCopy: true,
    requiresRealNativeExecution: true,
    requiresTodoReplacement: true,
    requiresReadinessBeforeApply: true,
    notCompletionEvidence: true,
  },
  "candidate init verifier must expose safe candidate initialization flags",
);
assert.deepEqual(
  {
    isCompletionEvidence: candidateInitReport.completionBoundary.isCompletionEvidence,
    candidateInitOnly: candidateInitReport.completionBoundary.candidateInitOnly,
    createdCandidateIsPendingSkeleton: candidateInitReport.completionBoundary.createdCandidateIsPendingSkeleton,
    executesNativeManualCases: candidateInitReport.completionBoundary.executesNativeManualCases,
    collectsNativeEvidence: candidateInitReport.completionBoundary.collectsNativeEvidence,
    replacesTodoPlaceholders: candidateInitReport.completionBoundary.replacesTodoPlaceholders,
    validatesCandidateReadiness: candidateInitReport.completionBoundary.validatesCandidateReadiness,
    appliesCandidate: candidateInitReport.completionBoundary.appliesCandidate,
    editsLiveManualResults: candidateInitReport.completionBoundary.editsLiveManualResults,
    requiresRealNativeManualEvidence: candidateInitReport.completionBoundary.requiresRealNativeManualEvidence,
    requiresZeroBlockerCompletionAudit: candidateInitReport.completionBoundary.requiresZeroBlockerCompletionAudit,
  },
  {
    isCompletionEvidence: false,
    candidateInitOnly: true,
    createdCandidateIsPendingSkeleton: true,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    replacesTodoPlaceholders: false,
    validatesCandidateReadiness: false,
    appliesCandidate: false,
    editsLiveManualResults: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
  },
  "candidate init verifier must expose a structured non-completion boundary",
);
assert(
  /Candidate skeleton only/.test(candidateInitReport.candidateSafety.skeletonCompletionClaim) &&
    /not execution evidence/.test(candidateInitReport.candidateSafety.skeletonCompletionClaim) &&
    /must not be applied as-is/.test(candidateInitReport.candidateSafety.skeletonCompletionClaim),
  "candidate init verifier must keep skeleton completion claim explicit",
);
assert(
  /copies the pending TODO skeleton/.test(candidateInitReport.limitation) &&
    /refuses the explicit default suggested candidate until current native\/manual capture artifacts, canonical notes, and verified manual completion exist/.test(
      candidateInitReport.limitation,
    ) &&
    /refuses to overwrite/.test(candidateInitReport.limitation) &&
    /symlinks, hardlinks to protected sources, or directories/.test(candidateInitReport.limitation) &&
    /leaves the real suggested completed-candidate file absent/.test(candidateInitReport.limitation) &&
    /after real native\/manual capture artifacts and notes exist/.test(candidateInitReport.limitation),
  "candidate init limitation must keep initialization boundary explicit",
);
assert.equal(applyReport.passed, true, "native manual result apply report must pass");
assert.equal(applyReport.status, "not_requested", "native manual result apply report must stay no-op without a candidate");
assert.equal(applyReport.applied, false, "native manual result apply report must not apply without a candidate");
assert.equal(
  applyReport.target,
  nativeManualResultArtifacts.liveResults,
  "native manual result apply target changed unexpectedly",
);
assert(
  applyReport.validationCommand.includes(nativeManualResultArtifactCommands.candidatePlaceholderManualPlan) &&
    applyReport.applyCommand.includes(nativeManualResultArtifactCommands.candidatePlaceholderApply),
  "native manual result apply report must document the candidate validation commands",
);
assert(
  /only applies a tester-supplied candidate result file/.test(applyReport.limitation) &&
    /queue has no missing evidence/.test(applyReport.limitation) &&
    /rejects symlink or directory candidates, the generated template, device draft, candidate skeleton, candidate-init\/apply\/queue\/readiness report-shaped files, queue-incomplete candidates, and malformed manual summaries or result objects/.test(
      applyReport.limitation,
    ),
  "native manual result apply report limitation must keep the result write boundary explicit",
);
assert.equal(applyNegativeReport.passed, true, "native manual result apply negative report must pass");
assert.deepEqual(
  applyNegativeReport.cases.filter((caseResult) => !caseResult.passed),
  [],
  "native manual result apply negative cases must all pass",
);
const requiredApplyNegativeCases = [
  "reject-live-result-target",
  "reject-generated-draft-path",
  "reject-candidate-skeleton-path",
  "reject-template-path",
  "reject-apply-report-path",
  "reject-queue-report-path",
  "reject-candidate-init-report-path",
  "reject-readiness-report-path",
  "reject-copied-draft-placeholder",
  "reject-copied-template-placeholder",
  "reject-invalid-json-candidate",
  "reject-symlink-candidate",
  "reject-hardlink-candidate",
  "reject-directory-candidate",
  "reject-report-shape-candidate",
  "reject-missing-schema-version",
  "reject-wrong-schema-version",
  "reject-non-object-candidate",
  "reject-missing-summary-object",
  "reject-array-summary-object",
  "reject-non-object-summary",
  "reject-malformed-summary-object",
  "reject-summary-overall-status-mismatch",
  "reject-missing-summary-completion-claim",
  "reject-non-string-summary-tested-by",
  "reject-blank-summary-tested-by",
  "reject-summary-missing-passed-tester",
  "reject-summary-missing-passed-environment",
  "reject-passed-summary-blocked-language",
  "reject-passed-summary-missing-app-source-fingerprint",
  "reject-non-string-summary-execution-window",
  "reject-blank-summary-execution-window",
  "reject-malformed-summary-execution-window",
  "reject-reversed-summary-execution-window",
  "reject-non-string-summary-environment",
  "reject-empty-summary-environments",
  "reject-blank-summary-environment",
  "reject-missing-result-entries",
  "reject-empty-result-entries",
  "reject-non-array-result-entries",
  "reject-non-object-result-entry",
  "reject-missing-result-case-id",
  "reject-invalid-result-status",
  "reject-missing-result-tester",
  "reject-non-string-result-tester",
  "reject-blank-result-tester",
  "reject-missing-result-executed-at",
  "reject-non-string-result-executed-at",
  "reject-blank-result-executed-at",
  "reject-malformed-result-executed-at",
  "reject-result-executed-at-outside-summary-window",
  "reject-missing-result-environment",
  "reject-non-string-result-environment",
  "reject-blank-result-environment",
  "reject-missing-result-blocker-coverage",
  "reject-empty-result-blocker-coverage",
  "reject-non-string-result-blocker-coverage",
  "reject-missing-result-observations",
  "reject-non-string-result-observations",
  "reject-blank-result-observations",
  "reject-malformed-result-object",
  "reject-non-array-result-evidence",
  "reject-empty-result-evidence",
  "reject-non-string-result-evidence",
  "reject-duplicate-result-evidence",
  "reject-wrong-completion-blocker-coverage",
  "reject-pending-only-candidate",
  "block-valid-shaped-candidate-while-queue-has-missing-evidence",
  "block-valid-shaped-candidate-while-capture-manifest-has-missing-artifacts",
  "block-valid-shaped-candidate-while-capture-artifact-files-are-missing",
  "rollback-incomplete-candidate-with-complete-queue",
  "rollback-after-postcheck-failure",
  "reject-candidate-duplicate-case-with-complete-queue",
  "reject-candidate-unknown-case-with-complete-queue",
  "reject-passed-candidate-missing-execution-queue-evidence",
  "reject-passed-candidate-with-evidence-outside-execution-queue",
  "reject-passed-candidate-with-serial-mismatched-capture-evidence",
  "reject-passed-candidate-with-stale-app-source-fingerprint",
  "reject-passed-candidate-with-blocked-runtime-language",
  "reject-passed-candidate-with-blocked-runtime-environment",
  "reject-passed-candidate-with-missing-capture-commands",
  "reject-passed-candidate-with-duplicate-capture-command",
  "reject-passed-candidate-with-mismatched-capture-commands",
  "reject-passed-candidate-with-environment-missing-package",
  "reject-passed-candidate-with-invalid-capture-provenance",
  "reject-passed-candidate-with-missing-reviewed-evidence-path",
  "reject-passed-candidate-with-missing-reviewed-base-device-evidence-path",
  "reject-passed-candidate-with-reviewed-evidence-narrative-only",
  "reject-passed-candidate-with-missing-reviewed-notes-evidence-path",
  "reject-passed-candidate-with-undeclared-reviewed-evidence-path",
  "reject-passed-candidate-with-duplicate-reviewed-evidence-path",
  "reject-passed-candidate-with-duplicate-reviewed-evidence-section",
  "reject-passed-candidate-with-missing-evidence-review-summary",
  "reject-passed-candidate-with-thin-evidence-review-summary",
  "reject-passed-candidate-with-missing-notes-app-source-fingerprint",
  "reject-passed-candidate-with-missing-notes-app-source-fingerprint-files",
  "reject-passed-candidate-with-flat-screenshot-evidence",
  "reject-passed-candidate-with-invalid-video-evidence",
  "reject-passed-candidate-with-wrong-output-video-status-evidence",
  "reject-passed-candidate-with-serial-mismatch-video-status-evidence",
  "reject-passed-candidate-with-pull-serial-mismatch-video-status-evidence",
  "reject-passed-candidate-with-stale-video-status-evidence",
  "reject-passed-candidate-with-missing-human-review-native-screen-evidence",
  "reject-passed-candidate-with-missing-human-review-reviewed-web-report-evidence",
  "reject-passed-candidate-with-missing-human-review-account-export-ui-status-evidence",
  "reject-passed-candidate-with-invalid-gfxinfo-evidence",
  "reject-passed-candidate-with-invalid-ui-hierarchy-evidence",
  "reject-passed-candidate-with-invalid-device-props-evidence",
  "reject-passed-candidate-with-stale-base-screenshot-status-evidence",
  "reject-passed-candidate-with-stale-base-ui-hierarchy-status-evidence",
  "reject-passed-candidate-with-stale-case-screenshot-status-evidence",
  "reject-passed-candidate-with-wrong-output-case-screenshot-status-evidence",
  "reject-passed-candidate-with-serial-mismatch-case-screenshot-status-evidence",
  "reject-passed-candidate-with-wrong-app-foreground-evidence",
  "reject-passed-candidate-with-missing-foreground-focus-evidence",
  "reject-candidate-missing-required-case-with-complete-queue",
  "reject-missing-candidate",
];
assert.equal(
  applyNegativeReport.caseCount,
  requiredApplyNegativeCases.length,
  "native manual result apply negative report case count must match the required invalid-candidate list",
);
const actualApplyNegativeCases = new Set(applyNegativeReport.cases.map((caseResult) => caseResult.id));
for (const requiredCase of requiredApplyNegativeCases) {
  assert(actualApplyNegativeCases.has(requiredCase), `native manual result apply negative report must include ${requiredCase}`);
}
assert.equal(
  applyNegativeReport.finalApplyReport,
  "docs/test-cases/native-manual-result-apply-report.json",
  "native manual result apply negative report must reset the no-op apply report",
);
assert(
  /rejects live, template, generated-draft, candidate-skeleton, candidate-init\/apply\/queue\/readiness report path, copied-placeholder, invalid-JSON, symlink, hardlink-to-disallowed-source, directory, report-shaped, missing or wrong schema version, non-object candidate, missing or non-object summary, missing or non-array result entries, malformed-summary, blank-summary, malformed-result/.test(
    applyNegativeReport.limitation,
  ) &&
    /blank-result-tester/.test(applyNegativeReport.limitation) &&
    /blank-result-executedAt/.test(applyNegativeReport.limitation) &&
    /blank-result-environment/.test(applyNegativeReport.limitation) &&
    /blank-result-observations/.test(applyNegativeReport.limitation) &&
    /wrong completion blocker coverage, pending-only, duplicate-case, unknown-case, missing-required-case/.test(
      applyNegativeReport.limitation,
    ) &&
    /passed evidence missing required native\/manual execution queue artifacts/.test(applyNegativeReport.limitation) &&
    /passed evidence outside the native\/manual execution queue/.test(applyNegativeReport.limitation) &&
    /passed capture evidence with mismatched adb serials/.test(applyNegativeReport.limitation) &&
    /passed evidence with stale app source fingerprints/.test(applyNegativeReport.limitation) &&
    /passed evidence with blocked runtime language/.test(applyNegativeReport.limitation) &&
    /passed evidence with missing capture commands/.test(applyNegativeReport.limitation) &&
    /passed evidence with duplicate capture commands/.test(applyNegativeReport.limitation) &&
    /passed evidence with mismatched capture commands/.test(applyNegativeReport.limitation) &&
    /passed evidence with environment missing app package/.test(applyNegativeReport.limitation) &&
    /passed invalid capture provenance evidence/.test(applyNegativeReport.limitation) &&
    /passed evidence with missing reviewed evidence files/.test(applyNegativeReport.limitation) &&
    /passed evidence with missing reviewed base device evidence files/.test(applyNegativeReport.limitation) &&
    /passed evidence with reviewed evidence mentioned only in notes prose/.test(applyNegativeReport.limitation) &&
    /passed evidence with missing reviewed notes evidence files/.test(applyNegativeReport.limitation) &&
    /passed evidence with undeclared reviewed evidence files/.test(applyNegativeReport.limitation) &&
    /duplicate result evidence paths/.test(applyNegativeReport.limitation) &&
    /passed evidence with duplicate reviewed evidence file paths/.test(applyNegativeReport.limitation) &&
    /passed evidence with duplicate reviewed evidence sections/.test(applyNegativeReport.limitation) &&
    /passed evidence with missing evidence review summary/.test(applyNegativeReport.limitation) &&
    /passed evidence with thin evidence review summary/.test(applyNegativeReport.limitation) &&
    /passed evidence with missing notes app source fingerprint/.test(applyNegativeReport.limitation) &&
    /passed flat screenshot evidence/.test(applyNegativeReport.limitation) &&
    /passed invalid video evidence/.test(applyNegativeReport.limitation) &&
    /passed wrong output video status evidence/.test(applyNegativeReport.limitation) &&
    /passed serial mismatch video status evidence/.test(applyNegativeReport.limitation) &&
    /passed pull serial mismatch video status evidence/.test(applyNegativeReport.limitation) &&
    /passed stale video status evidence/.test(applyNegativeReport.limitation) &&
    /passed missing human review native screen evidence/.test(applyNegativeReport.limitation) &&
    /passed human review notes missing reviewed Web report evidence/.test(applyNegativeReport.limitation) &&
    /passed missing human review account\/export UI status evidence/.test(applyNegativeReport.limitation) &&
    /passed invalid gfxinfo evidence/.test(applyNegativeReport.limitation) &&
    /passed invalid UI hierarchy evidence/.test(applyNegativeReport.limitation) &&
    /passed invalid device props evidence/.test(applyNegativeReport.limitation) &&
    /passed stale base screenshot status evidence/.test(applyNegativeReport.limitation) &&
    /passed stale base UI hierarchy status evidence/.test(applyNegativeReport.limitation) &&
    /passed stale case screenshot status evidence/.test(applyNegativeReport.limitation) &&
    /passed wrong output case screenshot status evidence/.test(applyNegativeReport.limitation) &&
    /passed serial mismatch case screenshot status evidence/.test(applyNegativeReport.limitation) &&
    /passed wrong app foreground evidence/.test(applyNegativeReport.limitation) &&
    /passed missing foreground focus evidence/.test(applyNegativeReport.limitation) &&
    /queue-incomplete, capture-manifest-incomplete, capture-artifact-file-missing, incomplete, and missing candidates/.test(
      applyNegativeReport.limitation,
    ) &&
    /rolls back incomplete candidates plus post-apply verification failures/.test(applyNegativeReport.limitation) &&
    /without modifying manual-native-results\.json/.test(applyNegativeReport.limitation),
  "native manual result apply negative limitation must keep invalid-candidate boundary explicit",
);
assert.equal(fixtureStagingReport.passed, true, "native fixture staging report must pass");
assert.equal(
  fixtureStagingReport.deviceDirectory,
  "/sdcard/Download/bead-count-test-fixtures",
  "native fixture staging device directory changed unexpectedly",
);
assert.equal(fixtureStagingReport.localFixtures.length, 15, "native fixture staging must list required picker fixtures");
assert(
  fixtureStagingReport.localFixtures.every((fixture) => fixture.present && fixture.bytes > 0),
  "native fixture staging local fixtures must exist",
);
assert.equal(
  fixtureStagingReport.manualCasesStillRequired,
  true,
  "native fixture staging must not replace manual native cases",
);
assert(
  /does not execute native picker/.test(fixtureStagingReport.limitation),
  "native fixture staging limitation must keep manual execution gap explicit",
);
assert.equal(appLaunchPrepReport.passed, true, "native app launch prep report must pass");
assert.equal(appLaunchPrepReport.app.packageName, "com.anonymous.bead_count", "native app launch prep package changed unexpectedly");
assert.equal(
  appLaunchPrepReport.app.mainActivity,
  "com.anonymous.bead_count/.MainActivity",
  "native app launch prep activity changed unexpectedly",
);
assert(appLaunchPrepReport.apk.path.length > 0, "native app launch prep report must expose APK path");
if (appLaunchPrepReport.status === "launched") {
  assert.equal(appLaunchPrepReport.assessment.launchReady, true, "launched native app prep must be ready");
  assert.equal(appLaunchPrepReport.app.packageInstalled, true, "launched native app prep must install package");
  assert.equal(appLaunchPrepReport.app.mainActivityForeground, true, "launched native app prep must foreground app");
} else {
  assert.equal(appLaunchPrepReport.assessment.launchReady, false, "blocked native app prep must not be ready");
}
assert.equal(
  appLaunchPrepReport.manualCasesStillRequired,
  true,
  "native app launch prep must not replace manual native cases",
);
assert.equal(appLaunchPrepReport.completionBoundary.isCompletionEvidence, false, "native app launch prep must not be completion evidence");
assert.equal(appLaunchPrepReport.completionBoundary.launchPrepOnly, true, "native app launch prep must be marked as launch prep only");
assert.equal(appLaunchPrepReport.completionBoundary.collectsNativeEvidence, false, "native app launch prep must not claim native/manual case evidence");
assert.equal(appLaunchPrepReport.completionBoundary.executesNativeManualCases, false, "native app launch prep must not claim native/manual case execution");
assert.equal(appLaunchPrepReport.completionBoundary.createsOrAppliesCompletedCandidate, false, "native app launch prep must not create or apply result candidates");
assert.equal(appLaunchPrepReport.completionBoundary.editsLiveManualResults, false, "native app launch prep must not edit live manual results");
assert.equal(
  appLaunchPrepReport.completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "native app launch prep must require final zero-blocker completion audit",
);
assert(
  /does not execute native picker/.test(appLaunchPrepReport.limitation) &&
    /must not be treated as completion evidence/.test(appLaunchPrepReport.limitation),
  "native app launch prep limitation must keep manual execution gap explicit",
);
assert.equal(caseEvidenceCaptureReport.passed, true, "native case evidence capture report must pass");
assert.equal(
  caseEvidenceCaptureReport.plan,
  "docs/test-cases/manual-native-plan.json",
  "native case evidence capture report plan path changed unexpectedly",
);
assert.equal(
  caseEvidenceCaptureReport.caseCount,
  plan.cases.length,
  "native case evidence capture report case count mismatch",
);
assert.equal(
  caseEvidenceCaptureReport.manualCasesStillRequired,
  true,
  "native case evidence capture must not replace manual native cases",
);
assert(
  /does not execute native picker/.test(caseEvidenceCaptureReport.limitation) &&
    /never marks manual-native-results\.json cases as passed/.test(caseEvidenceCaptureReport.limitation),
  "native case evidence capture limitation must keep manual execution gap explicit",
);
for (const manualCase of plan.cases) {
  assert(
    caseEvidenceCaptureReport.commandExamples[manualCase.id]?.includes(`CASE_ID=${manualCase.id}`),
    `${manualCase.id} must have a native case evidence capture command example`,
  );
  assert(
    caseEvidenceCaptureReport.commandExamples[manualCase.id]?.includes("npm run test:native-case-evidence"),
    `${manualCase.id} native case evidence command must use the npm script`,
  );
  assert.deepEqual(
    caseEvidenceCaptureReport.captureCommands[manualCase.id],
    draftResultByCase.get(manualCase.id)?.captureCommands,
    `${manualCase.id} native case evidence capture commands must match the generated draft`,
  );
  assert(
    caseEvidenceCaptureReport.captureCommands[manualCase.id]?.includes(caseEvidenceCaptureReport.commandExamples[manualCase.id]),
    `${manualCase.id} native case evidence command example must come from the full command list`,
  );
  assert(
    caseEvidenceCaptureReport.notesTemplates[manualCase.id]?.includes(`${manualCase.id}`),
    `${manualCase.id} must have a native case notes template path or placeholder`,
  );
  assert(
    caseEvidenceCaptureReport.notesTemplates[manualCase.id]?.startsWith(`${DEVICE_EVIDENCE_DIR}/`),
    `${manualCase.id} native case notes template must be repo-relative`,
  );
  assert(
    caseEvidenceCaptureReport.notesTemplates[manualCase.id]?.endsWith(`${manualCase.id}-notes.template.txt`),
    `${manualCase.id} native case notes template must stay separate from passed notes evidence`,
  );
  assert(
    existsInRepo(caseEvidenceCaptureReport.notesTemplates[manualCase.id]),
    `${manualCase.id} native case notes template must exist`,
  );
  const templateText = readFileSync(path.join(process.cwd(), caseEvidenceCaptureReport.notesTemplates[manualCase.id]), "utf8");
  assert(templateText.includes("Evidence reviewed:"), `${manualCase.id} native case notes template must include evidence reviewed summary`);
  assert(templateText.includes("Reviewed evidence files:"), `${manualCase.id} native case notes template must include reviewed evidence section`);
  assert(templateText.includes("ISO timestamp"), `${manualCase.id} native case notes template must request an ISO-like execution timestamp`);
  assert(templateText.includes("Android OS version"), `${manualCase.id} native case notes template must request native OS version`);
  assert(templateText.includes("SDK level"), `${manualCase.id} native case notes template must request native SDK level`);
  assert(templateText.includes("adb serial"), `${manualCase.id} native case notes template must request adb serial`);
  assert(
    templateText.includes("app package com.anonymous.bead_count"),
    `${manualCase.id} native case notes template must request the app package name`,
  );
  assert(
    templateText.includes("App build/source revision:"),
    `${manualCase.id} native case notes template must request app build/source revision`,
  );
  assert(
    templateText.includes("App source fingerprint:"),
    `${manualCase.id} native case notes template must request app source fingerprint`,
  );
  assert(
    templateText.includes(`App source fingerprint: ${manualPlanReport.appSourceFingerprint.value}`),
    `${manualCase.id} native case notes template must include the current app source fingerprint`,
  );
  assert(
    templateText.includes("current value from docs/test-cases/manual-native-plan-report.json"),
    `${manualCase.id} native case notes template must name the fingerprint source report`,
  );
  assert(templateText.includes("Q1:"), `${manualCase.id} native case notes template must include Q-numbered outcome-note prompts`);
}

const connectedDeviceRunbookSummary = {
  status: nextActionsReport.recommendedSequence[0].rerunGate.shouldRepeatBlockedNativeAttempts ? "ready" : "blocked",
  phaseCount: nextActionsReport.recommendedSession.commands.length,
  commandCount: nextActionsReport.recommendedSession.commands.length,
  requiresConnectedDeviceCommandCount: nextActionsReport.recommendedSession.commands.filter(
    (command) => command.requiresConnectedDevice,
  ).length,
  recommendedConnectedDeviceSequence: nextActionsReport.recommendedSession.recommendedConnectedDeviceSequence,
  preflightCommand: nextActionsReport.recommendedSession.preflightCommand,
  guardedAllInOneCommand: nextActionsReport.recommendedSession.guardedAllInOneCommand,
  captureFilterConsistency: nextActionsReport.recommendedSession.captureFilterConsistency,
  captureProvenanceChecklist: nextActionsReport.recommendedSession.captureProvenanceChecklist,
  resultEntryChecklist: nextActionsReport.recommendedSession.resultEntryChecklist,
  staleSourceOnlyCapture: nextActionsReport.recommendedSession.staleSourceOnlyCapture,
  staleAppSourceRecoveryInstructionCount: nextActionsReport.totals.staleAppSourceFingerprintRecoveryInstructions.length,
  staleAppSourceRecoveryInstructions: nextActionsReport.totals.staleAppSourceFingerprintRecoveryInstructions,
  candidateInitialization: nextActionsReport.recommendedSession.candidateInitialization,
  completionBoundary: nextActionsReport.recommendedSession.resultEntryCompletionBoundary,
  isCompletionEvidence: false,
  limitation: nextActionsReport.recommendedSession.limitation,
};
assert.deepEqual(
  connectedDeviceRunbookSummary.recommendedConnectedDeviceSequence,
  nextActionsReport.recommendedSession.recommendedConnectedDeviceSequence,
  "connected-device runbook summary must mirror next-actions recommended session order",
);
assert.equal(
  connectedDeviceRunbookSummary.completionBoundary.isCompletionEvidence,
  false,
  "connected-device runbook summary must preserve the non-completion-evidence boundary",
);
assert(
  runbook.includes(connectedDeviceRunbookSummary.guardedAllInOneCommand) &&
    runbook.includes(connectedDeviceRunbookSummary.preflightCommand),
  "connected-device runbook summary commands must be present in the markdown runbook",
);

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  runbook: path.relative(process.cwd(), RUNBOOK_PATH),
  plan: path.relative(process.cwd(), PLAN_PATH),
  manualPlanReport: manualPlanReportGate,
  caseCount: plan.cases.length,
  fixtureCount: plan.fixtures.length,
  categories,
  caseCoverage,
  verifiedReferences: {
    files: requiredFiles,
    fixturePaths: plan.fixtures.filter((fixture) => fixture.required).map((fixture) => fixture.path),
    commands: requiredCommands,
  },
  fixtureStaging: {
    file: path.relative(process.cwd(), FIXTURE_STAGING_REPORT_PATH),
    deviceDirectory: fixtureStagingReport.deviceDirectory,
    fixturesReadyOnDevice: fixtureStagingReport.assessment.fixturesReadyOnDevice,
    result: fixtureStagingReport.assessment.result,
  },
  appLaunchPrep: {
    file: path.relative(process.cwd(), APP_LAUNCH_PREP_REPORT_PATH),
    apkPath: appLaunchPrepReport.apk.path,
    status: appLaunchPrepReport.status,
    launchReady: appLaunchPrepReport.assessment.launchReady,
    result: appLaunchPrepReport.assessment.result,
  },
  caseEvidenceCapture: {
    file: path.relative(process.cwd(), CASE_EVIDENCE_CAPTURE_REPORT_PATH),
    status: caseEvidenceCaptureReport.status,
    result: caseEvidenceCaptureReport.assessment.result,
    commandExamples: caseEvidenceCaptureReport.commandExamples,
    captureCommands: caseEvidenceCaptureReport.captureCommands,
    notesTemplates: caseEvidenceCaptureReport.notesTemplates,
    capturedArtifacts: caseEvidenceCaptureReport.capturedArtifacts,
  },
  draft: {
    file: path.relative(process.cwd(), DRAFT_PATH),
    report: path.relative(process.cwd(), DRAFT_REPORT_PATH),
    pending: draft.results.length,
    evidenceCounts: draftReport.evidenceCounts,
    captureCommands: draftReport.captureCommands,
    requiredEvidenceChecklist: draftReport.requiredEvidenceChecklist,
    requiredStepChecklist: draftReport.requiredStepChecklist,
    expectedResultChecklist: draftReport.expectedResultChecklist,
    requiredOutcomeNotes: draftReport.requiredOutcomeNotes,
    observations: draftReport.observations,
    evidenceCoverage: draftEvidenceCoverage,
  },
  resultEntryChecklist: {
    file: path.relative(process.cwd(), RESULT_ENTRY_CHECKLIST_PATH),
    report: path.relative(process.cwd(), RESULT_ENTRY_CHECKLIST_REPORT_PATH),
    command: "npm run test:native-manual-result-entry-checklist",
    completionBoundary: resultEntryChecklistReport.completionBoundary,
  },
  evidenceGaps: {
    file: path.relative(process.cwd(), EVIDENCE_GAPS_REPORT_PATH),
    status: evidenceGapsReport.status,
    missingEvidence: evidenceGapsReport.totals.missingEvidence,
    caseCount: evidenceGapsReport.caseCount,
    nextCommands: evidenceGapsReport.nextCommands,
    manualCasesStillRequired: evidenceGapsReport.manualCasesStillRequired,
  },
  connectedDeviceRunbookSummary,
  rerunGate: nextActionsReport.recommendedSequence[0].rerunGate,
  nativeTargetSignalWaitReport: {
    file: path.relative(process.cwd(), NATIVE_TARGET_SIGNAL_WAIT_REPORT_PATH),
    savedStatus: nativeTargetSignalWaitReport.status,
    currentRun: nativeTargetSignalWaitReport.currentRun,
    preservedLatestRun: nativeTargetSignalWaitReport.preservedLatestRun ?? null,
    isCompletionEvidence: false,
    limitation:
      "Saved native-target wait status is historical gate context only. The current wait run controls whether native/manual execution may resume and is not completion evidence.",
  },
  apply: {
    candidateInitReport: path.relative(process.cwd(), CANDIDATE_INIT_REPORT_PATH),
    file: path.relative(process.cwd(), APPLY_REPORT_PATH),
    readinessReport: "docs/test-cases/native-manual-result-readiness-report.json",
    readinessNegativeReport: "docs/test-cases/native-manual-result-readiness-negative-report.json",
    negativeReport: path.relative(process.cwd(), APPLY_NEGATIVE_REPORT_PATH),
    negativeCaseCount: applyNegativeReport.caseCount,
    status: applyReport.status,
    applied: applyReport.applied,
    target: applyReport.target,
  },
  limitation:
    "This verifier checks that the real-device manual runbook stays synchronized with the manual/native plan and preserves the manual execution boundary. It does not execute native picker, share-sheet, gesture, responsiveness, or visual-review cases.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native manual runbook verification passed: ${plan.cases.length} cases documented.`);
