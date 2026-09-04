import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nativeManualCompletionBlockedUntil } from "./nativeManualCompletionBoundary";
import { nativeManualResultArtifactCommands, nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

const NATIVE_HOST_CAPABILITY_COMMAND = "npm run test:native-host-capability";
const NATIVE_HOST_CAPABILITY_REPORT = "docs/test-cases/native-host-capability-report.json";
const FINALIZE_SESSION_COMMAND = nativeManualResultArtifactCommands.placeholderSessionFinalize;
const ALL_IN_ONE_SESSION_COMMAND = nativeManualResultArtifactCommands.placeholderSessionAllInOne;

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

type NativeTargetUnblockStep = {
  id: string;
  action: string;
  command: string;
  evidence: string;
  executableNow: boolean;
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

type CaseNextStepSummary = {
  caseCount: number;
  blockedCaseCount: number;
  readyCaseCount: number;
  candidateCheckStatus: string;
  completionEvidence: boolean;
  rows: Array<{
    id: string;
    category: string;
    readyForResultEntry: string;
    nextCaptureCommand: string;
    canonicalNotesFile: string;
    candidateCheckStatus: string;
    candidateBlockedWhileCaseReports: string;
    candidateCheckBlockedReason: string;
    captureManifestInvalidArtifactCount: number;
    requiredFieldCount: number;
    evidenceToListCount: number;
  }>;
};

type ManualCase = {
  id: string;
  category: string;
  title: string;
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

type FingerprintEvidence = {
  path: string;
  kind: string;
  fingerprints: string[];
  current: boolean;
};

type MissingEvidenceFile = {
  caseId: string;
  path: string;
  kind: string;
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

type RecommendedSession = {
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
  optionalContinuousCaptureCommand: string;
  guardedAllInOneCommand: string;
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

type ConnectedDeviceQuickStart = {
  title: string;
  steps: string[];
  rerunGuard: string;
};

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-handoff-report.json");
const MARKDOWN_OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-handoff.md");
const HANDOFF_REPORT_ARTIFACT = "docs/test-cases/native-manual-handoff-report.json";
const HANDOFF_MARKDOWN_ARTIFACT = "docs/test-cases/native-manual-handoff.md";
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
const BASE_DEVICE_EVIDENCE = [
  `${DEVICE_EVIDENCE_DIR}/adb-devices.txt`,
  `${DEVICE_EVIDENCE_DIR}/device-props.txt`,
  `${DEVICE_EVIDENCE_DIR}/screenshot-status.txt`,
  `${DEVICE_EVIDENCE_DIR}/current-screen.png`,
  `${DEVICE_EVIDENCE_DIR}/ui-hierarchy-status.txt`,
  `${DEVICE_EVIDENCE_DIR}/current-ui.xml`,
] as const;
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
const REQUIRED_APPLY_NEGATIVE_CASES = [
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
  "reject-candidate-missing-required-case-with-complete-queue",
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
  "reject-missing-candidate",
] as const;
const REQUIRED_READINESS_NEGATIVE_CASES = [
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
  "reject-incomplete-candidate-with-complete-queue",
  "reject-candidate-duplicate-case-with-complete-queue",
  "reject-candidate-unknown-case-with-complete-queue",
  "reject-candidate-missing-required-case-with-complete-queue",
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
  "reject-missing-candidate",
] as const;
const sourceSnapshotPaths = [
  "scripts/verify-native-manual-handoff.ts",
  "scripts/stableGeneratedReport.ts",
  "package.json",
  "scripts/verify-local-audit.ts",
  "scripts/verify-completion-audit.ts",
  "scripts/verify-native-target-handoff-consistency.ts",
  "scripts/verify-interactive-accessibility.ts",
  "scripts/verify-test-evidence-integrity.ts",
  "scripts/verify-disabled-state-consistency.ts",
  "scripts/verify-text-input-disabled-consistency.ts",
  "scripts/verify-manual-plan.ts",
  "scripts/generate-native-manual-result-draft.ts",
  "scripts/native-manual-prompts.ts",
  "scripts/verify-native-manual-evidence-gaps.ts",
  "scripts/verify-native-manual-execution-queue.ts",
  "scripts/verify-native-manual-result-entry-checklist.ts",
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/verify-native-manual-result-readiness-negative.ts",
  "scripts/init-native-manual-result-candidate.ts",
  "scripts/verify-native-manual-result-candidate-init.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-manual-runbook.md",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-manual-session-preflight-report.json",
  nativeManualResultArtifacts.deviceDraft,
] as const;

const repoPath = (relativePath: string) => path.join(process.cwd(), relativePath);
const readText = (relativePath: string) => readFileSync(repoPath(relativePath), "utf8");
const readJson = <T>(relativePath: string) => JSON.parse(readText(relativePath)) as T;
const existsInRepo = (relativePath: string) => existsSync(repoPath(relativePath));
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(repoPath(relativePath))).digest("hex");
const buildAppSourceFingerprint = () => {
  const hash = createHash("sha256");
  for (const relativePath of APP_SOURCE_FINGERPRINT_FILES) {
    hash.update(`${relativePath}\0`);
    hash.update(readFileSync(repoPath(relativePath)));
    hash.update("\0");
  }
  return {
    algorithm: "sha256" as const,
    value: hash.digest("hex"),
    files: [...APP_SOURCE_FINGERPRINT_FILES],
  };
};
const buildSourceSnapshots = (): SourceSnapshot[] =>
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
const requireFile = (relativePath: string) => {
  assert(existsInRepo(relativePath), `${relativePath} is missing`);
  assert(statSync(repoPath(relativePath)).isFile(), `${relativePath} must be a file`);
  assert(statSync(repoPath(relativePath)).size > 0, `${relativePath} must not be empty`);
};
const assertSameOrderedIds = (label: string, actualIds: string[]) => {
  assert.deepEqual(actualIds, [...REQUIRED_CASE_IDS], `${label} must keep the required case order`);
};
const captureLabelFromCommand = (command: string) => {
  const match = command.match(/(?:^|\s)CAPTURE_LABEL=([^\s]+)/);
  assert(match, `capture command must include CAPTURE_LABEL: ${command}`);
  return match[1];
};
const fillCaptureFilterCommand = (template: string, caseId: string, label: string) =>
  template.split("<case-id>").join(caseId).split("<label>").join(label);

for (const relativePath of sourceSnapshotPaths) {
  requireFile(relativePath);
}

const packageJson = readJson<{ scripts: Record<string, string> }>("package.json");
const plan = readJson<ManualPlan>("docs/test-cases/manual-native-plan.json");
const manualPlanReport = readJson<ManualPlanReport>("docs/test-cases/manual-native-plan-report.json");
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const manualPlanReportGate: ManualPlanReportGate = {
  path: "docs/test-cases/manual-native-plan-report.json",
  appSourceFingerprint: manualPlanReport.appSourceFingerprint,
  appSourceFingerprintCurrent: JSON.stringify(manualPlanReport.appSourceFingerprint) === JSON.stringify(currentAppSourceFingerprint),
  sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
};
const runbook = readText("docs/test-cases/native-manual-runbook.md");
const localAuditSource = readText("scripts/verify-local-audit.ts");
const completionAuditSource = readText("scripts/verify-completion-audit.ts");
const draftSource = readText("scripts/generate-native-manual-result-draft.ts");
const applySource = readText("scripts/apply-native-manual-results.ts");
const runbookReport = readJson<{
  passed: boolean;
  plan: string;
  caseCount: number;
  fixtureCount: number;
  categories: string[];
  caseCoverage: Array<{ id: string; category: string; fixtureCount: number; requiredEvidenceCount: number }>;
  verifiedReferences: { files: string[]; fixturePaths: string[]; commands: string[] };
  fixtureStaging: { file: string; deviceDirectory: string; fixturesReadyOnDevice: boolean; result: string };
  appLaunchPrep: { file: string; status: string; launchReady: boolean; result: string };
  caseEvidenceCapture: {
    file: string;
    status: string;
    result: string;
    commandExamples: Record<string, string>;
    captureCommands: Record<string, string[]>;
    notesTemplates: Record<string, string>;
    capturedArtifacts: Record<string, string>;
  };
  draft: { evidenceCoverage: Array<{ id: string; evidenceCount: number; baseEvidencePresent: boolean; caseSpecificEvidenceCount: number }> };
  resultEntryChecklist: {
    file: string;
    report: string;
    command: string;
  };
  evidenceGaps: {
    file: string;
    status: string;
    missingEvidence: number;
    caseCount: number;
    nextCommands: string[];
    manualCasesStillRequired: boolean;
  };
  rerunGate: NativeRerunGate;
  apply: {
    candidateInitReport: string;
    file: string;
    negativeReport: string;
    negativeCaseCount: number;
    status: string;
    applied: boolean;
    target: string;
  };
  limitation: string;
}>("docs/test-cases/native-manual-runbook-report.json");
const nextActionsReport = readJson<{
  passed: boolean;
  totals: {
    missingEvidence: number;
    missingEvidenceFiles: MissingEvidenceFile[];
    staleAppSourceFingerprintRecoveryInstructions: StaleAppSourceFingerprintRecoveryInstruction[];
  };
  recommendedSession: RecommendedSession;
  recommendedSequence: [
    {
      phase: "connect-target";
      status: string;
      detail: string;
      recommendedAdbCommand: string;
      recommendedAdbCommandSource: string;
      fallbackAdbCommand: string;
      fallbackAdbCommandSource: string;
      diagnosticAdbCommand: string;
      hostCapabilityCommand: string;
      hostCapabilityReport: string;
      hostCapability: HostCapabilitySummary;
      rerunGate: NativeRerunGate;
      unblockSequence: NativeTargetUnblockStep[];
    },
    ...unknown[],
  ];
}>("docs/test-cases/native-manual-next-actions-report.json");
const executionQueueReport = readJson<{
  passed: boolean;
  status: string;
  allCaptureCommands: string[];
  captureEvidenceManifest: Record<
    string,
    Array<{
      command: string;
      label: string;
      expectedArtifacts: string[];
      presentArtifacts: string[];
      missingArtifacts: string[];
      ready: boolean;
    }>
  >;
  nextActions: Array<{
    id: string;
    allCaptureCommands: string[];
    captureEvidenceManifest: Array<{
      command: string;
      label: string;
      expectedArtifacts: string[];
      presentArtifacts: string[];
      missingArtifacts: string[];
      ready: boolean;
    }>;
    nextCaptureCommand: string;
    notesTemplate: string;
    readyForResultEntry: string;
    candidateCheckStatus: string;
    candidateBlockedWhileCaseReports: string;
    candidateCheckBlockedReason: string;
    resultEntry: {
      canonicalNotesFile: string;
    };
  }>;
}>("docs/test-cases/native-manual-execution-queue-report.json");
const sessionPreflightReport = readJson<{
  passed: boolean;
  status: string;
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
  resultCandidateSafety: {
    candidateCheckStatus: string;
    candidateCheckBlockedReason: string;
    caseReadinessBlockerCount: number;
    caseReadinessBlockers: Array<{
      id: string;
      readyForResultEntry: string;
      candidateCheckStatus: string;
      candidateBlockedWhileCaseReports: string;
      candidateCheckBlockedReason: string;
      canonicalNotesFile: string;
    }>;
  };
  dependencyReports: {
    sessionScript: {
      rerunGateExecutionBlockChecks: Array<{
        name: string;
        phase: "prepare" | "capture-preflight" | "capture-interactive" | "capture-continuous";
        skipped: boolean;
        exitCode: number | null;
        stderrIncludesClosedGateReason: boolean;
        stoppedBeforePhaseWork: boolean;
        acceptableNewSignalsPrinted: boolean;
      }>;
    };
  };
}>("docs/test-cases/native-manual-session-preflight-report.json");
const draft = readJson<{
  schemaVersion: number;
  summary: { overallStatus: string; completionClaim: string };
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
}>(nativeManualResultArtifacts.deviceDraft);
const draftReport = readJson<{
  passed: boolean;
  draft: string;
  plan: string;
  caseCount: number;
  resultStatus: { overallStatus: string; passed: number; pending: number; blocked: number; failed: number };
  evidenceCounts: Record<string, number>;
  evidence: Record<string, string[]>;
  captureCommands: Record<string, string[]>;
  requiredEvidenceChecklist: Record<string, string[]>;
  requiredStepChecklist: Record<string, string[]>;
  expectedResultChecklist: Record<string, string[]>;
  requiredOutcomeNotes: Record<string, string[]>;
  observations: Record<string, string>;
  completionBoundary: CompletionBoundary;
  limitation: string;
}>("docs/test-cases/native-manual-result-draft-report.json");
const evidenceGapsReport = readJson<{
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
  fixtureStaging: { result: string };
  appLaunchPrep: { result: string };
  caseEvidenceCapture: {
    result: string;
    commandExamples: Record<string, string>;
    captureCommands: Record<string, string[]>;
    notesTemplates: Record<string, string>;
  };
  caseGaps: Array<{
    id: string;
    requiredEvidenceCount: number;
    draftEvidenceCount: number;
    missingEvidenceCount: number;
    appSourceFingerprintEvidence: {
      currentFingerprint: string;
      evidenceWithFingerprintCount: number;
      currentEvidenceCount: number;
      staleEvidenceCount: number;
      currentEvidence: FingerprintEvidence[];
      staleEvidence: FingerprintEvidence[];
    };
    missingRequiredEvidence: Array<{ checklistItem: string; status: string }>;
    missingRequiredSteps: Array<{ checklistItem: string; status: string }>;
    missingExpectedResults: Array<{ checklistItem: string; status: string }>;
    missingRequiredOutcomeNotes: Array<{ checklistItem: string; status: string }>;
    missingEvidence: Array<{ path: string; kind: string }>;
    nextCaptureCommand: string;
    notesTemplate: string;
    resultDraftStatus: string;
    readyForResultEntry: string;
  }>;
  nextCommands: string[];
  manualCasesStillRequired: boolean;
  completionBoundary: CompletionBoundary;
  limitation: string;
}>("docs/test-cases/native-manual-evidence-gaps-report.json");
const resultEntryChecklistReport = readJson<{
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  summary: {
    status: string;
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
  candidateFlow: {
    suggestedCandidateFile: string;
    candidateCheckStatus: string;
    candidateCheckBlockedReason: string;
    requiredFieldsToUpdate: string[];
    initializationCommand: string;
    readinessCommand: string;
    applyCommand: string;
  };
  caseNextStepSummary: CaseNextStepSummary;
  completionBlockerCoverage: Array<{
    requirement: string;
    caseIds: string[];
    caseCount: number;
    readyCaseCount: number;
    blockedCaseCount: number;
    nextCaptureCommands: string[];
    candidateReadinessCommands: string[];
    candidateApplyCommands: string[];
  }>;
  completionBoundary: CompletionBoundary;
  cases: Array<{
    id: string;
    readyForResultEntry: string;
    canonicalNotesFile: string;
    notesTemplate: string;
    notesCompletionGuardrail: {
      templateFile: string;
      canonicalNotesFile: string;
      candidateEvidenceUsesCanonicalNotes: boolean;
      candidateEvidenceUsesTemplate: boolean;
      rule: string;
    };
    nextCaptureCommand: string;
    captureCommands: string[];
    candidateCheckStatus: string;
    candidateCheckBlockedReason: string;
  }>;
  limitation: string;
}>("docs/test-cases/native-manual-result-entry-checklist-report.json");
const applyReport = readJson<{
  passed: boolean;
  status: "not_requested" | "rejected" | "applied";
  applied: boolean;
  candidate: string | null;
  target: string;
  validationCommand: string;
  applyCommand: string;
  limitation: string;
}>("docs/test-cases/native-manual-result-apply-report.json");
const candidateInitReport = readJson<{
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  skeleton: string;
  suggestedCandidate: string;
  defaultCandidateExists: boolean;
  defaultSuggestedCandidateBlocked: boolean;
  defaultSuggestedCandidateBlockedReport: {
    candidate: string;
    rejectionReason: string;
  };
  createdTempCandidate: string;
  createdTempCandidateSha256: string;
  overwriteRejected: boolean;
  symlinkRejected: boolean;
  directoryRejected: boolean;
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
}>("docs/test-cases/native-manual-result-candidate-init-report.json");
const applyNegativeReport = readJson<{
  passed: boolean;
  caseCount: number;
  cases: Array<{ id: string; passed: boolean }>;
  finalApplyReport: string;
  limitation: string;
}>("docs/test-cases/native-manual-result-apply-negative-report.json");
const readinessNegativeReport = readJson<{
  passed: boolean;
  caseCount: number;
  cases: Array<{ id: string; passed: boolean }>;
  finalReadinessReport: string;
  limitation: string;
}>("docs/test-cases/native-manual-result-readiness-negative-report.json");
const fixtureStagingReport = readJson<{
  passed: boolean;
  localFixtures: Array<{ id: string; localPath: string; devicePath: string; present: boolean; bytes: number }>;
  deviceDirectory: string;
  assessment: { fixturesReadyOnDevice: boolean; result: string };
  manualCasesStillRequired: boolean;
  limitation: string;
}>("docs/test-cases/native-fixture-staging-report.json");
const appLaunchPrepReport = readJson<{
  passed: boolean;
  status: "blocked" | "launched";
  app: { packageName: string; mainActivity: string };
  assessment: { launchReady: boolean; result: string };
  manualCasesStillRequired: boolean;
  completionBoundary: NativeAppLaunchPrepCompletionBoundary;
  limitation: string;
}>("docs/test-cases/native-app-launch-prep-report.json");
const caseEvidenceCaptureReport = readJson<{
  passed: boolean;
  plan: string;
  caseCount: number;
  commandExamples: Record<string, string>;
  captureCommands: Record<string, string[]>;
  notesTemplates: Record<string, string>;
  capturedArtifacts: Record<string, string>;
  assessment: { captureReady: boolean; result: string };
  manualCasesStillRequired: boolean;
  limitation: string;
}>("docs/test-cases/native-case-evidence-capture-report.json");

assert.equal(packageJson.scripts["native-manual-handoff"], undefined, "unexpected bare native-manual-handoff script name");
assert.equal(
  packageJson.scripts["test:native-manual-handoff"],
  "tsx scripts/verify-native-manual-handoff.ts",
  "package.json must expose the native/manual handoff verifier",
);
assert.equal(
  packageJson.scripts["test:native-manual-evidence-gaps"],
  "tsx scripts/verify-native-manual-evidence-gaps.ts",
  "package.json must expose the native/manual evidence gap verifier",
);
assert.equal(
  packageJson.scripts["test:native-manual-execution-queue"],
  "tsx scripts/verify-native-manual-execution-queue.ts",
  "package.json must expose the native/manual execution queue verifier",
);
assert.equal(
  packageJson.scripts["test:native-manual-result-entry-checklist"],
  "tsx scripts/verify-native-manual-result-entry-checklist.ts",
  "package.json must expose the native/manual result-entry checklist verifier",
);
assert.equal(
  packageJson.scripts["test:native-result-readiness"],
  "tsx scripts/verify-native-manual-result-readiness.ts",
  "package.json must expose the native/manual result readiness verifier",
);
assert.equal(
  packageJson.scripts["test:native-result-readiness-negative"],
  "tsx scripts/verify-native-manual-result-readiness-negative.ts",
  "package.json must expose the native/manual result readiness negative verifier",
);
assert.equal(
  packageJson.scripts["test:native-result-candidate-init"],
  "tsx scripts/init-native-manual-result-candidate.ts",
  "package.json must expose the native/manual result candidate initializer",
);
assert.equal(
  packageJson.scripts["test:native-result-candidate-init-verify"],
  "tsx scripts/verify-native-manual-result-candidate-init.ts",
  "package.json must expose the native/manual result candidate initializer verifier",
);
assert(localAuditSource.includes("test:native-manual-evidence-gaps"), "local audit must run the native/manual evidence gap verifier");
assert(localAuditSource.includes("test:native-manual-execution-queue"), "local audit must run the native/manual execution queue verifier");
assert(localAuditSource.includes("test:native-manual-result-entry-checklist"), "local audit must run the native/manual result-entry checklist verifier");
assert(localAuditSource.includes("test:native-result-candidate-init-verify"), "local audit must run the native/manual candidate init verifier");
assert(localAuditSource.includes("test:native-result-readiness"), "local audit must run the native/manual result readiness verifier");
assert(localAuditSource.includes("test:native-result-readiness-negative"), "local audit must run the native/manual result readiness negative verifier");
assert(localAuditSource.includes("test:native-manual-handoff"), "local audit must run the native/manual handoff verifier");
assert(
  completionAuditSource.includes("docs/test-cases/native-manual-evidence-gaps-report.json"),
  "completion audit must require the native/manual evidence gap report",
);
assert(
  completionAuditSource.includes("docs/test-cases/native-manual-handoff-report.json"),
  "completion audit must require the native/manual handoff report",
);
assert(
  completionAuditSource.includes("docs/test-cases/native-manual-handoff.md"),
  "completion audit must require the native/manual handoff markdown",
);
assert(
  completionAuditSource.includes("docs/test-cases/native-target-handoff-consistency-report.json") &&
    completionAuditSource.includes("nativeTargetHandoffConsistency"),
  "completion audit must require the native target handoff consistency report",
);
assert(
  completionAuditSource.includes("docs/test-cases/native-manual-execution-queue-report.json"),
  "completion audit must require the native/manual execution queue report",
);
assert(
  completionAuditSource.includes("docs/test-cases/native-manual-result-entry-checklist-report.json"),
  "completion audit must require the native/manual result-entry checklist report",
);
assert(
  completionAuditSource.includes("docs/test-cases/native-manual-result-readiness-report.json"),
  "completion audit must require the native/manual result readiness report",
);
assert(
  completionAuditSource.includes("docs/test-cases/native-manual-result-readiness-negative-report.json"),
  "completion audit must require the native/manual result readiness negative report",
);
assert(
  completionAuditSource.includes("docs/test-cases/native-manual-result-candidate-init-report.json"),
  "completion audit must require the native/manual result candidate init report",
);
assert(
  completionAuditSource.includes("nativeManualEvidenceGaps") &&
    completionAuditSource.includes("nativeManualExecutionQueue") &&
    completionAuditSource.includes("nativeManualResultEntryChecklist") &&
    completionAuditSource.includes("nativeManualResultCandidateInit") &&
    completionAuditSource.includes("nativeManualResultReadiness") &&
    completionAuditSource.includes("nativeManualResultReadinessNegative") &&
    completionAuditSource.includes("nativeManualHandoff") &&
    completionAuditSource.includes("nativeTargetHandoffConsistency") &&
    completionAuditSource.includes("expectedNativeManualHandoffSourceSnapshotFiles"),
  "completion audit must validate native/manual handoff evidence and source snapshots",
);

assert.equal(plan.schemaVersion, 1, "manual/native plan schema version changed unexpectedly");
assert.equal(manualPlanReport.appSourceFingerprint.algorithm, "sha256", "manual plan report must expose a sha256 app source fingerprint");
assert.match(
  manualPlanReport.appSourceFingerprint.value,
  /^[a-f0-9]{64}$/,
  "manual plan report app source fingerprint must be a sha256 hex string",
);
assert(
  manualPlanReportGate.appSourceFingerprintCurrent,
  "native manual handoff guidance requires manual-native-plan-report.json app source fingerprint to match current app source before printing guidance",
);
assert(
  manualPlanReportGate.sourceSnapshotsCurrent,
  "native manual handoff guidance requires current manual-native-plan-report.json source snapshots",
);
assertSameOrderedIds("manual/native plan cases", plan.cases.map((manualCase) => manualCase.id));
assert(plan.cases.every((manualCase) => manualCase.required), "all manual/native cases must remain required until completion");
assert.equal(runbookReport.passed, true, "native manual runbook report must pass before handoff verification");
assert.equal(nextActionsReport.passed, true, "native manual next-actions report must pass before handoff verification");
assert(
  Array.isArray(nextActionsReport.recommendedSession.shortcutExcludedCapture?.cases) &&
    nextActionsReport.recommendedSession.shortcutExcludedCapture.cases.every(
      (manualCase) =>
        Array.isArray(manualCase.invalidArtifactDetails) &&
        manualCase.invalidArtifactDetails.length === manualCase.invalidArtifactCount,
    ),
  "native manual handoff requires next-actions shortcut-excluded capture cases to expose invalid artifact details",
);
assert.equal(sessionPreflightReport.passed, true, "native manual session preflight report must pass before handoff verification");
assert.deepEqual(
  runbookReport.rerunGate,
  nextActionsReport.recommendedSequence[0].rerunGate,
  "native manual runbook rerun gate must match next-actions connect target",
);
assert.equal(
  runbookReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  runbookReport.rerunGate.status === "native_target_signal_available",
  "native manual runbook rerun flag must follow current target availability",
);
assert.deepEqual(
  {
    recommendedAdbCommand: nextActionsReport.recommendedSequence[0].recommendedAdbCommand,
    recommendedAdbCommandSource: nextActionsReport.recommendedSequence[0].recommendedAdbCommandSource,
    fallbackAdbCommand: nextActionsReport.recommendedSequence[0].fallbackAdbCommand,
    fallbackAdbCommandSource: nextActionsReport.recommendedSequence[0].fallbackAdbCommandSource,
    diagnosticAdbCommand: nextActionsReport.recommendedSequence[0].diagnosticAdbCommand,
  },
  {
    recommendedAdbCommand: "adb",
    recommendedAdbCommandSource: "bootstrapped Android SDK platform-tools PATH",
    fallbackAdbCommand: nextActionsReport.recommendedSequence[0].diagnosticAdbCommand,
    fallbackAdbCommandSource: "absolute Android SDK platform-tools path for shells that do not bootstrap PATH",
    diagnosticAdbCommand: nextActionsReport.recommendedSequence[0].diagnosticAdbCommand,
  },
  "native manual handoff must consume bootstrapped adb guidance from next-actions",
);
assert(
  nextActionsReport.recommendedSequence[0].fallbackAdbCommand.endsWith("/platform-tools/adb"),
  "native manual handoff fallback adb command must expose the absolute platform-tools adb path",
);
const expectedConnectedDeviceSequence = [
  nextActionsReport.recommendedSequence[0].unblockSequence[0].command,
  "npm run test:wireless-adb-target",
  "WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
  "WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
  "WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
  ...nextActionsReport.recommendedSequence[0].unblockSequence.slice(1).map((step) => step.command),
  nativeManualResultArtifactCommands.sessionPrepare,
  "npm run test:native-manual-session-preflight",
  nativeManualResultArtifactCommands.sessionCapturePreflight,
  nativeManualResultArtifactCommands.sessionCaptureInteractive,
  "npm run test:native-manual-result-entry-checklist",
  nativeManualResultArtifactCommands.completedCandidateInit,
  nativeManualResultArtifactCommands.completedCandidateReadiness,
  nativeManualResultArtifactCommands.completedCandidateApply,
  FINALIZE_SESSION_COMMAND,
  "npm run test:completion-audit",
];
assert.deepEqual(
  nextActionsReport.recommendedSession.recommendedConnectedDeviceSequence,
  expectedConnectedDeviceSequence,
  "native manual handoff must consume the current native-target gate, post-signal gate refresh, post-prepare preflight, candidate initialization, and completion audit sequence from next-actions",
);
assert.deepEqual(
  nextActionsReport.recommendedSession.finalizationHandoff,
  {
    candidatePath: nativeManualResultArtifacts.completedCandidate,
    candidatePathPlaceholder: nativeManualResultArtifacts.completedCandidatePlaceholder,
    candidateInitializationCommand: nativeManualResultArtifactCommands.completedCandidateInit,
    candidateReadinessCommand: nativeManualResultArtifactCommands.completedCandidateReadiness,
    candidateApplyCommand: nativeManualResultArtifactCommands.completedCandidateApply,
    finalizeSessionCommand: FINALIZE_SESSION_COMMAND,
    allInOneSessionCommand: nextActionsReport.recommendedSession.guardedAllInOneCommand,
    completionAuditCommand: "npm run test:completion-audit",
    preFinalizeChecklist: nextActionsReport.recommendedSession.finalizationHandoff.preFinalizeChecklist,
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
  "native manual handoff must consume structured finalization handoff guidance from next-actions",
);
assert(
  nextActionsReport.recommendedSession.finalizationHandoff.preFinalizeChecklist.length >= 5 &&
    nextActionsReport.recommendedSession.finalizationHandoff.preFinalizeChecklist.some((item) =>
      item.includes(nativeManualResultArtifacts.completedCandidate),
    ) &&
    nextActionsReport.recommendedSession.finalizationHandoff.preFinalizeChecklist.some((item) =>
      item.includes("MANUAL_NATIVE_RESULTS_PATH"),
    ) &&
    nextActionsReport.recommendedSession.finalizationHandoff.preFinalizeChecklist.some((item) =>
      item.includes("zero-blocker completion audit"),
    ),
  "native manual handoff finalization handoff must cover candidate file, MANUAL_NATIVE_RESULTS_PATH, and completion audit",
);
assert(
  /before prepare as a local\/session gate/.test(nextActionsReport.recommendedSession.limitation) &&
    /after prepare as the device-readiness gate before capture/.test(nextActionsReport.recommendedSession.limitation),
  "native manual handoff must consume next-actions explanation of both session preflight roles",
);
assert.equal(runbookReport.plan, "docs/test-cases/manual-native-plan.json", "runbook report must point at the manual/native plan");
assert.equal(runbookReport.caseCount, plan.cases.length, "runbook case count must match plan case count");
assert.equal(runbookReport.fixtureCount, plan.fixtures.length, "runbook fixture count must match plan fixture count");
assertSameOrderedIds("runbook coverage cases", runbookReport.caseCoverage.map((manualCase) => manualCase.id));
assertSameOrderedIds("runbook draft coverage cases", runbookReport.draft.evidenceCoverage.map((manualCase) => manualCase.id));

const requiredFixturePaths = plan.fixtures.filter((fixture) => fixture.required).map((fixture) => fixture.path);
for (const fixturePath of requiredFixturePaths) {
  assert(runbook.includes(fixturePath), `runbook must document fixture path ${fixturePath}`);
  assert(
    runbookReport.verifiedReferences.fixturePaths.includes(fixturePath),
    `runbook report must expose fixture path ${fixturePath}`,
  );
  assert(existsInRepo(fixturePath), `required native/manual fixture must exist: ${fixturePath}`);
}
const stagedFixturePaths = new Set(fixtureStagingReport.localFixtures.map((fixture) => fixture.localPath));
for (const fixturePath of requiredFixturePaths.filter((fixturePath) => fixturePath !== "docs/test-cases/ui")) {
  assert(stagedFixturePaths.has(fixturePath), `fixture staging must include file fixture ${fixturePath}`);
}
assert.equal(fixtureStagingReport.passed, true, "fixture staging report must pass");
assert.equal(fixtureStagingReport.deviceDirectory, "/sdcard/Download/bead-count-test-fixtures", "fixture staging target directory changed");
assert(fixtureStagingReport.localFixtures.every((fixture) => fixture.present && fixture.bytes > 0), "staged local fixtures must exist");

assert.equal(draft.schemaVersion, 1, "manual/native device draft schema version changed unexpectedly");
assert.equal(draft.summary.overallStatus, "pending", "generated device draft must stay pending");
assert(/Draft only/.test(draft.summary.completionClaim), "generated device draft must state it is a draft only");
assertSameOrderedIds("device draft results", draft.results.map((result) => result.caseId));
assert.deepEqual(
  draft.results.map((result) => result.status),
  REQUIRED_CASE_IDS.map(() => "pending"),
  "generated device draft must not mark any case executed",
);
assert.equal(draftReport.passed, true, "native manual draft report must pass");
assert.equal(draftReport.resultStatus.pending, REQUIRED_CASE_IDS.length, "draft report must keep every required case pending");
assert.equal(draftReport.resultStatus.passed, 0, "draft report must not pass cases");
assert.equal(draftReport.resultStatus.blocked, 0, "draft report must not block cases");
assert.equal(draftReport.resultStatus.failed, 0, "draft report must not fail cases");
assert.deepEqual(
  draftReport.completionBoundary,
  resultEntryChecklistReport.completionBoundary,
  "draft report completion boundary must match the result-entry checklist boundary",
);
assert(/must not be treated as completion evidence/.test(draftReport.limitation), "draft report must keep completion boundary explicit");
assert(draftSource.includes("baseDeviceEvidence"), "draft generator must include base device evidence");
assert(draftSource.includes("suggestedEvidenceByCase"), "draft generator must include per-case evidence suggestions");
for (const result of draft.results) {
  assert(BASE_DEVICE_EVIDENCE.every((evidencePath) => result.evidence.includes(evidencePath)), `${result.caseId} draft is missing base device evidence`);
  assert(
    result.evidence.some((evidencePath) => evidencePath.endsWith(`${result.caseId}-notes.txt`)),
    `${result.caseId} draft must include the passed notes evidence path`,
  );
  assert(
    result.observations.includes("Evidence reviewed"),
    `${result.caseId} draft observations must prompt for evidence reviewed summary`,
  );
  assert(
    result.observations.includes("Reviewed evidence files"),
    `${result.caseId} draft observations must prompt for reviewed evidence files`,
  );
  assert(
    result.requiredEvidenceChecklist.length >= 3 &&
      draftReport.requiredEvidenceChecklist[result.caseId]?.length === result.requiredEvidenceChecklist.length,
    `${result.caseId} required evidence checklist must be mirrored in the draft report`,
  );
  assert.deepEqual(
    draftReport.requiredEvidenceChecklist[result.caseId],
    result.requiredEvidenceChecklist,
    `${result.caseId} draft report must mirror required evidence checklist`,
  );
  assert(
    result.requiredEvidenceChecklist.every((item, index) => item.startsWith(`E${index + 1}: `)),
    `${result.caseId} required evidence checklist items must keep stable E-number prefixes`,
  );
  assert(
    result.requiredStepChecklist.length >= 3 &&
      draftReport.requiredStepChecklist[result.caseId]?.length === result.requiredStepChecklist.length,
    `${result.caseId} required step checklist must be mirrored in the draft report`,
  );
  assert.deepEqual(
    draftReport.requiredStepChecklist[result.caseId],
    result.requiredStepChecklist,
    `${result.caseId} draft report must mirror required step checklist`,
  );
  assert(
    result.requiredStepChecklist.every((item, index) => item.startsWith(`S${index + 1}: `)),
    `${result.caseId} required step checklist items must keep stable S-number prefixes`,
  );
  assert(
    result.expectedResultChecklist.length >= 3 &&
      draftReport.expectedResultChecklist[result.caseId]?.length === result.expectedResultChecklist.length,
    `${result.caseId} expected result checklist must be mirrored in the draft report`,
  );
  assert.deepEqual(
    draftReport.expectedResultChecklist[result.caseId],
    result.expectedResultChecklist,
    `${result.caseId} draft report must mirror expected result checklist`,
  );
  assert(
    result.expectedResultChecklist.every((item, index) => item.startsWith(`R${index + 1}: `)),
    `${result.caseId} expected result checklist items must keep stable R-number prefixes`,
  );
  assert(
    result.requiredOutcomeNotes.length >= 2 &&
      draftReport.requiredOutcomeNotes[result.caseId]?.length === result.requiredOutcomeNotes.length,
    `${result.caseId} required outcome prompts must be mirrored in the draft report`,
  );
  assert(
    draftReport.observations[result.caseId]?.includes("Evidence reviewed"),
    `${result.caseId} draft report observations must prompt for evidence reviewed summary`,
  );
  assert(
    draftReport.observations[result.caseId]?.includes("Reviewed evidence files"),
    `${result.caseId} draft report observations must prompt for reviewed evidence files`,
  );
  assert(result.captureCommands.length > 0, `${result.caseId} draft must include capture commands`);
  assert.deepEqual(
    draftReport.evidence[result.caseId],
    result.evidence,
    `${result.caseId} draft report must mirror evidence paths`,
  );
  assert.equal(
    draftReport.evidenceCounts[result.caseId],
    draftReport.evidence[result.caseId]?.length,
    `${result.caseId} draft report evidence count must match exposed evidence paths`,
  );
  assert.deepEqual(
    draftReport.captureCommands[result.caseId],
    result.captureCommands,
    `${result.caseId} draft report must mirror capture commands`,
  );
  for (const command of result.captureCommands) {
    assert(command.includes(`CASE_ID=${result.caseId}`), `${result.caseId} draft capture command must set CASE_ID`);
    assert(command.includes("CAPTURE_LABEL="), `${result.caseId} draft capture command must set CAPTURE_LABEL`);
    assert(
      command.includes("npm run test:native-case-evidence"),
      `${result.caseId} draft capture command must use the native case evidence helper`,
    );
  }
  if (result.caseId === "native-runtime-responsiveness") {
    assert(
      result.captureCommands.some((command) => command.includes("CAPTURE_VIDEO=1")),
      `${result.caseId} draft capture commands must include required video capture`,
    );
  }
  const nativePngEvidence = result.evidence.filter((evidencePath) => evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) && evidencePath.endsWith(".png"));
  for (const evidencePath of nativePngEvidence) {
    if (evidencePath === `${DEVICE_EVIDENCE_DIR}/current-screen.png`) {
      continue;
    }
    const statusPath = `${evidencePath.slice(0, -".png".length)}-screenshot-status.txt`;
    assert(result.evidence.includes(statusPath), `${result.caseId} PNG evidence must include matching status artifact ${statusPath}`);
  }
  const nativeMp4Evidence = result.evidence.filter((evidencePath) => evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) && evidencePath.endsWith(".mp4"));
  for (const evidencePath of nativeMp4Evidence) {
    const statusPath = `${evidencePath.slice(0, -".mp4".length)}-screenrecord-status.txt`;
    assert(result.evidence.includes(statusPath), `${result.caseId} MP4 evidence must include matching status artifact ${statusPath}`);
  }
  const nativeUiHierarchyEvidence = result.evidence.filter(
    (evidencePath) =>
      evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
      evidencePath !== `${DEVICE_EVIDENCE_DIR}/current-ui.xml` &&
      evidencePath.endsWith("-ui.xml"),
  );
  assert(
    nativeUiHierarchyEvidence.length > 0,
    `${result.caseId} draft must include native UI hierarchy XML evidence`,
  );
  for (const evidencePath of nativeUiHierarchyEvidence) {
    const statusPath = `${evidencePath.slice(0, -"-ui.xml".length)}-ui-hierarchy-status.txt`;
    assert(result.evidence.includes(statusPath), `${result.caseId} UI hierarchy evidence must include ${statusPath}`);
  }
  if (result.caseId === "native-runtime-responsiveness") {
    for (const label of ["recognition", "backup-import", "backup-export"]) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-runtime-responsiveness-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-runtime-responsiveness draft must include ${label} native media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-runtime-responsiveness-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-runtime-responsiveness draft must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-runtime-responsiveness-${label}`) &&
            evidencePath.endsWith("-gfxinfo.txt"),
        ),
        `native-runtime-responsiveness draft must include ${label} gfxinfo performance evidence`,
      );
    }
  }
  if (result.caseId === "human-visual-review") {
    for (const label of VISUAL_REVIEW_SCREEN_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-visual-review-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `human-visual-review draft must include native-visual-review-${label} media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-visual-review-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `human-visual-review draft must include native-visual-review-${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=native-visual-review-${label}`)),
        `human-visual-review draft must include native-visual-review-${label} capture command`,
      );
    }
  }
  if (result.caseId === "native-backup-import") {
    for (const label of BACKUP_IMPORT_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-backup-import-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-backup-import draft must include ${label} media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-backup-import-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-backup-import draft must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-backup-import draft must include ${label} capture command`,
      );
    }
  }
  if (result.caseId === "native-pattern-generated-grid") {
    for (const label of GENERATED_GRID_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-pattern-generated-grid-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-pattern-generated-grid draft must include ${label} media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-pattern-generated-grid-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-pattern-generated-grid draft must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-pattern-generated-grid draft must include ${label} capture command`,
      );
    }
  }
  if (result.caseId === "native-pattern-downloaded-webp") {
    for (const label of DOWNLOADED_WEBP_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-pattern-downloaded-webp-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-pattern-downloaded-webp draft must include ${label} media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-pattern-downloaded-webp-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-pattern-downloaded-webp draft must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-pattern-downloaded-webp draft must include ${label} capture command`,
      );
    }
  }
  if (result.caseId === "native-excel-import") {
    for (const label of EXCEL_IMPORT_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-excel-import-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-excel-import draft must include ${label} media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-excel-import-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-excel-import draft must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-excel-import draft must include ${label} capture command`,
      );
    }
  }
  if (result.caseId === "native-export-share-sheets") {
    for (const label of EXPORT_SHARE_SHEET_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-export-share-sheets-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-export-share-sheets draft must include ${label} media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-export-share-sheets-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-export-share-sheets draft must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-export-share-sheets draft must include ${label} capture command`,
      );
    }
  }
  if (result.caseId === "native-zoom-gesture") {
    for (const label of ZOOM_GESTURE_EVIDENCE_LABELS) {
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-zoom-gesture-${label}`) &&
            (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
        ),
        `native-zoom-gesture draft must include ${label} media evidence`,
      );
      assert(
        result.evidence.some(
          (evidencePath) =>
            evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
            evidencePath.includes(`native-zoom-gesture-${label}`) &&
            evidencePath.endsWith("-ui.xml"),
        ),
        `native-zoom-gesture draft must include ${label} UI hierarchy evidence`,
      );
      assert(
        result.captureCommands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-zoom-gesture draft must include ${label} capture command`,
      );
    }
  }
}

assert.equal(evidenceGapsReport.passed, true, "native manual evidence gap report must pass");
assert.equal(evidenceGapsReport.plan, "docs/test-cases/manual-native-plan.json", "evidence gap report must point at plan");
assert.equal(
  evidenceGapsReport.draft,
  nativeManualResultArtifacts.deviceDraft,
  "evidence gap report must point at generated draft",
);
assert.equal(evidenceGapsReport.caseCount, REQUIRED_CASE_IDS.length, "evidence gap report case count changed");
assert.equal(evidenceGapsReport.manualCasesStillRequired, true, "evidence gap report must keep manual cases required");
assert.deepEqual(
  evidenceGapsReport.completionBoundary,
  {
    isCompletionEvidence: false,
    resultEntryAidOnly: false,
    connectsToDevice: false,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil: "real-native-manual-evidence-result-candidate-apply-and-zero-blocker-audit",
  },
  "evidence gap report must expose its read-only non-completion boundary",
);
assert(evidenceGapsReport.totals.draftEvidence > 0, "evidence gap report must count draft evidence");
assert(evidenceGapsReport.totals.missingEvidence > 0, "evidence gap report must expose missing evidence before native execution");
assert(evidenceGapsReport.totals.missingRequiredEvidence > 0, "evidence gap report must expose missing E prompts before native execution");
assert(evidenceGapsReport.totals.missingRequiredSteps > 0, "evidence gap report must expose missing S prompts before native execution");
assert(evidenceGapsReport.totals.missingExpectedResults > 0, "evidence gap report must expose missing R prompts before native execution");
assert(evidenceGapsReport.totals.missingRequiredOutcomeNotes > 0, "evidence gap report must expose missing Q prompts before native execution");
const missingEvidenceFiles = evidenceGapsReport.caseGaps.flatMap((caseGap) =>
  caseGap.missingEvidence.map((evidence) => ({
    caseId: caseGap.id,
    ...evidence,
  })),
);
assert.equal(
  missingEvidenceFiles.length,
  evidenceGapsReport.totals.missingEvidence,
  "evidence gap report missing evidence file list must match missing evidence total",
);
assert.deepEqual(
  nextActionsReport.totals.missingEvidenceFiles,
  missingEvidenceFiles,
  "next-actions report must carry the concrete missing evidence file list from the evidence-gap report",
);
assert.equal(
  nextActionsReport.totals.missingEvidence,
  evidenceGapsReport.totals.missingEvidence,
  "next-actions report missing evidence total must match evidence-gap report",
);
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
assertSameOrderedIds("evidence gap report cases", evidenceGapsReport.caseGaps.map((caseGap) => caseGap.id));
for (const caseGap of evidenceGapsReport.caseGaps) {
  const manualCase = plan.cases.find((candidate) => candidate.id === caseGap.id);
  assert(manualCase, `${caseGap.id} evidence gap entry must be in the plan`);
  assert.equal(caseGap.requiredEvidenceCount, manualCase.requiredEvidence.length, `${caseGap.id} gap required evidence count mismatch`);
  assert(caseGap.draftEvidenceCount >= caseGap.requiredEvidenceCount, `${caseGap.id} gap draft evidence count is too low`);
  assert.equal(
    caseGap.missingRequiredEvidence.length,
    manualCase.requiredEvidence.length,
    `${caseGap.id} gap missing E prompt count mismatch`,
  );
  assert.equal(caseGap.missingRequiredSteps.length, manualCase.steps.length, `${caseGap.id} gap missing S prompt count mismatch`);
  assert.equal(
    caseGap.missingExpectedResults.length,
    manualCase.expectedResults.length,
    `${caseGap.id} gap missing R prompt count mismatch`,
  );
  assert.equal(
    caseGap.missingRequiredOutcomeNotes.length,
    draftReport.requiredOutcomeNotes[caseGap.id]?.length,
    `${caseGap.id} gap missing Q prompt count mismatch`,
  );
  assert(
    caseGap.missingRequiredOutcomeNotes.every((item, index) => item.checklistItem.startsWith(`Q${index + 1}: `)),
    `${caseGap.id} gap required outcome prompts must keep Q-number prefixes`,
  );
  assert(caseGap.missingEvidenceCount >= 0, `${caseGap.id} gap report missing device evidence count must be non-negative`);
  assert.equal(caseGap.resultDraftStatus, "pending", `${caseGap.id} gap report must keep draft status pending`);
  assert(
    caseGap.nextCaptureCommand.includes(`CASE_ID=${caseGap.id}`) &&
      caseGap.nextCaptureCommand.includes("npm run test:native-case-evidence"),
    `${caseGap.id} gap report must include next capture command`,
  );
  assert.equal(
    caseGap.notesTemplate,
    `${DEVICE_EVIDENCE_DIR}/${caseGap.id}-notes.template.txt`,
    `${caseGap.id} gap report notes template mismatch`,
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
assert.equal(resultEntryChecklistReport.passed, true, "native manual result-entry checklist report must pass");
assert.equal(
  resultEntryChecklistReport.status,
  evidenceGapsReport.status,
  "native manual result-entry checklist status must mirror evidence gap status",
);
assert.equal(resultEntryChecklistReport.summary.caseCount, REQUIRED_CASE_IDS.length, "result-entry checklist case count mismatch");
assert.equal(
  resultEntryChecklistReport.summary.captureCommandCount,
  Object.values(caseEvidenceCaptureReport.captureCommands).reduce((total, commands) => total + commands.length, 0),
  "result-entry checklist capture command count must mirror capture helper commands",
);
assert.equal(resultEntryChecklistReport.summary.pendingSkeletonCaseCount, REQUIRED_CASE_IDS.length, "result-entry checklist must keep every skeleton case pending");
assert.equal(resultEntryChecklistReport.summary.blockedResultEntryCaseCount, REQUIRED_CASE_IDS.length, "result-entry checklist must keep every result entry blocked while evidence is missing");
assert.equal(resultEntryChecklistReport.summary.defaultCandidateExists, false, "result-entry checklist must keep default completed candidate absent");
assert.equal(resultEntryChecklistReport.summary.manualCasesStillRequired, true, "result-entry checklist must keep manual cases required");
const notesCompletionGuardrailByCaseId = new Map(
  resultEntryChecklistReport.cases.map((manualCase) => [manualCase.id, manualCase.notesCompletionGuardrail]),
);
const notesCompletionGuardrailFor = (caseId: string) => {
  const guardrail = notesCompletionGuardrailByCaseId.get(caseId);
  assert(guardrail, `${caseId} must have a result-entry notes completion guardrail`);
  return guardrail;
};
assert(
  resultEntryChecklistReport.cases.every((manualCase) => {
    const guardrail = notesCompletionGuardrailFor(manualCase.id);
    return (
      guardrail.templateFile === manualCase.notesTemplate &&
      guardrail.canonicalNotesFile === manualCase.canonicalNotesFile &&
      guardrail.candidateEvidenceUsesCanonicalNotes === true &&
      guardrail.candidateEvidenceUsesTemplate === false
    );
  }),
  "native manual handoff must consume canonical-notes guardrails from the result-entry checklist",
);
assert.deepEqual(
  sessionPreflightReport.resultEntrySummary,
  {
    status: resultEntryChecklistReport.summary.status,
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
  },
  "native manual handoff must keep session preflight result-entry workload aligned with the checklist report",
);
assertSameOrderedIds("result-entry checklist cases", resultEntryChecklistReport.cases.map((manualCase) => manualCase.id));
assert.equal(
  resultEntryChecklistReport.caseNextStepSummary.caseCount,
  resultEntryChecklistReport.summary.caseCount,
  "result-entry checklist next-step summary case count must match the result-entry summary",
);
assert.equal(
  resultEntryChecklistReport.caseNextStepSummary.blockedCaseCount,
  resultEntryChecklistReport.summary.blockedResultEntryCaseCount,
  "result-entry checklist next-step summary blocked case count must match the result-entry summary",
);
assert.equal(
  resultEntryChecklistReport.caseNextStepSummary.readyCaseCount,
  0,
  "result-entry checklist next-step summary must not claim ready cases before native/manual evidence exists",
);
assert.equal(
  resultEntryChecklistReport.caseNextStepSummary.candidateCheckStatus,
  resultEntryChecklistReport.candidateFlow.candidateCheckStatus,
  "result-entry checklist next-step summary candidate status must mirror candidate flow",
);
assert.equal(
  resultEntryChecklistReport.caseNextStepSummary.completionEvidence,
  false,
  "result-entry checklist next-step summary must not be completion evidence",
);
assertSameOrderedIds(
  "result-entry checklist next-step summary rows",
  resultEntryChecklistReport.caseNextStepSummary.rows.map((manualCase) => manualCase.id),
);
for (const row of resultEntryChecklistReport.caseNextStepSummary.rows) {
  const checklistCase = resultEntryChecklistReport.cases.find((manualCase) => manualCase.id === row.id);
  const planCase = plan.cases.find((manualCase) => manualCase.id === row.id);
  assert(checklistCase, `${row.id} next-step summary row must exist in result-entry checklist cases`);
  assert(planCase, `${row.id} next-step summary row must exist in the manual/native plan`);
  assert.equal(row.category, planCase.category, `${row.id} next-step summary category must match the manual/native plan`);
  assert.equal(
    row.readyForResultEntry,
    checklistCase.readyForResultEntry,
    `${row.id} next-step summary readiness must match the result-entry checklist case`,
  );
  assert.equal(
    row.candidateCheckStatus,
    resultEntryChecklistReport.candidateFlow.candidateCheckStatus,
    `${row.id} next-step summary candidate check status must mirror candidate flow`,
  );
  assert.equal(
    row.candidateBlockedWhileCaseReports,
    row.readyForResultEntry,
    `${row.id} next-step summary must preserve the case-level blocked state`,
  );
  assert.equal(
    row.candidateCheckBlockedReason,
    checklistCase.candidateCheckBlockedReason,
    `${row.id} next-step summary blocked reason must match the result-entry checklist case`,
  );
  assert.equal(
    row.nextCaptureCommand,
    checklistCase.nextCaptureCommand,
    `${row.id} next-step summary next capture command must match the result-entry checklist case`,
  );
  assert(
    row.nextCaptureCommand.includes(`CASE_ID=${row.id}`) && row.nextCaptureCommand.includes("npm run test:native-case-evidence"),
    `${row.id} next-step summary must include an executable case-filtered capture command`,
  );
  assert.equal(
    row.canonicalNotesFile,
    checklistCase.canonicalNotesFile,
    `${row.id} next-step summary canonical notes file must match the result-entry checklist case`,
  );
  assert(
    row.canonicalNotesFile.endsWith(`${row.id}-notes.txt`),
    `${row.id} next-step summary canonical notes file must be the case notes file`,
  );
}
assert.equal(
  resultEntryChecklistReport.candidateFlow.initializationCommand,
  nativeManualResultArtifactCommands.completedCandidateInit,
  "result-entry checklist must expose the guarded candidate init command",
);
assert.equal(
  resultEntryChecklistReport.candidateFlow.readinessCommand,
  nativeManualResultArtifactCommands.completedCandidateReadiness,
  "result-entry checklist must expose the guarded readiness command",
);
assert.equal(
  resultEntryChecklistReport.candidateFlow.applyCommand,
  nativeManualResultArtifactCommands.completedCandidateApply,
  "result-entry checklist must expose the guarded apply command",
);
assert.equal(
  resultEntryChecklistReport.candidateFlow.candidateCheckStatus,
  "blocked_missing_evidence_files",
  "result-entry checklist must label candidate checks blocked while evidence files are missing",
);
assert.equal(
  sessionPreflightReport.resultCandidateSafety.candidateCheckStatus,
  resultEntryChecklistReport.candidateFlow.candidateCheckStatus,
  "native manual handoff must keep preflight candidate check status aligned with result-entry checklist",
);
assert.equal(
  sessionPreflightReport.resultCandidateSafety.caseReadinessBlockerCount,
  REQUIRED_CASE_IDS.length,
  "native manual handoff preflight candidate blocker count must cover every required case",
);
assert.deepEqual(
  sessionPreflightReport.resultCandidateSafety.caseReadinessBlockers,
  resultEntryChecklistReport.cases.map((manualCase) => ({
    id: manualCase.id,
    readyForResultEntry: manualCase.readyForResultEntry,
    candidateCheckStatus: manualCase.candidateCheckStatus,
    candidateBlockedWhileCaseReports: manualCase.readyForResultEntry,
    candidateCheckBlockedReason: manualCase.candidateCheckBlockedReason,
    canonicalNotesFile: manualCase.canonicalNotesFile,
  })),
  "native manual handoff must mirror preflight per-case candidate blockers from the result-entry checklist",
);
assert(
  /capture artifact/.test(resultEntryChecklistReport.candidateFlow.candidateCheckBlockedReason) &&
    /canonical notes/.test(resultEntryChecklistReport.candidateFlow.candidateCheckBlockedReason),
  "result-entry checklist candidate flow blocked reason must mention capture artifacts and canonical notes",
);
assert.deepEqual(
  [...resultEntryChecklistReport.completionBlockerCoverage.map((coverage) => coverage.requirement)].sort(),
  Object.keys(COMPLETION_BLOCKER_CASE_IDS_BY_REQUIREMENT).sort(),
  "result-entry checklist blocker coverage requirements must match handoff objective mapping",
);
for (const coverage of resultEntryChecklistReport.completionBlockerCoverage) {
  assert.deepEqual(
    coverage.caseIds,
    COMPLETION_BLOCKER_CASE_IDS_BY_REQUIREMENT[coverage.requirement] ?? [],
    `${coverage.requirement} result-entry blocker coverage case ids must match handoff objective mapping`,
  );
  assert.equal(coverage.caseCount, coverage.caseIds.length, `${coverage.requirement} result-entry blocker coverage case count mismatch`);
  assert.equal(
    coverage.blockedCaseCount,
    coverage.caseCount,
    `${coverage.requirement} result-entry blocker coverage must remain blocked before native/manual evidence exists`,
  );
  assert.equal(coverage.readyCaseCount, 0, `${coverage.requirement} result-entry blocker coverage must not claim ready cases`);
  assert.deepEqual(
    coverage.candidateReadinessCommands,
    [resultEntryChecklistReport.candidateFlow.readinessCommand],
    `${coverage.requirement} result-entry blocker coverage readiness command mismatch`,
  );
  assert.deepEqual(
    coverage.candidateApplyCommands,
    [resultEntryChecklistReport.candidateFlow.applyCommand],
    `${coverage.requirement} result-entry blocker coverage apply command mismatch`,
  );
}
for (const manualCase of resultEntryChecklistReport.cases) {
  assert.equal(
    manualCase.candidateCheckStatus,
    "blocked_missing_evidence_files",
    `${manualCase.id} result-entry candidate checks must stay blocked while evidence files are missing`,
  );
  assert(
    manualCase.candidateCheckBlockedReason.includes(manualCase.id) &&
      manualCase.candidateCheckBlockedReason.includes(manualCase.canonicalNotesFile) &&
      /capture artifact/.test(manualCase.candidateCheckBlockedReason),
    `${manualCase.id} result-entry candidate blocked reason must name the case, canonical notes, and capture artifacts`,
  );
}
assert(
  /does not connect to a device/.test(resultEntryChecklistReport.limitation) &&
    /edit manual-native-results\.json/.test(resultEntryChecklistReport.limitation) &&
    /provide native\/manual completion evidence/.test(resultEntryChecklistReport.limitation),
  "result-entry checklist limitation must keep completion boundary explicit",
);
assert.equal(
  resultEntryChecklistReport.completionBoundary.isCompletionEvidence,
  false,
  "result-entry checklist structured boundary must keep it out of completion evidence",
);
assert.equal(
  resultEntryChecklistReport.completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "result-entry checklist structured boundary must not claim completed-candidate creation or application",
);
assert.equal(
  resultEntryChecklistReport.completionBoundary.editsLiveManualResults,
  false,
  "result-entry checklist structured boundary must not claim live manual result edits",
);

assert.equal(caseEvidenceCaptureReport.passed, true, "case evidence capture report must pass before handoff verification");
assert.equal(caseEvidenceCaptureReport.plan, "docs/test-cases/manual-native-plan.json", "case evidence capture must use the manual/native plan");
assert.equal(caseEvidenceCaptureReport.caseCount, REQUIRED_CASE_IDS.length, "case evidence capture case count changed");
assert.equal(caseEvidenceCaptureReport.manualCasesStillRequired, true, "case evidence capture must not replace manual/native execution");
assert(/does not execute native picker/.test(caseEvidenceCaptureReport.limitation), "case evidence capture limitation must keep execution boundary explicit");
for (const caseId of REQUIRED_CASE_IDS) {
  assert(
    caseEvidenceCaptureReport.commandExamples[caseId]?.includes(`CASE_ID=${caseId}`) &&
      caseEvidenceCaptureReport.commandExamples[caseId]?.includes("npm run test:native-case-evidence"),
    `${caseId} must have an executable capture command example`,
  );
  assert.deepEqual(
    caseEvidenceCaptureReport.captureCommands[caseId],
    draftReport.captureCommands[caseId],
    `${caseId} case evidence capture commands must match the generated draft`,
  );
  assert(
    caseEvidenceCaptureReport.captureCommands[caseId]?.includes(caseEvidenceCaptureReport.commandExamples[caseId]),
    `${caseId} capture command example must come from the full command list`,
  );
  assert.equal(
    caseEvidenceCaptureReport.notesTemplates[caseId],
    `${DEVICE_EVIDENCE_DIR}/${caseId}-notes.template.txt`,
    `${caseId} notes template name changed unexpectedly`,
  );
  assert(existsInRepo(caseEvidenceCaptureReport.notesTemplates[caseId]), `${caseId} notes template must exist`);
  const templateText = readText(caseEvidenceCaptureReport.notesTemplates[caseId]);
  assert(templateText.includes("Evidence reviewed:"), `${caseId} notes template must include evidence reviewed summary`);
  assert(templateText.includes("Reviewed evidence files:"), `${caseId} notes template must include reviewed evidence section`);
  assert(templateText.includes("ISO timestamp"), `${caseId} notes template must request an ISO-like execution timestamp`);
  assert(templateText.includes("Android OS version"), `${caseId} notes template must request native OS version`);
  assert(templateText.includes("SDK level"), `${caseId} notes template must request native SDK level`);
  assert(templateText.includes("adb serial"), `${caseId} notes template must request adb serial`);
  assert(
    templateText.includes("app package com.anonymous.bead_count"),
    `${caseId} notes template must request the app package name`,
  );
  assert(templateText.includes("App build/source revision:"), `${caseId} notes template must request app build/source revision`);
  assert(templateText.includes("App source fingerprint:"), `${caseId} notes template must request app source fingerprint`);
  assert(
    templateText.includes(`App source fingerprint: ${manualPlanReport.appSourceFingerprint.value}`),
    `${caseId} notes template must include the current app source fingerprint`,
  );
  assert(
    templateText.includes("current value from docs/test-cases/manual-native-plan-report.json"),
    `${caseId} notes template must name the fingerprint source report`,
  );
  assert(templateText.includes("Q1:"), `${caseId} notes template must include Q-numbered outcome-note prompts`);
  assert(runbook.includes(`${caseId}-notes.txt`), `${caseId} runbook must name the passed notes evidence file`);
}
assert(
  caseEvidenceCaptureReport.commandExamples["human-visual-review"]?.includes(
    "CAPTURE_LABEL=native-visual-review-account-export",
  ),
  "human-visual-review command example must target the account/export visual-review screen",
);

assert.equal(appLaunchPrepReport.passed, true, "native app launch prep report must pass");
assert.equal(appLaunchPrepReport.app.packageName, "com.anonymous.bead_count", "native app package changed");
assert.equal(appLaunchPrepReport.app.mainActivity, "com.anonymous.bead_count/.MainActivity", "native app main activity changed");
assert.equal(appLaunchPrepReport.manualCasesStillRequired, true, "app launch prep must not replace manual/native execution");
assert.equal(appLaunchPrepReport.completionBoundary.isCompletionEvidence, false, "app launch prep must not be completion evidence");
assert.equal(appLaunchPrepReport.completionBoundary.launchPrepOnly, true, "app launch prep must be marked as launch prep only");
assert.equal(appLaunchPrepReport.completionBoundary.collectsNativeEvidence, false, "app launch prep must not claim native/manual case evidence");
assert.equal(appLaunchPrepReport.completionBoundary.executesNativeManualCases, false, "app launch prep must not claim native/manual case execution");
assert.equal(appLaunchPrepReport.completionBoundary.createsOrAppliesCompletedCandidate, false, "app launch prep must not create or apply result candidates");
assert.equal(appLaunchPrepReport.completionBoundary.editsLiveManualResults, false, "app launch prep must not edit live manual results");
assert.equal(
  appLaunchPrepReport.completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "app launch prep must require final zero-blocker completion audit",
);
assert(/must not be treated as completion evidence/.test(appLaunchPrepReport.limitation), "app launch prep limitation must keep completion boundary explicit");
assert.equal(runbookReport.appLaunchPrep.result, appLaunchPrepReport.assessment.result, "runbook report app launch prep result mismatch");
assert.equal(runbookReport.caseEvidenceCapture.result, caseEvidenceCaptureReport.assessment.result, "runbook report case capture result mismatch");
assert.deepEqual(
  runbookReport.caseEvidenceCapture.captureCommands,
  caseEvidenceCaptureReport.captureCommands,
  "runbook report case capture commands mismatch",
);
assert.equal(runbookReport.fixtureStaging.result, fixtureStagingReport.assessment.result, "runbook report fixture staging result mismatch");
assert.equal(
  runbookReport.apply.candidateInitReport,
  "docs/test-cases/native-manual-result-candidate-init-report.json",
  "runbook report must expose the candidate init report",
);

assert.equal(candidateInitReport.passed, true, "native manual result candidate init report must pass");
assert.equal(
  candidateInitReport.skeleton,
  nativeManualResultArtifacts.completedCandidateSkeleton,
  "candidate init report skeleton path changed unexpectedly",
);
assert.equal(
  candidateInitReport.suggestedCandidate,
  nativeManualResultArtifacts.completedCandidate,
  "candidate init report suggested target changed unexpectedly",
);
assert.equal(candidateInitReport.defaultCandidateExists, false, "candidate init verifier must not leave the suggested candidate in repo");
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
assert.equal(candidateInitReport.symlinkRejected, true, "candidate init verifier must cover symlink target rejection");
assert.equal(candidateInitReport.directoryRejected, true, "candidate init verifier must cover directory target rejection");
assert(
  candidateInitReport.createdTempCandidate.endsWith(path.basename(nativeManualResultArtifacts.completedCandidate)) &&
    candidateInitReport.createdTempCandidateSha256 === sha256File(candidateInitReport.skeleton),
  "candidate init verifier must prove the temp candidate matches the skeleton",
);
assert.deepEqual(
  candidateInitReport.disallowedTargetCases.map((testCase) => testCase.id),
  [
    "reject-live-target",
    "reject-template-target",
    "reject-draft-target",
    "reject-skeleton-target",
    "reject-init-report-target",
    "reject-queue-report-target",
    "reject-readiness-report-target",
    "reject-apply-report-target",
  ],
  "candidate init verifier must cover all unsafe target classes",
);
assert(
  candidateInitReport.disallowedTargetCases.every((testCase) => testCase.exitCode !== 0),
  "candidate init verifier must reject every unsafe target",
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
  candidateInitReport.commands.initCommand === nativeManualResultArtifactCommands.completedCandidateInit &&
    candidateInitReport.commands.readinessCommand === nativeManualResultArtifactCommands.completedCandidateReadiness &&
    candidateInitReport.commands.applyCommand === nativeManualResultArtifactCommands.completedCandidateApply,
  "candidate init verifier must expose the candidate init, readiness, and apply commands",
);
assert(
  /copies the pending TODO skeleton/.test(candidateInitReport.limitation) &&
    /refuses the explicit default suggested candidate until current native\/manual capture artifacts, canonical notes, and verified manual completion exist/.test(
      candidateInitReport.limitation,
    ) &&
    /refuses to overwrite/.test(candidateInitReport.limitation) &&
    /symlinks, hardlinks to protected sources, or directories/.test(candidateInitReport.limitation) &&
    /rejects live\/template\/draft\/skeleton and native\/manual report targets/.test(candidateInitReport.limitation) &&
    /leaves the real suggested completed-candidate file absent/.test(candidateInitReport.limitation) &&
    /after real native\/manual capture artifacts and notes exist/.test(candidateInitReport.limitation),
  "candidate init report limitation must keep safe initialization boundaries explicit",
);

assert.equal(applyReport.passed, true, "native manual result apply report must pass");
assert.equal(applyReport.status, "not_requested", "apply report must stay no-op without a tester candidate");
assert.equal(applyReport.applied, false, "apply report must not apply without a tester candidate");
assert.equal(applyReport.candidate, null, "no-op apply report must not keep a candidate");
assert.equal(applyReport.target, nativeManualResultArtifacts.liveResults, "apply target changed unexpectedly");
assert(
  applyReport.validationCommand.includes(nativeManualResultArtifactCommands.candidatePlaceholderManualPlan) &&
    applyReport.applyCommand.includes(nativeManualResultArtifactCommands.candidatePlaceholderApply),
  "apply report must expose validation and apply commands",
);
assert(
  /rejects symlink or directory candidates/.test(applyReport.limitation) &&
    /generated template, device draft, candidate skeleton/.test(applyReport.limitation) &&
    /candidate-init\/apply\/queue\/readiness report-shaped files/.test(applyReport.limitation) &&
    /queue-incomplete candidates/.test(applyReport.limitation),
  "apply report limitation must document rejected candidate sources",
);
assert(applySource.includes("disallowedSources"), "apply helper must explicitly disallow unsafe source files");
assert(applySource.includes("FORCE_POSTCHECK_FAILURE"), "apply helper must support rollback verification");
assert.equal(applyNegativeReport.passed, true, "native manual apply negative report must pass");
assert.equal(
  applyNegativeReport.caseCount,
  REQUIRED_APPLY_NEGATIVE_CASES.length,
  "apply negative report case count must match all required invalid candidates",
);
assert.deepEqual(applyNegativeReport.cases.filter((caseResult) => !caseResult.passed), [], "all apply negative cases must pass");
const applyNegativeCaseIds = new Set(applyNegativeReport.cases.map((caseResult) => caseResult.id));
for (const requiredCase of REQUIRED_APPLY_NEGATIVE_CASES) {
  assert(applyNegativeCaseIds.has(requiredCase), `apply negative report must include ${requiredCase}`);
}
assert.equal(
  applyNegativeReport.finalApplyReport,
  "docs/test-cases/native-manual-result-apply-report.json",
  "apply negative report must reset the no-op apply report",
);
assert(
  /rolls back incomplete candidates plus post-apply verification failures/.test(applyNegativeReport.limitation) &&
    /candidate-skeleton/.test(applyNegativeReport.limitation) &&
    /directory/.test(applyNegativeReport.limitation) &&
    /malformed-summary/.test(applyNegativeReport.limitation) &&
    /duplicate-case/.test(applyNegativeReport.limitation) &&
    /unknown-case/.test(applyNegativeReport.limitation) &&
    /missing-required-case/.test(applyNegativeReport.limitation) &&
    /incomplete/.test(applyNegativeReport.limitation) &&
    /queue-incomplete/.test(applyNegativeReport.limitation) &&
    /capture-manifest-incomplete/.test(applyNegativeReport.limitation) &&
    /capture-artifact-file-missing/.test(applyNegativeReport.limitation) &&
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
    /without modifying manual-native-results\.json/.test(applyNegativeReport.limitation),
  "apply negative report limitation must keep rollback boundary explicit",
);
assert.equal(readinessNegativeReport.passed, true, "native manual readiness negative report must pass");
assert.deepEqual(readinessNegativeReport.cases.filter((caseResult) => !caseResult.passed), [], "all readiness negative cases must pass");
const readinessNegativeCaseIds = new Set(readinessNegativeReport.cases.map((caseResult) => caseResult.id));
assert.equal(
  readinessNegativeReport.caseCount,
  REQUIRED_READINESS_NEGATIVE_CASES.length,
  "readiness negative report case count must match all required invalid candidates",
);
for (const requiredCase of REQUIRED_READINESS_NEGATIVE_CASES) {
  assert(readinessNegativeCaseIds.has(requiredCase), `readiness negative report must include ${requiredCase}`);
}
assert.equal(
  readinessNegativeReport.finalReadinessReport,
  "docs/test-cases/native-manual-result-readiness-report.json",
  "readiness negative report must reset the no-op readiness report",
);
assert(
  /candidate-init\/apply\/queue\/readiness report path/.test(readinessNegativeReport.limitation) &&
    /candidate-skeleton/.test(readinessNegativeReport.limitation) &&
    /directory/.test(readinessNegativeReport.limitation) &&
    /malformed-summary/.test(readinessNegativeReport.limitation) &&
    /duplicate-case/.test(readinessNegativeReport.limitation) &&
    /unknown-case/.test(readinessNegativeReport.limitation) &&
    /missing-required-case/.test(readinessNegativeReport.limitation) &&
    /capture-manifest-incomplete/.test(readinessNegativeReport.limitation) &&
    /capture-artifact-file-missing/.test(readinessNegativeReport.limitation) &&
    /passed evidence missing required native\/manual execution queue artifacts/.test(readinessNegativeReport.limitation) &&
    /passed evidence outside the native\/manual execution queue/.test(readinessNegativeReport.limitation) &&
    /passed capture evidence with mismatched adb serials/.test(readinessNegativeReport.limitation) &&
    /passed evidence with stale app source fingerprints/.test(readinessNegativeReport.limitation) &&
    /passed evidence with blocked runtime language/.test(readinessNegativeReport.limitation) &&
    /passed evidence with missing capture commands/.test(readinessNegativeReport.limitation) &&
    /passed evidence with duplicate capture commands/.test(readinessNegativeReport.limitation) &&
    /passed evidence with mismatched capture commands/.test(readinessNegativeReport.limitation) &&
    /passed evidence with environment missing app package/.test(readinessNegativeReport.limitation) &&
    /passed invalid capture provenance evidence/.test(readinessNegativeReport.limitation) &&
    /passed evidence with missing reviewed evidence files/.test(readinessNegativeReport.limitation) &&
    /passed evidence with missing reviewed base device evidence files/.test(readinessNegativeReport.limitation) &&
    /passed evidence with reviewed evidence mentioned only in notes prose/.test(readinessNegativeReport.limitation) &&
    /passed evidence with missing reviewed notes evidence files/.test(readinessNegativeReport.limitation) &&
    /passed evidence with undeclared reviewed evidence files/.test(readinessNegativeReport.limitation) &&
    /duplicate result evidence paths/.test(readinessNegativeReport.limitation) &&
    /passed evidence with duplicate reviewed evidence file paths/.test(readinessNegativeReport.limitation) &&
    /passed evidence with duplicate reviewed evidence sections/.test(readinessNegativeReport.limitation) &&
    /passed evidence with missing evidence review summary/.test(readinessNegativeReport.limitation) &&
    /passed evidence with thin evidence review summary/.test(readinessNegativeReport.limitation) &&
    /passed evidence with missing notes app source fingerprint/.test(readinessNegativeReport.limitation) &&
    /passed flat screenshot evidence/.test(readinessNegativeReport.limitation) &&
    /passed invalid video evidence/.test(readinessNegativeReport.limitation) &&
    /passed wrong output video status evidence/.test(readinessNegativeReport.limitation) &&
    /passed serial mismatch video status evidence/.test(readinessNegativeReport.limitation) &&
    /passed pull serial mismatch video status evidence/.test(readinessNegativeReport.limitation) &&
    /passed stale video status evidence/.test(readinessNegativeReport.limitation) &&
    /passed missing human review native screen evidence/.test(readinessNegativeReport.limitation) &&
    /passed human review notes missing reviewed Web report evidence/.test(readinessNegativeReport.limitation) &&
    /passed missing human review account\/export UI status evidence/.test(readinessNegativeReport.limitation) &&
    /passed invalid gfxinfo evidence/.test(readinessNegativeReport.limitation) &&
    /passed invalid UI hierarchy evidence/.test(readinessNegativeReport.limitation) &&
    /passed invalid device props evidence/.test(readinessNegativeReport.limitation) &&
    /passed stale base screenshot status evidence/.test(readinessNegativeReport.limitation) &&
    /passed stale base UI hierarchy status evidence/.test(readinessNegativeReport.limitation) &&
    /passed stale case screenshot status evidence/.test(readinessNegativeReport.limitation) &&
    /passed wrong output case screenshot status evidence/.test(readinessNegativeReport.limitation) &&
    /passed serial mismatch case screenshot status evidence/.test(readinessNegativeReport.limitation) &&
    /passed wrong app foreground evidence/.test(readinessNegativeReport.limitation) &&
    /passed missing foreground focus evidence/.test(readinessNegativeReport.limitation) &&
    /without modifying manual-native-results\.json/.test(readinessNegativeReport.limitation),
  "readiness negative report limitation must document rejected report-path candidates",
);

const requiredRunbookCommands = [
  "npm run test:native-device-evidence",
  "npm run test:native-fixture-staging",
  "npm run test:native-app-launch-prep",
  "npm run test:native-case-evidence",
  "npm run test:native-manual-evidence-gaps",
  "npm run test:native-manual-capture-commands",
  "bash docs/test-cases/native-manual-capture-commands.sh",
  "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 bash docs/test-cases/native-manual-capture-commands.sh",
  "RUN_NATIVE_CAPTURE_COMMANDS=1 bash docs/test-cases/native-manual-capture-commands.sh",
  "npm run test:native-manual-session-script",
  "npm run native-manual-post-signal-check",
  nativeManualResultArtifactCommands.sessionPlan,
  nativeManualResultArtifactCommands.sessionPrepare,
  nativeManualResultArtifactCommands.sessionCapturePreflight,
  nativeManualResultArtifactCommands.sessionCaptureInteractive,
  nativeManualResultArtifactCommands.sessionCaptureContinuous,
  FINALIZE_SESSION_COMMAND,
  ALL_IN_ONE_SESSION_COMMAND,
  "npm run test:native-manual-session-preflight",
  "npm run test:native-result-draft",
  "npm run test:native-manual-result-entry-checklist",
  nativeManualResultArtifactCommands.completedCandidateInit,
  nativeManualResultArtifactCommands.placeholderReadiness,
  nativeManualResultArtifactCommands.placeholderApply,
  "npm run test:native-result-readiness",
  "npm run test:native-result-readiness-negative",
  "npm run test:native-result-apply-negative",
  "npm run test:native-manual-handoff",
  "npm run test:native-manual-execution-queue",
  "npm run test:manual-plan",
  "npm run test:local-audit",
  "npm run test:completion-audit",
  "git diff --check",
] as const;
for (const command of requiredRunbookCommands) {
  assert(runbook.includes(command), `runbook must include command: ${command}`);
  if (command.startsWith("npm run ") && command !== "npm run test:completion-audit") {
    const scriptName = command.replace(/^npm run /, "").split(/\s+/)[0];
    assert(packageJson.scripts[scriptName], `package.json is missing script for ${command}`);
  }
}
for (const command of runbookReport.verifiedReferences.commands) {
  assert(runbook.includes(command), `runbook report verified command must exist in markdown: ${command}`);
}

const boundaryLiterals = [
  path.basename(nativeManualResultArtifacts.deviceDraft),
  "not execution evidence",
  "must not be treated as completion evidence",
  "Do not mark a case as `passed` from collector output alone",
  "does not execute picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows",
  "The dry run prints the matched command set without adb capture",
  "The preflight-only mode runs `CAPTURE_VALIDATE_ONLY=1` for every matched command and exits before adb capture",
  "keep the same filters for dry run, preflight-only, and execution so the command set you validate is the command set you capture",
  "never updates `manual-native-results.json` or marks a case as passed",
  "Case-specific notes evidence must live under `docs/test-cases/native-device-evidence/`",
  "Every non-visual-review case must also include at least one case-specific image or video evidence path, one case-specific UI hierarchy XML path with its `-ui-hierarchy-status.txt` artifact, and one case-specific notes file",
  "UI hierarchy XML evidence must have an XML declaration, a `<hierarchy>` root, at least one `<node>`, and at least one `text`, `content-desc`, or `resource-id` attribute",
  "Every case-specific `-ui.xml` evidence file in a `passed` result must have a matching `-ui-hierarchy-status.txt` artifact",
  "A `passed` `native-backup-import` result must include native media and UI hierarchy XML evidence for before, after, missing-image-warning, dirty-sanitized, invalid-nonzip, corrupt-manifest, missing-manifest, incompatible-version, and incomplete-failure states",
  "A `passed` `native-export-share-sheets` result must include native media and UI hierarchy XML evidence for inventory-share-sheet, backup-share-sheet, pattern-share-sheet, and completion states",
  "A `passed` `native-runtime-responsiveness` result must include case-specific media, UI hierarchy XML, and `-gfxinfo.txt` artifacts for recognition, backup import, and backup export",
  "A `passed` `native-zoom-gesture` result must include native media and UI hierarchy XML evidence for viewer-open, pinch-zoomed, dragged-zoomed, and viewer-closed states",
  "A `passed` `human-visual-review` result must include the saved Web visual review reports and native visual-review media plus UI hierarchy XML evidence for inventory, pattern detail, and account/export screens",
  "The required notes must keep the exact numbered checklist prefixes generated from `manual-native-plan.json`",
  "A `passed` result is rejected unless its notes or observations explicitly answer every `E*:` required-evidence item, every `S*:` execution step, and every `R*:` expected result for that case",
  "requiredEvidenceChecklist",
  "requiredStepChecklist",
  "expectedResultChecklist",
  "native-manual-result-entry-checklist.md",
  "native-manual-result-entry-checklist-report.json",
  "The checklist is a result-entry aid only; it does not execute native workflows, create or apply a completed candidate, edit `manual-native-results.json`, or provide completion evidence",
  "The checklist remains blocked while evidence files are missing and must not be treated as completion evidence",
  "native-manual-result-candidate-init-report.json",
  "refuses to overwrite files",
] as const;
for (const literal of boundaryLiterals) {
  assert(runbook.includes(literal), `runbook must keep boundary text: ${literal}`);
}

const handoffReportReferences = [
  "scripts/verify-native-manual-handoff.ts",
  "docs/test-cases/native-manual-evidence-gaps-report.json",
  "docs/test-cases/native-manual-result-entry-checklist-report.json",
  "docs/test-cases/native-manual-result-candidate-init-report.json",
  "docs/test-cases/native-manual-handoff-report.json",
  "docs/test-cases/native-manual-handoff.md",
  "npm run test:native-manual-evidence-gaps",
  "npm run test:native-manual-result-entry-checklist",
  "npm run test:native-result-candidate-init-verify",
  "npm run test:native-manual-handoff",
] as const;
for (const reference of handoffReportReferences) {
  assert(localAuditSource.includes(reference), `local audit must reference ${reference}`);
  assert(completionAuditSource.includes(reference), `completion audit must reference ${reference}`);
}

const planCases = plan.cases.map((manualCase) => ({
  id: manualCase.id,
  category: manualCase.category,
  completionBlockersCoveredWhenPassed:
    COMPLETION_BLOCKER_REQUIREMENTS_BY_CASE_ID[manualCase.id as (typeof REQUIRED_CASE_IDS)[number]] ?? [],
  fixtureCount: manualCase.fixtures.length,
  requiredEvidenceCount: manualCase.requiredEvidence.length,
  draftEvidenceCount: draftReport.evidenceCounts[manualCase.id],
  requiredEvidenceChecklistCount: draftReport.requiredEvidenceChecklist[manualCase.id]?.length ?? 0,
  requiredStepChecklistCount: draftReport.requiredStepChecklist[manualCase.id]?.length ?? 0,
  expectedResultChecklistCount: draftReport.expectedResultChecklist[manualCase.id]?.length ?? 0,
  captureCommand: caseEvidenceCaptureReport.captureCommands[manualCase.id]?.[0],
  captureCommands: caseEvidenceCaptureReport.captureCommands[manualCase.id],
  draftCaptureCommands: draftReport.captureCommands[manualCase.id],
  notesTemplate: caseEvidenceCaptureReport.notesTemplates[manualCase.id],
}));
assert(
  planCases.every((manualCase) => manualCase.captureCommand && manualCase.captureCommands?.[0] === manualCase.captureCommand),
  "native manual handoff case captureCommand must be the first capture command for the case",
);
assert.equal(executionQueueReport.passed, true, "native manual execution queue report must pass before handoff verification");
const firstBlockedAction = executionQueueReport.nextActions[0];
assert(firstBlockedAction, "native manual handoff requires at least one execution queue action");
const firstBlockedCaseHandoff = planCases.find((manualCase) => manualCase.id === firstBlockedAction.id);
assert(firstBlockedCaseHandoff, `${firstBlockedAction.id} first blocked case must exist in the handoff case list`);
assert.equal(
  firstBlockedAction.nextCaptureCommand,
  firstBlockedCaseHandoff.captureCommand,
  "native manual handoff first blocked case command must match the case handoff first capture command",
);
assert.equal(
  firstBlockedAction.notesTemplate,
  firstBlockedCaseHandoff.notesTemplate,
  "native manual handoff first blocked case notes template must match the case handoff",
);
const buildFilteredCaptureRecipe = (
  action: (typeof executionQueueReport.nextActions)[number],
  command = action.nextCaptureCommand,
) => {
  const label = captureLabelFromCommand(command);
  return {
    sourceReport: "docs/test-cases/native-manual-execution-queue-report.json",
    caseId: action.id,
    label,
    firstCaptureCommand: command,
    notesTemplate: action.notesTemplate,
    canonicalNotesFile: action.resultEntry.canonicalNotesFile,
    filters: [...nextActionsReport.recommendedSession.captureFilterConsistency.filters],
    dryRunCommand: fillCaptureFilterCommand(
      nextActionsReport.recommendedSession.captureFilterConsistency.dryRunCommand,
      action.id,
      label,
    ),
    executionPreflightCommand: fillCaptureFilterCommand(
      nextActionsReport.recommendedSession.captureFilterConsistency.executionPreflightCommand,
      action.id,
      label,
    ),
    interactiveExecutionCommand: fillCaptureFilterCommand(
      nextActionsReport.recommendedSession.captureFilterConsistency.interactiveExecutionCommand,
      action.id,
      label,
    ),
    continuousExecutionCommand: fillCaptureFilterCommand(
      nextActionsReport.recommendedSession.captureFilterConsistency.continuousExecutionCommand,
      action.id,
      label,
    ),
    rule: nextActionsReport.recommendedSession.captureFilterConsistency.rule,
  };
};
const caseFilteredCaptureRecipes = executionQueueReport.nextActions.map((action) => buildFilteredCaptureRecipe(action));
assertSameOrderedIds(
  "native manual handoff filtered capture recipe case ids",
  caseFilteredCaptureRecipes.map((recipe) => recipe.caseId),
);
const firstBlockedCaseFilteredCaptureRecipe = caseFilteredCaptureRecipes[0];
assert(firstBlockedCaseFilteredCaptureRecipe, "native manual handoff requires a first blocked filtered capture recipe");
assert.deepEqual(firstBlockedCaseFilteredCaptureRecipe, buildFilteredCaptureRecipe(firstBlockedAction));
assert(
  caseFilteredCaptureRecipes.every((recipe) =>
    Object.values(recipe)
      .filter((value): value is string => typeof value === "string")
      .every((value) => !value.includes("<case-id>") && !value.includes("<label>")),
  ),
  "native manual handoff filtered capture recipes must replace filter placeholders",
);
assert(
  caseFilteredCaptureRecipes.every((recipe) => recipe.firstCaptureCommand.includes(`CASE_ID=${recipe.caseId}`)),
  "native manual handoff filtered capture recipes must preserve their case id in the first capture command",
);
const labelFilteredCaptureRecipes = executionQueueReport.nextActions.flatMap((action) =>
  action.captureEvidenceManifest.map((entry) => ({
    ...buildFilteredCaptureRecipe(action, entry.command),
    expectedArtifacts: entry.expectedArtifacts,
    presentArtifacts: entry.presentArtifacts,
    missingArtifacts: entry.missingArtifacts,
    ready: entry.ready,
  })),
);
assert.equal(
  labelFilteredCaptureRecipes.length,
  executionQueueReport.allCaptureCommands.length,
  "native manual handoff label filtered capture recipe count must match every capture command",
);
assert.deepEqual(
  labelFilteredCaptureRecipes.map((recipe) => recipe.firstCaptureCommand),
  executionQueueReport.allCaptureCommands,
  "native manual handoff label filtered capture recipes must preserve capture command order",
);
assert(
  labelFilteredCaptureRecipes.every((recipe) =>
    Object.values(recipe)
      .filter((value): value is string => typeof value === "string")
      .every((value) => !value.includes("<case-id>") && !value.includes("<label>")),
  ),
  "native manual handoff label filtered capture recipes must replace filter placeholders",
);
const missingCaptureArtifactChecklist = labelFilteredCaptureRecipes.map((recipe) => ({
  sourceReport: recipe.sourceReport,
  caseId: recipe.caseId,
  label: recipe.label,
  ready: recipe.ready,
  missingArtifactCount: recipe.missingArtifacts.length,
  missingArtifacts: recipe.missingArtifacts,
  dryRunCommand: recipe.dryRunCommand,
  interactiveExecutionCommand: recipe.interactiveExecutionCommand,
}));
assert.equal(
  missingCaptureArtifactChecklist.length,
  labelFilteredCaptureRecipes.length,
  "native manual handoff missing artifact checklist must cover every label recipe",
);
assert.deepEqual(
  missingCaptureArtifactChecklist.map((item) => item.missingArtifacts),
  labelFilteredCaptureRecipes.map((recipe) => recipe.missingArtifacts),
  "native manual handoff missing artifact checklist must preserve label missing artifact paths",
);
assert.equal(
  missingCaptureArtifactChecklist.reduce((total, item) => total + item.missingArtifactCount, 0),
  labelFilteredCaptureRecipes.reduce((total, recipe) => total + recipe.missingArtifacts.length, 0),
  "native manual handoff missing artifact checklist count must match label recipes",
);
const staleAppSourceRecaptureCases = evidenceGapsReport.caseGaps
  .filter((caseGap) => caseGap.appSourceFingerprintEvidence.staleEvidenceCount > 0)
  .map((caseGap) => {
    const action = executionQueueReport.nextActions.find((candidate) => candidate.id === caseGap.id);
    assert(action, `${caseGap.id} stale app-source recapture case must exist in the execution queue`);
    const resultEntryCase = resultEntryChecklistReport.cases.find((candidate) => candidate.id === caseGap.id);
    assert(resultEntryCase, `${caseGap.id} stale app-source recapture case must exist in the result-entry checklist`);
    return {
      sourceReport: "docs/test-cases/native-manual-evidence-gaps-report.json",
      caseId: caseGap.id,
      readyForResultEntry: caseGap.readyForResultEntry,
      candidateCheckStatus: resultEntryCase.candidateCheckStatus,
      candidateCheckBlockedReason: resultEntryCase.candidateCheckBlockedReason,
      currentFingerprint: caseGap.appSourceFingerprintEvidence.currentFingerprint,
      staleEvidenceCount: caseGap.appSourceFingerprintEvidence.staleEvidenceCount,
      currentEvidenceCount: caseGap.appSourceFingerprintEvidence.currentEvidenceCount,
      staleEvidence: caseGap.appSourceFingerprintEvidence.staleEvidence,
      currentEvidence: caseGap.appSourceFingerprintEvidence.currentEvidence,
      nextCaptureCommand: caseGap.nextCaptureCommand,
      notesTemplate: caseGap.notesTemplate,
      canonicalNotesFile: action.resultEntry.canonicalNotesFile,
      allCaptureCommands: action.allCaptureCommands,
      recaptureInstruction:
        "Recapture every listed native artifact and rewrite canonical notes so each App source fingerprint matches the current manual plan report fingerprint before result entry.",
    };
  });
const staleSourceOnlyRecaptureCases = staleAppSourceRecaptureCases.filter(
  (item) => item.readyForResultEntry === "stale_app_source_evidence_needs_recapture",
);
const nonShortcutStaleAppSourceRecaptureCases = staleAppSourceRecaptureCases.filter(
  (item) => item.readyForResultEntry !== "stale_app_source_evidence_needs_recapture",
);
assert.equal(
  staleAppSourceRecaptureCases.reduce((total, item) => total + item.staleEvidenceCount, 0),
  evidenceGapsReport.totals.staleAppSourceFingerprintEvidence,
  "native manual handoff stale app-source recapture total must match the evidence gap report",
);
assert.equal(
  nextActionsReport.totals.staleAppSourceFingerprintRecoveryInstructions.length,
  evidenceGapsReport.totals.staleAppSourceFingerprintRecoveryInstructions,
  "native manual handoff stale app-source recovery instructions must match the evidence gap recovery total",
);
assert.equal(
  nextActionsReport.totals.staleAppSourceFingerprintRecoveryInstructions.length,
  evidenceGapsReport.totals.staleAppSourceFingerprintEvidence,
  "native manual handoff stale app-source recovery instructions must cover every stale evidence file",
);
assert(
  nextActionsReport.totals.staleAppSourceFingerprintRecoveryInstructions.every(
    (instruction) =>
      instruction.action === "recapture_on_current_app_source" &&
      instruction.currentFingerprint === manualPlanReport.appSourceFingerprint.value &&
      instruction.observedFingerprints.length > 0 &&
      instruction.rule.includes("Do not edit the fingerprint") &&
      instruction.rule.includes("real device or stable simulator") &&
      instruction.rule.includes("completed-candidate evidence"),
  ),
  "native manual handoff stale app-source recovery instructions must preserve recapture guardrails",
);
assert(
  staleAppSourceRecaptureCases.every((item) =>
    item.staleEvidence.every(
      (evidence) =>
        evidence.path.startsWith(`${DEVICE_EVIDENCE_DIR}/`) &&
        !evidence.current &&
        evidence.fingerprints.every((fingerprint) => fingerprint !== item.currentFingerprint),
    ),
  ),
  "native manual handoff stale app-source recapture cases must expose only stale native evidence paths",
);
assert(
  staleAppSourceRecaptureCases.every(
    (item) =>
      item.candidateCheckStatus === "blocked_missing_evidence_files" &&
      item.candidateCheckBlockedReason.includes(item.caseId) &&
      item.candidateCheckBlockedReason.includes(item.canonicalNotesFile) &&
      /capture artifact/.test(item.candidateCheckBlockedReason),
  ),
  "native manual handoff stale app-source recapture cases must expose per-case candidate check blockers",
);
assert(
  staleAppSourceRecaptureCases.every((item) => item.currentFingerprint === manualPlanReport.appSourceFingerprint.value),
  "native manual handoff stale app-source recapture cases must use the current manual plan fingerprint",
);
assert.deepEqual(
  nextActionsReport.recommendedSession.staleSourceOnlyCapture.caseIds,
  staleSourceOnlyRecaptureCases.map((item) => item.caseId),
  "native manual handoff stale-source-only capture shortcut must match queue stale-source recapture cases",
);
assert.equal(
  nextActionsReport.recommendedSession.staleSourceOnlyCapture.commandCount,
  staleSourceOnlyRecaptureCases.reduce((total, item) => total + item.allCaptureCommands.length, 0),
  "native manual handoff stale-source-only capture command count must match stale-source recapture commands",
);
assert(
  nonShortcutStaleAppSourceRecaptureCases.every((item) => item.readyForResultEntry === "missing_evidence_files"),
  "native manual handoff non-shortcut stale app-source cases must explain their non-stale-only blocker",
);
assert(
  nonShortcutStaleAppSourceRecaptureCases.every(
    (item) => !nextActionsReport.recommendedSession.staleSourceOnlyCapture.caseIds.includes(item.caseId),
  ),
  "native manual handoff non-shortcut stale app-source cases must be excluded from STALE_SOURCE_ONLY=1",
);
assert.equal(
  staleSourceOnlyRecaptureCases.length + nonShortcutStaleAppSourceRecaptureCases.length,
  staleAppSourceRecaptureCases.length,
  "native manual handoff stale app-source shortcut partition must cover every stale case",
);
assert(
  nextActionsReport.recommendedSession.staleSourceOnlyCapture.dryRunCommand.includes("STALE_SOURCE_ONLY=1") &&
    nextActionsReport.recommendedSession.staleSourceOnlyCapture.executionPreflightCommand.includes(
      "RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1",
    ) &&
    nextActionsReport.recommendedSession.staleSourceOnlyCapture.interactiveExecutionCommand.includes(
      "RUN_NATIVE_CAPTURE_CONFIRM_EACH=1",
    ),
  "native manual handoff stale-source-only capture shortcut must expose dry-run, preflight, and interactive commands",
);
const firstBlockedCaseFilteredCaptureRecipeLegacy = {
  sourceReport: "docs/test-cases/native-manual-execution-queue-report.json",
  caseId: firstBlockedAction.id,
  label: captureLabelFromCommand(firstBlockedAction.nextCaptureCommand),
  firstCaptureCommand: firstBlockedAction.nextCaptureCommand,
  notesTemplate: firstBlockedAction.notesTemplate,
  canonicalNotesFile: firstBlockedAction.resultEntry.canonicalNotesFile,
  filters: [...nextActionsReport.recommendedSession.captureFilterConsistency.filters],
  dryRunCommand: fillCaptureFilterCommand(
    nextActionsReport.recommendedSession.captureFilterConsistency.dryRunCommand,
    firstBlockedAction.id,
    captureLabelFromCommand(firstBlockedAction.nextCaptureCommand),
  ),
  executionPreflightCommand: fillCaptureFilterCommand(
    nextActionsReport.recommendedSession.captureFilterConsistency.executionPreflightCommand,
    firstBlockedAction.id,
    captureLabelFromCommand(firstBlockedAction.nextCaptureCommand),
  ),
  interactiveExecutionCommand: fillCaptureFilterCommand(
    nextActionsReport.recommendedSession.captureFilterConsistency.interactiveExecutionCommand,
    firstBlockedAction.id,
    captureLabelFromCommand(firstBlockedAction.nextCaptureCommand),
  ),
  continuousExecutionCommand: fillCaptureFilterCommand(
    nextActionsReport.recommendedSession.captureFilterConsistency.continuousExecutionCommand,
    firstBlockedAction.id,
    captureLabelFromCommand(firstBlockedAction.nextCaptureCommand),
  ),
  rule: nextActionsReport.recommendedSession.captureFilterConsistency.rule,
};
assert.deepEqual(
  firstBlockedCaseFilteredCaptureRecipe,
  firstBlockedCaseFilteredCaptureRecipeLegacy,
  "native manual handoff first blocked recipe must preserve the legacy recipe shape",
);
assert.deepEqual(
  {
    caseId: nextActionsReport.recommendedSession.nextRecommendedCapture.caseId,
    captureLabel: nextActionsReport.recommendedSession.nextRecommendedCapture.captureLabel,
    nextCaptureCommand: nextActionsReport.recommendedSession.nextRecommendedCapture.nextCaptureCommand,
    filteredDryRunCommand: nextActionsReport.recommendedSession.nextRecommendedCapture.filteredDryRunCommand,
    filteredPreflightCommand: nextActionsReport.recommendedSession.nextRecommendedCapture.filteredPreflightCommand,
    filteredInteractiveCommand: nextActionsReport.recommendedSession.nextRecommendedCapture.filteredInteractiveCommand,
    notesTemplate: nextActionsReport.recommendedSession.nextRecommendedCapture.notesTemplate,
    canonicalNotesFile: nextActionsReport.recommendedSession.nextRecommendedCapture.canonicalNotesFile,
    suggestedCandidateFile: nextActionsReport.recommendedSession.nextRecommendedCapture.suggestedCandidateFile,
    readyForResultEntry: nextActionsReport.recommendedSession.nextRecommendedCapture.readyForResultEntry,
    candidateCheckStatus: nextActionsReport.recommendedSession.nextRecommendedCapture.candidateCheckStatus,
  },
  {
    caseId: firstBlockedCaseFilteredCaptureRecipe.caseId,
    captureLabel: firstBlockedCaseFilteredCaptureRecipe.label,
    nextCaptureCommand: firstBlockedCaseFilteredCaptureRecipe.firstCaptureCommand,
    filteredDryRunCommand: firstBlockedCaseFilteredCaptureRecipe.dryRunCommand,
    filteredPreflightCommand: firstBlockedCaseFilteredCaptureRecipe.executionPreflightCommand,
    filteredInteractiveCommand: firstBlockedCaseFilteredCaptureRecipe.interactiveExecutionCommand,
    notesTemplate: firstBlockedCaseFilteredCaptureRecipe.notesTemplate,
    canonicalNotesFile: firstBlockedCaseFilteredCaptureRecipe.canonicalNotesFile,
    suggestedCandidateFile: nativeManualResultArtifacts.completedCandidate,
    readyForResultEntry: firstBlockedAction.readyForResultEntry,
    candidateCheckStatus: firstBlockedAction.candidateCheckStatus,
  },
  "native manual handoff recommended next capture must mirror the first blocked filtered capture recipe commands",
);
assert(
  nextActionsReport.recommendedSession.nextRecommendedCapture.candidateCheckBlockedReason.includes(
    firstBlockedCaseFilteredCaptureRecipe.canonicalNotesFile,
  ),
  "native manual handoff recommended next capture blocked reason must name the canonical notes file",
);
const formatMarkdownList = (items: readonly string[], empty = "None") =>
  items.length ? items.map((item) => `- ${item}`).join("\n") : `- ${empty}`;
const formatMarkdownCommands = (commands: readonly string[], empty = "None") =>
  commands.length ? commands.map((command) => `- \`${command}\``).join("\n") : `- ${empty}`;
const formatMarkdownNumberedList = (items: readonly string[], empty = "None") =>
  items.length ? items.map((item, index) => `${index + 1}. ${item}`).join("\n") : `- ${empty}`;
const formatMarkdownTableRow = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
const finalCompletionAuditCommand = nextActionsReport.recommendedSession.finalizationHandoff.completionAuditCommand;
const recommendedSessionCommands = nextActionsReport.recommendedSession.recommendedConnectedDeviceSequence;
const requireRecommendedSessionPhase = (phase: string) => {
  const command = nextActionsReport.recommendedSession.commands.find((sessionCommand) => sessionCommand.phase === phase);
  assert(command, `native manual handoff requires recommended session phase: ${phase}`);
  return command;
};
const requireRecommendedSessionCommand = (command: string) => {
  assert(
    recommendedSessionCommands.includes(command),
    `native manual handoff quick start requires recommended session command: ${command}`,
  );
  return command;
};
const currentTargetGateCommand = requireRecommendedSessionCommand(nextActionsReport.recommendedSequence[0].unblockSequence[0].command);
const wirelessAdbDiscoverCommand = requireRecommendedSessionCommand("npm run test:wireless-adb-target");
const wirelessAdbPairCommand = requireRecommendedSessionCommand(
  "WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
);
const wirelessAdbConnectCommand = requireRecommendedSessionCommand(
  "WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
);
const wirelessAdbRetryHistoricalCommand = requireRecommendedSessionCommand(
  "WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
);
const refreshTargetSignalCommand = requireRecommendedSessionCommand("npm run test:native-target-signal");
const refreshUnblockerCommand = requireRecommendedSessionCommand("npm run test:native-unblocker");
const generateSessionScriptCommand = requireRecommendedSessionCommand("npm run test:native-manual-session-script");
const postSignalCheckCommand = requireRecommendedSessionCommand("npm run native-manual-post-signal-check");
const prepareSessionCommand = requireRecommendedSessionCommand(nativeManualResultArtifactCommands.sessionPrepare);
const preflightSessionCommand = requireRecommendedSessionCommand("npm run test:native-manual-session-preflight");
const capturePreflightSessionCommand = requireRecommendedSessionCommand(
  nativeManualResultArtifactCommands.sessionCapturePreflight,
);
const captureInteractiveSessionCommand = requireRecommendedSessionCommand(
  nativeManualResultArtifactCommands.sessionCaptureInteractive,
);
const candidateReadinessCommand = requireRecommendedSessionCommand(
  nativeManualResultArtifactCommands.completedCandidateReadiness,
);
const candidateApplyCommand = requireRecommendedSessionCommand(
  nativeManualResultArtifactCommands.completedCandidateApply,
);
const finalizeSessionCommand = requireRecommendedSessionCommand(FINALIZE_SESSION_COMMAND);
assert(
  requireRecommendedSessionPhase("capture-continuous").requiresConnectedDevice,
  "capture-continuous session command must require a connected device",
);

const connectedDeviceQuickStart: ConnectedDeviceQuickStart = {
  title: "Connected-Device Quick Start",
  steps: [
    "Connect a real Android device or stable simulator that can launch the app UI.",
    `Run \`${NATIVE_HOST_CAPABILITY_COMMAND}\` to refresh host adb/KVM/emulator/USB diagnostics; it writes \`${NATIVE_HOST_CAPABILITY_REPORT}\` and is not completion evidence. Current USB visibility: sysfs=${nextActionsReport.recommendedSequence[0].hostCapability.usb.sysfsExists}, /dev/bus/usb=${nextActionsReport.recommendedSequence[0].hostCapability.usb.devBusUsbExists}, usbDevices=${nextActionsReport.recommendedSequence[0].hostCapability.usb.deviceCount}, androidUsb=${nextActionsReport.recommendedSequence[0].hostCapability.usb.androidLikeDeviceCount}.`,
    `Run \`${currentTargetGateCommand}\` for the current native-target gate; it is gate evidence only, not completion evidence.`,
    `Run \`${wirelessAdbDiscoverCommand}\` to discover wireless adb services if USB adb is not already online.`,
    `If the device shows a pairing code, run \`${wirelessAdbPairCommand}\`; the pair code is redacted from saved reports.`,
    `If the device is already paired, run \`${wirelessAdbConnectCommand}\`.`,
    `If a prior device endpoint may still be reusable, run \`${wirelessAdbRetryHistoricalCommand}\`; it writes sidecar diagnostic evidence only.`,
    `Run \`${refreshTargetSignalCommand}\` after a target signal appears.`,
    `Run \`${refreshUnblockerCommand}\`; continue only when it reports a native target signal.`,
    `Run \`${refreshTargetSignalCommand}\` to confirm the target signal after unblocker refresh.`,
    `Run \`${generateSessionScriptCommand}\` to refresh the phase-gated session helper.`,
    `Run \`${postSignalCheckCommand}\`; continue only when the post-signal gates pass.`,
    `Run \`${prepareSessionCommand}\`.`,
    `Rerun \`${preflightSessionCommand}\` after prepare.`,
    `Run \`${capturePreflightSessionCommand}\`.`,
    `Run \`${captureInteractiveSessionCommand}\`.`,
    `Fill \`docs/test-cases/native-manual-result-entry-checklist.md\`, then initialize \`${nativeManualResultArtifacts.completedCandidate}\`.`,
    `Run \`${candidateReadinessCommand}\`.`,
    `Run \`${candidateApplyCommand}\`.`,
    `Optionally run \`${finalizeSessionCommand}\` as the session-wrapper finalization check.`,
    `Run \`${finalCompletionAuditCommand}\`; completion is only achieved when it reports zero blockers.`,
  ],
  rerunGuard:
    "Do not repeat prior blocked emulator, package-reuse, quick-capture, picker, share-sheet, gesture, responsiveness, or visual-review attempts before a new native target signal exists.",
};

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  rerunGate: nextActionsReport.recommendedSequence[0].rerunGate,
  plan: {
    file: "docs/test-cases/manual-native-plan.json",
    caseCount: plan.cases.length,
    requiredCaseCount: plan.cases.filter((manualCase) => manualCase.required).length,
    fixtureCount: plan.fixtures.length,
    caseIds: plan.cases.map((manualCase) => manualCase.id),
    requiredFixturePaths,
  },
  manualPlanReport: manualPlanReportGate,
  runbook: {
    file: "docs/test-cases/native-manual-runbook.md",
    report: "docs/test-cases/native-manual-runbook-report.json",
    commandCount: runbookReport.verifiedReferences.commands.length,
    requiredCommands: runbookReport.verifiedReferences.commands,
  },
  connectTarget: {
    sourceReport: "docs/test-cases/native-manual-next-actions-report.json",
    phase: nextActionsReport.recommendedSequence[0].phase,
    status: nextActionsReport.recommendedSequence[0].status,
    recommendedAdbCommand: nextActionsReport.recommendedSequence[0].recommendedAdbCommand,
    recommendedAdbCommandSource: nextActionsReport.recommendedSequence[0].recommendedAdbCommandSource,
    fallbackAdbCommand: nextActionsReport.recommendedSequence[0].fallbackAdbCommand,
    fallbackAdbCommandSource: nextActionsReport.recommendedSequence[0].fallbackAdbCommandSource,
    diagnosticAdbCommand: nextActionsReport.recommendedSequence[0].diagnosticAdbCommand,
    hostCapabilityCommand: nextActionsReport.recommendedSequence[0].hostCapabilityCommand,
    hostCapabilityReport: nextActionsReport.recommendedSequence[0].hostCapabilityReport,
    hostCapability: nextActionsReport.recommendedSequence[0].hostCapability as HostCapabilitySummary,
    rerunGate: nextActionsReport.recommendedSequence[0].rerunGate,
    unblockSequence: nextActionsReport.recommendedSequence[0].unblockSequence,
  },
  recommendedSession: nextActionsReport.recommendedSession,
  connectedDeviceQuickStart,
  firstBlockedCaseFilteredCaptureRecipe,
  caseFilteredCaptureRecipes,
  labelFilteredCaptureRecipes,
  missingCaptureArtifactChecklist,
  fixtureStaging: {
    file: "docs/test-cases/native-fixture-staging-report.json",
    deviceDirectory: fixtureStagingReport.deviceDirectory,
    fixtureCount: fixtureStagingReport.localFixtures.length,
    result: fixtureStagingReport.assessment.result,
    manualCasesStillRequired: fixtureStagingReport.manualCasesStillRequired,
  },
  appLaunchPrep: {
    file: "docs/test-cases/native-app-launch-prep-report.json",
    packageName: appLaunchPrepReport.app.packageName,
    mainActivity: appLaunchPrepReport.app.mainActivity,
    result: appLaunchPrepReport.assessment.result,
    manualCasesStillRequired: appLaunchPrepReport.manualCasesStillRequired,
  },
  caseEvidenceCapture: {
    file: "docs/test-cases/native-case-evidence-capture-report.json",
    result: caseEvidenceCaptureReport.assessment.result,
    manualCasesStillRequired: caseEvidenceCaptureReport.manualCasesStillRequired,
    commandExamples: caseEvidenceCaptureReport.commandExamples,
    captureCommands: caseEvidenceCaptureReport.captureCommands,
    notesTemplates: caseEvidenceCaptureReport.notesTemplates,
    capturedArtifacts: caseEvidenceCaptureReport.capturedArtifacts,
  },
  draft: {
    file: nativeManualResultArtifacts.deviceDraft,
    report: "docs/test-cases/native-manual-result-draft-report.json",
    overallStatus: draftReport.resultStatus.overallStatus,
    pending: draftReport.resultStatus.pending,
    passed: draftReport.resultStatus.passed,
    blocked: draftReport.resultStatus.blocked,
    failed: draftReport.resultStatus.failed,
  },
  evidenceGaps: {
    file: "docs/test-cases/native-manual-evidence-gaps-report.json",
    status: evidenceGapsReport.status,
    missingEvidence: evidenceGapsReport.totals.missingEvidence,
    missingEvidenceFiles: nextActionsReport.totals.missingEvidenceFiles,
    staleAppSourceFingerprintEvidence: evidenceGapsReport.totals.staleAppSourceFingerprintEvidence,
    caseCount: evidenceGapsReport.caseCount,
    nextCommands: evidenceGapsReport.nextCommands,
    manualCasesStillRequired: evidenceGapsReport.manualCasesStillRequired,
  },
  staleAppSourceRecapture: {
    sourceReport: "docs/test-cases/native-manual-evidence-gaps-report.json",
    currentFingerprint: manualPlanReport.appSourceFingerprint.value,
    caseCount: staleAppSourceRecaptureCases.length,
    staleSourceOnlyCaseCount: staleSourceOnlyRecaptureCases.length,
    nonShortcutCaseCount: nonShortcutStaleAppSourceRecaptureCases.length,
    staleEvidenceCount: evidenceGapsReport.totals.staleAppSourceFingerprintEvidence,
    staleSourceOnlyCaseIds: staleSourceOnlyRecaptureCases.map((item) => item.caseId),
    recoveryInstructionCount: nextActionsReport.totals.staleAppSourceFingerprintRecoveryInstructions.length,
    recoveryInstructions: nextActionsReport.totals.staleAppSourceFingerprintRecoveryInstructions,
    nonShortcutCases: nonShortcutStaleAppSourceRecaptureCases.map((item) => ({
      caseId: item.caseId,
      readyForResultEntry: item.readyForResultEntry,
      nextCaptureCommand: item.nextCaptureCommand,
      reason:
        "This case has stale App source fingerprint evidence but is not included in STALE_SOURCE_ONLY=1 because the queue reports a stronger non-stale-only blocker.",
    })),
    cases: staleAppSourceRecaptureCases,
    instruction:
      "Present native/manual files with stale App source fingerprints cannot be used as completion evidence. Recapture these cases on a connected target and keep the generated provenance plus canonical notes on the current fingerprint.",
  },
  resultEntryChecklist: {
    file: "docs/test-cases/native-manual-result-entry-checklist.md",
    report: "docs/test-cases/native-manual-result-entry-checklist-report.json",
    sessionPreflightReport: "docs/test-cases/native-manual-session-preflight-report.json",
    command: "npm run test:native-manual-result-entry-checklist",
    status: resultEntryChecklistReport.status,
    caseCount: resultEntryChecklistReport.summary.caseCount,
    captureCommandCount: resultEntryChecklistReport.summary.captureCommandCount,
    blockedResultEntryCaseCount: resultEntryChecklistReport.summary.blockedResultEntryCaseCount,
    resultEntrySummary: sessionPreflightReport.resultEntrySummary,
    suggestedCandidateFile: resultEntryChecklistReport.candidateFlow.suggestedCandidateFile,
    candidateCheckStatus: resultEntryChecklistReport.candidateFlow.candidateCheckStatus,
    candidateCheckBlockedReason: resultEntryChecklistReport.candidateFlow.candidateCheckBlockedReason,
    sessionPreflightCandidateCheckStatus: sessionPreflightReport.resultCandidateSafety.candidateCheckStatus,
    sessionPreflightCaseReadinessBlockerCount: sessionPreflightReport.resultCandidateSafety.caseReadinessBlockerCount,
    sessionPreflightCaseReadinessBlockers: sessionPreflightReport.resultCandidateSafety.caseReadinessBlockers,
    sessionPreflightClosedGateChecks:
      sessionPreflightReport.dependencyReports.sessionScript.rerunGateExecutionBlockChecks.map((check) => ({
        name: check.name,
        phase: check.phase,
        skipped: check.skipped,
        exitCode: check.exitCode,
        stderrIncludesClosedGateReason: check.stderrIncludesClosedGateReason,
        stoppedBeforePhaseWork: check.stoppedBeforePhaseWork,
        acceptableNewSignalsPrinted: check.acceptableNewSignalsPrinted,
      })),
    caseNextStepSummary: resultEntryChecklistReport.caseNextStepSummary,
    requiredFieldsToUpdate: resultEntryChecklistReport.candidateFlow.requiredFieldsToUpdate,
    completionBlockerCoverage: resultEntryChecklistReport.completionBlockerCoverage,
    completionBoundary: resultEntryChecklistReport.completionBoundary,
    manualCasesStillRequired: resultEntryChecklistReport.summary.manualCasesStillRequired,
  },
  apply: {
    candidateInitReport: "docs/test-cases/native-manual-result-candidate-init-report.json",
    candidateSafety: candidateInitReport.candidateSafety,
    file: "docs/test-cases/native-manual-result-apply-report.json",
    readinessReport: "docs/test-cases/native-manual-result-readiness-report.json",
    readinessNegativeReport: "docs/test-cases/native-manual-result-readiness-negative-report.json",
    negativeReport: "docs/test-cases/native-manual-result-apply-negative-report.json",
    status: applyReport.status,
    applied: applyReport.applied,
    target: applyReport.target,
    rejectedCandidateCases: [...REQUIRED_APPLY_NEGATIVE_CASES],
  },
  auditIntegration: {
    packageScript: "test:native-manual-handoff",
    evidenceGapScript: "test:native-manual-evidence-gaps",
    executionQueueScript: "test:native-manual-execution-queue",
    resultEntryChecklistScript: "test:native-manual-result-entry-checklist",
    resultCandidateInitScript: "test:native-result-candidate-init",
    resultCandidateInitVerifyScript: "test:native-result-candidate-init-verify",
    resultReadinessScript: "test:native-result-readiness",
    resultReadinessNegativeScript: "test:native-result-readiness-negative",
    localAuditGapStep: "native-manual-evidence-gaps",
    localAuditExecutionQueueStep: "native-manual-execution-queue",
    localAuditResultEntryChecklistStep: "native-manual-result-entry-checklist",
    localAuditResultCandidateInitStep: "native-result-candidate-init-verify",
    localAuditResultReadinessStep: "native-result-readiness-noop",
    localAuditResultReadinessNegativeStep: "native-result-readiness-negative",
    localAuditStep: "native-manual-handoff",
    completionAuditGapArtifact: "docs/test-cases/native-manual-evidence-gaps-report.json",
    completionAuditExecutionQueueArtifact: "docs/test-cases/native-manual-execution-queue-report.json",
    completionAuditResultEntryChecklistArtifact: "docs/test-cases/native-manual-result-entry-checklist-report.json",
    completionAuditResultCandidateInitArtifact: "docs/test-cases/native-manual-result-candidate-init-report.json",
    completionAuditResultReadinessArtifact: "docs/test-cases/native-manual-result-readiness-report.json",
    completionAuditResultReadinessNegativeArtifact: "docs/test-cases/native-manual-result-readiness-negative-report.json",
    completionAuditArtifact: "docs/test-cases/native-manual-handoff-report.json",
    completionAuditMarkdownArtifact: "docs/test-cases/native-manual-handoff.md",
    completionAuditGapSnapshotKey: "nativeManualEvidenceGaps",
    completionAuditExecutionQueueSnapshotKey: "nativeManualExecutionQueue",
    completionAuditResultEntryChecklistSnapshotKey: "nativeManualResultEntryChecklist",
    completionAuditResultCandidateInitSnapshotKey: "nativeManualResultCandidateInit",
    completionAuditResultReadinessSnapshotKey: "nativeManualResultReadiness",
    completionAuditResultReadinessNegativeSnapshotKey: "nativeManualResultReadinessNegative",
    completionAuditSnapshotKey: "nativeManualHandoff",
  },
  caseHandoff: planCases,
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
  limitation:
    "This verifier checks that the native/manual execution handoff is synchronized across plan, runbook, draft, apply helpers, and audits. It does not execute native picker, document picker, share-sheet, gesture, responsiveness, or visual-review workflows, and it must not be treated as completion evidence.",
};
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
const handoffMarkdown = [
  "# Native Manual Handoff",
  "",
  `Generated: ${report.generatedAt}`,
  "",
  `This file is generated by \`npm run test:native-manual-handoff\` from the same audited data written to \`${HANDOFF_REPORT_ARTIFACT}\`. It is a connected-device handoff entrypoint only, not completion evidence.`,
  "",
  "## Current Status",
  "",
  `- Native/manual status: ${report.evidenceGaps.status}`,
  `- Required cases: ${report.plan.requiredCaseCount}`,
  `- Missing evidence files: ${report.evidenceGaps.missingEvidence}`,
  "- Missing evidence file paths:",
  formatMarkdownList(report.evidenceGaps.missingEvidenceFiles.map((evidence) => `\`${evidence.path}\` (${evidence.caseId}, ${evidence.kind})`)),
  `- Stale App source fingerprint evidence: ${report.evidenceGaps.staleAppSourceFingerprintEvidence}`,
  `- Stale-source recapture cases: ${report.staleAppSourceRecapture.caseCount}`,
  `- Stale-source shortcut cases: ${report.staleAppSourceRecapture.staleSourceOnlyCaseCount}`,
  `- Non-shortcut stale cases: ${report.staleAppSourceRecapture.nonShortcutCaseCount}`,
  `- Manual cases still required: ${report.evidenceGaps.manualCasesStillRequired}`,
  `- Native rerun gate: ${report.rerunGate.status}`,
  `- Repeat blocked native attempts: ${report.rerunGate.shouldRepeatBlockedNativeAttempts}`,
  `- Connect target status: ${report.connectTarget.status}`,
  `- Recommended adb command: \`${report.connectTarget.recommendedAdbCommand}\` (${report.connectTarget.recommendedAdbCommandSource})`,
  `- Fallback adb command: \`${report.connectTarget.fallbackAdbCommand}\` (${report.connectTarget.fallbackAdbCommandSource})`,
  `- Host local native target signal: ${report.connectTarget.hostCapability.localNativeTargetSignalAvailable}`,
  `- Host adb online devices: ${report.connectTarget.hostCapability.onlineAdbDeviceCount}`,
  `- Host KVM device: ${report.connectTarget.hostCapability.devKvmExists}`,
  `- Host emulator acceleration: ${report.connectTarget.hostCapability.hardwareAcceleratedEmulatorAvailable}`,
  `- Host USB sysfs \`${report.connectTarget.hostCapability.usb.sysfsRoot}\`: ${report.connectTarget.hostCapability.usb.sysfsExists}`,
  `- Host /dev/bus/usb: ${report.connectTarget.hostCapability.usb.devBusUsbExists}`,
  `- Host USB devices: ${report.connectTarget.hostCapability.usb.deviceCount}`,
  `- Host Android-like USB devices: ${report.connectTarget.hostCapability.usb.androidLikeDeviceCount}`,
  "",
  "Connect target unblock sequence:",
  "",
  "The rows below describe the ordered gate sequence. When the current status is blocked, `executableNow=false` means the step is not usable as completion evidence yet; use the wait and diagnostic commands above only to watch for a new target signal.",
  ...report.connectTarget.unblockSequence.flatMap((step) => [
    `- ${step.id}: executableNow=${step.executableNow}`,
    `  - Action: ${step.action}`,
    `  - Command: \`${step.command}\``,
    `  - Evidence: \`${step.evidence}\``,
  ]),
  "",
  "Acceptable new native target signals:",
  formatMarkdownList(report.rerunGate.acceptableNewSignals),
  "",
  `## ${report.connectedDeviceQuickStart.title}`,
  "",
  formatMarkdownNumberedList(report.connectedDeviceQuickStart.steps),
  "",
  report.connectedDeviceQuickStart.rerunGuard,
  "",
  "## Next Recommended Capture",
  "",
  `- Case: ${report.recommendedSession.nextRecommendedCapture.caseId}`,
  `- Label: ${report.recommendedSession.nextRecommendedCapture.captureLabel}`,
  `- Queue command: \`${report.recommendedSession.nextRecommendedCapture.nextCaptureCommand}\``,
  `- Filtered dry run: \`${report.recommendedSession.nextRecommendedCapture.filteredDryRunCommand}\``,
  `- Filtered preflight: \`${report.recommendedSession.nextRecommendedCapture.filteredPreflightCommand}\``,
  `- Filtered interactive capture: \`${report.recommendedSession.nextRecommendedCapture.filteredInteractiveCommand}\``,
  `- Canonical notes: \`${report.recommendedSession.nextRecommendedCapture.canonicalNotesFile}\``,
  `- Notes template: \`${report.recommendedSession.nextRecommendedCapture.notesTemplate}\``,
  `- Completed candidate: \`${report.recommendedSession.nextRecommendedCapture.suggestedCandidateFile}\``,
  `- Result-entry status: ${report.recommendedSession.nextRecommendedCapture.readyForResultEntry}`,
  `- Candidate checks: ${report.recommendedSession.nextRecommendedCapture.candidateCheckStatus}`,
  `- Candidate blocked reason: ${report.recommendedSession.nextRecommendedCapture.candidateCheckBlockedReason}`,
  `- Capture artifacts ready: ${String(report.recommendedSession.nextRecommendedCapture.artifactStatus.ready)}`,
  `- Capture artifacts expected: ${report.recommendedSession.nextRecommendedCapture.artifactStatus.expectedArtifactCount}`,
  `- Capture artifacts present: ${report.recommendedSession.nextRecommendedCapture.artifactStatus.presentArtifactCount}`,
  `- Capture artifacts missing: ${report.recommendedSession.nextRecommendedCapture.artifactStatus.missingArtifactCount}`,
  `- Capture artifacts invalid: ${report.recommendedSession.nextRecommendedCapture.artifactStatus.invalidArtifactCount}`,
  "- Expected artifact paths:",
  formatMarkdownList(report.recommendedSession.nextRecommendedCapture.artifactStatus.expectedArtifacts),
  "- Missing artifact paths:",
  formatMarkdownList(report.recommendedSession.nextRecommendedCapture.artifactStatus.missingArtifacts),
  "- Invalid artifact paths:",
  formatMarkdownList(report.recommendedSession.nextRecommendedCapture.artifactStatus.invalidArtifacts),
  "- Invalid artifact reasons:",
  formatMarkdownList(
    report.recommendedSession.nextRecommendedCapture.artifactStatus.invalidArtifactDetails.map(
      (detail) => `${detail.artifact}: ${detail.reason}`,
    ),
  ),
  "- Keep the same case and label across dry run, preflight, and interactive capture.",
  "",
  "## Connected-Device Sequence",
  "",
  formatMarkdownCommands(report.recommendedSession.recommendedConnectedDeviceSequence),
  "",
  "## Optional Continuous Capture",
  "",
  `- Command: \`${report.recommendedSession.optionalContinuousCaptureCommand}\``,
  "- Use this only after the matching filtered dry run and preflight command set is known to be safe to run without per-capture prompts.",
  "- The connected-device quick start keeps interactive capture as the default path.",
  "",
  "## Finalization Handoff",
  "",
  `- Completed candidate path: \`${report.recommendedSession.finalizationHandoff.candidatePath}\``,
  `- Candidate path placeholder: \`${report.recommendedSession.finalizationHandoff.candidatePathPlaceholder}\``,
  `- Candidate initialization command: \`${report.recommendedSession.finalizationHandoff.candidateInitializationCommand}\``,
  `- Candidate readiness command: \`${report.recommendedSession.finalizationHandoff.candidateReadinessCommand}\``,
  `- Candidate apply command: \`${report.recommendedSession.finalizationHandoff.candidateApplyCommand}\``,
  `- Finalize session command: \`${report.recommendedSession.finalizationHandoff.finalizeSessionCommand}\``,
  `- All-in-one session command: \`${report.recommendedSession.finalizationHandoff.allInOneSessionCommand}\``,
  `- Final completion audit command: \`${report.recommendedSession.finalizationHandoff.completionAuditCommand}\``,
  "- Pre-finalize checklist:",
  ...report.recommendedSession.finalizationHandoff.preFinalizeChecklist.map((item) => `  - ${item}`),
  "- Guardrails:",
  `  - Candidate must exist: ${report.recommendedSession.finalizationHandoff.guardrails.candidateMustExist}`,
  `  - Candidate separate from live results: ${report.recommendedSession.finalizationHandoff.guardrails.candidateMustBeSeparateFromLiveResults}`,
  `  - Candidate must not be placeholder: ${report.recommendedSession.finalizationHandoff.guardrails.candidateMustNotBePlaceholder}`,
  `  - Candidate init is completion evidence: ${!report.recommendedSession.finalizationHandoff.guardrails.initializationDoesNotCreateCompletionEvidence}`,
  `  - Readiness required before apply: ${report.recommendedSession.finalizationHandoff.guardrails.readinessRequiredBeforeApply}`,
  `  - Apply required before completion audit: ${report.recommendedSession.finalizationHandoff.guardrails.applyRequiredBeforeCompletionAudit}`,
  `  - Completion evidence requires zero-blocker audit: ${report.recommendedSession.finalizationHandoff.guardrails.completionEvidenceRequiresZeroBlockerAudit}`,
  "",
  "## Stale App Source Recapture",
  "",
  `- Source report: \`${report.staleAppSourceRecapture.sourceReport}\``,
  `- Current App source fingerprint: ${report.staleAppSourceRecapture.currentFingerprint}`,
  `- Stale evidence count: ${report.staleAppSourceRecapture.staleEvidenceCount}`,
  `- All stale-fingerprint cases: ${report.staleAppSourceRecapture.caseCount}`,
  `- Shortcut-eligible stale-source-only cases: ${report.staleAppSourceRecapture.staleSourceOnlyCaseCount}`,
  `- Non-shortcut stale cases: ${report.staleAppSourceRecapture.nonShortcutCaseCount}`,
  `- Artifact-level recapture actions: ${report.staleAppSourceRecapture.recoveryInstructionCount}`,
  `- Instruction: ${report.staleAppSourceRecapture.instruction}`,
  `- Shortcut gate: \`${report.recommendedSession.staleSourceOnlyCapture.gate}\``,
  `- Shortcut cases: ${report.recommendedSession.staleSourceOnlyCapture.caseCount}`,
  `- Shortcut commands: ${report.recommendedSession.staleSourceOnlyCapture.commandCount}`,
  `- Shortcut rule: ${report.recommendedSession.staleSourceOnlyCapture.rule}`,
  "- Shortcut dry run:",
  `  - \`${report.recommendedSession.staleSourceOnlyCapture.dryRunCommand}\``,
  "- Shortcut preflight:",
  `  - \`${report.recommendedSession.staleSourceOnlyCapture.executionPreflightCommand}\``,
  "- Shortcut interactive capture:",
  `  - \`${report.recommendedSession.staleSourceOnlyCapture.interactiveExecutionCommand}\``,
  "- Shortcut case IDs:",
  formatMarkdownList(report.staleAppSourceRecapture.staleSourceOnlyCaseIds),
  "- Stale cases outside shortcut:",
  formatMarkdownList(
    report.staleAppSourceRecapture.nonShortcutCases.map(
      (item) => `${item.caseId} (${item.readyForResultEntry}) -> ${item.reason}`,
    ),
    "No stale cases outside shortcut",
  ),
  "- Shortcut-excluded invalid artifact reasons:",
  formatMarkdownList(
    report.recommendedSession.shortcutExcludedCapture.cases.flatMap((item) =>
      item.invalidArtifactDetails.map(
        (detail) => `${item.caseId}/${detail.label}: ${detail.artifact}: ${detail.reason}`,
      ),
    ),
    "No shortcut-excluded invalid artifacts",
  ),
  "- Artifact-level recapture actions:",
  formatMarkdownList(
    report.staleAppSourceRecapture.recoveryInstructions.map(
      (instruction) =>
        `${instruction.caseId}: ${instruction.path} -> ${instruction.action}; ${instruction.rule}`,
    ),
    "No artifact-level recapture actions",
  ),
  "",
  ...report.staleAppSourceRecapture.cases.flatMap((item) => [
    `### ${item.caseId}`,
    "",
    ...(() => {
      const guardrail = notesCompletionGuardrailFor(item.caseId);
      return [
    `- Ready for result entry: ${item.readyForResultEntry}`,
    `- Candidate checks: ${item.candidateCheckStatus}`,
    `- Candidate checks blocked while case reports: ${item.readyForResultEntry}`,
    `- Candidate blocked reason: ${item.candidateCheckBlockedReason}`,
    `- Current fingerprint evidence count: ${item.currentEvidenceCount}`,
    `- Stale fingerprint evidence count: ${item.staleEvidenceCount}`,
    `- Next capture command: \`${item.nextCaptureCommand}\``,
    `- Canonical notes file: \`${item.canonicalNotesFile}\``,
    `- Notes template: \`${item.notesTemplate}\``,
    `- Notes replacement rule: ${guardrail.rule}`,
    `- Candidate evidence uses canonical notes: ${guardrail.candidateEvidenceUsesCanonicalNotes ? "yes" : "no"}`,
    `- Candidate evidence uses notes template: ${guardrail.candidateEvidenceUsesTemplate ? "yes" : "no"}`,
    `- Recapture instruction: ${item.recaptureInstruction}`,
      ];
    })(),
    "- Stale evidence:",
    formatMarkdownList(
      item.staleEvidence.map((evidence) => `${evidence.path} -> ${evidence.fingerprints.join(", ")}`),
      "No stale evidence",
    ),
    "- Current fingerprint evidence:",
    formatMarkdownList(
      item.currentEvidence.map((evidence) => `${evidence.path} -> ${evidence.fingerprints.join(", ")}`),
      "No current fingerprint evidence",
    ),
    "- All capture commands:",
    formatMarkdownCommands(item.allCaptureCommands),
    "",
  ]),
  "## First Blocked Case Filtered Capture",
  "",
  `- Source queue: \`${report.firstBlockedCaseFilteredCaptureRecipe.sourceReport}\``,
  `- Case: ${report.firstBlockedCaseFilteredCaptureRecipe.caseId}`,
  `- Label: ${report.firstBlockedCaseFilteredCaptureRecipe.label}`,
  `- First capture command: \`${report.firstBlockedCaseFilteredCaptureRecipe.firstCaptureCommand}\``,
  `- Notes template: \`${report.firstBlockedCaseFilteredCaptureRecipe.notesTemplate}\``,
  `- Canonical notes file: \`${report.firstBlockedCaseFilteredCaptureRecipe.canonicalNotesFile}\``,
  `- Rule: ${report.firstBlockedCaseFilteredCaptureRecipe.rule}`,
  "",
  "Filtered commands:",
  formatMarkdownCommands([
    report.firstBlockedCaseFilteredCaptureRecipe.dryRunCommand,
    report.firstBlockedCaseFilteredCaptureRecipe.executionPreflightCommand,
    report.firstBlockedCaseFilteredCaptureRecipe.interactiveExecutionCommand,
    report.firstBlockedCaseFilteredCaptureRecipe.continuousExecutionCommand,
  ]),
  "",
  "## All Case Filtered Capture Recipes",
  "",
  ...report.caseFilteredCaptureRecipes.flatMap((recipe) => [
    `### ${recipe.caseId}`,
    "",
    `- Label: ${recipe.label}`,
    `- First capture command: \`${recipe.firstCaptureCommand}\``,
    `- Canonical notes file: \`${recipe.canonicalNotesFile}\``,
    "- Filtered commands:",
    formatMarkdownCommands([
      recipe.dryRunCommand,
      recipe.executionPreflightCommand,
      recipe.interactiveExecutionCommand,
      recipe.continuousExecutionCommand,
    ]),
    "",
  ]),
  "## Label Filtered Capture Recipes",
  "",
  formatMarkdownTableRow(["Case", "Label", "Ready", "Missing Artifacts", "Dry Run", "Interactive"]),
  formatMarkdownTableRow(["---", "---", "---", "---", "---", "---"]),
  ...report.labelFilteredCaptureRecipes.map((recipe) =>
    formatMarkdownTableRow([
      recipe.caseId,
      recipe.label,
      String(recipe.ready),
      String(recipe.missingArtifacts.length),
      `\`${recipe.dryRunCommand}\``,
      `\`${recipe.interactiveExecutionCommand}\``,
    ]),
  ),
  "",
  "## Missing Capture Artifact Checklist",
  "",
  ...report.missingCaptureArtifactChecklist.flatMap((item) => [
    `### ${item.caseId} / ${item.label}`,
    "",
    `- Ready: ${item.ready}`,
    `- Missing artifact count: ${item.missingArtifactCount}`,
    `- Dry run: \`${item.dryRunCommand}\``,
    `- Interactive: \`${item.interactiveExecutionCommand}\``,
    "- Missing artifacts:",
    formatMarkdownCommands(item.missingArtifacts, "No missing artifacts"),
    "",
  ]),
  "## Result Candidate Flow",
  "",
  `- Result-entry checklist: \`${report.resultEntryChecklist.command}\` -> \`${report.resultEntryChecklist.file}\``,
  `- Suggested candidate file: \`${report.resultEntryChecklist.suggestedCandidateFile}\``,
  `- Candidate check status now: ${report.resultEntryChecklist.candidateCheckStatus}`,
  `- Session preflight candidate check status: ${report.resultEntryChecklist.sessionPreflightCandidateCheckStatus}`,
  `- Session preflight case readiness blocker count: ${report.resultEntryChecklist.sessionPreflightCaseReadinessBlockerCount}`,
  `- Candidate blocked reason: ${report.resultEntryChecklist.candidateCheckBlockedReason}`,
  `- Candidate init report: \`${report.apply.candidateInitReport}\``,
  `- Readiness report: \`${report.apply.readinessReport}\``,
  `- Apply report: \`${report.apply.file}\``,
  "",
  formatMarkdownTableRow(["Case", "Ready For Result Entry", "Candidate Blocked While Case Reports", "Canonical Notes"]),
  formatMarkdownTableRow(["---", "---", "---", "---"]),
  ...report.resultEntryChecklist.sessionPreflightCaseReadinessBlockers.map((manualCase) =>
    formatMarkdownTableRow([
      manualCase.id,
      manualCase.readyForResultEntry,
      manualCase.candidateBlockedWhileCaseReports,
      `\`${manualCase.canonicalNotesFile}\``,
    ]),
  ),
  "",
  "## Case Next Steps",
  "",
  `- Case count: ${report.resultEntryChecklist.caseNextStepSummary.caseCount}`,
  `- Blocked case count: ${report.resultEntryChecklist.caseNextStepSummary.blockedCaseCount}`,
  `- Ready case count: ${report.resultEntryChecklist.caseNextStepSummary.readyCaseCount}`,
  `- Candidate check status: ${report.resultEntryChecklist.caseNextStepSummary.candidateCheckStatus}`,
  `- Completion evidence: ${report.resultEntryChecklist.caseNextStepSummary.completionEvidence}`,
  "",
  ...report.resultEntryChecklist.caseNextStepSummary.rows.flatMap((manualCase) => {
    const guardrail = notesCompletionGuardrailFor(manualCase.id);
    return [
      `### ${manualCase.id}`,
      "",
      `- Category: ${manualCase.category}`,
      `- Ready for result entry: ${manualCase.readyForResultEntry}`,
      `- Next capture: \`${manualCase.nextCaptureCommand}\``,
      `- Canonical notes: \`${manualCase.canonicalNotesFile}\``,
      `- Notes template: \`${guardrail.templateFile}\``,
      `- Notes replacement rule: ${guardrail.rule}`,
      `- Candidate evidence uses canonical notes: ${guardrail.candidateEvidenceUsesCanonicalNotes ? "yes" : "no"}`,
      `- Candidate evidence uses notes template: ${guardrail.candidateEvidenceUsesTemplate ? "yes" : "no"}`,
      "",
    ];
  }),
  "",
  "## Case Handoff",
  "",
  formatMarkdownTableRow(["Case", "Category", "First Capture", "Notes Template", "Blockers Covered"]),
  formatMarkdownTableRow(["---", "---", "---", "---", "---"]),
  ...report.caseHandoff.map((manualCase) =>
    formatMarkdownTableRow([
      manualCase.id,
      manualCase.category,
      `\`${manualCase.captureCommand}\``,
      `\`${manualCase.notesTemplate}\``,
      String(manualCase.completionBlockersCoveredWhenPassed.length),
    ]),
  ),
  "",
  "## Source And Audit Anchors",
  "",
  `- App source fingerprint: ${report.manualPlanReport.appSourceFingerprint.value}`,
  `- Manual plan report current: ${report.manualPlanReport.appSourceFingerprintCurrent && report.manualPlanReport.sourceSnapshotsCurrent}`,
  `- Local audit step: ${report.auditIntegration.localAuditStep}`,
  `- Completion audit artifact: \`${report.auditIntegration.completionAuditArtifact}\``,
  `- Handoff JSON report: \`${HANDOFF_REPORT_ARTIFACT}\``,
  `- Handoff Markdown entry: \`${HANDOFF_MARKDOWN_ARTIFACT}\``,
  "",
  "## Completion Boundary",
  "",
  "- This handoff, the JSON report, the execution queue, the result-entry checklist, drafts, preflight reports, and skeleton candidates are not native/manual completion evidence.",
  "- Completion still requires real device or stable simulator capture artifacts for every required case, completed canonical notes, a readiness-accepted completed candidate, applied live results, and a zero-blocker completion audit.",
  `- Limitation: ${report.limitation}`,
  "",
].join("\n");
assert(
  handoffMarkdown.includes("# Native Manual Handoff") &&
    handoffMarkdown.includes("## Connected-Device Quick Start") &&
    handoffMarkdown.includes("## Next Recommended Capture") &&
    handoffMarkdown.includes("## Connected-Device Sequence") &&
    handoffMarkdown.includes("## Optional Continuous Capture") &&
    handoffMarkdown.includes("## Finalization Handoff") &&
    handoffMarkdown.includes("## Stale App Source Recapture") &&
    handoffMarkdown.includes("## First Blocked Case Filtered Capture") &&
    handoffMarkdown.includes("## All Case Filtered Capture Recipes") &&
    handoffMarkdown.includes("## Label Filtered Capture Recipes") &&
    handoffMarkdown.includes("## Missing Capture Artifact Checklist") &&
    handoffMarkdown.includes("## Case Next Steps") &&
    handoffMarkdown.includes("## Completion Boundary"),
  "native manual handoff markdown must expose status, connected-device sequence, filtered capture recipes, missing artifact checklist, case next steps, and completion boundary sections",
);
assert(
  handoffMarkdown.includes(`Native rerun gate: ${report.rerunGate.status}`) &&
    handoffMarkdown.includes(`Repeat blocked native attempts: ${report.rerunGate.shouldRepeatBlockedNativeAttempts}`) &&
    handoffMarkdown.includes(NATIVE_HOST_CAPABILITY_COMMAND) &&
    handoffMarkdown.includes(NATIVE_HOST_CAPABILITY_REPORT) &&
    handoffMarkdown.includes(report.connectedDeviceQuickStart.rerunGuard),
  "native manual handoff markdown must preserve the current native rerun gate",
);
assert(
  report.evidenceGaps.missingEvidenceFiles.every(
    (evidence) =>
      handoffMarkdown.includes(evidence.path) &&
      handoffMarkdown.includes(evidence.caseId) &&
      handoffMarkdown.includes(evidence.kind),
  ),
  "native manual handoff markdown must list every concrete missing evidence file path",
);
assert(
  report.connectedDeviceQuickStart.steps.every((step) => handoffMarkdown.includes(step)) &&
    handoffMarkdown.includes(report.connectedDeviceQuickStart.title) &&
    handoffMarkdown.includes("continue only when it reports a native target signal") &&
    handoffMarkdown.includes("npm run test:native-result-readiness") &&
    handoffMarkdown.includes("npm run test:native-result-apply") &&
    handoffMarkdown.includes(finalCompletionAuditCommand) &&
    handoffMarkdown.includes("session-wrapper finalization check"),
  "native manual handoff markdown must include the concise connected-device quick start",
);
assert(
  handoffMarkdown.includes(report.recommendedSession.optionalContinuousCaptureCommand) &&
    handoffMarkdown.includes("The connected-device quick start keeps interactive capture as the default path."),
  "native manual handoff markdown must expose optional continuous capture without making it the default quick-start path",
);
assert(
  [
    report.recommendedSession.finalizationHandoff.candidatePath,
    report.recommendedSession.finalizationHandoff.candidatePathPlaceholder,
    report.recommendedSession.finalizationHandoff.candidateInitializationCommand,
    report.recommendedSession.finalizationHandoff.candidateReadinessCommand,
    report.recommendedSession.finalizationHandoff.candidateApplyCommand,
    report.recommendedSession.finalizationHandoff.finalizeSessionCommand,
    report.recommendedSession.finalizationHandoff.allInOneSessionCommand,
    `Final completion audit command: \`${report.recommendedSession.finalizationHandoff.completionAuditCommand}\``,
    `Candidate must exist: ${report.recommendedSession.finalizationHandoff.guardrails.candidateMustExist}`,
    `Candidate separate from live results: ${report.recommendedSession.finalizationHandoff.guardrails.candidateMustBeSeparateFromLiveResults}`,
    `Candidate must not be placeholder: ${report.recommendedSession.finalizationHandoff.guardrails.candidateMustNotBePlaceholder}`,
    `Candidate init is completion evidence: ${!report.recommendedSession.finalizationHandoff.guardrails.initializationDoesNotCreateCompletionEvidence}`,
    `Readiness required before apply: ${report.recommendedSession.finalizationHandoff.guardrails.readinessRequiredBeforeApply}`,
    `Apply required before completion audit: ${report.recommendedSession.finalizationHandoff.guardrails.applyRequiredBeforeCompletionAudit}`,
    `Completion evidence requires zero-blocker audit: ${report.recommendedSession.finalizationHandoff.guardrails.completionEvidenceRequiresZeroBlockerAudit}`,
    ...report.recommendedSession.finalizationHandoff.preFinalizeChecklist,
  ].every((value) => handoffMarkdown.includes(value)),
  "native manual handoff markdown must include finalization handoff candidate commands, placeholder guard, and zero-blocker completion boundary",
);
assert(
  [
    report.recommendedSession.nextRecommendedCapture.caseId,
    report.recommendedSession.nextRecommendedCapture.captureLabel,
    report.recommendedSession.nextRecommendedCapture.nextCaptureCommand,
    report.recommendedSession.nextRecommendedCapture.filteredDryRunCommand,
    report.recommendedSession.nextRecommendedCapture.filteredPreflightCommand,
    report.recommendedSession.nextRecommendedCapture.filteredInteractiveCommand,
    report.recommendedSession.nextRecommendedCapture.canonicalNotesFile,
    report.recommendedSession.nextRecommendedCapture.notesTemplate,
    report.recommendedSession.nextRecommendedCapture.suggestedCandidateFile,
    report.recommendedSession.nextRecommendedCapture.readyForResultEntry,
    report.recommendedSession.nextRecommendedCapture.candidateCheckStatus,
    report.recommendedSession.nextRecommendedCapture.candidateCheckBlockedReason,
    `Capture artifacts ready: ${String(report.recommendedSession.nextRecommendedCapture.artifactStatus.ready)}`,
    `Capture artifacts expected: ${report.recommendedSession.nextRecommendedCapture.artifactStatus.expectedArtifactCount}`,
    `Capture artifacts present: ${report.recommendedSession.nextRecommendedCapture.artifactStatus.presentArtifactCount}`,
    `Capture artifacts missing: ${report.recommendedSession.nextRecommendedCapture.artifactStatus.missingArtifactCount}`,
    `Capture artifacts invalid: ${report.recommendedSession.nextRecommendedCapture.artifactStatus.invalidArtifactCount}`,
    ...report.recommendedSession.nextRecommendedCapture.artifactStatus.expectedArtifacts,
    ...report.recommendedSession.nextRecommendedCapture.artifactStatus.missingArtifacts,
    ...report.recommendedSession.nextRecommendedCapture.artifactStatus.invalidArtifacts,
    "Keep the same case and label across dry run, preflight, and interactive capture.",
  ].every((value) => handoffMarkdown.includes(value)),
  "native manual handoff markdown must include the next recommended capture summary",
);
assert(
  report.staleAppSourceRecapture.cases.every((item) =>
    [
      item.caseId,
      item.readyForResultEntry,
      item.candidateCheckStatus,
      item.candidateCheckBlockedReason,
      item.currentFingerprint,
      item.nextCaptureCommand,
      item.canonicalNotesFile,
      item.notesTemplate,
      String(item.staleEvidenceCount),
      ...item.staleEvidence.flatMap((evidence) => [evidence.path, ...evidence.fingerprints]),
      ...item.currentEvidence.flatMap((evidence) => [evidence.path, ...evidence.fingerprints]),
      ...item.allCaptureCommands,
    ].every((value) => handoffMarkdown.includes(value)),
  ),
  "native manual handoff markdown must include every stale app-source recapture case, fingerprint, evidence path, and command",
);
assert(
  handoffMarkdown.includes(`Shortcut-eligible stale-source-only cases: ${report.staleAppSourceRecapture.staleSourceOnlyCaseCount}`) &&
    handoffMarkdown.includes(`Non-shortcut stale cases: ${report.staleAppSourceRecapture.nonShortcutCaseCount}`) &&
    report.staleAppSourceRecapture.staleSourceOnlyCaseIds.every((caseId) => handoffMarkdown.includes(caseId)) &&
    report.staleAppSourceRecapture.nonShortcutCases.every(
      (item) =>
        handoffMarkdown.includes(item.caseId) &&
        handoffMarkdown.includes(item.readyForResultEntry) &&
        handoffMarkdown.includes(item.reason),
    ) &&
    report.recommendedSession.shortcutExcludedCapture.cases.every((item) =>
      item.invalidArtifactDetails.every(
        (detail) =>
          handoffMarkdown.includes(`${item.caseId}/${detail.label}`) &&
          handoffMarkdown.includes(detail.artifact) &&
          handoffMarkdown.includes(detail.reason),
      ),
    ),
  "native manual handoff markdown must distinguish stale-source shortcut cases from stale cases with stronger blockers and list invalid artifact reasons",
);
assert(
  report.caseHandoff.every((manualCase) => handoffMarkdown.includes(manualCase.id) && handoffMarkdown.includes(manualCase.captureCommand)),
  "native manual handoff markdown must include every required case and first capture command",
);
assert(
  resultEntryChecklistReport.cases.every((manualCase) => {
    const guardrail = notesCompletionGuardrailFor(manualCase.id);
    return (
      handoffMarkdown.includes(manualCase.id) &&
      handoffMarkdown.includes(`Notes template: \`${guardrail.templateFile}\``) &&
      handoffMarkdown.includes(`Canonical notes: \`${guardrail.canonicalNotesFile}\``) &&
      handoffMarkdown.includes(`Notes replacement rule: ${guardrail.rule}`) &&
      handoffMarkdown.includes(
        `Candidate evidence uses canonical notes: ${guardrail.candidateEvidenceUsesCanonicalNotes ? "yes" : "no"}`,
      ) &&
      handoffMarkdown.includes(
        `Candidate evidence uses notes template: ${guardrail.candidateEvidenceUsesTemplate ? "yes" : "no"}`,
      )
    );
  }),
  "native manual handoff markdown must include canonical-notes replacement guardrails for every result-entry case",
);
assert(
  handoffMarkdown.includes("Session preflight case readiness blocker count") &&
    report.resultEntryChecklist.sessionPreflightCaseReadinessBlockers.every((manualCase) =>
      [
        manualCase.id,
        manualCase.readyForResultEntry,
        manualCase.candidateBlockedWhileCaseReports,
        manualCase.canonicalNotesFile,
      ].every((value) => handoffMarkdown.includes(value)),
    ),
  "native manual handoff markdown must include every preflight case readiness blocker",
);
assert(
  handoffMarkdown.includes("## Case Next Steps") &&
    handoffMarkdown.includes(`Candidate check status: ${report.resultEntryChecklist.caseNextStepSummary.candidateCheckStatus}`) &&
    handoffMarkdown.includes(`Completion evidence: ${report.resultEntryChecklist.caseNextStepSummary.completionEvidence}`) &&
    report.resultEntryChecklist.caseNextStepSummary.rows.every((manualCase) =>
      [
        manualCase.id,
        manualCase.category,
        manualCase.readyForResultEntry,
        manualCase.nextCaptureCommand,
        manualCase.canonicalNotesFile,
      ].every((value) => handoffMarkdown.includes(value)),
    ),
  "native manual handoff markdown must include every result-entry case next step",
);
assert(
  [
    report.firstBlockedCaseFilteredCaptureRecipe.dryRunCommand,
    report.firstBlockedCaseFilteredCaptureRecipe.executionPreflightCommand,
    report.firstBlockedCaseFilteredCaptureRecipe.interactiveExecutionCommand,
    report.firstBlockedCaseFilteredCaptureRecipe.continuousExecutionCommand,
  ].every((command) => handoffMarkdown.includes(command)),
  "native manual handoff markdown must include every first blocked case filtered capture command",
);
assert(
  report.caseFilteredCaptureRecipes.every((recipe) =>
    [
      recipe.caseId,
      recipe.label,
      recipe.firstCaptureCommand,
      recipe.canonicalNotesFile,
      recipe.dryRunCommand,
      recipe.executionPreflightCommand,
      recipe.interactiveExecutionCommand,
      recipe.continuousExecutionCommand,
    ].every((value) => handoffMarkdown.includes(value)),
  ),
  "native manual handoff markdown must include every case filtered capture recipe",
);
assert(
  report.labelFilteredCaptureRecipes.every((recipe) =>
    [
      recipe.caseId,
      recipe.label,
      recipe.dryRunCommand,
      recipe.interactiveExecutionCommand,
      String(recipe.missingArtifacts.length),
    ].every((value) => handoffMarkdown.includes(value)),
  ),
  "native manual handoff markdown must include every label filtered capture recipe",
);
assert(
  report.missingCaptureArtifactChecklist.every((item) =>
    [
      item.caseId,
      item.label,
      String(item.missingArtifactCount),
      item.dryRunCommand,
      item.interactiveExecutionCommand,
      ...item.missingArtifacts,
    ].every((value) => handoffMarkdown.includes(value)),
  ),
  "native manual handoff markdown must include every missing artifact checklist item and path",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(MARKDOWN_OUTPUT_PATH, `${handoffMarkdown}\n`);
console.log(`Native manual handoff verification passed: ${plan.cases.length} cases synchronized.`);
