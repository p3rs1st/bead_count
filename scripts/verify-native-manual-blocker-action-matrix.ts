import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type BlockerActionMatrixCase = {
  caseId: string;
  readyForResultEntry: string;
  candidateCheckStatus: string;
  candidateBlockedWhileCaseReports: string;
  firstBlockedCaptureCommand: string;
  firstMissingCaptureCommand: string;
  canonicalNotesFile: string;
  readinessCommand: string;
  applyCommand: string;
  completionBlockersCoveredWhenPassed: string[];
};

type BlockerActionMatrixRow = {
  requirement: string;
  status: string;
  gateClosed: boolean;
  nativeCaseIds: string[];
  caseCount: number;
  blockedCaseCount: number;
  readyCaseCount: number;
  firstBlockedCaseId: string;
  firstBlockedCaptureCommand: string;
  firstCaptureCommand: string;
  captureCommandCount: number;
  candidateReadinessCommand: string;
  candidateApplyCommand: string;
  finalizationCommandCount: number;
  finalizationFirstCommand: string;
  finalizationLastCommand: string;
  blockedUntil: string;
  cases: BlockerActionMatrixCase[];
};

type BlockerActionMatrix = {
  status: string;
  blockerCount: number;
  rowCount: number;
  caseReferenceCount: number;
  blockedCaseReferenceCount: number;
  readyCaseReferenceCount: number;
  uniqueNativeCaseCount: number;
  uniqueCaptureCommandCount: number;
  finalizationCommandCount: number;
  finalizationFirstCommand: string;
  finalizationLastCommand: string;
  finalizationOrderedCommands: string[];
  rows: BlockerActionMatrixRow[];
};

type NativeCaseActionIndexEntry = {
  caseId: string;
  blockerRequirements: string[];
  firstBlockedCaptureCommands: string[];
  firstCaptureCommands: string[];
  allCaptureCommands: string[];
  allCaptureCommandCount: number;
  canonicalNotesFile: string;
  readinessCommand: string;
  applyCommand: string;
  readyForResultEntryStatuses: string[];
  candidateCheckStatuses: string[];
  candidateBlockedWhileCaseReports: string[];
  blockedUntil: string;
};

type StaleSourceOnlyCapture = {
  gate: string;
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

type ShortcutExcludedCaptureCase = {
  caseId: string;
  readyForResultEntry: string;
  commandCount: number;
  invalidArtifactCount: number;
  nextCaptureCommand: string;
  filteredDryRunCommand: string;
  filteredPreflightCommand: string;
  filteredInteractiveCommand: string;
  canonicalNotesFile: string;
  notesTemplate: string;
  reason: string;
};

type ShortcutExcludedCapture = {
  gate: string;
  caseCount: number;
  commandCount: number;
  cases: ShortcutExcludedCaptureCase[];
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

type CompletionBoundary = {
  isCompletionEvidence: boolean;
  actionMatrixOnly: boolean;
  recapturePlanOnly: boolean;
  extractsCommandGuidance: boolean;
  connectsToDevice: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  replacesRealDeviceEvidence: boolean;
  clearsCompletionAuditBlockers: boolean;
  requiresNativeTargetSignal: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

type StaleAppSourceRecapture = {
  sourceReport: string;
  currentFingerprint: string;
  caseCount: number;
  staleSourceOnlyCaseCount: number;
  nonShortcutCaseCount: number;
  staleEvidenceCount: number;
  staleSourceOnlyCaseIds: string[];
  recoveryInstructionCount: number;
  recoveryInstructions: StaleAppSourceFingerprintRecoveryInstruction[];
  nonShortcutCases: Array<{
    caseId: string;
    readyForResultEntry: string;
    nextCaptureCommand: string;
    reason: string;
  }>;
  instruction: string;
};

type CompletionAuditReport = {
  completionAchieved: boolean;
  blockerCount: number;
  nextRequiredGate: {
    id: string;
    command: string;
    evidence: string;
  };
  nativeManualBlockerActionMatrix: BlockerActionMatrix;
  nativeManualFinalizationSequenceAudit: {
    stepCount: number;
    commandSequenceSummary: {
      commandCount: number;
      firstCommand: string;
      lastCommand: string;
      orderedCommands: string[];
    };
  };
  nativeManualBlockerSummary: {
    staleAppSourceRecapture: StaleAppSourceRecapture;
    staleSourceOnlyCapture: StaleSourceOnlyCapture;
    shortcutExcludedCapture: ShortcutExcludedCapture;
  };
};

type RecaptureGuidanceReport = {
  staleAppSourceRecapture?: StaleAppSourceRecapture;
  recommendedSession?: {
    staleSourceOnlyCapture?: StaleSourceOnlyCapture;
    shortcutExcludedCapture?: ShortcutExcludedCapture;
  };
  script?: {
    staleSourceOnlyCapture?: StaleSourceOnlyCapture;
    shortcutExcludedCapture?: ShortcutExcludedCapture;
  };
};

type ExecutionQueueReport = {
  passed: boolean;
  totals: {
    caseCount: number;
    captureCommandCount: number;
  };
  allCaptureCommands: string[];
  caseQueue: Array<{
    id: string;
    allCaptureCommands: string[];
  }>;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const COMPLETION_AUDIT_PATH = "docs/test-cases/completion-audit-report.json";
const EXECUTION_QUEUE_REPORT_PATH = "docs/test-cases/native-manual-execution-queue-report.json";
const NEXT_ACTIONS_REPORT_PATH = "docs/test-cases/native-manual-next-actions-report.json";
const HANDOFF_REPORT_PATH = "docs/test-cases/native-manual-handoff-report.json";
const SESSION_SCRIPT_REPORT_PATH = "docs/test-cases/native-manual-session-script-report.json";
const OUTPUT_JSON_PATH = path.join(ARTIFACT_DIR, "native-manual-blocker-action-matrix.json");
const OUTPUT_MARKDOWN_PATH = path.join(ARTIFACT_DIR, "native-manual-blocker-action-matrix.md");
const sourceSnapshotPaths = [
  "scripts/verify-native-manual-blocker-action-matrix.ts",
  "scripts/stableGeneratedReport.ts",
  // The matrix reads completion-audit data, but that report is rewritten by
  // test:completion-audit, which would otherwise create a source-snapshot loop.
  EXECUTION_QUEUE_REPORT_PATH,
  NEXT_ACTIONS_REPORT_PATH,
  HANDOFF_REPORT_PATH,
  SESSION_SCRIPT_REPORT_PATH,
] as const;

const repoPath = (relativePath: string) => path.join(process.cwd(), relativePath);
const readText = (relativePath: string) => readFileSync(repoPath(relativePath), "utf8");
const readJson = <T>(relativePath: string) => JSON.parse(readText(relativePath)) as T;
const sha256File = (relativePath: string) => createHash("sha256").update(readFileSync(repoPath(relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const uniqueSorted = (values: readonly string[]) => [...new Set(values)].sort((left, right) => left.localeCompare(right));
const assertUnique = (label: string, values: readonly string[]) => {
  const duplicates = values.filter((value, index) => values.indexOf(value) !== index);
  assert.deepEqual([...new Set(duplicates)], [], `${label} must not contain duplicates`);
};
const formatCommandSequence = (commands: readonly string[]) => commands.map((command) => `  - \`${command}\``).join("\n");
const formatNestedCommandSequence = (commands: readonly string[]) => commands.map((command) => `    - \`${command}\``).join("\n");
const normalizeCurrentFingerprintText = (value: unknown): unknown => {
  if (typeof value === "string") {
    return value.replace(
      /capture provenance must include current App source fingerprint [a-f0-9]{64}/g,
      "capture provenance must include current App source fingerprint <current-app-source-fingerprint>",
    );
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeCurrentFingerprintText(item));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entryValue]) => [key, normalizeCurrentFingerprintText(entryValue)]),
    );
  }
  return value;
};
const buildCompletionBoundary = (scope: "action_matrix" | "recapture_plan"): CompletionBoundary => ({
  isCompletionEvidence: false,
  actionMatrixOnly: scope === "action_matrix",
  recapturePlanOnly: scope === "recapture_plan",
  extractsCommandGuidance: true,
  connectsToDevice: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  replacesRealDeviceEvidence: false,
  clearsCompletionAuditBlockers: false,
  requiresNativeTargetSignal: true,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "A native target signal is available, native/manual cases run on a real device or stable simulator with saved capture artifacts and completed notes, completed candidate readiness/apply succeeds, and completion audit has zero blockers.",
});
const assertCompletionBoundary = (label: string, boundary: CompletionBoundary, scope: "action_matrix" | "recapture_plan") => {
  assert.deepEqual(boundary, buildCompletionBoundary(scope), `${label} completion boundary must stay structured and scope-specific`);
  assert.equal(boundary.isCompletionEvidence, false, `${label} must not be completion evidence`);
  assert.equal(boundary.actionMatrixOnly, scope === "action_matrix", `${label} action matrix scope flag mismatch`);
  assert.equal(boundary.recapturePlanOnly, scope === "recapture_plan", `${label} recapture plan scope flag mismatch`);
  assert.equal(boundary.extractsCommandGuidance, true, `${label} must identify command-guidance-only scope`);
  assert.equal(boundary.connectsToDevice, false, `${label} must not claim device connection`);
  assert.equal(boundary.executesNativeManualCases, false, `${label} must not claim native/manual execution`);
  assert.equal(boundary.collectsNativeEvidence, false, `${label} must not claim native evidence collection`);
  assert.equal(
    boundary.createsOrAppliesCompletedCandidate,
    false,
    `${label} must not claim completed-candidate creation or apply`,
  );
  assert.equal(boundary.editsLiveManualResults, false, `${label} must not claim live manual result edits`);
  assert.equal(boundary.replacesRealDeviceEvidence, false, `${label} must not replace real device evidence`);
  assert.equal(boundary.clearsCompletionAuditBlockers, false, `${label} must not clear completion audit blockers`);
  assert.equal(boundary.requiresNativeTargetSignal, true, `${label} must require a native target signal`);
  assert.equal(boundary.requiresRealNativeManualEvidence, true, `${label} must require real native/manual evidence`);
  assert.equal(boundary.requiresZeroBlockerCompletionAudit, true, `${label} must require a zero-blocker completion audit`);
  assert(
    boundary.blockedUntil.includes("native target signal") &&
      boundary.blockedUntil.includes("real device or stable simulator") &&
      boundary.blockedUntil.includes("zero blockers"),
    `${label} boundary must name native target, real evidence, and final audit gates`,
  );
};

const completionAudit = readJson<CompletionAuditReport>(COMPLETION_AUDIT_PATH);
const executionQueueReport = readJson<ExecutionQueueReport>(EXECUTION_QUEUE_REPORT_PATH);
const nextActionsReport = readJson<RecaptureGuidanceReport>(NEXT_ACTIONS_REPORT_PATH);
const handoffReport = readJson<RecaptureGuidanceReport>(HANDOFF_REPORT_PATH);
const sessionScriptReport = readJson<RecaptureGuidanceReport>(SESSION_SCRIPT_REPORT_PATH);
const matrix = completionAudit.nativeManualBlockerActionMatrix;
const finalizationSummary = completionAudit.nativeManualFinalizationSequenceAudit.commandSequenceSummary;
const currentStaleAppSourceRecapture =
  handoffReport.staleAppSourceRecapture ?? completionAudit.nativeManualBlockerSummary.staleAppSourceRecapture;
const currentStaleSourceOnlyCapture =
  nextActionsReport.recommendedSession?.staleSourceOnlyCapture ??
  sessionScriptReport.script?.staleSourceOnlyCapture ??
  handoffReport.recommendedSession?.staleSourceOnlyCapture ??
  completionAudit.nativeManualBlockerSummary.staleSourceOnlyCapture;
const currentShortcutExcludedCapture =
  nextActionsReport.recommendedSession?.shortcutExcludedCapture ??
  sessionScriptReport.script?.shortcutExcludedCapture ??
  handoffReport.recommendedSession?.shortcutExcludedCapture ??
  completionAudit.nativeManualBlockerSummary.shortcutExcludedCapture;
const blockerSummary = {
  ...completionAudit.nativeManualBlockerSummary,
  staleAppSourceRecapture: currentStaleAppSourceRecapture,
  staleSourceOnlyCapture: currentStaleSourceOnlyCapture,
  shortcutExcludedCapture: currentShortcutExcludedCapture,
};

assert.equal(
  currentStaleAppSourceRecapture.currentFingerprint,
  handoffReport.staleAppSourceRecapture?.currentFingerprint,
  "standalone blocker action matrix must use the current handoff stale app-source fingerprint",
);
assert.deepEqual(
  normalizeCurrentFingerprintText(currentStaleSourceOnlyCapture),
  normalizeCurrentFingerprintText(sessionScriptReport.script?.staleSourceOnlyCapture),
  "standalone blocker action matrix stale-source shortcut must mirror the current session script",
);
assert.deepEqual(
  normalizeCurrentFingerprintText(currentShortcutExcludedCapture),
  normalizeCurrentFingerprintText(sessionScriptReport.script?.shortcutExcludedCapture),
  "standalone blocker action matrix shortcut exclusions must mirror the current session script",
);

assert.equal(completionAudit.completionAchieved, false, "standalone blocker action matrix must not imply completion");
assert.equal(matrix.blockerCount, completionAudit.blockerCount, "matrix blocker count must mirror completion audit");
assert.equal(matrix.rowCount, matrix.rows.length, "matrix row count must mirror row length");
assert.equal(matrix.rowCount, matrix.blockerCount, "matrix rows must cover every blocker");
assert.equal(matrix.blockedCaseReferenceCount + matrix.readyCaseReferenceCount, matrix.caseReferenceCount);
assert.equal(matrix.finalizationCommandCount, finalizationSummary.commandCount);
assert.equal(matrix.finalizationCommandCount, completionAudit.nativeManualFinalizationSequenceAudit.stepCount);
assert.equal(matrix.finalizationFirstCommand, finalizationSummary.firstCommand);
assert.equal(matrix.finalizationLastCommand, finalizationSummary.lastCommand);
assert.deepEqual(matrix.finalizationOrderedCommands, finalizationSummary.orderedCommands);
assert.equal(matrix.finalizationOrderedCommands[0], completionAudit.nextRequiredGate.command);
assert.equal(matrix.finalizationOrderedCommands[matrix.finalizationOrderedCommands.length - 1], "npm run test:completion-audit");
assertUnique("matrix requirements", matrix.rows.map((row) => row.requirement));
assertUnique("matrix finalization commands", matrix.finalizationOrderedCommands);

const uniqueCaseIds = [...new Set(matrix.rows.flatMap((row) => row.nativeCaseIds))];
const uniqueCaptureCommands = [...new Set(matrix.rows.flatMap((row) => row.cases.map((manualCase) => manualCase.firstBlockedCaptureCommand)))];
const captureCommandsByCase = new Map(executionQueueReport.caseQueue.map((manualCase) => [manualCase.id, manualCase.allCaptureCommands]));
assert.equal(executionQueueReport.passed, true, "execution queue must pass before building standalone native case action index");
assert.equal(executionQueueReport.totals.caseCount, matrix.uniqueNativeCaseCount, "execution queue case count must match action matrix");
assert.equal(
  executionQueueReport.totals.captureCommandCount,
  executionQueueReport.allCaptureCommands.length,
  "execution queue total capture command count must match allCaptureCommands length",
);
assert.equal(
  executionQueueReport.totals.captureCommandCount,
  executionQueueReport.caseQueue.reduce((total, manualCase) => total + manualCase.allCaptureCommands.length, 0),
  "execution queue total capture command count must match per-case command lists",
);
assert.equal(matrix.uniqueNativeCaseCount, uniqueCaseIds.length, "matrix unique native case count must mirror rows");
assert.equal(matrix.uniqueCaptureCommandCount, uniqueCaptureCommands.length, "matrix unique capture command count must mirror cases");
assert.equal(
  matrix.caseReferenceCount,
  matrix.rows.reduce((total, row) => total + row.caseCount, 0),
  "matrix case references must add up from rows",
);

const nativeCaseActionIndex = uniqueCaseIds.map((caseId): NativeCaseActionIndexEntry => {
  const rowsForCase = matrix.rows.filter((row) => row.cases.some((manualCase) => manualCase.caseId === caseId));
  const casesForCase = rowsForCase.flatMap((row) => row.cases.filter((manualCase) => manualCase.caseId === caseId));
  const allCaptureCommands = captureCommandsByCase.get(caseId);
  const canonicalNotesFiles = uniqueSorted(casesForCase.map((manualCase) => manualCase.canonicalNotesFile));
  const readinessCommands = uniqueSorted(casesForCase.map((manualCase) => manualCase.readinessCommand));
  const applyCommands = uniqueSorted(casesForCase.map((manualCase) => manualCase.applyCommand));
  const blockedUntilValues = uniqueSorted(rowsForCase.map((row) => row.blockedUntil));

  assert(allCaptureCommands, `${caseId} must have a full capture command list in the execution queue`);
  assert.equal(canonicalNotesFiles.length, 1, `${caseId} must have exactly one canonical notes file`);
  assert.equal(readinessCommands.length, 1, `${caseId} must have exactly one readiness command`);
  assert.equal(applyCommands.length, 1, `${caseId} must have exactly one apply command`);
  assert.equal(blockedUntilValues.length, 1, `${caseId} must have exactly one blocked-until boundary`);

  return {
    caseId,
    blockerRequirements: uniqueSorted(rowsForCase.map((row) => row.requirement)),
    firstBlockedCaptureCommands: uniqueSorted(casesForCase.map((manualCase) => manualCase.firstBlockedCaptureCommand)),
    firstCaptureCommands: uniqueSorted(casesForCase.map((manualCase) => manualCase.firstBlockedCaptureCommand)),
    allCaptureCommands,
    allCaptureCommandCount: allCaptureCommands.length,
    canonicalNotesFile: canonicalNotesFiles[0],
    readinessCommand: readinessCommands[0],
    applyCommand: applyCommands[0],
    readyForResultEntryStatuses: uniqueSorted(casesForCase.map((manualCase) => manualCase.readyForResultEntry)),
    candidateCheckStatuses: uniqueSorted(casesForCase.map((manualCase) => manualCase.candidateCheckStatus)),
    candidateBlockedWhileCaseReports: uniqueSorted(casesForCase.map((manualCase) => manualCase.candidateBlockedWhileCaseReports)),
    blockedUntil: blockedUntilValues[0],
  };
});
assert.equal(nativeCaseActionIndex.length, matrix.uniqueNativeCaseCount, "native case action index must cover every unique native case");
assert.equal(
  nativeCaseActionIndex.reduce((total, entry) => total + entry.firstCaptureCommands.length, 0),
  matrix.uniqueCaptureCommandCount,
  "native case action index first capture command count must match the matrix",
);
assert.deepEqual(
  nativeCaseActionIndex.map((entry) => entry.firstCaptureCommands),
  nativeCaseActionIndex.map((entry) => entry.firstBlockedCaptureCommands),
  "native case action index must keep firstCaptureCommands as a compatibility alias for firstBlockedCaptureCommands",
);
assert.equal(
  nativeCaseActionIndex.reduce((total, entry) => total + entry.allCaptureCommandCount, 0),
  executionQueueReport.totals.captureCommandCount,
  "native case action index full capture command count must match execution queue",
);

const recapturePlan = {
  currentFingerprint: blockerSummary.staleAppSourceRecapture.currentFingerprint,
  staleEvidenceCount: blockerSummary.staleAppSourceRecapture.staleEvidenceCount,
  totalCaseCount: blockerSummary.staleAppSourceRecapture.caseCount,
  staleSourceOnly: blockerSummary.staleSourceOnlyCapture,
  shortcutExcluded: blockerSummary.shortcutExcludedCapture,
  recoveryInstructionCount: blockerSummary.staleAppSourceRecapture.recoveryInstructionCount,
  recoveryInstructions: blockerSummary.staleAppSourceRecapture.recoveryInstructions,
  instruction: blockerSummary.staleAppSourceRecapture.instruction,
  completionBoundary: buildCompletionBoundary("recapture_plan"),
};
assertCompletionBoundary("recapture plan", recapturePlan.completionBoundary, "recapture_plan");
assert.equal(
  recapturePlan.staleSourceOnly.caseCount,
  blockerSummary.staleAppSourceRecapture.staleSourceOnlyCaseCount,
  "stale-source-only recapture case count must mirror blocker summary",
);
assert.equal(
  recapturePlan.shortcutExcluded.caseCount,
  blockerSummary.staleAppSourceRecapture.nonShortcutCaseCount,
  "shortcut-excluded recapture case count must mirror blocker summary",
);
assert.deepEqual(
  recapturePlan.staleSourceOnly.caseIds,
  blockerSummary.staleAppSourceRecapture.staleSourceOnlyCaseIds,
  "stale-source-only recapture case ids must mirror blocker summary",
);
assert.deepEqual(
  recapturePlan.shortcutExcluded.cases.map((manualCase) => manualCase.caseId),
  blockerSummary.staleAppSourceRecapture.nonShortcutCases.map((manualCase) => manualCase.caseId),
  "shortcut-excluded recapture case ids must mirror blocker summary",
);
assert.equal(
  recapturePlan.staleSourceOnly.caseCount + recapturePlan.shortcutExcluded.caseCount,
  recapturePlan.totalCaseCount,
  "recapture plan groups must cover every case needing current app-source evidence",
);
assert.equal(
  recapturePlan.recoveryInstructionCount,
  recapturePlan.recoveryInstructions.length,
  "recapture plan recovery instruction count must match the artifact-level instruction list",
);
assert.equal(
  recapturePlan.recoveryInstructionCount,
  recapturePlan.staleEvidenceCount,
  "recapture plan must expose one artifact-level recovery instruction for every stale evidence file",
);
assert(
  recapturePlan.recoveryInstructions.every(
    (instruction) =>
      instruction.action === "recapture_on_current_app_source" &&
      instruction.currentFingerprint === recapturePlan.currentFingerprint &&
      instruction.observedFingerprints.length > 0 &&
      instruction.nextCaptureCommand.length > 0 &&
      instruction.canonicalNotesFile.endsWith(`${instruction.caseId}-notes.txt`) &&
      instruction.rule.includes("Do not edit the fingerprint") &&
      instruction.rule.includes("real device or stable simulator") &&
      instruction.rule.includes("completed-candidate evidence"),
  ),
  "recapture plan artifact-level recovery instructions must stay guarded non-completion guidance",
);
assert(recapturePlan.staleSourceOnly.rule.includes("STALE_SOURCE_ONLY=1"), "recapture shortcut rule must name STALE_SOURCE_ONLY=1");
assert(
  recapturePlan.shortcutExcluded.rule.includes("Do not stop after STALE_SOURCE_ONLY=1"),
  "recapture excluded-case rule must warn not to stop after the shortcut",
);
for (const excludedCase of recapturePlan.shortcutExcluded.cases) {
  assert(
    excludedCase.filteredPreflightCommand.includes(`CAPTURE_CASE_ID=${excludedCase.caseId}`),
    `${excludedCase.caseId} filtered preflight must target the excluded case`,
  );
  assert(
    excludedCase.filteredInteractiveCommand.includes(`CAPTURE_CASE_ID=${excludedCase.caseId}`),
    `${excludedCase.caseId} filtered interactive capture must target the excluded case`,
  );
  assert(excludedCase.canonicalNotesFile.endsWith(`${excludedCase.caseId}-notes.txt`));
}

const recaptureConsistencyChecks = [
  {
    file: NEXT_ACTIONS_REPORT_PATH,
    staleSourceOnlyCapture: nextActionsReport.recommendedSession?.staleSourceOnlyCapture,
    shortcutExcludedCapture: nextActionsReport.recommendedSession?.shortcutExcludedCapture,
  },
  {
    file: HANDOFF_REPORT_PATH,
    staleSourceOnlyCapture: handoffReport.recommendedSession?.staleSourceOnlyCapture,
    shortcutExcludedCapture: handoffReport.recommendedSession?.shortcutExcludedCapture,
  },
  {
    file: SESSION_SCRIPT_REPORT_PATH,
    staleSourceOnlyCapture: sessionScriptReport.script?.staleSourceOnlyCapture,
    shortcutExcludedCapture: sessionScriptReport.script?.shortcutExcludedCapture,
  },
].map((check) => {
  assert.deepEqual(
    normalizeCurrentFingerprintText(check.staleSourceOnlyCapture),
    normalizeCurrentFingerprintText(recapturePlan.staleSourceOnly),
    `${check.file} stale-source-only recapture guidance must match standalone action matrix`,
  );
  assert.deepEqual(
    normalizeCurrentFingerprintText(check.shortcutExcludedCapture),
    normalizeCurrentFingerprintText(recapturePlan.shortcutExcluded),
    `${check.file} shortcut-excluded recapture guidance must match standalone action matrix`,
  );
  return {
    file: check.file,
    staleSourceOnlyCaptureMatches: true,
    shortcutExcludedCaptureMatches: true,
  };
});

for (const row of matrix.rows) {
  assert.equal(row.gateClosed, true, `${row.requirement} must remain gate-closed until real native evidence exists`);
  assert.equal(row.caseCount, row.cases.length, `${row.requirement} case count mismatch`);
  assert.equal(row.blockedCaseCount + row.readyCaseCount, row.caseCount, `${row.requirement} case status counts must add up`);
  assert.deepEqual(row.nativeCaseIds, row.cases.map((manualCase) => manualCase.caseId), `${row.requirement} case order mismatch`);
  assert(row.firstBlockedCaseId !== "None", `${row.requirement} must expose a first blocked case`);
  assert.equal(row.firstBlockedCaptureCommand, row.cases[0].firstBlockedCaptureCommand, `${row.requirement} first blocked capture mismatch`);
  assert.equal(row.firstCaptureCommand, row.firstBlockedCaptureCommand, `${row.requirement} first capture must stay a compatibility alias`);
  assert(row.blockedUntil.includes("zero-blocker completion audit"), `${row.requirement} must name final audit boundary`);
  assert.equal(row.finalizationCommandCount, matrix.finalizationCommandCount, `${row.requirement} finalization count mismatch`);
  assert.equal(row.finalizationFirstCommand, matrix.finalizationFirstCommand, `${row.requirement} finalization first command mismatch`);
  assert.equal(row.finalizationLastCommand, matrix.finalizationLastCommand, `${row.requirement} finalization last command mismatch`);
  for (const manualCase of row.cases) {
    assert(
      manualCase.completionBlockersCoveredWhenPassed.includes(row.requirement),
      `${manualCase.caseId} must list ${row.requirement} as covered when passed`,
    );
    assert.equal(
      manualCase.firstMissingCaptureCommand,
      manualCase.firstBlockedCaptureCommand,
      `${manualCase.caseId} first missing capture must stay a compatibility alias`,
    );
    assert(manualCase.firstBlockedCaptureCommand.startsWith(`CASE_ID=${manualCase.caseId} `));
    assert(manualCase.canonicalNotesFile.endsWith(`${manualCase.caseId}-notes.txt`));
    assert.equal(manualCase.readinessCommand, row.candidateReadinessCommand);
    assert.equal(manualCase.applyCommand, row.candidateApplyCommand);
  }
}

const output = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  summary: {
    completionAchieved: completionAudit.completionAchieved,
    status: matrix.status,
    blockerCount: completionAudit.blockerCount,
    rowCount: matrix.rowCount,
    caseReferenceCount: matrix.caseReferenceCount,
    blockedCaseReferenceCount: matrix.blockedCaseReferenceCount,
    readyCaseReferenceCount: matrix.readyCaseReferenceCount,
    uniqueNativeCaseCount: matrix.uniqueNativeCaseCount,
    uniqueCaptureCommandCount: matrix.uniqueCaptureCommandCount,
    fullCaptureCommandCount: executionQueueReport.totals.captureCommandCount,
    staleAppSourceRecoveryInstructionCount: recapturePlan.recoveryInstructionCount,
    finalizationCommandCount: matrix.finalizationCommandCount,
    nextRequiredGate: completionAudit.nextRequiredGate.id,
    nextRequiredCommand: completionAudit.nextRequiredGate.command,
    finalizationFirstCommand: matrix.finalizationFirstCommand,
    finalizationLastCommand: matrix.finalizationLastCommand,
  },
  completionAudit: {
    file: COMPLETION_AUDIT_PATH,
    completionAchieved: completionAudit.completionAchieved,
    blockerCount: completionAudit.blockerCount,
    nextRequiredGate: completionAudit.nextRequiredGate.id,
  },
  matrix,
  nativeCaseActionIndex,
  recapturePlan,
  recaptureConsistency: {
    checkedReportCount: recaptureConsistencyChecks.length,
    reports: recaptureConsistencyChecks,
  },
  completionBoundary: buildCompletionBoundary("action_matrix"),
};
assertCompletionBoundary("standalone blocker action matrix", output.completionBoundary, "action_matrix");

const markdown = [
  "# Native Manual Blocker Action Matrix",
  "",
  `Generated: ${output.generatedAt}`,
  "",
  "This file is generated from `docs/test-cases/completion-audit-report.json` and is not completion evidence.",
  "",
  `- Completion achieved: ${completionAudit.completionAchieved}`,
  `- Blocker rows: ${matrix.rowCount}/${matrix.blockerCount}`,
  `- Case references: ${matrix.blockedCaseReferenceCount}/${matrix.caseReferenceCount} blocked`,
  `- Unique native cases: ${matrix.uniqueNativeCaseCount}`,
  `- Unique first capture commands: ${matrix.uniqueCaptureCommandCount}`,
  `- Full capture commands: ${executionQueueReport.totals.captureCommandCount}`,
  `- Finalization commands: ${matrix.finalizationCommandCount}`,
  `- First finalization command: \`${matrix.finalizationFirstCommand}\``,
  `- Last finalization command: \`${matrix.finalizationLastCommand}\``,
  "",
  "## Finalization Commands",
  "",
  formatCommandSequence(matrix.finalizationOrderedCommands),
  "",
  "## Recapture Plan",
  "",
  `- Current app source fingerprint: ${recapturePlan.currentFingerprint}`,
  `- Stale evidence files: ${recapturePlan.staleEvidenceCount}`,
  `- Artifact-level recapture actions: ${recapturePlan.recoveryInstructionCount}`,
  `- Cases needing current app-source evidence: ${recapturePlan.totalCaseCount}`,
  `- Shortcut gate: \`${recapturePlan.staleSourceOnly.gate}\``,
  `- Shortcut covers ${recapturePlan.staleSourceOnly.caseCount} cases: ${recapturePlan.staleSourceOnly.caseIds.join(", ")}`,
  `- Shortcut dry run: \`${recapturePlan.staleSourceOnly.dryRunCommand}\``,
  `- Shortcut preflight: \`${recapturePlan.staleSourceOnly.executionPreflightCommand}\``,
  `- Shortcut interactive: \`${recapturePlan.staleSourceOnly.interactiveExecutionCommand}\``,
  `- Shortcut continuous: \`${recapturePlan.staleSourceOnly.continuousExecutionCommand}\``,
  `- Shortcut rule: ${recapturePlan.staleSourceOnly.rule}`,
  `- Shortcut-excluded cases: ${recapturePlan.shortcutExcluded.caseCount}`,
  ...recapturePlan.shortcutExcluded.cases.flatMap((manualCase) => [
    `  - ${manualCase.caseId}: ${manualCase.reason}`,
    `    - Next capture: \`${manualCase.nextCaptureCommand}\``,
    `    - Filtered dry run: \`${manualCase.filteredDryRunCommand}\``,
    `    - Filtered preflight: \`${manualCase.filteredPreflightCommand}\``,
    `    - Filtered interactive: \`${manualCase.filteredInteractiveCommand}\``,
    `    - Canonical notes file: \`${manualCase.canonicalNotesFile}\``,
  ]),
  `- Shortcut-excluded rule: ${recapturePlan.shortcutExcluded.rule}`,
  "- Artifact-level recapture actions:",
  ...recapturePlan.recoveryInstructions.map(
    (instruction) =>
      `  - ${instruction.caseId}: \`${instruction.path}\` -> \`${instruction.nextCaptureCommand}\`; ${instruction.rule}`,
  ),
  `- Instruction: ${recapturePlan.instruction}`,
  `- Completion evidence: ${recapturePlan.completionBoundary.isCompletionEvidence}`,
  `- Action matrix only: ${recapturePlan.completionBoundary.actionMatrixOnly}`,
  `- Recapture plan only: ${recapturePlan.completionBoundary.recapturePlanOnly}`,
  `- Executes native/manual cases: ${recapturePlan.completionBoundary.executesNativeManualCases}`,
  `- Collects native evidence: ${recapturePlan.completionBoundary.collectsNativeEvidence}`,
  `- Blocked until: ${recapturePlan.completionBoundary.blockedUntil}`,
  `- Cross-report consistency checks: ${recaptureConsistencyChecks.length}`,
  ...recaptureConsistencyChecks.map(
    (check) =>
      `  - ${check.file}: stale-source shortcut and shortcut-excluded guidance match this matrix`,
  ),
  "",
  "## Native Case Action Index",
  "",
  ...nativeCaseActionIndex.flatMap((entry) => [
    `- ${entry.caseId}`,
    `  - Blocking requirements: ${entry.blockerRequirements.join("; ")}`,
    `  - First blocked capture commands:`,
    formatNestedCommandSequence(entry.firstBlockedCaptureCommands),
    `  - Full capture commands (${entry.allCaptureCommandCount}):`,
    formatNestedCommandSequence(entry.allCaptureCommands),
    `  - Canonical notes file: \`${entry.canonicalNotesFile}\``,
    `  - Readiness: \`${entry.readinessCommand}\``,
    `  - Apply: \`${entry.applyCommand}\``,
    `  - Result-entry statuses: ${entry.readyForResultEntryStatuses.join(", ")}`,
    `  - Candidate checks: ${entry.candidateCheckStatuses.join(", ")}`,
    `  - Case report blockers: ${entry.candidateBlockedWhileCaseReports.join(", ")}`,
    `  - Blocked until: ${entry.blockedUntil}`,
  ]),
  "",
  "## Blocker Rows",
  "",
  ...matrix.rows.flatMap((row) => [
    `- ${row.requirement}`,
    `  - Status: ${row.status}`,
    `  - Cases blocked: ${row.blockedCaseCount}/${row.caseCount}`,
    `  - First blocked case: ${row.firstBlockedCaseId}`,
    `  - First blocked capture: \`${row.firstBlockedCaptureCommand}\``,
    `  - Candidate readiness: \`${row.candidateReadinessCommand}\``,
    `  - Candidate apply: \`${row.candidateApplyCommand}\``,
    `  - Native cases: ${row.nativeCaseIds.join(", ")}`,
    `  - Blocked until: ${row.blockedUntil}`,
  ]),
  "",
  "## Completion Boundary",
  "",
  `- Completion evidence: ${output.completionBoundary.isCompletionEvidence}`,
  `- Action matrix only: ${output.completionBoundary.actionMatrixOnly}`,
  `- Recapture plan only: ${output.completionBoundary.recapturePlanOnly}`,
  `- Extracts command guidance: ${output.completionBoundary.extractsCommandGuidance}`,
  `- Connects to device: ${output.completionBoundary.connectsToDevice}`,
  `- Executes native/manual cases: ${output.completionBoundary.executesNativeManualCases}`,
  `- Collects native evidence: ${output.completionBoundary.collectsNativeEvidence}`,
  `- Creates or applies completed candidate: ${output.completionBoundary.createsOrAppliesCompletedCandidate}`,
  `- Edits live manual results: ${output.completionBoundary.editsLiveManualResults}`,
  `- Replaces real device evidence: ${output.completionBoundary.replacesRealDeviceEvidence}`,
  `- Clears completion audit blockers: ${output.completionBoundary.clearsCompletionAuditBlockers}`,
  `- Requires native target signal: ${output.completionBoundary.requiresNativeTargetSignal}`,
  `- Requires real native/manual evidence: ${output.completionBoundary.requiresRealNativeManualEvidence}`,
  `- Requires zero-blocker completion audit: ${output.completionBoundary.requiresZeroBlockerCompletionAudit}`,
  `- Blocked until: ${output.completionBoundary.blockedUntil}`,
  "",
].join("\n");

mkdirSync(ARTIFACT_DIR, { recursive: true });
const stableOutput = reuseGeneratedAtWhenUnchanged(OUTPUT_JSON_PATH, output);
writeFileSync(OUTPUT_JSON_PATH, `${JSON.stringify(stableOutput, null, 2)}\n`);
writeFileSync(OUTPUT_MARKDOWN_PATH, markdown.replace(output.generatedAt, stableOutput.generatedAt));
console.log(`Native manual blocker action matrix verified: ${matrix.rowCount} blocker rows, ${matrix.uniqueNativeCaseCount} native cases.`);
