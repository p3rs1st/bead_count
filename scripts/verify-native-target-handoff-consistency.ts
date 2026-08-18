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

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type NativeTargetUnblockStep = {
  id: string;
  action: string;
  command: string;
  evidence: string;
  executableNow: boolean;
};

type TargetHandoffCompletionBoundary = {
  isCompletionEvidence: boolean;
  consistencyVerifierOnly: boolean;
  waitsForTarget: boolean;
  connectsToDevice: boolean;
  launchesApp: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  substitutesForNativeTargetSignal: boolean;
  clearsCompletionAuditBlockers: boolean;
  requiresNativeTargetSignal: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

type NativeTargetSignalReport = {
  passed: boolean;
  status: NativeRerunGate["status"];
  mirrorsNativeUnblocker: boolean;
  rerunGate: NativeRerunGate;
  currentDiagnosticActions: Array<{
    id: string;
    command: string;
    evidence: string;
    executableNow: boolean;
    completionEvidence: boolean;
  }>;
  waitEvidenceBoundary: {
    command: string;
    evidence: string;
    recommendedWhenBlocked: boolean;
    completionEvidence: boolean;
    doesNotLaunchApp: boolean;
    doesNotRecordManualCaseEvidence: boolean;
    requiresPostSignalRefresh: boolean;
  };
  postSignalVerificationCommands: string[];
  unblockSequence: NativeTargetUnblockStep[];
  completionBoundary: {
    isCompletionEvidence: boolean;
    launchesApp: boolean;
    runsPicker: boolean;
    runsShareSheet: boolean;
    recordsManualCaseEvidence: boolean;
    requiresRealNativeManualEvidence: boolean;
    requiresZeroBlockerCompletionAudit: boolean;
    blockedUntil: string;
  };
};

type NativeManualHandoffReport = {
  passed: boolean;
  rerunGate: NativeRerunGate;
  connectTarget: {
    status: string;
    hostCapabilityCommand: string;
    hostCapabilityReport: string;
    rerunGate: NativeRerunGate;
    unblockSequence: NativeTargetUnblockStep[];
  };
  recommendedSession: {
    recommendedConnectedDeviceSequence: string[];
    finalizationHandoff: {
      candidateInitializationCommand: string;
      candidateReadinessCommand: string;
      candidateApplyCommand: string;
      completionAuditCommand: string;
      guardrails: {
        candidateMustBeSeparateFromLiveResults: boolean;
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
      canonicalNotesFile: string;
      readyForResultEntry: string;
      candidateCheckStatus: string;
      candidateCheckBlockedReason: string;
      artifactStatus: {
        ready: boolean;
        missingArtifactCount: number;
        invalidArtifactCount: number;
        invalidArtifacts: string[];
      };
    };
  };
  connectedDeviceQuickStart: {
    steps: string[];
    rerunGuard: string;
  };
  limitation: string;
};

type CompletionAuditReport = {
  completionAchieved: boolean;
  rerunGate: NativeRerunGate;
  blockerCount: number;
  nextRequiredGate: {
    id: string;
    command: string;
    evidence: string;
    currentWaitAction: NativeTargetUnblockStep;
    blockedGateAction: NativeTargetUnblockStep;
    afterTargetSignalActions: NativeTargetUnblockStep[];
    verificationCommandsAfterNewSignal: string[];
    detail: string;
  };
  currentNativeTargetSignalStatus: {
    status: NativeRerunGate["status"];
    shouldRepeatBlockedNativeAttempts: boolean;
    waitReportEvidence: string;
    completionEvidence: boolean;
    acceptableNewSignals: string[];
  };
  currentWaitAction: NativeTargetUnblockStep;
  blockedGateAction: NativeTargetUnblockStep;
  afterTargetSignalActions: NativeTargetUnblockStep[];
  verificationCommandsAfterNewSignal: string[];
  conclusion: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-target-handoff-consistency-report.json");
const TARGET_SIGNAL_REPORT_PATH = "docs/test-cases/native-target-signal-report.json";
const TARGET_SIGNAL_MARKDOWN_PATH = "docs/test-cases/native-target-signal.md";
const HANDOFF_REPORT_PATH = "docs/test-cases/native-manual-handoff-report.json";
const HANDOFF_MARKDOWN_PATH = "docs/test-cases/native-manual-handoff.md";
const COMPLETION_AUDIT_REPORT_PATH = "docs/test-cases/completion-audit-report.json";
const COMPLETION_AUDIT_SUMMARY_PATH = "docs/test-cases/completion-audit-summary.md";
const VERIFICATION_DOC_PATH = "docs/verification.md";
const NATIVE_TARGET_WAIT_COMMAND =
  "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait";
const NATIVE_TARGET_WAIT_EVIDENCE = "docs/test-cases/native-target-signal-wait-report.json";
const WIRELESS_ADB_DISCOVER_COMMAND = "npm run test:wireless-adb-target";
const WIRELESS_ADB_PAIR_COMMAND =
  "WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const WIRELESS_ADB_CONNECT_COMMAND =
  "WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const WIRELESS_ADB_RETRY_HISTORICAL_COMMAND =
  "WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const NATIVE_SESSION_FINALIZE_COMMAND = nativeManualResultArtifactCommands.placeholderSessionFinalize;
const sourceSnapshotPaths = [
  "scripts/verify-native-target-handoff-consistency.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualResultArtifacts.ts",
  TARGET_SIGNAL_REPORT_PATH,
  TARGET_SIGNAL_MARKDOWN_PATH,
  HANDOFF_REPORT_PATH,
  HANDOFF_MARKDOWN_PATH,
  VERIFICATION_DOC_PATH,
] as const;

const repoPath = (relativePath: string) => path.join(process.cwd(), relativePath);
const readText = (relativePath: string) => readFileSync(repoPath(relativePath), "utf8");
const readJson = <T>(relativePath: string) => JSON.parse(readText(relativePath)) as T;
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(repoPath(relativePath))).digest("hex");
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const commandsFromSteps = (steps: readonly NativeTargetUnblockStep[]) => steps.map((step) => step.command);
const canonicalizePostSignalCommands = (commands: readonly string[]) =>
  commands.filter(
    (command) =>
      ![
        NATIVE_TARGET_WAIT_COMMAND,
        WIRELESS_ADB_DISCOVER_COMMAND,
        WIRELESS_ADB_PAIR_COMMAND,
        WIRELESS_ADB_CONNECT_COMMAND,
        WIRELESS_ADB_RETRY_HISTORICAL_COMMAND,
        NATIVE_SESSION_FINALIZE_COMMAND,
      ].includes(command),
  );
const assertIncludesAll = (label: string, text: string, snippets: readonly string[]) => {
  const missing = snippets.filter((snippet) => !text.includes(snippet));
  assert.deepEqual(missing, [], `${label} must include all expected snippets`);
};
const assertSameRerunGate = (label: string, actual: NativeRerunGate, expected: NativeRerunGate) => {
  assert.deepEqual(actual, expected, `${label} must mirror the canonical native target rerun gate`);
};
const completionBoundary: TargetHandoffCompletionBoundary = {
  isCompletionEvidence: false,
  consistencyVerifierOnly: true,
  waitsForTarget: false,
  connectsToDevice: false,
  launchesApp: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  substitutesForNativeTargetSignal: false,
  clearsCompletionAuditBlockers: false,
  requiresNativeTargetSignal: true,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "A native target signal is available, native/manual cases run on a real device or stable simulator with saved capture artifacts and completed notes, completed candidate readiness/apply succeeds, and completion audit has zero blockers.",
};

const targetSignalReport = readJson<NativeTargetSignalReport>(TARGET_SIGNAL_REPORT_PATH);
const targetSignalMarkdown = readText(TARGET_SIGNAL_MARKDOWN_PATH);
const handoffReport = readJson<NativeManualHandoffReport>(HANDOFF_REPORT_PATH);
const handoffMarkdown = readText(HANDOFF_MARKDOWN_PATH);
const completionAuditReport = readJson<CompletionAuditReport>(COMPLETION_AUDIT_REPORT_PATH);
const completionAuditSummary = readText(COMPLETION_AUDIT_SUMMARY_PATH);
const verificationDoc = readText(VERIFICATION_DOC_PATH);
const canonicalRerunGate = targetSignalReport.rerunGate;
const targetUnblockCommands = commandsFromSteps(targetSignalReport.unblockSequence);
const handoffUnblockCommands = commandsFromSteps(handoffReport.connectTarget.unblockSequence);
const auditPostSignalCommands = canonicalizePostSignalCommands(completionAuditReport.verificationCommandsAfterNewSignal);
const handoffPostSignalCommands = canonicalizePostSignalCommands(
  handoffReport.recommendedSession.recommendedConnectedDeviceSequence,
);
const targetPostSignalCommands = canonicalizePostSignalCommands(targetUnblockCommands);
const commonPostSignalEntryCommands = [
  "npm run test:native-target-signal",
  "npm run test:native-unblocker",
  "npm run test:native-target-signal",
  "npm run test:native-manual-session-script",
  "npm run native-manual-post-signal-check",
] as const;
const openGatePostSignalEntryCommands = [
  "npm run test:native-unblocker",
  "npm run test:native-target-signal",
  "npm run test:native-manual-session-script",
  "npm run native-manual-post-signal-check",
] as const;
const expectedPostSignalEntryCommands = canonicalRerunGate.shouldRepeatBlockedNativeAttempts
  ? openGatePostSignalEntryCommands
  : commonPostSignalEntryCommands;
const assertStartsWithCommands = (label: string, commands: readonly string[], expectedPrefix: readonly string[]) => {
  assert.deepEqual(commands.slice(0, expectedPrefix.length), [...expectedPrefix], label);
};
const sameJson = (actual: unknown, expected: unknown) => JSON.stringify(actual) === JSON.stringify(expected);
const completionAuditRerunGateMatchesCanonical = sameJson(completionAuditReport.rerunGate, canonicalRerunGate);
const completionAuditTargetStatusMatchesCanonical =
  completionAuditReport.currentNativeTargetSignalStatus.status === canonicalRerunGate.status &&
  completionAuditReport.currentNativeTargetSignalStatus.shouldRepeatBlockedNativeAttempts ===
    canonicalRerunGate.shouldRepeatBlockedNativeAttempts &&
  sameJson(completionAuditReport.currentNativeTargetSignalStatus.acceptableNewSignals, canonicalRerunGate.acceptableNewSignals);
const completionAuditSummaryMatchesCanonical = completionAuditSummary.includes(
  `Native target signal status: ${canonicalRerunGate.status}`,
);
const completionAuditNeedsRefresh =
  !completionAuditRerunGateMatchesCanonical ||
  !completionAuditTargetStatusMatchesCanonical ||
  !completionAuditSummaryMatchesCanonical;

for (const relativePath of sourceSnapshotPaths) {
  assert(existsSync(repoPath(relativePath)), `${relativePath} must exist before consistency verification`);
}
assert.equal(targetSignalReport.passed, true, "native target signal report must pass");
assert.equal(handoffReport.passed, true, "native manual handoff report must pass");
assert.equal(targetSignalReport.mirrorsNativeUnblocker, true, "target signal report must mirror native unblocker");
assertSameRerunGate("handoff top-level rerun gate", handoffReport.rerunGate, canonicalRerunGate);
assertSameRerunGate("handoff connect-target rerun gate", handoffReport.connectTarget.rerunGate, canonicalRerunGate);
assert.deepEqual(handoffReport.connectTarget.unblockSequence, targetSignalReport.unblockSequence);
assert.equal(targetSignalReport.waitEvidenceBoundary.command, NATIVE_TARGET_WAIT_COMMAND);
assert.equal(targetSignalReport.waitEvidenceBoundary.evidence, NATIVE_TARGET_WAIT_EVIDENCE);
assert.equal(targetSignalReport.waitEvidenceBoundary.completionEvidence, false);
assert.equal(targetSignalReport.waitEvidenceBoundary.requiresPostSignalRefresh, true);
if (!completionAuditNeedsRefresh) {
  assertSameRerunGate("completion audit rerun gate", completionAuditReport.rerunGate, canonicalRerunGate);
  assert.equal(completionAuditReport.currentNativeTargetSignalStatus.status, canonicalRerunGate.status);
  assert.equal(
    completionAuditReport.currentNativeTargetSignalStatus.shouldRepeatBlockedNativeAttempts,
    canonicalRerunGate.shouldRepeatBlockedNativeAttempts,
  );
  assert.deepEqual(
    completionAuditReport.currentNativeTargetSignalStatus.acceptableNewSignals,
    canonicalRerunGate.acceptableNewSignals,
  );
  assert.deepEqual(completionAuditReport.blockedGateAction, targetSignalReport.unblockSequence[0]);
  assert.equal(
    completionAuditReport.currentWaitAction.command,
    targetSignalReport.unblockSequence[0].command,
    "completion audit current wait helper must use the same bounded wait command as the blocked gate action",
  );
  assert.equal(
    completionAuditReport.currentWaitAction.evidence,
    targetSignalReport.unblockSequence[0].evidence,
    "completion audit current wait helper must use the same wait evidence as the blocked gate action",
  );
  assert.equal(
    completionAuditReport.currentWaitAction.executableNow,
    true,
    "completion audit current wait helper must stay executable while the native target gate is closed",
  );
  assert.equal(
    completionAuditReport.blockedGateAction.executableNow,
    false,
    "completion audit blocked gate action must stay non-executable until a native target signal exists",
  );
  assert.equal(
    completionAuditReport.nextRequiredGate.id,
    "native-target-signal",
    "completion audit next required gate must remain the native target signal gate",
  );
  assert.equal(
    completionAuditReport.nextRequiredGate.command,
    "npm run test:native-target-signal",
    "completion audit next required gate must refresh the target signal report first",
  );
  assert.equal(
    completionAuditReport.nextRequiredGate.evidence,
    TARGET_SIGNAL_REPORT_PATH,
    "completion audit next required gate must point at the target signal report",
  );
  assert.deepEqual(
    completionAuditReport.nextRequiredGate.currentWaitAction,
    completionAuditReport.currentWaitAction,
    "completion audit next required gate must mirror the top-level current wait action",
  );
  assert.deepEqual(
    completionAuditReport.nextRequiredGate.blockedGateAction,
    completionAuditReport.blockedGateAction,
    "completion audit next required gate must mirror the top-level blocked gate action",
  );
  assert.deepEqual(
    completionAuditReport.nextRequiredGate.afterTargetSignalActions,
    completionAuditReport.afterTargetSignalActions,
    "completion audit next required gate must mirror the top-level post-signal action list",
  );
  assert.deepEqual(
    completionAuditReport.nextRequiredGate.verificationCommandsAfterNewSignal,
    completionAuditReport.verificationCommandsAfterNewSignal,
    "completion audit next required gate must mirror the top-level post-signal verification command list",
  );
  assert.equal(completionAuditReport.nextRequiredGate.currentWaitAction.command, NATIVE_TARGET_WAIT_COMMAND);
  assert.equal(completionAuditReport.currentNativeTargetSignalStatus.waitReportEvidence, NATIVE_TARGET_WAIT_EVIDENCE);
}
assertStartsWithCommands(
  "target unblock sequence must start with the current gate's post-signal entry commands",
  targetPostSignalCommands,
  expectedPostSignalEntryCommands,
);
assert.deepEqual(handoffUnblockCommands, targetUnblockCommands);
if (!completionAuditNeedsRefresh) {
  assert.deepEqual(
    completionAuditReport.afterTargetSignalActions.map((action) => action.command),
    [...commonPostSignalEntryCommands],
    "completion audit post-signal action list must preserve the canonical entry command order",
  );
  assert.deepEqual(
    targetSignalReport.postSignalVerificationCommands,
    completionAuditReport.verificationCommandsAfterNewSignal,
    "target-signal JSON report must mirror the full completion-audit post-signal verification sequence",
  );
  assert.deepEqual(
    handoffPostSignalCommands,
    completionAuditReport.verificationCommandsAfterNewSignal,
    "handoff connected-device sequence must contain the full completion-audit post-signal verification sequence after removing pre-signal and finalize wrapper steps",
  );
  assert.deepEqual(
    auditPostSignalCommands.slice(0, commonPostSignalEntryCommands.length),
    [...commonPostSignalEntryCommands],
  );
}
assertStartsWithCommands(
  "handoff connected-device sequence must start with the current gate's post-signal entry commands after removing wait and wireless-adb helpers",
  handoffPostSignalCommands,
  expectedPostSignalEntryCommands,
);
assert(
  [
    WIRELESS_ADB_DISCOVER_COMMAND,
    WIRELESS_ADB_PAIR_COMMAND,
    WIRELESS_ADB_CONNECT_COMMAND,
    WIRELESS_ADB_RETRY_HISTORICAL_COMMAND,
  ].every((command) => handoffReport.recommendedSession.recommendedConnectedDeviceSequence.includes(command)),
  "handoff connected-device sequence must include wireless adb discovery, pair, connect, and historical retry commands before post-signal refresh",
);
assert(
  handoffPostSignalCommands.includes(nativeManualResultArtifactCommands.sessionCaptureInteractive),
  "handoff sequence must include interactive native/manual capture after post-signal gates",
);
if (!completionAuditNeedsRefresh) {
  assert(
    auditPostSignalCommands.includes(nativeManualResultArtifactCommands.completedCandidateReadiness),
    "completion audit post-signal commands must include candidate readiness",
  );
  assert(
    auditPostSignalCommands.includes(nativeManualResultArtifactCommands.completedCandidateApply),
    "completion audit post-signal commands must include candidate apply",
  );
}
assert.equal(targetSignalReport.completionBoundary.isCompletionEvidence, false);
assert.equal(targetSignalReport.completionBoundary.recordsManualCaseEvidence, false);
assert.equal(targetSignalReport.completionBoundary.requiresRealNativeManualEvidence, true);
assert.equal(targetSignalReport.completionBoundary.requiresZeroBlockerCompletionAudit, true);
assert(
  /real device or stable simulator/.test(targetSignalReport.completionBoundary.blockedUntil) &&
    /completion audit has zero blockers/.test(targetSignalReport.completionBoundary.blockedUntil),
  "target signal completion boundary must preserve native/manual execution and zero-blocker audit requirements",
);
assert.equal(completionAuditReport.currentNativeTargetSignalStatus.completionEvidence, false);
assert.equal(completionAuditReport.completionAchieved, false);
assert(completionAuditReport.blockerCount > 0, "completion audit must still expose blockers");
assert(
  /not complete yet/.test(completionAuditReport.conclusion),
  "completion audit conclusion must keep the unfinished native/manual boundary explicit",
);
assert.equal(completionBoundary.isCompletionEvidence, false, "handoff consistency report must not be completion evidence");
assert.equal(completionBoundary.consistencyVerifierOnly, true, "handoff consistency report must identify verifier-only scope");
assert.equal(completionBoundary.waitsForTarget, false, "handoff consistency report must not wait for a native target");
assert.equal(completionBoundary.connectsToDevice, false, "handoff consistency report must not connect to a device");
assert.equal(completionBoundary.launchesApp, false, "handoff consistency report must not launch the app");
assert.equal(completionBoundary.executesNativeManualCases, false, "handoff consistency report must not execute native/manual cases");
assert.equal(completionBoundary.collectsNativeEvidence, false, "handoff consistency report must not collect native evidence");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "handoff consistency report must not create or apply completed candidates",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "handoff consistency report must not edit live manual results");
assert.equal(
  completionBoundary.substitutesForNativeTargetSignal,
  false,
  "handoff consistency report must not substitute for a native target signal",
);
assert.equal(completionBoundary.clearsCompletionAuditBlockers, false, "handoff consistency report must not clear blockers");
assert.equal(completionBoundary.requiresNativeTargetSignal, true, "handoff consistency report must require a native target signal");
assert.equal(
  completionBoundary.requiresRealNativeManualEvidence,
  true,
  "handoff consistency report must require real native/manual evidence",
);
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "handoff consistency report must require a zero-blocker completion audit",
);
assert(
  completionBoundary.blockedUntil.includes("native target signal") &&
    completionBoundary.blockedUntil.includes("real device or stable simulator") &&
    completionBoundary.blockedUntil.includes("zero blockers"),
  "handoff consistency report boundary must name target, real evidence, and final audit gates",
);
assert.equal(
  handoffReport.recommendedSession.finalizationHandoff.guardrails.candidateMustBeSeparateFromLiveResults,
  true,
);
assert.equal(handoffReport.recommendedSession.finalizationHandoff.guardrails.readinessRequiredBeforeApply, true);
assert.equal(handoffReport.recommendedSession.finalizationHandoff.guardrails.applyRequiredBeforeCompletionAudit, true);
assert.equal(
  handoffReport.recommendedSession.finalizationHandoff.guardrails.completionEvidenceRequiresZeroBlockerAudit,
  true,
);
assert.equal(
  handoffReport.recommendedSession.nextRecommendedCapture.readyForResultEntry,
  "stale_app_source_evidence_needs_recapture",
);
assert(
  handoffReport.recommendedSession.nextRecommendedCapture.candidateCheckStatus === "blocked_missing_evidence_files" &&
    handoffReport.recommendedSession.nextRecommendedCapture.candidateCheckBlockedReason.includes(
      handoffReport.recommendedSession.nextRecommendedCapture.canonicalNotesFile,
    ),
  "next recommended capture must keep stale current-source recapture blocked even when capture artifacts are present",
);
assertIncludesAll("native target signal markdown", targetSignalMarkdown, [
  `Status: ${canonicalRerunGate.status}`,
  `Native rerun gate: ${canonicalRerunGate.status}`,
  `Repeat blocked native attempts: ${String(canonicalRerunGate.shouldRepeatBlockedNativeAttempts)}`,
  canonicalRerunGate.reason,
  NATIVE_TARGET_WAIT_COMMAND,
  NATIVE_TARGET_WAIT_EVIDENCE,
  "Requires post-signal refresh: true",
  "Completion still requires real device or stable simulator evidence",
]);
assertIncludesAll("native target signal markdown acceptable signals", targetSignalMarkdown, canonicalRerunGate.acceptableNewSignals);
assertIncludesAll("native target signal markdown unblock commands", targetSignalMarkdown, targetUnblockCommands);
assertIncludesAll("native manual handoff markdown", handoffMarkdown, [
  `Native rerun gate: ${canonicalRerunGate.status}`,
  `Repeat blocked native attempts: ${String(canonicalRerunGate.shouldRepeatBlockedNativeAttempts)}`,
  handoffReport.connectedDeviceQuickStart.rerunGuard,
  ...(canonicalRerunGate.shouldRepeatBlockedNativeAttempts
    ? []
    : [NATIVE_TARGET_WAIT_COMMAND, "Run `npm run test:native-target-signal` after a target signal appears."]),
  "Run `npm run native-manual-post-signal-check`; continue only when the post-signal gates pass.",
  "completion is only achieved when it reports zero blockers",
  handoffReport.recommendedSession.nextRecommendedCapture.nextCaptureCommand,
  handoffReport.recommendedSession.nextRecommendedCapture.filteredPreflightCommand,
  handoffReport.recommendedSession.nextRecommendedCapture.filteredInteractiveCommand,
]);
assertIncludesAll("native manual handoff markdown connected-device sequence", handoffMarkdown, handoffReport.recommendedSession.recommendedConnectedDeviceSequence);
if (!completionAuditNeedsRefresh) {
  assertIncludesAll("completion audit summary", completionAuditSummary, [
    `Native target signal status: ${canonicalRerunGate.status}`,
    `Current wait command: \`${NATIVE_TARGET_WAIT_COMMAND}\``,
    `Current wait evidence: \`${NATIVE_TARGET_WAIT_EVIDENCE}\``,
    "Completion achieved: false",
    "Completion requires real device or stable simulator capture artifacts",
  ]);
  assertIncludesAll("completion audit summary post-signal commands", completionAuditSummary, commonPostSignalEntryCommands);
  assertIncludesAll("completion audit summary acceptable signals", completionAuditSummary, canonicalRerunGate.acceptableNewSignals);
}
assertIncludesAll("verification doc native target handoff", verificationDoc, [
  "npm run test:native-host-capability",
  "npm run test:wireless-adb-target",
  "npm run native-target-wait",
  "npm run test:native-target-wait",
  "npm run test:native-target-signal",
  "npm run test:native-manual-session-script",
  "npm run native-manual-session",
  "npm run native-manual-post-signal-check",
  "npm run test:native-manual-session-preflight",
  "npm run test:native-manual-session-preflight-negative",
  "docs/test-cases/native-target-signal-report.json",
  "docs/test-cases/native-target-signal-wait-report.json",
  "does not install or launch the app",
  "does not replace native picker, share-sheet, gesture, responsiveness, or visual-review evidence",
]);

const consistencyChecks = {
  rerunGateMatches: true,
  completionAuditNeedsRefresh,
  completionAuditMirrorsCanonical: !completionAuditNeedsRefresh,
  acceptableSignalsMatch: true,
  waitBoundaryMatches: true,
  nextRequiredGateMirrorsTopLevel: true,
  postSignalEntrySequenceMatches: true,
  postSignalFullSequenceMatches: true,
  handoffPostSignalFullSequenceMatches: true,
  handoffSequenceIncludesCapture: true,
  candidateFinalizationGuarded: true,
  verificationDocMirrorsHandoff: true,
  markdownMirrorsJson: true,
  completionBoundaryBlocked: true,
  nextCaptureStillRequiresRecapture: true,
} as const;
let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status: "consistent",
  consistencyChecks,
  canonicalRerunGate,
  acceptableNewNativeTargetSignalsLabel: "Acceptable new native target signals:",
  acceptableNewNativeTargetSignals: canonicalRerunGate.acceptableNewSignals,
  waitEvidenceBoundary: targetSignalReport.waitEvidenceBoundary,
  postSignalEntryCommands: [...commonPostSignalEntryCommands],
  postSignalFullCommands: targetSignalReport.postSignalVerificationCommands,
  handoffPostSignalFullCommands: handoffPostSignalCommands,
  connectedDeviceSequence: handoffReport.recommendedSession.recommendedConnectedDeviceSequence,
  nextRequiredGate: completionAuditReport.nextRequiredGate,
  currentWaitAction: completionAuditReport.currentWaitAction,
  blockedGateAction: completionAuditReport.blockedGateAction,
  completionAuditRefreshStatus: {
    needsRefresh: completionAuditNeedsRefresh,
    rerunGateMatchesCanonical: completionAuditRerunGateMatchesCanonical,
    targetStatusMatchesCanonical: completionAuditTargetStatusMatchesCanonical,
    summaryMatchesCanonical: completionAuditSummaryMatchesCanonical,
    currentRerunGate: completionAuditReport.rerunGate,
  },
  expectedPostSignalEntryCommands: [...expectedPostSignalEntryCommands],
  nextRecommendedCapture: handoffReport.recommendedSession.nextRecommendedCapture,
  completionStatus: {
    targetSignal: targetSignalReport.completionBoundary,
    completionAchieved: completionAuditReport.completionAchieved,
    blockerCount: completionAuditReport.blockerCount,
    conclusion: completionAuditReport.conclusion,
  },
  completionBoundary,
  limitation:
    "This verifier checks native target, handoff, and completion-audit consistency only. It does not connect to a device, wait for a target, collect native/manual evidence, create result candidates, apply manual results, or prove completion.",
};

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native target handoff consistency passed. Report: ${path.relative(process.cwd(), OUTPUT_PATH)}`);
