import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  nativeManualCompletionBlockedUntil,
  nativeManualCandidateSkeletonCompletionBoundary,
  nativeManualResultEntryCompletionBoundary,
} from "./nativeManualCompletionBoundary";
import {
  nativeManualResultArtifactCommands,
  nativeManualResultArtifacts,
} from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type ManualFixture = {
  id: string;
  path: string;
  required: boolean;
  purpose: string;
};

type ManualCase = {
  id: string;
  category: string;
  title: string;
  required: boolean;
  fixtures: string[];
  codePaths: string[];
  steps: string[];
  expectedResults: string[];
  requiredEvidence: string[];
};

type ManualPlan = {
  fixtures: ManualFixture[];
  cases: ManualCase[];
};

type StagedFixture = {
  id: string;
  localPath: string;
  deviceFileName: string;
  purpose: string;
  present: boolean;
  bytes: number;
  sha256: string;
  devicePath: string;
};

type CaptureEvidenceManifestEntry = {
  command: string;
  label: string;
  expectedArtifacts: string[];
  presentArtifacts: string[];
  missingArtifacts: string[];
  invalidArtifacts: string[];
  invalidArtifactDetails: Array<{
    artifact: string;
    reason: string;
  }>;
  ready: boolean;
};

type CaptureEvidenceManifestSummary = {
  commandCount: number;
  readyCommandCount: number;
  notReadyCommandCount: number;
  expectedArtifactCount: number;
  presentArtifactCount: number;
  missingArtifactCount: number;
  invalidArtifactCount: number;
  allCommandsReady: boolean;
};

type CaptureLabelValidationSummary = {
  labelCount: number;
  uniqueLabelCount: number;
  caseLabelPairCount: number;
  allLabelsSimple: boolean;
  allowedPattern: string;
};

type ResultEntrySummary = {
  liveResultFile: string;
  draftSourceFile: string;
  candidateSkeletonFile: string;
  suggestedCandidateFile: string;
  canonicalNotesFile: string;
  notesTemplate: string;
  statusWhenComplete: "passed";
  requiredFieldsToUpdate: string[];
  evidenceToList: string[];
  queueArtifactEvidence: string[];
  initializationCommand: string;
  readinessCommand: string;
  applyCommand: string;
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

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue-report.json");
const CHECKLIST_OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue.md");
const CANDIDATE_SKELETON_OUTPUT_PATH = path.join(process.cwd(), nativeManualResultArtifacts.completedCandidateSkeleton);
const LIVE_RESULT_FILE = nativeManualResultArtifacts.liveResults;
const DRAFT_RESULT_FILE = nativeManualResultArtifacts.deviceDraft;
const SUGGESTED_CANDIDATE_FILE = nativeManualResultArtifacts.completedCandidate;
const CANDIDATE_SKELETON_FILE = nativeManualResultArtifacts.completedCandidateSkeleton;
const CANDIDATE_INIT_COMMAND = nativeManualResultArtifactCommands.completedCandidateInit;
const CAPTURE_COMMAND_SCRIPT_FILE = "docs/test-cases/native-manual-capture-commands.sh";
const CAPTURE_COMMAND_DRY_RUN = `bash ${CAPTURE_COMMAND_SCRIPT_FILE}`;
const CAPTURE_COMMAND_PREFLIGHT = `RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 bash ${CAPTURE_COMMAND_SCRIPT_FILE}`;
const CAPTURE_COMMAND_CONFIRM_EACH = `RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 bash ${CAPTURE_COMMAND_SCRIPT_FILE}`;
const CAPTURE_COMMAND_CONTINUOUS = `RUN_NATIVE_CAPTURE_COMMANDS=1 bash ${CAPTURE_COMMAND_SCRIPT_FILE}`;
const sourceSnapshotPaths = [
  "scripts/verify-native-manual-execution-queue.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "docs/test-cases/manual-native-plan.json",
  nativeManualResultArtifacts.deviceDraft,
  "docs/test-cases/native-unblocker-report.json",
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

const readJson = <T>(relativePath: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;
const existsInRepo = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));
const artifactReadyInRepo = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  return existsSync(absolutePath) && statSync(absolutePath).isFile() && statSync(absolutePath).size > 0;
};
const artifactHasCurrentAppSourceFingerprint = (relativePath: string, currentAppSourceFingerprint: string) =>
  artifactReadyInRepo(relativePath) &&
  readFileSync(path.join(process.cwd(), relativePath), "utf8").includes(`App source fingerprint: ${currentAppSourceFingerprint}`);
const invalidArtifactDetail = (relativePath: string, currentAppSourceFingerprint: string) => {
  if (!relativePath.endsWith("-capture-provenance.txt") || artifactHasCurrentAppSourceFingerprint(relativePath, currentAppSourceFingerprint)) {
    return null;
  }
  return {
    artifact: relativePath,
    reason: `capture provenance must include current App source fingerprint ${currentAppSourceFingerprint}`,
  };
};
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const unique = <T>(values: readonly T[]) => Array.from(new Set(values));
const assertUnique = (label: string, values: readonly string[]) => {
  const duplicates = values.filter((value, index) => values.indexOf(value) !== index);
  assert.deepEqual([...new Set(duplicates)], [], `${label} must not contain duplicates`);
};
const SIMPLE_CAPTURE_VALUE_PATTERN = /^[a-z0-9_-]+$/;
const assertSimpleCaptureValue = (field: string, value: string, command: string) => {
  assert(
    SIMPLE_CAPTURE_VALUE_PATTERN.test(value),
    `capture command ${field} must be a simple queue value: ${field}=${value} in ${command}`,
  );
};
const buildNotesReplacementRule = (notesTemplate: string, canonicalNotesFile: string) =>
  `Copy ${notesTemplate} to ${canonicalNotesFile} after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.`;

const plan = readJson<ManualPlan>("docs/test-cases/manual-native-plan.json");
const fixtureStagingReport = readJson<{
  passed: boolean;
  status: "blocked" | "staged";
  localFixtures: StagedFixture[];
  deviceDirectory: string;
  assessment: {
    fixturesReadyOnDevice: boolean;
    result: string;
  };
  manualCasesStillRequired: boolean;
}>("docs/test-cases/native-fixture-staging-report.json");
const draftReport = readJson<{
  passed: boolean;
  caseCount: number;
  resultStatus: {
    overallStatus: string;
    pending: number;
    passed: number;
    blocked: number;
    failed: number;
  };
  evidenceCounts: Record<string, number>;
  evidence: Record<string, string[]>;
  captureCommands: Record<string, string[]>;
  completionBlockersCoveredWhenPassed: Record<string, string[]>;
  requiredEvidenceChecklist: Record<string, string[]>;
  requiredStepChecklist: Record<string, string[]>;
  expectedResultChecklist: Record<string, string[]>;
  requiredOutcomeNotes: Record<string, string[]>;
  limitation: string;
}>("docs/test-cases/native-manual-result-draft-report.json");
const draftResultFile = readJson<{
  schemaVersion: number;
  updatedAt: string;
  summary: {
    overallStatus: string;
    completionClaim: string;
    testedBy: string;
    executionWindow: string;
    environments: string[];
  };
  results: Array<{
    caseId: string;
    status: string;
    tester: string;
    executedAt: string;
    environment: string;
    evidence: string[];
    captureCommands: string[];
    completionBlockersCoveredWhenPassed: string[];
    requiredEvidenceChecklist: string[];
    requiredStepChecklist: string[];
    expectedResultChecklist: string[];
    requiredOutcomeNotes: string[];
    observations: string;
  }>;
}>(nativeManualResultArtifacts.deviceDraft);
const evidenceGapsReport = readJson<{
  passed: boolean;
  status: string;
  rerunGate: NativeRerunGate;
  caseCount: number;
  totals: {
    missingEvidence: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
    staleAppSourceFingerprintEvidence: number;
  };
  caseGaps: Array<{
    id: string;
    category: string;
    title: string;
    requiredEvidenceCount: number;
    draftEvidenceCount: number;
    presentEvidenceCount: number;
    missingEvidenceCount: number;
    missingEvidenceRecoveryInstructions: MissingEvidenceRecoveryInstruction[];
    appSourceFingerprintEvidence: {
      currentFingerprint: string;
      evidenceWithFingerprintCount: number;
      currentEvidenceCount: number;
      staleEvidenceCount: number;
    };
    missingRequiredEvidence: Array<{ checklistItem: string; status: string }>;
    missingRequiredSteps: Array<{ checklistItem: string; status: string }>;
    missingExpectedResults: Array<{ checklistItem: string; status: string }>;
    missingRequiredOutcomeNotes: Array<{ checklistItem: string; status: string }>;
    nextCaptureCommand: string;
    notesTemplate: string;
    resultDraftStatus: string;
    readyForResultEntry: string;
    candidateCheckStatus: string;
    candidateBlockedWhileCaseReports: string;
    candidateCheckBlockedReason: string;
  }>;
  nextCommands: string[];
  manualCasesStillRequired: boolean;
  limitation: string;
}>("docs/test-cases/native-manual-evidence-gaps-report.json");
const nativeUnblockerReport = readJson<NativeUnblockerReport>("docs/test-cases/native-unblocker-report.json");
const nativeRerunGate = nativeUnblockerReport.rerunGate;
const handoffReport = readJson<{
  passed: boolean;
  plan: {
    caseCount: number;
    requiredCaseCount: number;
    caseIds: string[];
  };
  runbook: {
    requiredCommands: string[];
  };
  evidenceGaps: {
    missingEvidence: number;
    caseCount: number;
    nextCommands: string[];
    manualCasesStillRequired: boolean;
  };
  caseHandoff: Array<{
    id: string;
    draftCaptureCommands: string[];
    notesTemplate: string;
  }>;
  limitation: string;
}>("docs/test-cases/native-manual-handoff-report.json");

const requiredCases = plan.cases.filter((manualCase) => manualCase.required);
assert(requiredCases.length > 0, "native/manual execution queue must have required cases");
assert.equal(fixtureStagingReport.passed, true, "native/manual execution queue requires fixture staging report to pass");
assert.equal(
  fixtureStagingReport.deviceDirectory,
  "/sdcard/Download/bead-count-test-fixtures",
  "native/manual execution queue fixture staging target changed",
);
assert.equal(fixtureStagingReport.manualCasesStillRequired, true, "fixture staging must not complete native/manual cases");
assert.equal(draftReport.passed, true, "native/manual draft report must pass before queue generation");
assert.equal(evidenceGapsReport.passed, true, "native/manual evidence gap report must pass before queue generation");
assert.equal(nativeUnblockerReport.passed, true, "native/manual execution queue requires a passing native unblocker report");
assert.equal(handoffReport.passed, true, "native/manual handoff report must pass before queue generation");
assert.deepEqual(evidenceGapsReport.rerunGate, nativeUnblockerReport.rerunGate, "execution queue evidence gap rerun gate must match native unblocker report");
assert.equal(
  nativeRerunGate.shouldRepeatBlockedNativeAttempts,
  nativeRerunGate.status === "native_target_signal_available",
  "native/manual execution queue rerun flag must follow current target availability",
);
assert(
  nativeRerunGate.status === "native_target_signal_available"
    ? /native\/manual capture sequence can be attempted/.test(nativeRerunGate.reason)
    : /Do not repeat prior blocked/.test(nativeRerunGate.reason),
  "native/manual execution queue requires a rerun gate reason that matches current target availability",
);
assert.equal(draftReport.caseCount, requiredCases.length, "draft report case count must match required cases");
assert.equal(evidenceGapsReport.caseCount, requiredCases.length, "evidence gap case count must match required cases");
assert.equal(handoffReport.plan.requiredCaseCount, requiredCases.length, "handoff required case count must match required cases");
assert.equal(handoffReport.evidenceGaps.caseCount, evidenceGapsReport.caseCount, "handoff evidence gap case count must match gap report");
assert.equal(
  handoffReport.evidenceGaps.missingEvidence,
  evidenceGapsReport.totals.missingEvidence,
  "handoff missing evidence total must match gap report",
);
assert.equal(evidenceGapsReport.manualCasesStillRequired, true, "native/manual cases must remain required until real execution");
assert.equal(handoffReport.evidenceGaps.manualCasesStillRequired, true, "handoff must keep manual cases required");
assert.equal(draftReport.resultStatus.overallStatus, "pending", "queue must be based on the pending result draft");
assert.equal(draftReport.resultStatus.pending, requiredCases.length, "draft must keep every required case pending");
assert.equal(draftReport.resultStatus.passed, 0, "draft must not pass native/manual cases");
assert.equal(draftReport.resultStatus.blocked, 0, "draft must not block native/manual cases");
assert.equal(draftReport.resultStatus.failed, 0, "draft must not fail native/manual cases");

const requiredCaseIds = requiredCases.map((manualCase) => manualCase.id);
assertUnique("required native/manual case ids", requiredCaseIds);
assertUnique(
  "native/manual fixture ids",
  plan.fixtures.map((fixture) => fixture.id),
);
const fixtureById = new Map(plan.fixtures.map((fixture) => [fixture.id, fixture]));
const stagedFixtureById = new Map(fixtureStagingReport.localFixtures.map((fixture) => [fixture.id, fixture]));
assert.deepEqual(
  evidenceGapsReport.caseGaps.map((caseGap) => caseGap.id),
  requiredCaseIds,
  "evidence gap case order must match manual plan",
);
assert.deepEqual(handoffReport.plan.caseIds, requiredCaseIds, "handoff case order must match manual plan");

const preparationCommands = [
  "npm run test:native-device-evidence",
  "npm run test:native-fixture-staging",
  "npm run test:native-app-launch-prep",
  "npm run test:native-result-draft",
  "npm run test:native-manual-evidence-gaps",
] as const;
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
const finalizationCommands = [
  "npm run test:native-manual-evidence-gaps",
  "npm run test:native-manual-result-entry-checklist",
  nativeManualResultArtifactCommands.placeholderReadiness,
  nativeManualResultArtifactCommands.placeholderApply,
  "npm run test:native-manual-handoff",
  "npm run test:manual-plan",
  "npm run test:local-audit",
  "npm run test:completion-audit",
  "git diff --check",
] as const;

const captureLabelFromCommand = (command: string) => {
  const match = /\bCAPTURE_LABEL=([^\s]+)/.exec(command);
  assert(match, `capture command must include CAPTURE_LABEL: ${command}`);
  assertSimpleCaptureValue("CAPTURE_LABEL", match[1], command);
  return match[1];
};
const caseIdFromCommand = (command: string) => {
  const match = /\bCASE_ID=([^\s]+)/.exec(command);
  assert(match, `capture command must include CASE_ID: ${command}`);
  assertSimpleCaptureValue("CASE_ID", match[1], command);
  return match[1];
};
const artifactStemFor = (caseId: string, label: string) =>
  caseId === "human-visual-review" && label.startsWith("native-visual-review-") ? label : `${caseId}-${label}`;
const canonicalNotesFileForTemplate = (notesTemplate: string) => {
  assert(notesTemplate.endsWith("-notes.template.txt"), `notes template must use the canonical template suffix: ${notesTemplate}`);
  return notesTemplate.replace("-notes.template.txt", "-notes.txt");
};
const buildExpectedArtifactsForCapture = (caseId: string, command: string, evidence: readonly string[]) => {
  const label = captureLabelFromCommand(command);
  const artifactStem = artifactStemFor(caseId, label);
  const caseGap = evidenceGapsReport.caseGaps.find((gap) => gap.id === caseId);
  assert(caseGap, `${caseId}/${label} capture manifest must have an evidence gap entry`);
  const expectedArtifacts = evidence.filter((evidencePath) =>
    evidencePath.startsWith("docs/test-cases/native-device-evidence/") && evidencePath.includes(`/${artifactStem}`),
  );
  assert(expectedArtifacts.length >= 4, `${caseId}/${label} capture manifest must include media, status, UI XML, and UI status artifacts`);
  assert(
    expectedArtifacts.some((evidencePath) => evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
    `${caseId}/${label} capture manifest must include screenshot or video evidence`,
  );
  assert(
    expectedArtifacts.some((evidencePath) => evidencePath.endsWith("-screenshot-status.txt") || evidencePath.endsWith("-screenrecord-status.txt")),
    `${caseId}/${label} capture manifest must include capture status evidence`,
  );
  assert(
    expectedArtifacts.some((evidencePath) => evidencePath.endsWith("-ui.xml")),
    `${caseId}/${label} capture manifest must include UI hierarchy XML evidence`,
  );
  assert(
    expectedArtifacts.some((evidencePath) => evidencePath.endsWith("-ui-hierarchy-status.txt")),
    `${caseId}/${label} capture manifest must include UI hierarchy status evidence`,
  );
  assert(
    expectedArtifacts.some((evidencePath) => evidencePath.endsWith("-focus.txt")),
    `${caseId}/${label} capture manifest must include foreground focus evidence`,
  );
  assert(
    expectedArtifacts.some((evidencePath) => evidencePath.endsWith("-activity-top.txt")),
    `${caseId}/${label} capture manifest must include foreground activity evidence`,
  );
  assert(
    expectedArtifacts.some((evidencePath) => evidencePath.endsWith("-capture-provenance.txt")),
    `${caseId}/${label} capture manifest must include capture provenance evidence`,
  );
  if (command.includes("CAPTURE_VIDEO=1")) {
    assert(
      expectedArtifacts.some((evidencePath) => evidencePath.endsWith(".mp4")),
      `${caseId}/${label} video capture manifest must include MP4 evidence`,
    );
    assert(
      expectedArtifacts.some((evidencePath) => evidencePath.endsWith("-screenrecord-status.txt")),
      `${caseId}/${label} video capture manifest must include screenrecord status evidence`,
    );
  }
  const presentArtifacts = expectedArtifacts.filter((artifact) => artifactReadyInRepo(artifact));
  const missingArtifacts = expectedArtifacts.filter((artifact) => !artifactReadyInRepo(artifact));
  const invalidArtifactDetails = presentArtifacts.flatMap((artifact) => {
    const detail = invalidArtifactDetail(artifact, caseGap.appSourceFingerprintEvidence.currentFingerprint);
    return detail ? [detail] : [];
  });
  const invalidArtifacts = invalidArtifactDetails.map((detail) => detail.artifact);
  return {
    command,
    label,
    expectedArtifacts,
    presentArtifacts,
    missingArtifacts,
    invalidArtifacts,
    invalidArtifactDetails,
    ready: missingArtifacts.length === 0 && invalidArtifacts.length === 0,
  };
};
const summarizeCaptureEvidenceManifest = (entries: readonly CaptureEvidenceManifestEntry[]): CaptureEvidenceManifestSummary => ({
  commandCount: entries.length,
  readyCommandCount: entries.filter((entry) => entry.ready).length,
  notReadyCommandCount: entries.filter((entry) => !entry.ready).length,
  expectedArtifactCount: entries.reduce((total, entry) => total + entry.expectedArtifacts.length, 0),
  presentArtifactCount: entries.reduce((total, entry) => total + entry.presentArtifacts.length, 0),
  missingArtifactCount: entries.reduce((total, entry) => total + entry.missingArtifacts.length, 0),
  invalidArtifactCount: entries.reduce((total, entry) => total + entry.invalidArtifacts.length, 0),
  allCommandsReady: entries.every((entry) => entry.ready),
});
const buildResultEntrySummary = (
  notesTemplate: string,
  evidence: readonly string[],
  captureEvidenceManifest: readonly CaptureEvidenceManifestEntry[],
): ResultEntrySummary => {
  const canonicalNotesFile = canonicalNotesFileForTemplate(notesTemplate);
  const queueArtifactEvidence = unique(captureEvidenceManifest.flatMap((entry) => entry.expectedArtifacts));
  assert(evidence.includes(canonicalNotesFile), `result evidence must include canonical notes file: ${canonicalNotesFile}`);
  for (const artifact of queueArtifactEvidence) {
    assert(evidence.includes(artifact), `result evidence must include queue artifact: ${artifact}`);
  }
  return {
    liveResultFile: LIVE_RESULT_FILE,
    draftSourceFile: DRAFT_RESULT_FILE,
    candidateSkeletonFile: CANDIDATE_SKELETON_FILE,
    suggestedCandidateFile: SUGGESTED_CANDIDATE_FILE,
    canonicalNotesFile,
    notesTemplate,
    statusWhenComplete: "passed",
    requiredFieldsToUpdate: [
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
    ],
    evidenceToList: [...evidence],
    queueArtifactEvidence,
    initializationCommand: CANDIDATE_INIT_COMMAND,
    readinessCommand: nativeManualResultArtifactCommands.completedCandidateReadiness,
    applyCommand: nativeManualResultArtifactCommands.completedCandidateApply,
  };
};

for (const command of [...preparationCommands, ...finalizationCommands]) {
  assert(
    handoffReport.runbook.requiredCommands.includes(command) || evidenceGapsReport.nextCommands.includes(command),
    `execution queue command must be documented by handoff or gap report: ${command}`,
  );
}

const caseQueue = requiredCases.map((manualCase) => {
  const caseGap = evidenceGapsReport.caseGaps.find((gap) => gap.id === manualCase.id);
  const handoffCase = handoffReport.caseHandoff.find((handoff) => handoff.id === manualCase.id);
  const allCaptureCommands = draftReport.captureCommands[manualCase.id] ?? [];
  const draftEvidence = draftReport.evidence[manualCase.id] ?? [];
  const requiredEvidenceChecklist = draftReport.requiredEvidenceChecklist[manualCase.id] ?? [];
  const requiredStepChecklist = draftReport.requiredStepChecklist[manualCase.id] ?? [];
  const expectedResultChecklist = draftReport.expectedResultChecklist[manualCase.id] ?? [];
  const requiredOutcomeNotes = draftReport.requiredOutcomeNotes[manualCase.id] ?? [];
  const completionBlockersCoveredWhenPassed =
    COMPLETION_BLOCKER_REQUIREMENTS_BY_CASE_ID[manualCase.id as (typeof REQUIRED_CASE_IDS)[number]] ?? [];
  const fixtureDetails = manualCase.fixtures.map((fixtureId) => {
    const fixture = fixtureById.get(fixtureId);
    assert(fixture, `${manualCase.id} references unknown fixture: ${fixtureId}`);
    assert(fixture.required, `${manualCase.id} fixture must be required: ${fixtureId}`);
    assert(fixture.path.length > 0, `${manualCase.id} fixture must include a path: ${fixtureId}`);
    assert(fixture.purpose.length > 0, `${manualCase.id} fixture must include a purpose: ${fixtureId}`);
    return fixture;
  });
  const fixtureStagingDetails = manualCase.fixtures.flatMap((fixtureId) => {
    const stagedFixture = stagedFixtureById.get(fixtureId);
    if (!stagedFixture) {
      return [];
    }
    assert.equal(stagedFixture.localPath, fixtureById.get(fixtureId)?.path, `${manualCase.id} staged fixture path mismatch: ${fixtureId}`);
    assert(stagedFixture.present, `${manualCase.id} staged fixture must be present locally: ${fixtureId}`);
    assert(stagedFixture.bytes > 0, `${manualCase.id} staged fixture must be non-empty: ${fixtureId}`);
    assert.match(stagedFixture.sha256, /^[a-f0-9]{64}$/, `${manualCase.id} staged fixture hash must be sha256: ${fixtureId}`);
    assert(
      stagedFixture.devicePath.startsWith(`${fixtureStagingReport.deviceDirectory}/`),
      `${manualCase.id} staged fixture device path must be under staging directory: ${fixtureId}`,
    );
    return [stagedFixture];
  });
  assert(caseGap, `${manualCase.id} must have an evidence gap entry`);
  assert(handoffCase, `${manualCase.id} must have a handoff entry`);
  assert.deepEqual(allCaptureCommands, handoffCase.draftCaptureCommands, `${manualCase.id} capture commands must match handoff`);
  assert(allCaptureCommands.length > 0, `${manualCase.id} must have capture commands`);
  assert(draftEvidence.length > 0, `${manualCase.id} must have draft evidence paths`);
  assert(allCaptureCommands.includes(caseGap.nextCaptureCommand), `${manualCase.id} next capture command must come from draft commands`);
  const captureEvidenceManifest = allCaptureCommands.map((command) =>
    buildExpectedArtifactsForCapture(manualCase.id, command, draftEvidence),
  );
  const captureEvidenceManifestSummary = summarizeCaptureEvidenceManifest(captureEvidenceManifest);
  assert.equal(
    captureEvidenceManifest.length,
    allCaptureCommands.length,
    `${manualCase.id} capture manifest must cover every capture command`,
  );
  assert.equal(
    captureEvidenceManifestSummary.commandCount,
    allCaptureCommands.length,
    `${manualCase.id} capture manifest summary must cover every capture command`,
  );
  assert.equal(caseGap.category, manualCase.category, `${manualCase.id} category mismatch`);
  assert.equal(caseGap.title, manualCase.title, `${manualCase.id} title mismatch`);
  assert(manualCase.codePaths.length > 0, `${manualCase.id} must document code paths`);
  assert(manualCase.steps.length > 0, `${manualCase.id} must document execution steps`);
  assert(manualCase.expectedResults.length > 0, `${manualCase.id} must document expected results`);
  assert.equal(caseGap.requiredEvidenceCount, manualCase.requiredEvidence.length, `${manualCase.id} required evidence count mismatch`);
  assert.equal(
    caseGap.draftEvidenceCount,
    draftReport.evidenceCounts[manualCase.id],
    `${manualCase.id} draft evidence count mismatch`,
  );
  assert.equal(
    requiredEvidenceChecklist.length,
    manualCase.requiredEvidence.length,
    `${manualCase.id} required evidence checklist count mismatch`,
  );
  assert.deepEqual(
    requiredStepChecklist,
    manualCase.steps.map((step, index) => `S${index + 1}: ${step}`),
    `${manualCase.id} required step checklist mismatch`,
  );
  assert.deepEqual(
    expectedResultChecklist,
    manualCase.expectedResults.map((expectedResult, index) => `R${index + 1}: ${expectedResult}`),
    `${manualCase.id} expected result checklist mismatch`,
  );
  assert.deepEqual(
    draftReport.completionBlockersCoveredWhenPassed[manualCase.id],
    completionBlockersCoveredWhenPassed,
    `${manualCase.id} draft report completion blocker coverage mismatch`,
  );
  assert(
    completionBlockersCoveredWhenPassed.length > 0,
    `${manualCase.id} must expose completion blocker coverage`,
  );
  assert.equal(caseGap.missingRequiredEvidence.length, manualCase.requiredEvidence.length, `${manualCase.id} missing prompt count mismatch`);
  assert.equal(caseGap.missingRequiredSteps.length, manualCase.steps.length, `${manualCase.id} missing step prompt count mismatch`);
  assert.equal(
    caseGap.missingExpectedResults.length,
    manualCase.expectedResults.length,
    `${manualCase.id} missing expected-result prompt count mismatch`,
  );
  assert.equal(
    caseGap.missingRequiredOutcomeNotes.length,
    requiredOutcomeNotes.length,
    `${manualCase.id} missing outcome-note prompt count mismatch`,
  );
  assert.equal(caseGap.notesTemplate, handoffCase.notesTemplate, `${manualCase.id} notes template mismatch`);
  assert.equal(
    caseGap.missingEvidenceRecoveryInstructions.length,
    caseGap.missingEvidenceCount,
    `${manualCase.id} missing evidence recovery instruction count mismatch`,
  );
  for (const instruction of caseGap.missingEvidenceRecoveryInstructions) {
    assert.equal(instruction.action, "wait_for_real_native_execution", `${manualCase.id} missing evidence recovery must wait for real execution`);
    assert.equal(instruction.notesTemplate, caseGap.notesTemplate, `${manualCase.id} missing evidence recovery template mismatch`);
    assert.equal(
      instruction.canonicalNotesFile,
      canonicalNotesFileForTemplate(caseGap.notesTemplate),
      `${manualCase.id} missing evidence recovery canonical notes mismatch`,
    );
    assert(
      instruction.rule.includes("Do not pre-create") &&
        instruction.rule.includes("real device or stable simulator") &&
        instruction.rule.includes("replace every TODO") &&
        instruction.rule.includes("canonical notes file"),
      `${manualCase.id} missing evidence recovery rule must prevent placeholder notes`,
    );
  }
  for (const command of allCaptureCommands) {
    assert(command.includes(`CASE_ID=${manualCase.id}`), `${manualCase.id} capture command must include CASE_ID`);
    assert(command.includes("npm run test:native-case-evidence"), `${manualCase.id} capture command must use native case evidence helper`);
  }
  const resultEntry = buildResultEntrySummary(caseGap.notesTemplate, draftEvidence, captureEvidenceManifest);
  const readyForResultEntry =
    caseGap.missingEvidenceCount > 0 || captureEvidenceManifestSummary.missingArtifactCount > 0
      ? "missing_evidence_files"
      : caseGap.appSourceFingerprintEvidence.staleEvidenceCount > 0
        ? "stale_app_source_evidence_needs_recapture"
        : "needs_manual_observations_and_candidate_apply";
  assert.equal(readyForResultEntry, caseGap.readyForResultEntry, `${manualCase.id} queue readiness must mirror evidence gap status`);
  assert.equal(
    caseGap.candidateBlockedWhileCaseReports,
    caseGap.readyForResultEntry,
    `${manualCase.id} queue candidate blocker must mirror evidence gap readiness`,
  );
  return {
    id: manualCase.id,
    title: manualCase.title,
    category: manualCase.category,
    fixtures: manualCase.fixtures,
    fixtureDetails,
    fixtureStagingDetails,
    codePaths: manualCase.codePaths,
    steps: manualCase.steps,
    expectedResults: manualCase.expectedResults,
    requiredEvidenceCount: manualCase.requiredEvidence.length,
    requiredEvidenceChecklist,
    requiredStepChecklist,
    expectedResultChecklist,
    requiredOutcomeNotes,
    draftEvidenceCount: caseGap.draftEvidenceCount,
    presentEvidenceCount: caseGap.presentEvidenceCount,
    missingEvidenceCount: caseGap.missingEvidenceCount,
    missingEvidenceRecoveryInstructions: caseGap.missingEvidenceRecoveryInstructions,
    missingRequiredEvidenceCount: caseGap.missingRequiredEvidence.length,
    missingRequiredStepCount: caseGap.missingRequiredSteps.length,
    missingExpectedResultCount: caseGap.missingExpectedResults.length,
    missingRequiredOutcomeNoteCount: caseGap.missingRequiredOutcomeNotes.length,
    completionBlockersCoveredWhenPassed,
    allCaptureCommands,
    captureEvidenceManifest,
    captureEvidenceManifestSummary,
    nextCaptureCommand: caseGap.nextCaptureCommand,
    notesTemplate: caseGap.notesTemplate,
    resultEntry,
    resultDraftStatus: caseGap.resultDraftStatus,
    readyForResultEntry,
    candidateCheckStatus: caseGap.candidateCheckStatus,
    candidateBlockedWhileCaseReports: caseGap.candidateBlockedWhileCaseReports,
    candidateCheckBlockedReason: caseGap.candidateCheckBlockedReason,
  };
});

const allCaptureCommands = caseQueue.flatMap((manualCase) => manualCase.allCaptureCommands);
const captureLabels = allCaptureCommands.map(captureLabelFromCommand);
const captureLabelValidation: CaptureLabelValidationSummary = {
  labelCount: captureLabels.length,
  uniqueLabelCount: unique(captureLabels).length,
  caseLabelPairCount: unique(allCaptureCommands.map((command) => `${caseIdFromCommand(command)}/${captureLabelFromCommand(command)}`)).length,
  allLabelsSimple: captureLabels.every((label) => SIMPLE_CAPTURE_VALUE_PATTERN.test(label)),
  allowedPattern: String(SIMPLE_CAPTURE_VALUE_PATTERN),
};
assert.equal(
  captureLabelValidation.labelCount,
  allCaptureCommands.length,
  "capture label validation must cover every native/manual capture command",
);
assert.equal(
  captureLabelValidation.allLabelsSimple,
  true,
  "capture label validation requires every native/manual capture label to be a simple queue value",
);
const captureEvidenceManifest = Object.fromEntries(caseQueue.map((manualCase) => [manualCase.id, manualCase.captureEvidenceManifest]));
const captureEvidenceManifestEntries = caseQueue.flatMap((manualCase) => manualCase.captureEvidenceManifest);
const captureEvidenceManifestSummary = summarizeCaptureEvidenceManifest(captureEvidenceManifestEntries);
const nextActions = caseQueue.map((manualCase) => ({
  id: manualCase.id,
  category: manualCase.category,
  fixtureDetails: manualCase.fixtureDetails,
  fixtureStagingDetails: manualCase.fixtureStagingDetails,
  missingEvidenceCount: manualCase.missingEvidenceCount,
  missingEvidenceRecoveryInstructions: manualCase.missingEvidenceRecoveryInstructions,
  missingRequiredEvidenceCount: manualCase.missingRequiredEvidenceCount,
  missingRequiredStepCount: manualCase.missingRequiredStepCount,
  missingExpectedResultCount: manualCase.missingExpectedResultCount,
  missingRequiredOutcomeNoteCount: manualCase.missingRequiredOutcomeNoteCount,
  completionBlockersCoveredWhenPassed: manualCase.completionBlockersCoveredWhenPassed,
  requiredEvidenceChecklist: manualCase.requiredEvidenceChecklist,
  requiredStepChecklist: manualCase.requiredStepChecklist,
  expectedResultChecklist: manualCase.expectedResultChecklist,
  requiredOutcomeNotes: manualCase.requiredOutcomeNotes,
  allCaptureCommands: manualCase.allCaptureCommands,
  captureEvidenceManifest: manualCase.captureEvidenceManifest,
  captureEvidenceManifestSummary: manualCase.captureEvidenceManifestSummary,
  nextCaptureCommand: manualCase.nextCaptureCommand,
  notesTemplate: manualCase.notesTemplate,
  resultEntry: manualCase.resultEntry,
  readyForResultEntry: manualCase.readyForResultEntry,
  candidateCheckStatus: manualCase.candidateCheckStatus,
  candidateBlockedWhileCaseReports: manualCase.candidateBlockedWhileCaseReports,
  candidateCheckBlockedReason: manualCase.candidateCheckBlockedReason,
}));
assertUnique("native/manual capture commands", allCaptureCommands);
assert.equal(
  captureEvidenceManifestSummary.commandCount,
  allCaptureCommands.length,
  "capture evidence manifest summary must cover every capture command",
);
assert.equal(
  captureEvidenceManifestSummary.readyCommandCount + captureEvidenceManifestSummary.notReadyCommandCount,
  captureEvidenceManifestSummary.commandCount,
  "capture evidence manifest ready and not-ready command counts must partition commands",
);
assert.equal(
  captureEvidenceManifestSummary.presentArtifactCount + captureEvidenceManifestSummary.missingArtifactCount,
  captureEvidenceManifestSummary.expectedArtifactCount,
  "capture evidence manifest present and missing artifact counts must partition expected artifacts",
);
assert.equal(
  captureEvidenceManifestSummary.allCommandsReady,
  captureEvidenceManifestSummary.missingArtifactCount === 0 && captureEvidenceManifestSummary.invalidArtifactCount === 0,
  "capture evidence manifest all-ready status must match missing or invalid artifacts",
);
assert.equal(
  caseQueue.reduce((total, manualCase) => total + manualCase.missingEvidenceCount, 0),
  evidenceGapsReport.totals.missingEvidence,
  "execution queue missing evidence total must match gap report",
);
assert.equal(
  caseQueue.reduce((total, manualCase) => total + manualCase.missingRequiredEvidenceCount, 0),
  evidenceGapsReport.totals.missingRequiredEvidence,
  "execution queue missing E prompt total must match gap report",
);
assert.equal(
  caseQueue.reduce((total, manualCase) => total + manualCase.missingRequiredStepCount, 0),
  evidenceGapsReport.totals.missingRequiredSteps,
  "execution queue missing S prompt total must match gap report",
);
assert.equal(
  caseQueue.reduce((total, manualCase) => total + manualCase.missingExpectedResultCount, 0),
  evidenceGapsReport.totals.missingExpectedResults,
  "execution queue missing R prompt total must match gap report",
);
assert.equal(
  caseQueue.reduce((total, manualCase) => total + manualCase.missingRequiredOutcomeNoteCount, 0),
  evidenceGapsReport.totals.missingRequiredOutcomeNotes,
  "execution queue missing Q prompt total must match gap report",
);
assert.deepEqual(
  nextActions.map((action) => action.id),
  requiredCaseIds,
  "execution queue next actions must preserve required case order",
);
for (const action of nextActions) {
  assert(action.missingEvidenceCount >= 0, `${action.id} next action missing evidence count must be non-negative`);
  assert(action.missingRequiredEvidenceCount > 0, `${action.id} next action must still show missing required evidence`);
  assert(action.missingRequiredStepCount > 0, `${action.id} next action must still show missing required steps`);
  assert(action.missingExpectedResultCount > 0, `${action.id} next action must still show missing expected results`);
  assert(action.missingRequiredOutcomeNoteCount > 0, `${action.id} next action must still show missing required outcome notes`);
  assert(action.requiredEvidenceChecklist.length > 0, `${action.id} next action must expose required evidence prompts`);
  assert(action.requiredStepChecklist.length > 0, `${action.id} next action must expose required step prompts`);
  assert(action.expectedResultChecklist.length > 0, `${action.id} next action must expose expected-result prompts`);
  assert(action.requiredOutcomeNotes.length > 0, `${action.id} next action must expose outcome-note prompts`);
  assert(action.allCaptureCommands.length > 0, `${action.id} next action must expose all capture commands`);
  const expectedStagedFixtureIds = action.fixtureDetails.map((fixture) => fixture.id).filter((fixtureId) => stagedFixtureById.has(fixtureId));
  assert.deepEqual(
    action.fixtureStagingDetails.map((fixture) => fixture.id),
    expectedStagedFixtureIds,
    `${action.id} next action must expose staging details for device-staged fixtures`,
  );
  for (const stagedFixture of action.fixtureStagingDetails) {
    assert(stagedFixture.present && stagedFixture.bytes > 0, `${action.id} next action staged fixture must be local-ready: ${stagedFixture.id}`);
    assert(stagedFixture.devicePath.startsWith(`${fixtureStagingReport.deviceDirectory}/`), `${action.id} staged fixture device path mismatch`);
  }
  assert.equal(action.resultEntry.notesTemplate, action.notesTemplate, `${action.id} next action result entry notes template mismatch`);
  assert.equal(
    action.resultEntry.canonicalNotesFile,
    canonicalNotesFileForTemplate(action.notesTemplate),
    `${action.id} next action result entry canonical notes file mismatch`,
  );
  assert(action.resultEntry.evidenceToList.includes(action.resultEntry.canonicalNotesFile), `${action.id} result entry must list canonical notes evidence`);
  assert.deepEqual(
    action.resultEntry.queueArtifactEvidence,
    unique(action.captureEvidenceManifest.flatMap((entry) => entry.expectedArtifacts)),
    `${action.id} result entry queue artifacts must match capture manifest`,
  );
  for (const artifact of action.resultEntry.queueArtifactEvidence) {
    assert(action.resultEntry.evidenceToList.includes(artifact), `${action.id} result entry evidence must include queue artifact: ${artifact}`);
  }
  assert.equal(
    action.captureEvidenceManifest.length,
    action.allCaptureCommands.length,
    `${action.id} next action capture manifest must cover every capture command`,
  );
  assert.equal(
    action.captureEvidenceManifestSummary.commandCount,
    action.allCaptureCommands.length,
    `${action.id} next action capture manifest summary must cover every capture command`,
  );
  assert(action.nextCaptureCommand.includes(`CASE_ID=${action.id}`), `${action.id} next action command must include CASE_ID`);
  assert(
    action.allCaptureCommands.includes(action.nextCaptureCommand),
    `${action.id} next action next command must come from all capture commands`,
  );
  assert.equal(
    action.readyForResultEntry,
    evidenceGapsReport.caseGaps.find((gap) => gap.id === action.id)?.readyForResultEntry,
    `${action.id} next action result-entry status must match evidence gap status`,
  );
  assert.equal(
    action.candidateCheckStatus,
    evidenceGapsReport.caseGaps.find((gap) => gap.id === action.id)?.candidateCheckStatus,
    `${action.id} next action candidate status must match evidence gap status`,
  );
  assert.equal(
    action.candidateBlockedWhileCaseReports,
    action.readyForResultEntry,
    `${action.id} next action candidate blocker must match result-entry status`,
  );
  assert.equal(
    action.candidateCheckBlockedReason,
    evidenceGapsReport.caseGaps.find((gap) => gap.id === action.id)?.candidateCheckBlockedReason,
    `${action.id} next action candidate blocked reason must match evidence gap reason`,
  );
}

assert.equal(draftResultFile.schemaVersion, 1, "candidate skeleton source draft schema version changed");
assert.deepEqual(
  draftResultFile.results.map((result) => result.caseId),
  requiredCaseIds,
  "candidate skeleton source draft case order must match execution queue",
);
const candidateSkeleton = {
  ...draftResultFile,
  updatedAt: new Date().toISOString().slice(0, 10),
  summary: {
    ...draftResultFile.summary,
    completionClaim:
      `Candidate skeleton only. Initialize ${path.basename(SUGGESTED_CANDIDATE_FILE)} with the candidate-init helper only after real native/manual capture artifacts and notes exist, replace every TODO with observed evidence, then run readiness and apply. It is not execution evidence and must not be applied as-is.`,
  },
  results: draftResultFile.results.map((result) => {
    const queueCase = caseQueue.find((manualCase) => manualCase.id === result.caseId);
    assert(queueCase, `candidate skeleton result must match queue case: ${result.caseId}`);
    for (const evidencePath of result.evidence) {
      assert(
        queueCase.resultEntry.evidenceToList.includes(evidencePath),
        `${result.caseId} draft evidence must be included in queue result entry: ${evidencePath}`,
      );
    }
    assert.deepEqual(result.captureCommands, queueCase.allCaptureCommands, `${result.caseId} candidate skeleton capture commands must match queue`);
    assert.deepEqual(
      result.completionBlockersCoveredWhenPassed,
      COMPLETION_BLOCKER_REQUIREMENTS_BY_CASE_ID[result.caseId as (typeof REQUIRED_CASE_IDS)[number]],
      `${result.caseId} candidate skeleton completion blocker coverage must match objective mapping`,
    );
    return {
      ...result,
      evidence: queueCase.resultEntry.evidenceToList,
      captureCommands: queueCase.allCaptureCommands,
      observations: [
        `TODO: execute ${queueCase.title} on a real device or stable simulator before initializing ${SUGGESTED_CANDIDATE_FILE} with ${CANDIDATE_INIT_COMMAND}.`,
        `Use notes template ${queueCase.notesTemplate} and write canonical notes ${queueCase.resultEntry.canonicalNotesFile}.`,
        buildNotesReplacementRule(queueCase.notesTemplate, queueCase.resultEntry.canonicalNotesFile),
        `Keep ${queueCase.resultEntry.evidenceToList.length} evidence entries, including ${queueCase.resultEntry.queueArtifactEvidence.length} queue artifacts, after the files exist.`,
        "Answer every E/S/R checklist item and every Q outcome note with observed results, then change status only after readiness accepts the completed candidate.",
      ].join(" "),
    };
  }),
};
assert.deepEqual(
  candidateSkeleton.results.map((result) => result.status),
  requiredCaseIds.map(() => "pending"),
  "candidate skeleton must keep every case pending",
);
for (const result of candidateSkeleton.results) {
  const queueCase = caseQueue.find((manualCase) => manualCase.id === result.caseId);
  assert(queueCase, `candidate skeleton result must match queue case after build: ${result.caseId}`);
  assert.deepEqual(result.evidence, queueCase.resultEntry.evidenceToList, `${result.caseId} candidate skeleton evidence must match queue result entry`);
  assert.deepEqual(result.captureCommands, queueCase.allCaptureCommands, `${result.caseId} candidate skeleton capture commands must match queue after build`);
  assert(result.completionBlockersCoveredWhenPassed.length > 0, `${result.caseId} candidate skeleton must carry completion blocker coverage`);
}
assert(
  /Candidate skeleton only/.test(candidateSkeleton.summary.completionClaim) &&
    candidateSkeleton.results.every((result) => /\bTODO\b/.test(result.observations)),
  "candidate skeleton must remain a non-executed TODO skeleton",
);

const buildCommandBlock = (commands: readonly string[]) => ["```bash", ...commands, "```"];
const checklistLines = [
  "# Native Manual Execution Queue",
  "",
  "This short queue is generated from `manual-native-plan.json`, the pending native result draft, the evidence gap report, and the handoff report. It is a device-execution checklist only: it does not execute native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows; it does not edit `manual-native-results.json`; and it must not be treated as completion evidence.",
  "",
  `Status: ${evidenceGapsReport.status}`,
  `Required cases: ${caseQueue.length}`,
  `Missing evidence files: ${evidenceGapsReport.totals.missingEvidence}`,
  `Missing E prompts: ${evidenceGapsReport.totals.missingRequiredEvidence}`,
  `Missing S prompts: ${evidenceGapsReport.totals.missingRequiredSteps}`,
  `Missing R prompts: ${evidenceGapsReport.totals.missingExpectedResults}`,
  `Missing Q prompts: ${evidenceGapsReport.totals.missingRequiredOutcomeNotes}`,
  `Capture commands: ${allCaptureCommands.length}`,
  `Capture manifest ready commands: ${captureEvidenceManifestSummary.readyCommandCount}/${captureEvidenceManifestSummary.commandCount}`,
  `Capture manifest missing artifacts: ${captureEvidenceManifestSummary.missingArtifactCount}`,
  `Capture manifest invalid artifacts: ${captureEvidenceManifestSummary.invalidArtifactCount}`,
  `Native rerun gate: ${nativeRerunGate.status}`,
  `Repeat blocked native attempts: ${String(nativeRerunGate.shouldRepeatBlockedNativeAttempts)}`,
  `Native rerun gate reason: ${nativeRerunGate.reason}`,
  "Acceptable new native target signals:",
  ...nativeRerunGate.acceptableNewSignals.map((signal) => `- ${signal}`),
  "",
  "## Verification Commands After A New Signal",
  "",
  "Run this complete sequence after a fresh native target signal appears. It is the same native/manual gate sequence exposed by the completion audit and target-gate report.",
  "",
  ...buildCommandBlock(postSignalVerificationCommands),
  "",
  "## Optional Continuous Capture",
  "",
  `- Command: \`${nativeManualResultArtifactCommands.sessionCaptureContinuous}\``,
  "- Use this only after the matching filtered dry run and preflight command set is known to be safe to run without per-capture prompts.",
  "- The post-signal verification sequence keeps interactive capture as the default path.",
  "",
  "## Next Actions",
  "",
  ...nextActions.flatMap((action, index) => [
    `${index + 1}. ${action.id}`,
    `   - Category: ${action.category}`,
    ...(action.fixtureDetails.length
      ? ["   - Fixtures:", ...action.fixtureDetails.map((fixture) => `     - ${fixture.id}: ${fixture.path} (${fixture.purpose})`)]
      : ["   - Fixtures: none"]),
    ...(action.fixtureStagingDetails.length
      ? [
          "   - Device fixture targets:",
          ...action.fixtureStagingDetails.map(
            (fixture) =>
              `     - ${fixture.id}: ${fixture.devicePath} (${fixture.bytes} bytes, sha256 ${fixture.sha256})`,
          ),
        ]
      : []),
    `   - Missing evidence: ${action.missingEvidenceCount}`,
    ...(action.missingEvidenceRecoveryInstructions.length
      ? [
          "   - Missing evidence recovery:",
          ...action.missingEvidenceRecoveryInstructions.map((instruction) => `     - ${instruction.path}: ${instruction.rule}`),
        ]
      : ["   - Missing evidence recovery: none"]),
    `   - Missing E prompts: ${action.missingRequiredEvidenceCount}`,
    `   - Missing S prompts: ${action.missingRequiredStepCount}`,
    `   - Missing R prompts: ${action.missingExpectedResultCount}`,
    `   - Missing Q prompts: ${action.missingRequiredOutcomeNoteCount}`,
    `   - First missing capture: \`${action.nextCaptureCommand}\``,
    `   - Capture manifest: ${action.captureEvidenceManifestSummary.readyCommandCount}/${action.captureEvidenceManifestSummary.commandCount} ready, ${action.captureEvidenceManifestSummary.missingArtifactCount} missing artifacts, ${action.captureEvidenceManifestSummary.invalidArtifactCount} invalid artifacts`,
    "   - Capture commands:",
    ...action.allCaptureCommands.map((command) => `     - \`${command}\``),
    "   - Capture artifact status:",
    ...action.captureEvidenceManifest.map(
      (entry) =>
        `     - ${entry.label}: ${entry.ready ? "ready" : "not ready"} (${entry.missingArtifacts.length} missing artifacts, ${entry.invalidArtifacts.length} invalid artifacts)`,
    ),
    ...(action.captureEvidenceManifest.some((entry) => entry.invalidArtifactDetails.length > 0)
      ? [
          "   - Invalid artifact reasons:",
          ...action.captureEvidenceManifest.flatMap((entry) =>
            entry.invalidArtifactDetails.map((detail) => `     - ${entry.label}: ${detail.artifact}: ${detail.reason}`),
          ),
        ]
      : ["   - Invalid artifact reasons: none"]),
    `   - Notes: \`${action.notesTemplate}\``,
    `   - Result entry: ${action.readyForResultEntry}`,
    `   - Result candidate: initialize \`${action.resultEntry.suggestedCandidateFile}\` with \`${action.resultEntry.initializationCommand}\`, replace every TODO, and do not edit \`${action.resultEntry.liveResultFile}\` directly`,
    `   - Canonical notes: \`${action.resultEntry.canonicalNotesFile}\``,
    `   - Notes replacement rule: ${buildNotesReplacementRule(action.resultEntry.notesTemplate, action.resultEntry.canonicalNotesFile)}`,
    "   - Candidate evidence uses canonical notes: yes",
    "   - Candidate evidence uses notes template: no",
    `   - Evidence to list in candidate: ${action.resultEntry.evidenceToList.length} files including ${action.resultEntry.queueArtifactEvidence.length} queue artifacts`,
    `   - Candidate commands: \`${action.resultEntry.initializationCommand}\`, then \`${action.resultEntry.readinessCommand}\`, then \`${action.resultEntry.applyCommand}\``,
    "   - Required evidence:",
    ...action.requiredEvidenceChecklist.map((item) => `     - ${item}`),
    "   - Steps to execute:",
    ...action.requiredStepChecklist.map((item) => `     - ${item}`),
    "   - Expected results:",
    ...action.expectedResultChecklist.map((item) => `     - ${item}`),
    "   - Outcome notes to fill:",
    ...action.requiredOutcomeNotes.map((item) => `     - ${item}`),
  ]),
  "",
  "## Preparation",
  "",
  ...buildCommandBlock(preparationCommands),
  "",
  "## All Capture Commands",
  "",
  `Run this full command list after preparation to collect every required native/manual capture label. The same per-case commands are also repeated inside \`Next Actions\` for execution without cross-referencing. To avoid copying commands one by one, first run \`${CAPTURE_COMMAND_DRY_RUN}\` for a dry run, then run \`${CAPTURE_COMMAND_PREFLIGHT}\` to validate every matched command without adb capture, and only then run \`${CAPTURE_COMMAND_CONFIRM_EACH}\` on a prepared device target so each capture pauses for screen confirmation before adb runs.`,
  "",
  `The generated capture helper supports \`CAPTURE_CASE_ID=<case-id>\` and \`CAPTURE_LABEL_FILTER=<label>\` filters. Keep the dry-run, preflight-only, and execution filters identical so the command set you preflight is the command set you capture. \`${CAPTURE_COMMAND_CONTINUOUS}\` is available for continuous execution only after the device flow has already been confirmed screen by screen.`,
  "",
  ...buildCommandBlock(allCaptureCommands),
  "",
  "## Fixture Staging",
  "",
  `Fixture staging status: ${fixtureStagingReport.status}`,
  `Fixture staging result: ${fixtureStagingReport.assessment.result}`,
  `Device fixture directory: ${fixtureStagingReport.deviceDirectory}`,
  `Fixtures ready on device: ${fixtureStagingReport.assessment.fixturesReadyOnDevice ? "yes" : "no"}`,
  "",
  ...caseQueue.flatMap((manualCase) => [
    `### ${manualCase.id}`,
    "",
    ...(manualCase.fixtureStagingDetails.length
      ? manualCase.fixtureStagingDetails.flatMap((fixture) => [
          `- ${fixture.id}`,
          `  - Local: ${fixture.localPath}`,
          `  - Device: ${fixture.devicePath}`,
          `  - Bytes: ${fixture.bytes}`,
          `  - SHA-256: ${fixture.sha256}`,
        ])
      : ["- No external fixture files required."]),
    "",
  ]),
  "",
  "## Result Entry Summary",
  "",
  `After native execution starts, initialize \`${SUGGESTED_CANDIDATE_FILE}\` with \`${CANDIDATE_INIT_COMMAND}\` instead of copying the skeleton by hand. Replace every TODO with observed results, list the canonical notes file plus every queue artifact below, then run readiness before applying. The live \`manual-native-results.json\` file is only written by the apply helper after validation.`,
  "",
  ...caseQueue.flatMap((manualCase) => [
    `### ${manualCase.id}`,
    "",
    `- Draft source: \`${manualCase.resultEntry.draftSourceFile}\``,
    `- Candidate skeleton: \`${manualCase.resultEntry.candidateSkeletonFile}\``,
    `- Suggested candidate: \`${manualCase.resultEntry.suggestedCandidateFile}\``,
    `- Live target written by apply helper: \`${manualCase.resultEntry.liveResultFile}\``,
    `- Status when complete: \`${manualCase.resultEntry.statusWhenComplete}\``,
    `- Canonical notes: \`${manualCase.resultEntry.canonicalNotesFile}\``,
    `- Notes template: \`${manualCase.resultEntry.notesTemplate}\``,
    `- Notes replacement rule: ${buildNotesReplacementRule(manualCase.resultEntry.notesTemplate, manualCase.resultEntry.canonicalNotesFile)}`,
    "- Candidate evidence uses canonical notes: yes",
    "- Candidate evidence uses notes template: no",
    `- Required fields to update: ${manualCase.resultEntry.requiredFieldsToUpdate.join(", ")}`,
    `- Evidence entries to keep: ${manualCase.resultEntry.evidenceToList.length}`,
    `- Queue artifact evidence entries: ${manualCase.resultEntry.queueArtifactEvidence.length}`,
    "- Queue artifact evidence:",
    ...manualCase.resultEntry.queueArtifactEvidence.map((artifact) => `  - ${artifact}`),
    "- Candidate commands:",
    `  - \`${manualCase.resultEntry.initializationCommand}\``,
    `  - \`${manualCase.resultEntry.readinessCommand}\``,
    `  - \`${manualCase.resultEntry.applyCommand}\``,
    "",
  ]),
  "",
  "## Capture Evidence Manifest",
  "",
  `Each capture command below lists the evidence files the helper should create. Use this to check the device evidence directory before completing \`${SUGGESTED_CANDIDATE_FILE}\`.`,
  "",
  ...caseQueue.flatMap((manualCase) => [
    `### ${manualCase.id}`,
    "",
    ...manualCase.captureEvidenceManifest.flatMap((entry) => [
      `- Command: \`${entry.command}\``,
      `  - Label: ${entry.label}`,
      `  - Ready: ${entry.ready ? "yes" : "no"}`,
      `  - Invalid artifact count: ${entry.invalidArtifacts.length}`,
      "  - Expected artifacts:",
      ...entry.expectedArtifacts.map((artifact) => `    - ${artifact}`),
      ...(entry.missingArtifacts.length
        ? ["  - Missing artifacts:", ...entry.missingArtifacts.map((artifact) => `    - ${artifact}`)]
        : ["  - Missing artifacts: none"]),
      ...(entry.invalidArtifactDetails.length
        ? [
            "  - Invalid artifact reasons:",
            ...entry.invalidArtifactDetails.map((detail) => `    - ${detail.artifact}: ${detail.reason}`),
          ]
        : ["  - Invalid artifact reasons: none"]),
    ]),
    "",
  ]),
  "",
  "## Cases",
  "",
  ...caseQueue.flatMap((manualCase, index) => [
    `### ${index + 1}. ${manualCase.id}`,
    "",
    `Title: ${manualCase.title}`,
    `Category: ${manualCase.category}`,
    `Fixtures: ${manualCase.fixtures.length ? manualCase.fixtures.join(", ") : "none"}`,
    ...(manualCase.fixtureDetails.length
      ? ["Fixture files:", ...manualCase.fixtureDetails.map((fixture) => `- ${fixture.id}: ${fixture.path} (${fixture.purpose})`)]
      : []),
    ...(manualCase.fixtureStagingDetails.length
      ? [
          "Fixture staging targets:",
          ...manualCase.fixtureStagingDetails.map(
            (fixture) =>
              `- ${fixture.id}: ${fixture.devicePath} (${fixture.bytes} bytes, sha256 ${fixture.sha256})`,
          ),
        ]
      : []),
    `Missing evidence: ${manualCase.missingEvidenceCount}`,
    ...(manualCase.missingEvidenceRecoveryInstructions.length
      ? [
          "Missing evidence recovery:",
          ...manualCase.missingEvidenceRecoveryInstructions.map((instruction) => `- ${instruction.path}: ${instruction.rule}`),
        ]
      : ["Missing evidence recovery: none"]),
    `Capture manifest ready: ${manualCase.captureEvidenceManifestSummary.readyCommandCount}/${manualCase.captureEvidenceManifestSummary.commandCount}`,
    `Capture manifest missing artifacts: ${manualCase.captureEvidenceManifestSummary.missingArtifactCount}`,
    `Capture manifest invalid artifacts: ${manualCase.captureEvidenceManifestSummary.invalidArtifactCount}`,
    `First capture command: \`${manualCase.nextCaptureCommand}\``,
    `Notes template: \`${manualCase.notesTemplate}\``,
    `Canonical notes: \`${manualCase.resultEntry.canonicalNotesFile}\``,
    `Notes replacement rule: ${buildNotesReplacementRule(manualCase.notesTemplate, manualCase.resultEntry.canonicalNotesFile)}`,
    "Candidate evidence uses canonical notes: yes",
    "Candidate evidence uses notes template: no",
    `Result candidate: \`${manualCase.resultEntry.suggestedCandidateFile}\``,
    `Evidence entries to list: ${manualCase.resultEntry.evidenceToList.length}`,
    `Queue artifacts to list: ${manualCase.resultEntry.queueArtifactEvidence.length}`,
    "",
    "Code paths:",
    ...manualCase.codePaths.map((item) => `- ${item}`),
    "",
    "Execution steps:",
    ...manualCase.requiredStepChecklist.map((item) => `- ${item}`),
    "",
    "Expected results:",
    ...manualCase.expectedResultChecklist.map((item) => `- ${item}`),
    "",
    "Required evidence checklist:",
    ...manualCase.requiredEvidenceChecklist.map((item) => `- ${item}`),
    "",
    "Required outcome notes:",
    ...manualCase.requiredOutcomeNotes.map((item) => `- ${item}`),
    "",
    "Capture commands:",
    ...buildCommandBlock(manualCase.allCaptureCommands),
    "",
  ]),
  "## Finalization",
  "",
  ...buildCommandBlock(finalizationCommands),
  "",
  "Completion stays blocked until every required native/manual case is executed on a real device or stable simulator, recorded in the completed candidate, accepted by readiness, written to `manual-native-results.json` by the apply helper, and confirmed by `npm run test:completion-audit`.",
  "",
];
const checklistText = `${checklistLines.join("\n")}\n`;
const candidateSkeletonText = `${JSON.stringify(candidateSkeleton, null, 2)}\n`;

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status: evidenceGapsReport.status,
  rerunGate: nativeRerunGate,
  plan: {
    file: "docs/test-cases/manual-native-plan.json",
    caseCount: plan.cases.length,
    requiredCaseCount: requiredCases.length,
    caseIds: requiredCaseIds,
  },
  totals: {
    caseCount: caseQueue.length,
    missingEvidence: evidenceGapsReport.totals.missingEvidence,
    missingEvidenceRecoveryInstructionCount: caseQueue.reduce(
      (sum, manualCase) => sum + manualCase.missingEvidenceRecoveryInstructions.length,
      0,
    ),
    missingRequiredEvidence: evidenceGapsReport.totals.missingRequiredEvidence,
    missingRequiredSteps: evidenceGapsReport.totals.missingRequiredSteps,
    missingExpectedResults: evidenceGapsReport.totals.missingExpectedResults,
    missingRequiredOutcomeNotes: evidenceGapsReport.totals.missingRequiredOutcomeNotes,
    captureCommandCount: allCaptureCommands.length,
    nextActionCount: nextActions.length,
  },
  allCaptureCommands,
  captureLabelValidation,
  captureEvidenceManifest,
  captureEvidenceManifestSummary,
  nextActions,
  postSignalVerificationCommands,
  preparationCommands,
  executionChecklist: {
    file: path.relative(process.cwd(), CHECKLIST_OUTPUT_PATH),
    captureCommandScript: CAPTURE_COMMAND_SCRIPT_FILE,
    lineCount: checklistText.trimEnd().split(/\r?\n/).length,
    caseCount: caseQueue.length,
    missingEvidence: evidenceGapsReport.totals.missingEvidence,
    missingRequiredEvidence: evidenceGapsReport.totals.missingRequiredEvidence,
    missingRequiredSteps: evidenceGapsReport.totals.missingRequiredSteps,
    missingExpectedResults: evidenceGapsReport.totals.missingExpectedResults,
    missingRequiredOutcomeNotes: evidenceGapsReport.totals.missingRequiredOutcomeNotes,
    captureCommandCount: allCaptureCommands.length,
    captureManifestReadyCommandCount: captureEvidenceManifestSummary.readyCommandCount,
    captureManifestMissingArtifactCount: captureEvidenceManifestSummary.missingArtifactCount,
  },
  candidateSkeleton: {
    file: path.relative(process.cwd(), CANDIDATE_SKELETON_OUTPUT_PATH),
    suggestedCandidateFile: SUGGESTED_CANDIDATE_FILE,
    liveResultFile: LIVE_RESULT_FILE,
    caseCount: candidateSkeleton.results.length,
    pendingCount: candidateSkeleton.results.filter((result) => result.status === "pending").length,
    evidenceCounts: Object.fromEntries(candidateSkeleton.results.map((result) => [result.caseId, result.evidence.length])),
    captureCommandCounts: Object.fromEntries(candidateSkeleton.results.map((result) => [result.caseId, result.captureCommands.length])),
    completionBlockerCounts: Object.fromEntries(
      candidateSkeleton.results.map((result) => [result.caseId, result.completionBlockersCoveredWhenPassed.length]),
    ),
    sha256: createHash("sha256").update(candidateSkeletonText).digest("hex"),
    handoffInstruction:
      `This skeleton keeps every case pending with TODO placeholders. Initialize ${SUGGESTED_CANDIDATE_FILE} with ${CANDIDATE_INIT_COMMAND}, then complete that candidate with real native/manual evidence before readiness or apply can succeed.`,
    completionBoundary: nativeManualCandidateSkeletonCompletionBoundary,
  },
  caseQueue,
  resultEntryCompletionBoundary: nativeManualResultEntryCompletionBoundary,
  finalizationCommands,
  manualCasesStillRequired: evidenceGapsReport.manualCasesStillRequired,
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
    "This queue is derived from the manual/native plan, pending result draft, evidence gap report, and handoff report. It does not execute native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows; it does not edit manual-native-results.json; and it must not be treated as completion evidence.",
};

assert.deepEqual(report.rerunGate, nativeUnblockerReport.rerunGate, "native/manual execution queue rerun gate must match native unblocker report");
assert.equal(
  report.rerunGate.shouldRepeatBlockedNativeAttempts,
  report.rerunGate.status === "native_target_signal_available",
  "native/manual execution queue report rerun flag must follow current target availability",
);
assert(checklistText.includes(`Native rerun gate: ${report.rerunGate.status}`), "native/manual execution queue checklist must print native rerun gate");
assert(
  checklistText.includes(`Repeat blocked native attempts: ${String(report.rerunGate.shouldRepeatBlockedNativeAttempts)}`),
  "native/manual execution queue checklist must print repeat-blocked-attempts state",
);
assert(
  checklistText.includes(`Native rerun gate reason: ${report.rerunGate.reason}`),
  "native/manual execution queue checklist must print native rerun gate reason",
);
assert(
  checklistText.includes("## Optional Continuous Capture") &&
    checklistText.includes(nativeManualResultArtifactCommands.sessionCaptureContinuous) &&
    checklistText.includes("The post-signal verification sequence keeps interactive capture as the default path.") &&
    postSignalVerificationCommands.includes(nativeManualResultArtifactCommands.sessionCaptureInteractive) &&
    !(postSignalVerificationCommands as readonly string[]).includes(nativeManualResultArtifactCommands.sessionCaptureContinuous),
  "native/manual execution queue checklist must expose optional continuous capture without making it the default post-signal sequence",
);
assert(
  checklistText.includes(`before completing \`${SUGGESTED_CANDIDATE_FILE}\``) &&
    !checklistText.includes(`- Live target: \`${LIVE_RESULT_FILE}\``) &&
    checklistText.includes(`- Live target written by apply helper: \`${LIVE_RESULT_FILE}\``) &&
    !checklistText.includes("before editing `manual-native-results.json`") &&
    checklistText.includes("written to `manual-native-results.json` by the apply helper"),
  "native/manual execution queue checklist must route result entry through the completed candidate and apply helper",
);
assert(
  report.candidateSkeleton.handoffInstruction.includes(CANDIDATE_INIT_COMMAND) &&
    report.candidateSkeleton.handoffInstruction.includes(SUGGESTED_CANDIDATE_FILE) &&
    !report.candidateSkeleton.handoffInstruction.includes("copied to the suggested candidate file"),
  "native/manual execution queue report must route candidate skeleton handoff through candidate-init instead of manual copying",
);
assert.deepEqual(
  report.candidateSkeleton.completionBoundary,
  nativeManualCandidateSkeletonCompletionBoundary,
  "native/manual execution queue candidate skeleton must expose a structured completion boundary",
);
assert.equal(
  report.candidateSkeleton.completionBoundary.isCompletionEvidence,
  false,
  "native/manual execution queue candidate skeleton must not be completion evidence",
);
assert.equal(
  report.candidateSkeleton.completionBoundary.candidateSkeletonOnly,
  true,
  "native/manual execution queue candidate skeleton must identify itself as skeleton-only",
);
assert.equal(
  report.candidateSkeleton.completionBoundary.safeToApplyAsIs,
  false,
  "native/manual execution queue candidate skeleton must not be safe to apply as-is",
);
assert.equal(
  report.candidateSkeleton.completionBoundary.requiresCandidateInitialization,
  true,
  "native/manual execution queue candidate skeleton must require candidate-init",
);
assert.equal(
  report.candidateSkeleton.completionBoundary.requiresRealNativeManualEvidence,
  true,
  "native/manual execution queue candidate skeleton must require real native/manual evidence",
);
for (const signal of report.rerunGate.acceptableNewSignals) {
  assert(
    checklistText.includes(`- ${signal}`),
    `native/manual execution queue checklist must print acceptable new target signal: ${signal}`,
  );
}
for (const manualCase of caseQueue) {
  const notesReplacementRule = buildNotesReplacementRule(manualCase.resultEntry.notesTemplate, manualCase.resultEntry.canonicalNotesFile);
  assert(
    checklistText.includes(`Notes template: \`${manualCase.resultEntry.notesTemplate}\``) &&
      checklistText.includes(`Canonical notes: \`${manualCase.resultEntry.canonicalNotesFile}\``) &&
      checklistText.includes(`Notes replacement rule: ${notesReplacementRule}`) &&
      checklistText.includes("Candidate evidence uses canonical notes: yes") &&
      checklistText.includes("Candidate evidence uses notes template: no"),
    `${manualCase.id} execution queue checklist must print canonical-notes replacement guardrails`,
  );
}

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(CHECKLIST_OUTPUT_PATH, checklistText);
writeFileSync(CANDIDATE_SKELETON_OUTPUT_PATH, candidateSkeletonText);
console.log(`Native rerun gate: ${report.rerunGate.status}`);
console.log(`Repeat blocked native attempts: ${String(report.rerunGate.shouldRepeatBlockedNativeAttempts)}`);
console.log(`Native rerun gate reason: ${report.rerunGate.reason}`);
console.log("Acceptable new native target signals:");
for (const signal of report.rerunGate.acceptableNewSignals) {
  console.log(`- ${signal}`);
}
console.log(
  `Native manual execution queue generated: ${caseQueue.length} cases, ${allCaptureCommands.length} capture commands, checklist ${path.relative(process.cwd(), CHECKLIST_OUTPUT_PATH)}.`,
);
