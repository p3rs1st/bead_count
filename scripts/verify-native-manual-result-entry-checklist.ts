import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nativeManualResultEntryCompletionBoundary } from "./nativeManualCompletionBoundary";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type CaptureManifestEntry = {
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
};

type CaptureManifestSummary = {
  commandCount: number;
  readyCommandCount: number;
  notReadyCommandCount: number;
  expectedArtifactCount: number;
  presentArtifactCount: number;
  missingArtifactCount: number;
  invalidArtifactCount?: number;
  allCommandsReady: boolean;
};

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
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

type QueueCase = {
  id: string;
  title: string;
  category: string;
  requiredEvidenceChecklist: string[];
  requiredStepChecklist: string[];
  expectedResultChecklist: string[];
  requiredOutcomeNotes: string[];
  missingEvidenceCount: number;
  missingEvidenceRecoveryInstructions: MissingEvidenceRecoveryInstruction[];
  missingRequiredEvidenceCount: number;
  missingRequiredStepCount: number;
  missingExpectedResultCount: number;
  missingRequiredOutcomeNoteCount: number;
  allCaptureCommands: string[];
  captureEvidenceManifest: CaptureManifestEntry[];
  captureEvidenceManifestSummary: CaptureManifestSummary;
  nextCaptureCommand: string;
  notesTemplate: string;
  resultEntry: {
    liveResultFile: string;
    draftSourceFile: string;
    candidateSkeletonFile: string;
    suggestedCandidateFile: string;
    canonicalNotesFile: string;
    notesTemplate: string;
    statusWhenComplete: string;
    requiredFieldsToUpdate: string[];
    evidenceToList: string[];
    queueArtifactEvidence: string[];
    initializationCommand: string;
    readinessCommand: string;
    applyCommand: string;
  };
  resultDraftStatus: string;
  readyForResultEntry: string;
};

type QueueReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  rerunGate: NativeRerunGate;
  plan: {
    caseCount: number;
    requiredCaseCount: number;
    caseIds: string[];
  };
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
  captureEvidenceManifestSummary: CaptureManifestSummary;
  nextActions: Array<{
    id: string;
    category: string;
    missingEvidenceCount: number;
    missingRequiredEvidenceCount: number;
    missingRequiredStepCount: number;
    missingExpectedResultCount: number;
    missingRequiredOutcomeNoteCount: number;
    allCaptureCommands: string[];
    captureEvidenceManifestSummary: CaptureManifestSummary;
    nextCaptureCommand: string;
    notesTemplate: string;
    resultEntry: QueueCase["resultEntry"];
    readyForResultEntry: string;
  }>;
  caseQueue: QueueCase[];
  finalizationCommands: string[];
  manualCasesStillRequired: boolean;
  limitation: string;
};

type NextActionsCapturePhase = {
  phase: "capture-evidence";
  commandCount: number;
  cases: Array<{
    id: string;
    category: string;
    completionBlockersCoveredWhenPassed: string[];
    readyForResultEntry: string;
    candidateCheckStatus: string;
    candidateBlockedWhileCaseReports: string;
    candidateCheckBlockedReason: string;
    missingEvidenceCount: number;
    missingEvidenceRecoveryInstructions: MissingEvidenceRecoveryInstruction[];
    missingRequiredEvidenceCount: number;
    missingRequiredStepCount: number;
    missingExpectedResultCount: number;
    missingRequiredOutcomeNoteCount: number;
    captureCommandCount: number;
    captureManifestMissingArtifactCount: number;
    captureManifestInvalidArtifactCount?: number;
    nextCaptureCommand: string;
    allCaptureCommands: string[];
    notesTemplate: string;
    canonicalNotesFile: string;
    initializationCommand: string;
    readinessCommand: string;
    applyCommand: string;
  }>;
};

type NextActionsFinalizePhase = {
  phase: "record-and-apply-results";
  defaultCandidate: string;
  defaultCandidateExists: boolean;
  finalizationCommands: string[];
};

type NextActionsRecommendedPhase =
  | { phase: string; [key: string]: unknown }
  | NextActionsCapturePhase
  | NextActionsFinalizePhase;

type NextActionsReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  recommendedSession: {
    staleSourceOnlyCapture: StaleSourceOnlyCapture;
  };
  totals: {
    caseCount: number;
    captureCommandCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestMissingArtifactCount: number;
    captureManifestInvalidArtifactCount?: number;
  };
  recommendedSequence: NextActionsRecommendedPhase[];
  limitation: string;
};

type CandidateSkeleton = {
  schemaVersion: number;
  summary: {
    overallStatus: string;
    completionClaim: string;
  };
  results: Array<{
    caseId: string;
    status: string;
    completionBlockersCoveredWhenPassed: string[];
    tester: string;
    executedAt: string;
    environment: string;
    evidence: string[];
    captureCommands: string[];
    requiredEvidenceChecklist: string[];
    requiredStepChecklist: string[];
    expectedResultChecklist: string[];
    requiredOutcomeNotes: string[];
    observations: string;
  }>;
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
      readyForApply: boolean;
    };
    apply: {
      applied: boolean;
    };
  };
  limitation: string;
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
const REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-entry-checklist-report.json");
const CHECKLIST_PATH = path.join(ARTIFACT_DIR, "native-manual-result-entry-checklist.md");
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
  "scripts/verify-native-manual-result-entry-checklist.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "package.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
  "docs/test-cases/native-manual-result-readiness-report.json",
  "docs/test-cases/native-manual-result-apply-report.json",
  "docs/test-cases/native-manual-clean-state-report.json",
] as const;
const expectedRequiredFieldsToUpdate = [
  "status",
  "completionBlockersCoveredWhenPassed",
  "tester",
  "executedAt",
  "environment",
  "evidence",
  "captureCommands",
  "requiredEvidenceChecklist",
  "requiredStepChecklist",
  "expectedResultChecklist",
  "requiredOutcomeNotes",
  "observations",
] as const;
const EXPECTED_LIVE_RESULT_FILE = "docs/test-cases/manual-native-results.json";
const EXPECTED_DRAFT_SOURCE_FILE = "docs/test-cases/manual-native-results.device-draft.json";
const EXPECTED_CANDIDATE_SKELETON_FILE = "docs/test-cases/manual-native-results.completed-candidate.skeleton.json";
const EXPECTED_COMPLETED_CANDIDATE_FILE = "docs/test-cases/manual-native-results.completed-candidate.json";
const assertions = [
  "result entry checklist preserves the native/manual case order from the execution queue",
  "every result entry maps to one pending candidate skeleton result",
  "candidate summary must list every executed tester and environment exactly before readiness or apply",
  "every result entry requires tester, execution time, environment, evidence, commands, checklists, outcome notes, and observations updates",
  "every candidate skeleton result still contains TODO placeholders and pending status",
  "every candidate evidence list includes the canonical notes file and every queue artifact evidence file",
  "every result entry includes label-level capture manifest rows with exact expected, present, and missing artifact paths",
  "every capture command remains represented in both next-actions and result-entry guidance",
  "every result entry names the completion blockers covered when the native/manual case passes",
  "result entry checklist exposes a blocker-to-case coverage matrix for every remaining native/manual objective blocker",
  "every result entry repeats the current per-case ready-for-result-entry status in candidate check guidance",
  "candidate flow exposes every per-case readiness blocker that currently blocks completed-candidate checks",
  "every result entry lists notes review guardrails for Reviewed evidence files, Evidence reviewed summary, capture provenance contents, App source fingerprint, capture commands, and readiness",
  "every blocked result entry labels candidate init, readiness, and apply commands as blocked until capture artifacts and canonical notes exist",
  "readiness and apply commands target the suggested completed-candidate path and are backed by package.json scripts",
  "default completed candidate and temp result artifacts remain absent until real native/manual capture artifacts and notes exist",
  "structured completion boundary marks the checklist as non-evidence and unable to create, apply, or edit completion results",
  "native rerun gate is inherited from the execution queue and blocks repeated native attempts until a new target signal exists",
  "this checklist is a result-entry aid and not native/manual completion evidence",
] as const;

const readJson = <T>(relativePath: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;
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
const unique = <T>(values: readonly T[]) => Array.from(new Set(values));
const npmRunScriptNames = (command: string) =>
  Array.from(command.matchAll(/(?:^|\s)npm run ([^\s]+)/g)).map((match) => match[1]);
const assertPackageScripts = (label: string, commands: readonly string[], packageJson: PackageJson) => {
  for (const command of commands) {
    const scriptNames = npmRunScriptNames(command);
    assert(scriptNames.length > 0, `${label} command must include an npm run script: ${command}`);
    for (const scriptName of scriptNames) {
      assert(packageJson.scripts[scriptName], `${label} command references missing package script ${scriptName}: ${command}`);
    }
  }
};
const requireRecommendedPhase = <T extends NextActionsRecommendedPhase["phase"]>(
  report: NextActionsReport,
  phase: T,
) => {
  const entry = report.recommendedSequence.find((candidate) => candidate.phase === phase);
  assert(entry, `next-actions recommended sequence must include phase: ${phase}`);
  return entry;
};
const requireCapturePhase = (report: NextActionsReport) =>
  requireRecommendedPhase(report, "capture-evidence") as NextActionsCapturePhase;
const requireFinalizePhase = (report: NextActionsReport) =>
  requireRecommendedPhase(report, "record-and-apply-results") as NextActionsFinalizePhase;

const packageJson = readJson<PackageJson>("package.json");
const queueReport = readJson<QueueReport>("docs/test-cases/native-manual-execution-queue-report.json");
const nextActionsReport = readJson<NextActionsReport>("docs/test-cases/native-manual-next-actions-report.json");
const candidateSkeleton = readJson<CandidateSkeleton>("docs/test-cases/manual-native-results.completed-candidate.skeleton.json");
const cleanStateReport = readJson<CleanStateReport>("docs/test-cases/native-manual-clean-state-report.json");
const manualPlanReport = readJson<ManualPlanReport>("docs/test-cases/manual-native-plan-report.json");
const nativeRerunGate = queueReport.rerunGate;
const staleSourceOnlyCapture = nextActionsReport.recommendedSession.staleSourceOnlyCapture;
const nextActionCapturePhase = requireCapturePhase(nextActionsReport);
const nextActionFinalizePhase = requireFinalizePhase(nextActionsReport);
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const manualPlanReportGate: ManualPlanReportGate = {
  path: "docs/test-cases/manual-native-plan-report.json",
  appSourceFingerprint: manualPlanReport.appSourceFingerprint,
  appSourceFingerprintCurrent: JSON.stringify(manualPlanReport.appSourceFingerprint) === JSON.stringify(currentAppSourceFingerprint),
  sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
};

assert.equal(manualPlanReport.appSourceFingerprint.algorithm, "sha256", "result entry checklist requires a sha256 app source fingerprint");
assert.match(
  manualPlanReport.appSourceFingerprint.value,
  /^[a-f0-9]{64}$/,
  "result entry checklist requires a current 64-character app source fingerprint",
);
assert(
  manualPlanReport.appSourceFingerprint.files.includes("App.tsx") &&
    manualPlanReport.appSourceFingerprint.files.includes("package.json"),
  "result entry checklist app source fingerprint must cover core app source files",
);
assert(
  manualPlanReportGate.appSourceFingerprintCurrent,
  "result entry checklist requires manual-native-plan-report.json app source fingerprint to match current app source before printing evidence-entry guidance",
);
assert(
  manualPlanReportGate.sourceSnapshotsCurrent,
  "result entry checklist requires current manual-native-plan-report.json source snapshots before printing evidence-entry guidance",
);
const currentAppSourceFingerprintValue = currentAppSourceFingerprint.value;

assert.equal(queueReport.passed, true, "result entry checklist requires passing execution queue report");
assert.equal(nextActionsReport.passed, true, "result entry checklist requires passing next-actions report");
assert.equal(cleanStateReport.passed, true, "result entry checklist requires passing clean-state report");
assert.equal(queueReport.status, "missing_native_manual_evidence", "result entry checklist must preserve missing native/manual evidence status");
assert.equal(queueReport.manualCasesStillRequired, true, "result entry checklist must keep manual cases required");
assert.equal(
  nativeRerunGate.shouldRepeatBlockedNativeAttempts,
  nativeRerunGate.status === "native_target_signal_available",
  "result entry checklist rerun flag must follow the execution queue native target availability",
);
assert(
  nativeRerunGate.status === "native_target_signal_available"
    ? /native\/manual capture sequence can be attempted/.test(nativeRerunGate.reason)
    : /Do not repeat prior blocked/.test(nativeRerunGate.reason),
  "result entry checklist rerun gate reason must match current target availability",
);
assert(
  nativeRerunGate.acceptableNewSignals.length > 0,
  "result entry checklist rerun gate must name acceptable new native target signals",
);
assert.equal(candidateSkeleton.schemaVersion, 1, "candidate skeleton schema version changed");
assert.equal(candidateSkeleton.summary.overallStatus, "pending", "candidate skeleton must remain pending");
assert(
  /Candidate skeleton only/.test(candidateSkeleton.summary.completionClaim) &&
    /not execution evidence/.test(candidateSkeleton.summary.completionClaim) &&
    /must not be applied as-is/.test(candidateSkeleton.summary.completionClaim),
  "candidate skeleton completion claim must reject skeleton-as-evidence use",
);
assert.equal(cleanStateReport.defaultCandidate.exists, false, "default completed candidate must remain absent");
assert.equal(cleanStateReport.residualTempEntries.length, 0, "result entry checklist requires no temp result entries");
assert.equal(cleanStateReport.guardrailReports.readiness.readyForApply, false, "result entry checklist must not claim readiness");
assert.equal(cleanStateReport.guardrailReports.apply.applied, false, "result entry checklist must not claim applied results");
assert.deepEqual(
  queueReport.caseQueue.map((manualCase) => manualCase.id),
  queueReport.plan.caseIds,
  "execution queue case order must match plan case ids",
);
assert.deepEqual(
  candidateSkeleton.results.map((result) => result.caseId),
  queueReport.plan.caseIds,
  "candidate skeleton result order must match execution queue case order",
);
assert.deepEqual(
  nextActionCapturePhase.cases.map((manualCase) => manualCase.id),
  queueReport.plan.caseIds,
  "next-actions capture case order must match execution queue case order",
);
assert.equal(nextActionFinalizePhase.defaultCandidateExists, false, "next-actions must keep default candidate absent");
assert.deepEqual(
  nextActionFinalizePhase.finalizationCommands,
  queueReport.finalizationCommands,
  "next-actions finalization commands must match queue finalization commands",
);
assertPackageScripts("result entry finalization", queueReport.finalizationCommands.filter((command) => command.includes("npm run ")), packageJson);

const skeletonByCaseId = new Map(candidateSkeleton.results.map((result) => [result.caseId, result]));
const nextActionByCaseId = new Map(nextActionCapturePhase.cases.map((manualCase) => [manualCase.id, manualCase]));
const queueActionByCaseId = new Map(queueReport.nextActions.map((manualCase) => [manualCase.id, manualCase]));

const cases = queueReport.caseQueue.map((manualCase) => {
  const skeletonResult = skeletonByCaseId.get(manualCase.id);
  const nextAction = nextActionByCaseId.get(manualCase.id);
  const queueAction = queueActionByCaseId.get(manualCase.id);
  assert(skeletonResult, `${manualCase.id} must have a candidate skeleton result`);
  assert(nextAction, `${manualCase.id} must have a next-actions case`);
  assert(queueAction, `${manualCase.id} must have a queue next action`);
  assert.equal(skeletonResult.status, "pending", `${manualCase.id} skeleton status must stay pending`);
  assert.deepEqual(
    skeletonResult.completionBlockersCoveredWhenPassed,
    nextAction.completionBlockersCoveredWhenPassed,
    `${manualCase.id} skeleton completion blocker coverage must match next-actions`,
  );
  assert(/\bTODO\b/.test(skeletonResult.observations), `${manualCase.id} skeleton observations must keep TODO guidance`);
  assert(/\bTODO\b/.test(skeletonResult.tester), `${manualCase.id} skeleton tester must keep TODO guidance`);
  assert(/\bTODO\b/.test(skeletonResult.executedAt), `${manualCase.id} skeleton execution timestamp must keep TODO guidance`);
  assert(/\bTODO\b/.test(skeletonResult.environment), `${manualCase.id} skeleton environment must keep TODO guidance`);
  assert.equal(manualCase.resultEntry.statusWhenComplete, "passed", `${manualCase.id} completed result status must be passed`);
  assert.equal(
    manualCase.resultEntry.liveResultFile,
    EXPECTED_LIVE_RESULT_FILE,
    `${manualCase.id} live result file must stay on the canonical manual results path`,
  );
  assert.equal(
    manualCase.resultEntry.draftSourceFile,
    EXPECTED_DRAFT_SOURCE_FILE,
    `${manualCase.id} draft source file must stay on the device draft path`,
  );
  assert.equal(
    manualCase.resultEntry.candidateSkeletonFile,
    EXPECTED_CANDIDATE_SKELETON_FILE,
    `${manualCase.id} candidate skeleton file must stay on the skeleton path`,
  );
  assert.equal(
    manualCase.resultEntry.suggestedCandidateFile,
    EXPECTED_COMPLETED_CANDIDATE_FILE,
    `${manualCase.id} suggested candidate file must stay on the completed-candidate path`,
  );
  assert.notEqual(
    manualCase.resultEntry.canonicalNotesFile,
    manualCase.notesTemplate,
    `${manualCase.id} canonical notes file must not be the notes template`,
  );
  assert(
    manualCase.notesTemplate.endsWith("-notes.template.txt") &&
      manualCase.resultEntry.canonicalNotesFile.endsWith("-notes.txt") &&
      !manualCase.resultEntry.canonicalNotesFile.endsWith(".template.txt"),
    `${manualCase.id} notes files must distinguish template input from completed canonical notes`,
  );
  assert.deepEqual(
    manualCase.resultEntry.requiredFieldsToUpdate,
    [...expectedRequiredFieldsToUpdate],
    `${manualCase.id} result entry required field list changed`,
  );
  assert.deepEqual(skeletonResult.evidence, manualCase.resultEntry.evidenceToList, `${manualCase.id} skeleton evidence must match result entry`);
  assert.deepEqual(skeletonResult.captureCommands, manualCase.allCaptureCommands, `${manualCase.id} skeleton commands must match queue commands`);
  assert.deepEqual(
    skeletonResult.requiredEvidenceChecklist,
    manualCase.requiredEvidenceChecklist,
    `${manualCase.id} skeleton evidence checklist must match queue`,
  );
  assert.deepEqual(
    skeletonResult.requiredStepChecklist,
    manualCase.requiredStepChecklist,
    `${manualCase.id} skeleton step checklist must match queue`,
  );
  assert.deepEqual(
    skeletonResult.expectedResultChecklist,
    manualCase.expectedResultChecklist,
    `${manualCase.id} skeleton expected-result checklist must match queue`,
  );
  assert.deepEqual(
    skeletonResult.requiredOutcomeNotes,
    manualCase.requiredOutcomeNotes,
    `${manualCase.id} skeleton outcome notes must match queue`,
  );
  assert.equal(manualCase.resultEntry.notesTemplate, manualCase.notesTemplate, `${manualCase.id} result entry notes template mismatch`);
  assert(
    manualCase.resultEntry.evidenceToList.includes(manualCase.resultEntry.canonicalNotesFile),
    `${manualCase.id} result entry evidence must include canonical notes`,
  );
  assert(
    !manualCase.resultEntry.evidenceToList.includes(manualCase.notesTemplate),
    `${manualCase.id} result entry evidence must not list the notes template as completion evidence`,
  );
  assert(
    manualCase.resultEntry.queueArtifactEvidence.every((artifact) => manualCase.resultEntry.evidenceToList.includes(artifact)),
    `${manualCase.id} result entry evidence must include every queue artifact`,
  );
  assert.deepEqual(
    manualCase.resultEntry.queueArtifactEvidence,
    unique(manualCase.captureEvidenceManifest.flatMap((entry) => entry.expectedArtifacts)),
    `${manualCase.id} queue artifact evidence must match capture manifest artifacts`,
  );
  assert.equal(
    manualCase.readyForResultEntry,
    queueAction.readyForResultEntry,
    `${manualCase.id} result entry readiness must match the execution queue`,
  );
  assert.equal(queueAction.readyForResultEntry, manualCase.readyForResultEntry, `${manualCase.id} queue next action readiness mismatch`);
  assert.deepEqual(queueAction.allCaptureCommands, manualCase.allCaptureCommands, `${manualCase.id} queue next action commands mismatch`);
  assert.deepEqual(nextAction.allCaptureCommands, manualCase.allCaptureCommands, `${manualCase.id} next-actions commands mismatch`);
  assert(
    nextAction.completionBlockersCoveredWhenPassed.length > 0,
    `${manualCase.id} next-actions must list completion blockers covered when passed`,
  );
  assert.equal(nextAction.captureCommandCount, manualCase.allCaptureCommands.length, `${manualCase.id} next-actions command count mismatch`);
  assert.equal(
    queueAction.captureEvidenceManifestSummary.missingArtifactCount,
    manualCase.captureEvidenceManifestSummary.missingArtifactCount,
    `${manualCase.id} queue action missing artifact count mismatch`,
  );
  assert.equal(
    queueAction.captureEvidenceManifestSummary.readyCommandCount,
    manualCase.captureEvidenceManifestSummary.readyCommandCount,
    `${manualCase.id} queue action ready command count mismatch`,
  );
  assert.equal(nextAction.nextCaptureCommand, manualCase.nextCaptureCommand, `${manualCase.id} next-actions next command mismatch`);
  assert.equal(nextAction.notesTemplate, manualCase.notesTemplate, `${manualCase.id} next-actions notes template mismatch`);
  assert.equal(
    nextAction.canonicalNotesFile,
    manualCase.resultEntry.canonicalNotesFile,
    `${manualCase.id} next-actions canonical notes mismatch`,
  );
  assert.deepEqual(
    manualCase.missingEvidenceRecoveryInstructions,
    nextAction.missingEvidenceRecoveryInstructions,
    `${manualCase.id} next-actions recovery instructions must match queue case`,
  );
  assert.equal(
    manualCase.missingEvidenceRecoveryInstructions.length,
    manualCase.missingEvidenceCount,
    `${manualCase.id} recovery instruction count must match missing evidence count`,
  );
  for (const instruction of manualCase.missingEvidenceRecoveryInstructions) {
    assert.equal(instruction.action, "wait_for_real_native_execution", `${manualCase.id} recovery instruction must wait for real execution`);
    assert.equal(instruction.notesTemplate, manualCase.notesTemplate, `${manualCase.id} recovery instruction notes template mismatch`);
    assert.equal(
      instruction.canonicalNotesFile,
      manualCase.resultEntry.canonicalNotesFile,
      `${manualCase.id} recovery instruction canonical notes mismatch`,
    );
    assert(
      instruction.rule.includes("Do not pre-create") &&
        instruction.rule.includes("real device or stable simulator") &&
        instruction.rule.includes("replace every TODO") &&
        instruction.rule.includes("canonical notes file"),
      `${manualCase.id} recovery instruction rule must prevent placeholder notes`,
    );
  }
  assertPackageScripts(`${manualCase.id} capture`, manualCase.allCaptureCommands, packageJson);
  assertPackageScripts(
    `${manualCase.id} candidate`,
    [manualCase.resultEntry.initializationCommand, manualCase.resultEntry.readinessCommand, manualCase.resultEntry.applyCommand],
    packageJson,
  );
  assert(
    manualCase.resultEntry.initializationCommand.includes(`MANUAL_NATIVE_RESULTS_PATH=${manualCase.resultEntry.suggestedCandidateFile}`),
    `${manualCase.id} initialization command must target suggested candidate`,
  );
  assert(
    manualCase.resultEntry.readinessCommand.includes(`MANUAL_NATIVE_RESULTS_PATH=${manualCase.resultEntry.suggestedCandidateFile}`),
    `${manualCase.id} readiness command must target suggested candidate`,
  );
  assert(
    manualCase.resultEntry.applyCommand.includes(`MANUAL_NATIVE_RESULTS_PATH=${manualCase.resultEntry.suggestedCandidateFile}`),
    `${manualCase.id} apply command must target suggested candidate`,
  );
  const candidateCheckStatus = "blocked_missing_evidence_files";
  const candidateCheckBlockedReason = `Candidate init, readiness, and apply are blocked for ${manualCase.id} until every listed capture artifact exists and ${manualCase.resultEntry.canonicalNotesFile} is completed.`;
  assert.equal(nextAction.candidateCheckStatus, candidateCheckStatus, `${manualCase.id} next-actions candidate status mismatch`);
  assert.equal(
    nextAction.candidateBlockedWhileCaseReports,
    manualCase.readyForResultEntry,
    `${manualCase.id} next-actions candidate readiness blocker mismatch`,
  );
  assert.equal(
    nextAction.candidateCheckBlockedReason,
    candidateCheckBlockedReason,
    `${manualCase.id} next-actions candidate blocked reason mismatch`,
  );
  assert.equal(
    nextAction.initializationCommand,
    manualCase.resultEntry.initializationCommand,
    `${manualCase.id} next-actions candidate init command mismatch`,
  );
  assert.equal(
    nextAction.readinessCommand,
    manualCase.resultEntry.readinessCommand,
    `${manualCase.id} next-actions candidate readiness command mismatch`,
  );
  assert.equal(
    nextAction.applyCommand,
    manualCase.resultEntry.applyCommand,
    `${manualCase.id} next-actions candidate apply command mismatch`,
  );
  assert.equal(
    manualCase.readyForResultEntry,
    queueAction.readyForResultEntry,
    `${manualCase.id} candidate checks must stay blocked until evidence and manual observations are complete`,
  );
  assert(
    candidateCheckBlockedReason.includes(manualCase.resultEntry.canonicalNotesFile),
    `${manualCase.id} candidate check blocked reason must name the canonical notes file`,
  );
  const notesReviewGuardrails = [
    `Copy ${manualCase.notesTemplate} to ${manualCase.resultEntry.canonicalNotesFile} only after real-device execution, then replace every TODO.`,
    "The canonical notes file must include exactly one Evidence reviewed summary with concrete observations, not placeholder text.",
    "The canonical notes file must include exactly one Reviewed evidence files section.",
    "Reviewed evidence files must list every candidate evidence path for this case, including base device evidence, queue artifacts, and the canonical notes file.",
    "Reviewed evidence files must not list undeclared files, templates, draft reports, or narrative-only references.",
    "Each -capture-provenance.txt file must record the matching Case, Capture label, Selected adb serial, package, App source fingerprint, captured media path, and non-completion Boundary text.",
    `Environment or notes must include app package com.anonymous.bead_count and App source fingerprint: ${currentAppSourceFingerprintValue} (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).`,
    `Canonical notes must include App source fingerprint files: ${manualPlanReport.appSourceFingerprint.files.join(", ")} (current file list from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).`,
    "Candidate captureCommands must match the queue commands exactly before running readiness.",
    `Run ${manualCase.resultEntry.readinessCommand} before apply; readiness rejects stale screenshots, UI hierarchy XML, videos, gfxinfo, focus files, serial mismatches, invalid capture provenance, and thin notes.`,
  ];
  const captureManifestRows = manualCase.captureEvidenceManifest.map((entry) => ({
    command: entry.command,
    label: entry.label,
    ready: entry.ready,
    expectedArtifacts: entry.expectedArtifacts,
    presentArtifacts: entry.presentArtifacts,
    missingArtifacts: entry.missingArtifacts,
    invalidArtifacts: entry.invalidArtifacts ?? [],
    invalidArtifactDetails: entry.invalidArtifactDetails ?? [],
    expectedArtifactCount: entry.expectedArtifacts.length,
    presentArtifactCount: entry.presentArtifacts.length,
    missingArtifactCount: entry.missingArtifacts.length,
    invalidArtifactCount: entry.invalidArtifacts?.length ?? 0,
  }));
  assert.deepEqual(
    captureManifestRows.map((entry) => entry.command),
    manualCase.allCaptureCommands,
    `${manualCase.id} result-entry capture manifest rows must preserve capture command order`,
  );
  assert.deepEqual(
    captureManifestRows.flatMap((entry) => entry.expectedArtifacts),
    manualCase.resultEntry.queueArtifactEvidence,
    `${manualCase.id} result-entry capture manifest rows must cover every queue artifact evidence path`,
  );
  const notesCompletionGuardrail = {
    templateFile: manualCase.notesTemplate,
    canonicalNotesFile: manualCase.resultEntry.canonicalNotesFile,
    candidateEvidenceUsesCanonicalNotes: manualCase.resultEntry.evidenceToList.includes(manualCase.resultEntry.canonicalNotesFile),
    candidateEvidenceUsesTemplate: manualCase.resultEntry.evidenceToList.includes(manualCase.notesTemplate),
    rule: `Copy ${manualCase.notesTemplate} to ${manualCase.resultEntry.canonicalNotesFile} after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.`,
  };
  assert.equal(
    notesCompletionGuardrail.candidateEvidenceUsesCanonicalNotes,
    true,
    `${manualCase.id} notes guardrail must require canonical notes in candidate evidence`,
  );
  assert.equal(
    notesCompletionGuardrail.candidateEvidenceUsesTemplate,
    false,
    `${manualCase.id} notes guardrail must keep the notes template out of candidate evidence`,
  );
  return {
    id: manualCase.id,
    title: manualCase.title,
    category: manualCase.category,
    completionBlockersCoveredWhenPassed: nextAction.completionBlockersCoveredWhenPassed,
    candidateStatus: skeletonResult.status,
    readyForResultEntry: manualCase.readyForResultEntry,
    missingEvidenceCount: manualCase.missingEvidenceCount,
    missingEvidenceRecoveryInstructions: manualCase.missingEvidenceRecoveryInstructions,
    missingRequiredEvidenceCount: manualCase.missingRequiredEvidenceCount,
    missingRequiredStepCount: manualCase.missingRequiredStepCount,
    missingExpectedResultCount: manualCase.missingExpectedResultCount,
    missingRequiredOutcomeNoteCount: manualCase.missingRequiredOutcomeNoteCount,
    captureCommandCount: manualCase.allCaptureCommands.length,
    captureManifestReadyCommandCount: manualCase.captureEvidenceManifestSummary.readyCommandCount,
    captureManifestMissingArtifactCount: manualCase.captureEvidenceManifestSummary.missingArtifactCount,
    captureManifestInvalidArtifactCount: manualCase.captureEvidenceManifestSummary.invalidArtifactCount ?? 0,
    evidenceToListCount: manualCase.resultEntry.evidenceToList.length,
    queueArtifactEvidenceCount: manualCase.resultEntry.queueArtifactEvidence.length,
    canonicalNotesFile: manualCase.resultEntry.canonicalNotesFile,
    notesTemplate: manualCase.notesTemplate,
    notesCompletionGuardrail,
    nextCaptureCommand: manualCase.nextCaptureCommand,
    captureCommands: manualCase.allCaptureCommands,
    candidateCheckStatus,
    candidateBlockedWhileCaseReports: manualCase.readyForResultEntry,
    candidateCheckBlockedReason,
    initializationCommand: manualCase.resultEntry.initializationCommand,
    readinessCommand: manualCase.resultEntry.readinessCommand,
    applyCommand: manualCase.resultEntry.applyCommand,
    requiredFieldsToUpdate: manualCase.resultEntry.requiredFieldsToUpdate,
    requiredEvidenceChecklist: manualCase.requiredEvidenceChecklist,
    requiredStepChecklist: manualCase.requiredStepChecklist,
    expectedResultChecklist: manualCase.expectedResultChecklist,
    requiredOutcomeNotes: manualCase.requiredOutcomeNotes,
    evidenceToList: manualCase.resultEntry.evidenceToList,
    queueArtifactEvidence: manualCase.resultEntry.queueArtifactEvidence,
    captureManifestRows,
    notesReviewGuardrails,
  };
});

const summary = {
  status: queueReport.status,
  caseCount: cases.length,
  captureCommandCount: queueReport.allCaptureCommands.length,
  pendingSkeletonCaseCount: candidateSkeleton.results.filter((result) => result.status === "pending").length,
  blockedResultEntryCaseCount: cases.filter((manualCase) => manualCase.readyForResultEntry !== "ready").length,
  requiredFieldCount: expectedRequiredFieldsToUpdate.length,
  requiredEvidencePromptCount: cases.reduce((total, manualCase) => total + manualCase.requiredEvidenceChecklist.length, 0),
  requiredStepPromptCount: cases.reduce((total, manualCase) => total + manualCase.requiredStepChecklist.length, 0),
  expectedResultPromptCount: cases.reduce((total, manualCase) => total + manualCase.expectedResultChecklist.length, 0),
  requiredOutcomeNoteCount: cases.reduce((total, manualCase) => total + manualCase.requiredOutcomeNotes.length, 0),
  completionBlockerReferenceCount: cases.reduce(
    (total, manualCase) => total + manualCase.completionBlockersCoveredWhenPassed.length,
    0,
  ),
  evidenceToListCount: cases.reduce((total, manualCase) => total + manualCase.evidenceToListCount, 0),
  queueArtifactEvidenceCount: cases.reduce((total, manualCase) => total + manualCase.queueArtifactEvidenceCount, 0),
  captureManifestReadyCommandCount: queueReport.captureEvidenceManifestSummary.readyCommandCount,
  captureManifestMissingArtifactCount: queueReport.captureEvidenceManifestSummary.missingArtifactCount,
  captureManifestInvalidArtifactCount: queueReport.captureEvidenceManifestSummary.invalidArtifactCount ?? 0,
  defaultCandidateExists: cleanStateReport.defaultCandidate.exists,
  manualCasesStillRequired: queueReport.manualCasesStillRequired,
};

assert.equal(summary.caseCount, queueReport.plan.requiredCaseCount, "result entry checklist case count must match required cases");
assert.equal(summary.captureCommandCount, queueReport.totals.captureCommandCount, "result entry checklist command count mismatch");
assert.equal(summary.pendingSkeletonCaseCount, summary.caseCount, "result entry checklist must keep every skeleton case pending");
assert.equal(summary.blockedResultEntryCaseCount, summary.caseCount, "result entry checklist must keep every case blocked until evidence and manual observations are complete");
assert.equal(summary.requiredEvidencePromptCount, queueReport.totals.missingRequiredEvidence, "required evidence prompt count mismatch");
assert.equal(summary.requiredStepPromptCount, queueReport.totals.missingRequiredSteps, "required step prompt count mismatch");
assert.equal(summary.expectedResultPromptCount, queueReport.totals.missingExpectedResults, "expected result prompt count mismatch");
assert.equal(summary.requiredOutcomeNoteCount, queueReport.totals.missingRequiredOutcomeNotes, "required outcome note count mismatch");
assert(
  summary.completionBlockerReferenceCount >= summary.caseCount,
  "result entry checklist must reference at least one completion blocker per case",
);
assert(
  summary.captureManifestReadyCommandCount < summary.captureCommandCount,
  "current result entry checklist must not claim every capture command is ready before manual/native completion",
);
assert(
  summary.captureManifestMissingArtifactCount > 0 || summary.captureManifestInvalidArtifactCount > 0,
  "current result entry checklist must still expose missing or invalid capture artifacts before manual/native completion",
);
assert.equal(summary.defaultCandidateExists, false, "result entry checklist must keep default candidate absent");

const completionBoundary = nativeManualResultEntryCompletionBoundary;
assert.equal(completionBoundary.isCompletionEvidence, false, "result entry checklist must not mark itself as completion evidence");
assert.equal(completionBoundary.resultEntryAidOnly, true, "result entry checklist must stay a recording aid");
assert.equal(completionBoundary.connectsToDevice, false, "result entry checklist must not claim device execution");
assert.equal(completionBoundary.executesNativeManualCases, false, "result entry checklist must not claim native/manual execution");
assert.equal(completionBoundary.collectsNativeEvidence, false, "result entry checklist must not claim evidence capture");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "result entry checklist must not claim completed-candidate creation or application",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "result entry checklist must not claim live result edits");
assert.equal(
  completionBoundary.requiresRealNativeManualEvidence,
  true,
  "result entry checklist must require real native/manual evidence before completion",
);
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "result entry checklist must require the final zero-blocker completion audit",
);

const candidateFlow = {
  liveResultFile: cases[0]?.evidenceToList.length ? queueReport.caseQueue[0].resultEntry.liveResultFile : EXPECTED_LIVE_RESULT_FILE,
  draftSourceFile: queueReport.caseQueue[0]?.resultEntry.draftSourceFile ?? EXPECTED_DRAFT_SOURCE_FILE,
  candidateSkeletonFile: queueReport.caseQueue[0]?.resultEntry.candidateSkeletonFile ?? EXPECTED_CANDIDATE_SKELETON_FILE,
  suggestedCandidateFile: queueReport.caseQueue[0]?.resultEntry.suggestedCandidateFile ?? EXPECTED_COMPLETED_CANDIDATE_FILE,
  defaultCandidateExists: cleanStateReport.defaultCandidate.exists,
  candidateCheckStatus: "blocked_missing_evidence_files",
  candidateCheckBlockedReason:
    "Default candidate init, readiness, and apply are blocked until every native/manual capture artifact exists and every canonical notes file is completed.",
  caseReadinessBlockerCount: cases.filter((manualCase) => manualCase.readyForResultEntry !== "ready").length,
  caseReadinessBlockers: cases
    .filter((manualCase) => manualCase.readyForResultEntry !== "ready")
    .map((manualCase) => ({
      id: manualCase.id,
      readyForResultEntry: manualCase.readyForResultEntry,
      candidateCheckStatus: manualCase.candidateCheckStatus,
      candidateBlockedWhileCaseReports: manualCase.candidateBlockedWhileCaseReports,
      candidateCheckBlockedReason: manualCase.candidateCheckBlockedReason,
    })),
  summaryRequirements: [
    "Set summary.overallStatus to passed only after every required native/manual case result is passed.",
    "Set summary.testedBy to include each executed result tester exactly; separate multiple testers with commas, semicolons, or new lines.",
    "Set summary.executionWindow to an ISO timestamp range that contains every executedAt value.",
    "Set summary.environments to include each executed result environment exactly.",
      `Every passed summary environment and result environment must include App source fingerprint: ${currentAppSourceFingerprintValue} (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).`,
    "Keep summary.completionClaim concrete and free of blocked, pending, no-device, or no-evidence language when claiming passed.",
  ],
  requiredFieldsToUpdate: [...expectedRequiredFieldsToUpdate],
  initializationCommand:
    queueReport.caseQueue[0]?.resultEntry.initializationCommand ??
    `MANUAL_NATIVE_RESULTS_PATH=${EXPECTED_COMPLETED_CANDIDATE_FILE} npm run test:native-result-candidate-init`,
  readinessCommand:
    queueReport.caseQueue[0]?.resultEntry.readinessCommand ??
    `MANUAL_NATIVE_RESULTS_PATH=${EXPECTED_COMPLETED_CANDIDATE_FILE} npm run test:native-result-readiness`,
  applyCommand:
    queueReport.caseQueue[0]?.resultEntry.applyCommand ??
    `MANUAL_NATIVE_RESULTS_PATH=${EXPECTED_COMPLETED_CANDIDATE_FILE} npm run test:native-result-apply`,
};
assertPackageScripts(
  "candidate flow",
  [candidateFlow.initializationCommand, candidateFlow.readinessCommand, candidateFlow.applyCommand],
  packageJson,
);
assert.equal(
  candidateFlow.candidateCheckStatus,
  "blocked_missing_evidence_files",
  "candidate flow must label guarded candidate commands as blocked while evidence is missing",
);
assert(
  /capture artifact/.test(candidateFlow.candidateCheckBlockedReason) && /canonical notes/.test(candidateFlow.candidateCheckBlockedReason),
  "candidate flow blocked reason must mention capture artifacts and canonical notes",
);
assert.equal(
  candidateFlow.caseReadinessBlockerCount,
  summary.blockedResultEntryCaseCount,
  "candidate flow blocker count must match blocked result-entry cases",
);
assert.deepEqual(
  candidateFlow.caseReadinessBlockers.map((manualCase) => manualCase.id),
  cases.filter((manualCase) => manualCase.readyForResultEntry !== "ready").map((manualCase) => manualCase.id),
  "candidate flow blocker case order must mirror blocked result-entry cases",
);
assert(
  candidateFlow.caseReadinessBlockers.every(
    (manualCase) =>
      manualCase.candidateCheckStatus === "blocked_missing_evidence_files" &&
      manualCase.candidateBlockedWhileCaseReports === manualCase.readyForResultEntry &&
      manualCase.candidateCheckBlockedReason.includes(manualCase.id),
  ),
  "candidate flow blockers must expose per-case readiness status, candidate status, and blocked reason",
);
assert(
  candidateFlow.summaryRequirements.some((requirement) => requirement.includes("summary.testedBy") && requirement.includes("tester")) &&
    candidateFlow.summaryRequirements.some((requirement) => requirement.includes("summary.environments") && requirement.includes("environment")) &&
    candidateFlow.summaryRequirements.some((requirement) => requirement.includes("summary.executionWindow") && requirement.includes("executedAt")) &&
    candidateFlow.summaryRequirements.some(
      (requirement) =>
        requirement.includes(`App source fingerprint: ${currentAppSourceFingerprintValue}`) &&
        requirement.includes("manual-native-plan-report.json"),
    ),
  "candidate flow summary requirements must cover tester, environment, execution-window, and app source fingerprint traceability",
);
assert(
  cases.every((manualCase) =>
    manualCase.notesReviewGuardrails.some(
      (guardrail) =>
        guardrail.includes("App source fingerprint files:") &&
        guardrail.includes(manualPlanReport.appSourceFingerprint.files.join(", ")),
    ),
  ),
  "result-entry checklist must require canonical notes to record app source fingerprint files",
);
assert.equal(candidateFlow.liveResultFile, EXPECTED_LIVE_RESULT_FILE, "candidate flow live result path must be canonical");
assert.equal(candidateFlow.draftSourceFile, EXPECTED_DRAFT_SOURCE_FILE, "candidate flow draft source path must be canonical");
assert.equal(
  candidateFlow.candidateSkeletonFile,
  EXPECTED_CANDIDATE_SKELETON_FILE,
  "candidate flow skeleton path must be canonical",
);
assert.equal(
  candidateFlow.suggestedCandidateFile,
  EXPECTED_COMPLETED_CANDIDATE_FILE,
  "candidate flow suggested candidate path must be canonical",
);

const caseNextStepSummary = {
  caseCount: cases.length,
  blockedCaseCount: cases.filter((manualCase) => manualCase.readyForResultEntry !== "ready").length,
  readyCaseCount: cases.filter((manualCase) => manualCase.readyForResultEntry === "ready").length,
  candidateCheckStatus: candidateFlow.candidateCheckStatus,
  completionEvidence: completionBoundary.isCompletionEvidence,
  rows: cases.map((manualCase) => ({
    id: manualCase.id,
    category: manualCase.category,
    readyForResultEntry: manualCase.readyForResultEntry,
    nextCaptureCommand: manualCase.nextCaptureCommand,
    canonicalNotesFile: manualCase.canonicalNotesFile,
    candidateCheckStatus: manualCase.candidateCheckStatus,
    candidateBlockedWhileCaseReports: manualCase.candidateBlockedWhileCaseReports,
    candidateCheckBlockedReason: manualCase.candidateCheckBlockedReason,
    captureManifestInvalidArtifactCount: manualCase.captureManifestInvalidArtifactCount,
    requiredFieldCount: manualCase.requiredFieldsToUpdate.length,
    evidenceToListCount: manualCase.evidenceToListCount,
  })),
};
assert.equal(caseNextStepSummary.caseCount, summary.caseCount, "case next-step summary case count must mirror summary");
assert.equal(
  caseNextStepSummary.blockedCaseCount,
  summary.blockedResultEntryCaseCount,
  "case next-step summary blocked count must mirror summary",
);
assert.equal(caseNextStepSummary.readyCaseCount, 0, "case next-step summary must not claim ready cases before native/manual evidence");
assert.equal(
  caseNextStepSummary.completionEvidence,
  false,
  "case next-step summary must not be treated as completion evidence",
);
assert.deepEqual(
  caseNextStepSummary.rows.map((manualCase) => manualCase.id),
  cases.map((manualCase) => manualCase.id),
  "case next-step summary must preserve case order",
);
assert(
  caseNextStepSummary.rows.every(
    (manualCase) =>
      manualCase.candidateCheckStatus === candidateFlow.candidateCheckStatus &&
      manualCase.candidateBlockedWhileCaseReports === manualCase.readyForResultEntry &&
      manualCase.nextCaptureCommand.includes(`CASE_ID=${manualCase.id}`) &&
      manualCase.canonicalNotesFile.endsWith(`${manualCase.id}-notes.txt`) &&
      manualCase.requiredFieldCount === summary.requiredFieldCount,
  ),
  "case next-step summary rows must expose case-specific capture, notes, candidate, and field requirements",
);

const staleSourceRecaptureSummary = {
  ...staleSourceOnlyCapture,
  completionEvidence: completionBoundary.isCompletionEvidence,
  cases: cases
    .filter((manualCase) => manualCase.readyForResultEntry === "stale_app_source_evidence_needs_recapture")
    .map((manualCase) => ({
      id: manualCase.id,
      category: manualCase.category,
      readyForResultEntry: manualCase.readyForResultEntry,
      captureCommandCount: manualCase.captureCommandCount,
      nextCaptureCommand: manualCase.nextCaptureCommand,
      canonicalNotesFile: manualCase.canonicalNotesFile,
    })),
};
assert.equal(staleSourceRecaptureSummary.gate, "STALE_SOURCE_ONLY=1", "stale-source recapture gate changed unexpectedly");
assert.equal(
  staleSourceRecaptureSummary.completionEvidence,
  false,
  "stale-source recapture summary must not be treated as completion evidence",
);
assert.deepEqual(
  staleSourceRecaptureSummary.caseIds,
  staleSourceRecaptureSummary.cases.map((manualCase) => manualCase.id),
  "stale-source recapture case ids must mirror result-entry stale-source cases",
);
assert.equal(
  staleSourceRecaptureSummary.caseCount,
  staleSourceRecaptureSummary.cases.length,
  "stale-source recapture case count must mirror result-entry stale-source cases",
);
assert.equal(
  staleSourceRecaptureSummary.commandCount,
  staleSourceRecaptureSummary.cases.reduce((total, manualCase) => total + manualCase.captureCommandCount, 0),
  "stale-source recapture command count must mirror result-entry stale-source commands",
);
assert(
  staleSourceRecaptureSummary.commandCount > 0 && staleSourceRecaptureSummary.commandCount < summary.captureCommandCount,
  "stale-source recapture shortcut must narrow the full result-entry capture command list",
);
assert(
  [
    staleSourceRecaptureSummary.dryRunCommand,
    staleSourceRecaptureSummary.executionPreflightCommand,
    staleSourceRecaptureSummary.interactiveExecutionCommand,
    staleSourceRecaptureSummary.continuousExecutionCommand,
  ].every((command) => command.startsWith("STALE_SOURCE_ONLY=1 ") && command.includes("native-manual-capture-commands.sh")),
  "stale-source recapture commands must use the capture helper with the stale-source gate",
);
assert(
  staleSourceRecaptureSummary.rule.includes("stale_app_source_evidence_needs_recapture") &&
    staleSourceRecaptureSummary.rule.includes("rerun dry run and preflight"),
  "stale-source recapture rule must keep dry-run and preflight guardrails explicit",
);

const completionBlockerCoverage = unique(cases.flatMap((manualCase) => manualCase.completionBlockersCoveredWhenPassed)).map(
  (requirement) => {
    const coveredCases = cases.filter((manualCase) => manualCase.completionBlockersCoveredWhenPassed.includes(requirement));
    return {
      requirement,
      caseIds: coveredCases.map((manualCase) => manualCase.id),
      caseCount: coveredCases.length,
      readyCaseCount: coveredCases.filter((manualCase) => manualCase.readyForResultEntry === "ready").length,
      blockedCaseCount: coveredCases.filter((manualCase) => manualCase.readyForResultEntry !== "ready").length,
      missingEvidenceBlockedCaseCount: coveredCases.filter((manualCase) => manualCase.readyForResultEntry === "missing_evidence_files").length,
      nextCaptureCommands: coveredCases.map((manualCase) => manualCase.nextCaptureCommand),
      candidateReadinessCommands: unique(coveredCases.map((manualCase) => manualCase.readinessCommand)),
      candidateApplyCommands: unique(coveredCases.map((manualCase) => manualCase.applyCommand)),
    };
  },
);
assert.deepEqual(
  completionBlockerCoverage.map((coverage) => coverage.requirement),
  [
    "方便使用：常用流程可快捷完成且状态清晰",
    "导入拼豆图纸并自动识别数量",
    "多次测试并保证功能正确性",
    "测试所有功能",
    "测试所有 UI",
    "测试用例尽可能覆盖",
    "支持导入导出账号内容",
    "使用功能按钮时不能无提示卡住，长操作完成时提示",
    "UI 符合现代审美且可读",
  ],
  "result entry blocker coverage matrix requirements changed unexpectedly",
);
for (const coverage of completionBlockerCoverage) {
  assert(coverage.caseCount > 0, `${coverage.requirement} blocker coverage must include at least one native/manual case`);
  assert.equal(
    coverage.blockedCaseCount,
    coverage.caseCount,
    `${coverage.requirement} blocker coverage must remain fully blocked before native/manual evidence exists`,
  );
  assert.equal(coverage.readyCaseCount, 0, `${coverage.requirement} blocker coverage must not claim ready cases`);
  assert.equal(
    coverage.nextCaptureCommands.length,
    coverage.caseCount,
    `${coverage.requirement} blocker coverage must include one next capture command per case`,
  );
  assert.deepEqual(
    coverage.candidateReadinessCommands,
    [candidateFlow.readinessCommand],
    `${coverage.requirement} blocker coverage must point to the canonical readiness command`,
  );
  assert.deepEqual(
    coverage.candidateApplyCommands,
    [candidateFlow.applyCommand],
    `${coverage.requirement} blocker coverage must point to the canonical apply command`,
  );
}

const markdownLines = [
  "# Native Manual Result Entry Checklist",
  "",
  "This checklist is generated from the native/manual execution queue, next-actions report, pending candidate skeleton, and clean-state report. It is a result-entry aid only: it does not connect to a device, collect evidence, edit `manual-native-results.json`, apply a result candidate, or provide native/manual completion evidence.",
  "",
  `Status: ${summary.status}`,
  `Required cases: ${summary.caseCount}`,
  `Capture commands: ${summary.captureCommandCount}`,
  `Pending skeleton cases: ${summary.pendingSkeletonCaseCount}`,
  `Blocked result-entry cases: ${summary.blockedResultEntryCaseCount}`,
  `Required fields per case: ${summary.requiredFieldCount}`,
  `Required E prompts: ${summary.requiredEvidencePromptCount}`,
  `Required S prompts: ${summary.requiredStepPromptCount}`,
  `Required R prompts: ${summary.expectedResultPromptCount}`,
  `Required Q prompts: ${summary.requiredOutcomeNoteCount}`,
  `Completion blocker references: ${summary.completionBlockerReferenceCount}`,
  `Evidence entries to keep: ${summary.evidenceToListCount}`,
  `Queue artifact evidence entries: ${summary.queueArtifactEvidenceCount}`,
  `Capture manifest ready commands: ${summary.captureManifestReadyCommandCount}/${summary.captureCommandCount}`,
  `Capture manifest missing artifacts: ${summary.captureManifestMissingArtifactCount}`,
  `Capture manifest invalid artifacts: ${summary.captureManifestInvalidArtifactCount}`,
  `Default completed candidate exists: ${summary.defaultCandidateExists ? "yes" : "no"}`,
  `Native rerun gate: ${nativeRerunGate.status}`,
  `Repeat blocked native attempts: ${String(nativeRerunGate.shouldRepeatBlockedNativeAttempts)}`,
  `Native rerun gate reason: ${nativeRerunGate.reason}`,
  "Acceptable new native target signals:",
  ...nativeRerunGate.acceptableNewSignals.map((signal) => `- ${signal}`),
  `Completion evidence: ${completionBoundary.isCompletionEvidence ? "yes" : "no"}`,
  `Completion boundary: ${completionBoundary.blockedUntil}`,
  `Current app source fingerprint: ${currentAppSourceFingerprintValue}`,
  "Current app source fingerprint source: `docs/test-cases/manual-native-plan-report.json`",
  "",
  "## Candidate Flow",
  "",
  `- Draft source: \`${candidateFlow.draftSourceFile}\``,
  `- Candidate skeleton: \`${candidateFlow.candidateSkeletonFile}\``,
  `- Suggested candidate: \`${candidateFlow.suggestedCandidateFile}\``,
  `- Live result file written by apply helper: \`${candidateFlow.liveResultFile}\``,
  `- Candidate checks now: \`${candidateFlow.candidateCheckStatus}\``,
  `- Candidate checks blocked reason: ${candidateFlow.candidateCheckBlockedReason}`,
  `- Candidate case readiness blockers: ${candidateFlow.caseReadinessBlockerCount}`,
  ...candidateFlow.caseReadinessBlockers.flatMap((manualCase) => [
    `  - \`${manualCase.id}\`: case=\`${manualCase.readyForResultEntry}\`, candidate=\`${manualCase.candidateCheckStatus}\``,
    `    - blocked while case reports: \`${manualCase.candidateBlockedWhileCaseReports}\``,
    `    - reason: ${manualCase.candidateCheckBlockedReason}`,
  ]),
  "- Summary requirements before readiness/apply:",
  ...candidateFlow.summaryRequirements.map((requirement) => `  - ${requirement}`),
  `- Initialize only after real native/manual capture artifacts and notes exist: \`${candidateFlow.initializationCommand}\``,
  `- Readiness: \`${candidateFlow.readinessCommand}\``,
  `- Apply: \`${candidateFlow.applyCommand}\``,
  "",
  "## Stale Source Recapture Shortcut",
  "",
  "Use this only after dry-run and preflight when a real native target is available. It narrows the capture helper to cases whose current evidence is stale for the current app source fingerprint.",
  "",
  `Gate: \`${staleSourceRecaptureSummary.gate}\``,
  `Cases: ${staleSourceRecaptureSummary.caseCount}`,
  `Capture commands: ${staleSourceRecaptureSummary.commandCount}`,
  `Completion evidence: ${staleSourceRecaptureSummary.completionEvidence ? "yes" : "no"}`,
  `Rule: ${staleSourceRecaptureSummary.rule}`,
  "",
  "Commands:",
  "```bash",
  staleSourceRecaptureSummary.dryRunCommand,
  staleSourceRecaptureSummary.executionPreflightCommand,
  staleSourceRecaptureSummary.interactiveExecutionCommand,
  staleSourceRecaptureSummary.continuousExecutionCommand,
  "```",
  "",
  "Cases covered by this shortcut:",
  ...staleSourceRecaptureSummary.cases.map(
    (manualCase) =>
      `- \`${manualCase.id}\`: ${manualCase.captureCommandCount} commands, next=\`${manualCase.nextCaptureCommand}\`, notes=\`${manualCase.canonicalNotesFile}\``,
  ),
  "",
  "## Case Next Steps",
  "",
  `Blocked cases now: ${caseNextStepSummary.blockedCaseCount}/${caseNextStepSummary.caseCount}`,
  `Candidate checks now: \`${caseNextStepSummary.candidateCheckStatus}\``,
  `Completion evidence: ${caseNextStepSummary.completionEvidence ? "yes" : "no"}`,
  "",
  ...caseNextStepSummary.rows.flatMap((manualCase) => [
    `- \`${manualCase.id}\`: ${manualCase.readyForResultEntry}`,
    `  - next capture: \`${manualCase.nextCaptureCommand}\``,
    `  - canonical notes: \`${manualCase.canonicalNotesFile}\``,
    `  - candidate blocked while case reports: \`${manualCase.candidateBlockedWhileCaseReports}\``,
  ]),
  "",
  "## Completion Blocker Coverage",
  "",
  "Use this matrix before filling the completed candidate to confirm every remaining objective blocker is covered by at least one passed native/manual case.",
  "",
  ...completionBlockerCoverage.flatMap((coverage) => [
    `### ${coverage.requirement}`,
    "",
    `Cases to pass: ${coverage.caseIds.map((caseId) => `\`${caseId}\``).join(", ")}`,
    `Blocked cases now: ${coverage.blockedCaseCount}/${coverage.caseCount}`,
    "Next capture commands:",
    ...coverage.nextCaptureCommands.map((command) => `- \`${command}\``),
    `Readiness after evidence: \`${coverage.candidateReadinessCommands[0]}\``,
    `Apply after readiness: \`${coverage.candidateApplyCommands[0]}\``,
    "",
  ]),
  "## Case Entry Checklist",
  "",
  ...cases.flatMap((manualCase, index) => [
    `### ${index + 1}. ${manualCase.id}`,
    "",
    `Title: ${manualCase.title}`,
    `Category: ${manualCase.category}`,
    `Candidate status now: \`${manualCase.candidateStatus}\``,
    `Ready for result entry now: \`${manualCase.readyForResultEntry}\``,
    `Next capture: \`${manualCase.nextCaptureCommand}\``,
    `Notes template: \`${manualCase.notesTemplate}\``,
    `Canonical notes: \`${manualCase.canonicalNotesFile}\``,
    `Notes replacement rule: ${manualCase.notesCompletionGuardrail.rule}`,
    `Candidate evidence uses canonical notes: ${manualCase.notesCompletionGuardrail.candidateEvidenceUsesCanonicalNotes ? "yes" : "no"}`,
    `Candidate evidence uses notes template: ${manualCase.notesCompletionGuardrail.candidateEvidenceUsesTemplate ? "yes" : "no"}`,
    `Candidate checks now: \`${manualCase.candidateCheckStatus}\``,
    `Candidate checks blocked while case reports: \`${manualCase.candidateBlockedWhileCaseReports}\``,
    `Candidate checks blocked reason: ${manualCase.candidateCheckBlockedReason}`,
    ...(manualCase.missingEvidenceRecoveryInstructions.length
      ? [
          "Missing evidence recovery:",
          ...manualCase.missingEvidenceRecoveryInstructions.map((instruction) => `- ${instruction.path}: ${instruction.rule}`),
        ]
      : ["Missing evidence recovery: none"]),
    `Completion blockers covered when passed: ${manualCase.completionBlockersCoveredWhenPassed.map((requirement) => `\`${requirement}\``).join(", ")}`,
    `Evidence entries to keep: ${manualCase.evidenceToListCount}`,
    `Queue artifact evidence entries: ${manualCase.queueArtifactEvidenceCount}`,
    `Capture manifest missing artifacts: ${manualCase.captureManifestMissingArtifactCount}`,
    `Capture manifest invalid artifacts: ${manualCase.captureManifestInvalidArtifactCount}`,
    "",
    "Required fields to replace in candidate:",
    ...manualCase.requiredFieldsToUpdate.map((field) => `- ${field}`),
    "",
    "Capture commands:",
    "```bash",
    ...manualCase.captureCommands,
    "```",
    "",
    "Required evidence:",
    ...manualCase.requiredEvidenceChecklist.map((item) => `- ${item}`),
    "",
    "Execution steps:",
    ...manualCase.requiredStepChecklist.map((item) => `- ${item}`),
    "",
    "Expected results:",
    ...manualCase.expectedResultChecklist.map((item) => `- ${item}`),
    "",
    "Outcome notes:",
    ...manualCase.requiredOutcomeNotes.map((item) => `- ${item}`),
    "",
    "Queue artifact evidence:",
    ...manualCase.queueArtifactEvidence.map((artifact) => `- ${artifact}`),
    "",
    "Capture manifest rows:",
    ...manualCase.captureManifestRows.flatMap((entry) => [
      `- ${entry.label}: ready=${String(entry.ready)}, missing=${entry.missingArtifactCount}/${entry.expectedArtifactCount}, invalid=${entry.invalidArtifactCount}, command=\`${entry.command}\``,
      ...entry.missingArtifacts.map((artifact) => `  - missing: ${artifact}`),
      ...entry.invalidArtifacts.map((artifact) => `  - invalid: ${artifact}`),
      ...entry.invalidArtifactDetails.map((detail) => `  - invalid reason: ${detail.artifact}: ${detail.reason}`),
      ...(entry.presentArtifacts.length > 0
        ? entry.presentArtifacts.map((artifact) => `  - present: ${artifact}`)
        : ["  - present: none"]),
    ]),
    "",
    "Notes review guardrails:",
    ...manualCase.notesReviewGuardrails.map((guardrail) => `- ${guardrail}`),
    "",
    `Candidate checks are listed for after real-device evidence is complete. They are blocked now while this case reports \`${manualCase.readyForResultEntry}\`.`,
    "",
    "Candidate checks:",
    "```bash",
    manualCase.initializationCommand,
    manualCase.readinessCommand,
    manualCase.applyCommand,
    "```",
    "",
  ]),
  "Completion remains blocked until every case is executed on a real connected native device or stable simulator, every TODO is replaced with observed evidence, readiness accepts the completed candidate, apply writes the live result file, and `npm run test:completion-audit` reaches zero blockers.",
  "",
];
const checklistMarkdown = markdownLines.join("\n");
assert(
  !checklistMarkdown.includes(`- Live result file: \`${EXPECTED_LIVE_RESULT_FILE}\``) &&
    checklistMarkdown.includes(`- Live result file written by apply helper: \`${EXPECTED_LIVE_RESULT_FILE}\``) &&
  cases.every(
    (manualCase) =>
      checklistMarkdown.includes(`Ready for result entry now: \`${manualCase.readyForResultEntry}\``) &&
      checklistMarkdown.includes(
        `Candidate checks are listed for after real-device evidence is complete. They are blocked now while this case reports \`${manualCase.readyForResultEntry}\`.`,
      ) &&
      checklistMarkdown.includes(`Candidate checks blocked while case reports: \`${manualCase.candidateBlockedWhileCaseReports}\``),
  ),
  "result entry checklist markdown must repeat each case readiness status in candidate check guidance",
);
assert(
  checklistMarkdown.includes("## Stale Source Recapture Shortcut") &&
    checklistMarkdown.includes(staleSourceRecaptureSummary.dryRunCommand) &&
    staleSourceRecaptureSummary.cases.every((manualCase) => checklistMarkdown.includes(`\`${manualCase.id}\``)),
  "result entry checklist markdown must expose stale-source recapture guidance",
);

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status: queueReport.status,
  rerunGate: nativeRerunGate,
  appSourceFingerprint: {
    algorithm: manualPlanReport.appSourceFingerprint.algorithm,
    value: currentAppSourceFingerprintValue,
    sourceReport: "docs/test-cases/manual-native-plan-report.json",
    files: manualPlanReport.appSourceFingerprint.files,
  },
  manualPlanReport: manualPlanReportGate,
  completionBoundary,
  summary,
  candidateFlow,
  caseNextStepSummary,
  staleSourceRecaptureSummary,
  completionBlockerCoverage,
  cases,
  assertions,
  limitation:
    "This report is a result-entry checklist only. It does not connect to a device, execute native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows, create or apply a completed result candidate, edit manual-native-results.json, or provide native/manual completion evidence.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(REPORT_PATH, report);
writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(CHECKLIST_PATH, `${checklistMarkdown}\n`);
console.log(`Native manual result-entry checklist generated: ${cases.length} cases, ${summary.captureCommandCount} capture commands.`);
console.log(`Native rerun gate: ${nativeRerunGate.status}`);
console.log(`Repeat blocked native attempts: ${String(nativeRerunGate.shouldRepeatBlockedNativeAttempts)}`);
console.log(`Native rerun gate reason: ${nativeRerunGate.reason}`);
console.log("Acceptable new native target signals:");
for (const signal of nativeRerunGate.acceptableNewSignals) {
  console.log(`- ${signal}`);
}
