import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nativeManualResultEntryCompletionBoundary, type NativeManualCompletionBoundary } from "./nativeManualCompletionBoundary";
import { nativeManualResultArtifactCommands, nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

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

type DraftResult = {
  caseId: string;
  status: string;
  evidence: string[];
  captureCommands: string[];
  requiredEvidenceChecklist: string[];
  requiredStepChecklist: string[];
  expectedResultChecklist: string[];
  requiredOutcomeNotes: string[];
  observations: string;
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

type ManualPlanReport = {
  appSourceFingerprint: {
    algorithm: "sha256";
    value: string;
    files: string[];
  };
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-evidence-gaps-report.json");
const DEVICE_EVIDENCE_DIR = "docs/test-cases/native-device-evidence";
const sourceSnapshotPaths = [
  "scripts/verify-native-manual-evidence-gaps.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-plan-report.json",
  nativeManualResultArtifacts.deviceDraft,
  "docs/test-cases/native-case-evidence-capture-report.json",
  "docs/test-cases/native-fixture-staging-report.json",
  "docs/test-cases/native-app-launch-prep-report.json",
  "docs/test-cases/native-unblocker-report.json",
] as const;

const repoPath = (relativePath: string) => path.join(process.cwd(), relativePath);
const readText = (relativePath: string) => readFileSync(repoPath(relativePath), "utf8");
const readJson = <T>(relativePath: string) => JSON.parse(readText(relativePath)) as T;
const sha256File = (relativePath: string) => createHash("sha256").update(readFileSync(repoPath(relativePath))).digest("hex");
const existsInRepo = (relativePath: string) => existsSync(repoPath(relativePath));
const fileBytes = (relativePath: string) => (existsInRepo(relativePath) ? statSync(repoPath(relativePath)).size : 0);
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const evidenceKind = (relativePath: string) => {
  if (relativePath.endsWith(".png")) {
    return "screenshot";
  }
  if (relativePath.endsWith(".mp4")) {
    return "video";
  }
  if (relativePath.endsWith("-ui.xml") || relativePath.endsWith("current-ui.xml")) {
    return "uiHierarchy";
  }
  if (relativePath.endsWith("-gfxinfo.txt")) {
    return "performance";
  }
  if (relativePath.endsWith("-notes.txt")) {
    return "notes";
  }
  if (relativePath.endsWith("-status.txt") || relativePath.endsWith("screenshot-status.txt") || relativePath.endsWith("ui-hierarchy-status.txt")) {
    return "status";
  }
  return "supporting";
};
const appSourceFingerprintRegex = /\bApp source fingerprint:\s*([a-f0-9]{64})\b/gi;
const appSourceFingerprintEvidence = (relativePath: string, currentAppSourceFingerprint: string) => {
  if (!existsInRepo(relativePath) || fileBytes(relativePath) <= 0) {
    return null;
  }
  const fingerprints = Array.from(readText(relativePath).matchAll(appSourceFingerprintRegex), (match) => match[1]);
  if (fingerprints.length === 0) {
    return null;
  }
  const uniqueFingerprints = Array.from(new Set(fingerprints));
  return {
    path: relativePath,
    kind: evidenceKind(relativePath),
    fingerprints: uniqueFingerprints,
    current: uniqueFingerprints.includes(currentAppSourceFingerprint),
  };
};
const firstMissingCaptureCommand = (draftResult: DraftResult) =>
  draftResult.captureCommands.find((command) => command.includes("npm run test:native-case-evidence")) ?? "";
const captureLabelFromCommand = (command: string) => /\bCAPTURE_LABEL=([^\s]+)/.exec(command)?.[1];
const captureCommandForEvidencePath = (caseId: string, evidencePath: string, captureCommands: readonly string[], fallbackCommand: string) => {
  const matchingCommand = captureCommands.find((command) => {
    const label = captureLabelFromCommand(command);
    return label ? evidencePath.includes(`${caseId}-${label}-`) || evidencePath.includes(`${label}-capture-provenance.txt`) : false;
  });
  return matchingCommand ?? fallbackCommand;
};

const plan = readJson<ManualPlan>("docs/test-cases/manual-native-plan.json");
const manualPlanReport = readJson<ManualPlanReport>("docs/test-cases/manual-native-plan-report.json");
const draft = readJson<{
  schemaVersion: number;
  summary: { overallStatus: string; completionClaim: string };
  results: DraftResult[];
}>(nativeManualResultArtifacts.deviceDraft);
const caseEvidenceCaptureReport = readJson<{
  passed: boolean;
  commandExamples: Record<string, string>;
  captureCommands: Record<string, string[]>;
  notesTemplates: Record<string, string>;
  assessment: { result: string };
  manualCasesStillRequired: boolean;
  limitation: string;
}>("docs/test-cases/native-case-evidence-capture-report.json");
const fixtureStagingReport = readJson<{
  passed: boolean;
  status: "blocked" | "staged";
  deviceDirectory: string;
  localFixtures: Array<{ id: string; localPath: string; devicePath: string; present: boolean; bytes: number }>;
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
  limitation: string;
}>("docs/test-cases/native-app-launch-prep-report.json");
const nativeUnblockerReport = readJson<NativeUnblockerReport>("docs/test-cases/native-unblocker-report.json");
const nativeRerunGate = nativeUnblockerReport.rerunGate;

assert.equal(plan.schemaVersion, 1, "manual native plan schema version changed unexpectedly");
assert.equal(manualPlanReport.appSourceFingerprint.algorithm, "sha256", "manual native gap report requires sha256 app source fingerprint");
assert.match(manualPlanReport.appSourceFingerprint.value, /^[a-f0-9]{64}$/, "manual native gap report requires a valid app source fingerprint");
assert.equal(draft.schemaVersion, 1, "manual native draft schema version changed unexpectedly");
assert.equal(draft.summary.overallStatus, "pending", "manual native draft must remain pending");
assert(/Draft only/.test(draft.summary.completionClaim), "manual native draft must not claim execution");
assert.equal(caseEvidenceCaptureReport.passed, true, "case evidence capture report must pass before gap analysis");
assert.equal(fixtureStagingReport.passed, true, "fixture staging report must pass before gap analysis");
assert.equal(appLaunchPrepReport.passed, true, "app launch prep report must pass before gap analysis");
assert.equal(nativeUnblockerReport.passed, true, "native/manual gap analysis requires a passing native unblocker report");
assert.equal(caseEvidenceCaptureReport.manualCasesStillRequired, true, "case evidence capture must not replace manual cases");
assert.equal(fixtureStagingReport.manualCasesStillRequired, true, "fixture staging must not replace manual cases");
assert.equal(appLaunchPrepReport.manualCasesStillRequired, true, "app launch prep must not replace manual cases");
assert.equal(
  nativeRerunGate.shouldRepeatBlockedNativeAttempts,
  nativeRerunGate.status === "native_target_signal_available",
  "native/manual gap analysis rerun flag must follow current target availability",
);
assert(
  nativeRerunGate.status === "native_target_signal_available"
    ? /native\/manual capture sequence can be attempted/.test(nativeRerunGate.reason)
    : /Do not repeat prior blocked/.test(nativeRerunGate.reason),
  "native/manual gap analysis requires a rerun gate reason that matches current target availability",
);

const draftByCase = new Map(draft.results.map((result) => [result.caseId, result]));
const requiredCases = plan.cases.filter((manualCase) => manualCase.required);
const localFixtures = fixtureStagingReport.localFixtures.filter((fixture) => fixture.present && fixture.bytes > 0);
const currentAppSourceFingerprint = manualPlanReport.appSourceFingerprint.value;
const caseGaps = requiredCases.map((manualCase) => {
  const draftResult = draftByCase.get(manualCase.id);
  assert(draftResult, `${manualCase.id} is missing from the generated manual native draft`);
  assert.equal(draftResult.status, "pending", `${manualCase.id} generated draft result must remain pending`);
  assert.equal(
    draftResult.requiredEvidenceChecklist.length,
    manualCase.requiredEvidence.length,
    `${manualCase.id} draft required evidence checklist must match the plan`,
  );
  assert(
    draftResult.requiredEvidenceChecklist.every((item, index) => item === `E${index + 1}: ${manualCase.requiredEvidence[index]}`),
    `${manualCase.id} draft required evidence checklist must mirror plan evidence`,
  );
  assert.equal(
    draftResult.requiredStepChecklist.length,
    manualCase.steps.length,
    `${manualCase.id} draft required step checklist must match the plan`,
  );
  assert(
    draftResult.requiredStepChecklist.every((item, index) => item === `S${index + 1}: ${manualCase.steps[index]}`),
    `${manualCase.id} draft required step checklist must mirror plan steps`,
  );
  assert.equal(
    draftResult.expectedResultChecklist.length,
    manualCase.expectedResults.length,
    `${manualCase.id} draft expected result checklist must match the plan`,
  );
  assert(
    draftResult.expectedResultChecklist.every((item, index) => item === `R${index + 1}: ${manualCase.expectedResults[index]}`),
    `${manualCase.id} draft expected result checklist must mirror plan expected results`,
  );
  assert(draftResult.requiredOutcomeNotes.length > 0, `${manualCase.id} draft must include required outcome note prompts`);
  assert(
    caseEvidenceCaptureReport.commandExamples[manualCase.id]?.includes(`CASE_ID=${manualCase.id}`),
    `${manualCase.id} must have a case capture command example`,
  );
  assert.deepEqual(
    caseEvidenceCaptureReport.captureCommands[manualCase.id],
    draftResult.captureCommands,
    `${manualCase.id} case evidence capture commands must match the generated draft`,
  );
  assert(
    caseEvidenceCaptureReport.captureCommands[manualCase.id]?.includes(caseEvidenceCaptureReport.commandExamples[manualCase.id]),
    `${manualCase.id} case capture command example must come from the full command list`,
  );
  assert(
    caseEvidenceCaptureReport.notesTemplates[manualCase.id]?.endsWith(`${manualCase.id}-notes.template.txt`),
    `${manualCase.id} must have a notes template`,
  );

  const presentEvidence = draftResult.evidence
    .filter((relativePath) => existsInRepo(relativePath) && fileBytes(relativePath) > 0)
    .map((relativePath) => ({
      path: relativePath,
      kind: evidenceKind(relativePath),
      bytes: fileBytes(relativePath),
    }));
  const missingEvidence = draftResult.evidence
    .filter((relativePath) => !existsInRepo(relativePath) || fileBytes(relativePath) <= 0)
    .map((relativePath) => ({
      path: relativePath,
      kind: evidenceKind(relativePath),
    }));
  const missingRequiredEvidence = manualCase.requiredEvidence.map((requiredEvidence, index) => ({
    checklistItem: `E${index + 1}: ${requiredEvidence}`,
    status: "needs_manual_observation",
  }));
  const missingRequiredSteps = manualCase.steps.map((step, index) => ({
    checklistItem: `S${index + 1}: ${step}`,
    status: "needs_manual_observation",
  }));
  const missingExpectedResults = manualCase.expectedResults.map((expectedResult, index) => ({
    checklistItem: `R${index + 1}: ${expectedResult}`,
    status: "needs_manual_observation",
  }));
  const missingRequiredOutcomeNotes = draftResult.requiredOutcomeNotes.map((requiredOutcomeNote, index) => ({
    checklistItem: `Q${index + 1}: ${requiredOutcomeNote}`,
    status: "needs_manual_observation",
  }));
  const appSourceFingerprintEvidenceFiles = draftResult.evidence
    .filter((relativePath) => relativePath.endsWith("-capture-provenance.txt") || relativePath.endsWith("-notes.txt"))
    .map((relativePath) => appSourceFingerprintEvidence(relativePath, currentAppSourceFingerprint))
    .filter((evidence): evidence is NonNullable<typeof evidence> => evidence !== null);
  const staleAppSourceFingerprints = appSourceFingerprintEvidenceFiles.filter((evidence) => !evidence.current);
  const currentAppSourceFingerprintEvidence = appSourceFingerprintEvidenceFiles.filter((evidence) => evidence.current);
  const readyForResultEntry =
    missingEvidence.length > 0
      ? "missing_evidence_files"
      : staleAppSourceFingerprints.length > 0
        ? "stale_app_source_evidence_needs_recapture"
        : "needs_manual_observations_and_candidate_apply";
  const nextCaptureCommand = firstMissingCaptureCommand(draftResult);
  const notesTemplate = caseEvidenceCaptureReport.notesTemplates[manualCase.id];
  assert(nextCaptureCommand.includes(`CASE_ID=${manualCase.id}`), `${manualCase.id} next capture command must target the case`);
  const canonicalNotesFile = notesTemplate.replace("-notes.template.txt", "-notes.txt");
  const missingEvidenceRecoveryInstructions: MissingEvidenceRecoveryInstruction[] = missingEvidence.map((evidence) => ({
    path: evidence.path,
    kind: evidence.kind,
    action: "wait_for_real_native_execution",
    notesTemplate,
    canonicalNotesFile,
    nextCaptureCommand: captureCommandForEvidencePath(manualCase.id, evidence.path, draftResult.captureCommands, nextCaptureCommand),
    rule:
      `Do not pre-create ${evidence.path}. After the native case runs on a real device or stable simulator, ` +
      `copy ${notesTemplate} to ${canonicalNotesFile}, replace every TODO with observed results, and list only ` +
      `the canonical notes file in completed-candidate evidence.`,
  }));
  const staleAppSourceFingerprintRecoveryInstructions: StaleAppSourceFingerprintRecoveryInstruction[] = staleAppSourceFingerprints.map(
    (evidence) => ({
      path: evidence.path,
      kind: evidence.kind,
      action: "recapture_on_current_app_source",
      observedFingerprints: evidence.fingerprints,
      currentFingerprint: currentAppSourceFingerprint,
      notesTemplate,
      canonicalNotesFile,
      nextCaptureCommand: captureCommandForEvidencePath(manualCase.id, evidence.path, draftResult.captureCommands, nextCaptureCommand),
      rule:
        `Do not edit the fingerprint inside ${evidence.path} by hand. After the app source changes, rerun this case on a real ` +
        `device or stable simulator with ${captureCommandForEvidencePath(manualCase.id, evidence.path, draftResult.captureCommands, nextCaptureCommand)}; regenerate capture provenance from the current app source, ` +
        `refresh ${canonicalNotesFile} from observed results, and only then use it in completed-candidate evidence.`,
    }),
  );

  return {
    id: manualCase.id,
    category: manualCase.category,
    title: manualCase.title,
    requiredEvidenceCount: manualCase.requiredEvidence.length,
    draftEvidenceCount: draftResult.evidence.length,
    presentEvidenceCount: presentEvidence.length,
    missingEvidenceCount: missingEvidence.length,
    presentEvidence,
    missingEvidence,
    missingEvidenceRecoveryInstructions,
    staleAppSourceFingerprintRecoveryInstructions,
    appSourceFingerprintEvidence: {
      currentFingerprint: currentAppSourceFingerprint,
      evidenceWithFingerprintCount: appSourceFingerprintEvidenceFiles.length,
      currentEvidenceCount: currentAppSourceFingerprintEvidence.length,
      staleEvidenceCount: staleAppSourceFingerprints.length,
      currentEvidence: currentAppSourceFingerprintEvidence,
      staleEvidence: staleAppSourceFingerprints,
    },
    missingRequiredEvidence,
    missingRequiredSteps,
    missingExpectedResults,
    missingRequiredOutcomeNotes,
    nextCaptureCommand,
    notesTemplate,
    resultDraftStatus: draftResult.status,
    readyForResultEntry,
    candidateCheckStatus: "blocked_missing_evidence_files",
    candidateBlockedWhileCaseReports: readyForResultEntry,
    candidateCheckBlockedReason: `Candidate init, readiness, and apply are blocked for ${manualCase.id} until every listed capture artifact exists and manual observations for ${notesTemplate} are complete.`,
  };
});

const totalDraftEvidence = caseGaps.reduce((sum, manualCase) => sum + manualCase.draftEvidenceCount, 0);
const totalPresentEvidence = caseGaps.reduce((sum, manualCase) => sum + manualCase.presentEvidenceCount, 0);
const totalMissingEvidence = caseGaps.reduce((sum, manualCase) => sum + manualCase.missingEvidenceCount, 0);
const totalMissingRequiredEvidence = caseGaps.reduce((sum, manualCase) => sum + manualCase.missingRequiredEvidence.length, 0);
const totalMissingRequiredSteps = caseGaps.reduce((sum, manualCase) => sum + manualCase.missingRequiredSteps.length, 0);
const totalMissingExpectedResults = caseGaps.reduce((sum, manualCase) => sum + manualCase.missingExpectedResults.length, 0);
const totalMissingRequiredOutcomeNotes = caseGaps.reduce((sum, manualCase) => sum + manualCase.missingRequiredOutcomeNotes.length, 0);
const totalStaleAppSourceFingerprintEvidence = caseGaps.reduce(
  (sum, manualCase) => sum + manualCase.appSourceFingerprintEvidence.staleEvidenceCount,
  0,
);
const totalStaleAppSourceFingerprintRecoveryInstructions = caseGaps.reduce(
  (sum, manualCase) => sum + manualCase.staleAppSourceFingerprintRecoveryInstructions.length,
  0,
);
const executableCaptureCommands = caseGaps.map((manualCase) => manualCase.nextCaptureCommand);
const nativeManualEvidenceGapCompletionBoundary: NativeManualCompletionBoundary = {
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
};

assert.equal(caseGaps.length, requiredCases.length, "gap report must include every required case");
assert(totalDraftEvidence > 0, "gap report must inspect generated draft evidence paths");
assert(totalMissingEvidence > 0, "native/manual gap report must keep missing evidence explicit until device execution completes");
assert(executableCaptureCommands.every((command) => command.includes("npm run test:native-case-evidence")), "gap report must expose capture commands");
assert.equal(
  caseGaps.reduce((sum, manualCase) => sum + manualCase.missingEvidenceRecoveryInstructions.length, 0),
  totalMissingEvidence,
  "native/manual gap report must include one recovery instruction per missing evidence file",
);
assert.equal(
  totalStaleAppSourceFingerprintRecoveryInstructions,
  totalStaleAppSourceFingerprintEvidence,
  "native/manual gap report must include one recovery instruction per stale app-source fingerprint evidence file",
);
for (const manualCase of caseGaps) {
  for (const instruction of manualCase.missingEvidenceRecoveryInstructions) {
    assert.equal(instruction.action, "wait_for_real_native_execution", `${manualCase.id} missing evidence recovery must wait for real execution`);
    assert.equal(instruction.notesTemplate, manualCase.notesTemplate, `${manualCase.id} missing evidence recovery template mismatch`);
    assert(
      draftByCase.get(manualCase.id)?.captureCommands.includes(instruction.nextCaptureCommand),
      `${manualCase.id} missing evidence recovery command must come from the case capture commands`,
    );
    assert.equal(
      instruction.canonicalNotesFile,
      manualCase.notesTemplate.replace("-notes.template.txt", "-notes.txt"),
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
  for (const instruction of manualCase.staleAppSourceFingerprintRecoveryInstructions) {
    assert.equal(
      instruction.action,
      "recapture_on_current_app_source",
      `${manualCase.id} stale app-source recovery must require recapture`,
    );
    assert.equal(instruction.currentFingerprint, currentAppSourceFingerprint, `${manualCase.id} stale recovery current fingerprint mismatch`);
    assert(instruction.observedFingerprints.length > 0, `${manualCase.id} stale recovery must preserve observed fingerprints`);
    assert.equal(instruction.notesTemplate, manualCase.notesTemplate, `${manualCase.id} stale recovery template mismatch`);
    assert(
      draftByCase.get(manualCase.id)?.captureCommands.includes(instruction.nextCaptureCommand),
      `${manualCase.id} stale recovery command must come from the case capture commands`,
    );
    assert.equal(
      instruction.canonicalNotesFile,
      manualCase.notesTemplate.replace("-notes.template.txt", "-notes.txt"),
      `${manualCase.id} stale recovery canonical notes mismatch`,
    );
    assert(
      instruction.rule.includes("Do not edit the fingerprint") &&
        instruction.rule.includes("real device or stable simulator") &&
        instruction.rule.includes("regenerate capture provenance") &&
        instruction.rule.includes("completed-candidate evidence"),
      `${manualCase.id} stale recovery rule must prevent hand-edited fingerprints`,
    );
  }
}

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status: totalMissingEvidence === 0 ? "evidence_files_present_manual_result_still_required" : "missing_native_manual_evidence",
  rerunGate: nativeRerunGate,
  appSourceFingerprint: {
    ...manualPlanReport.appSourceFingerprint,
    staleEvidenceCount: totalStaleAppSourceFingerprintEvidence,
  },
  plan: "docs/test-cases/manual-native-plan.json",
  draft: nativeManualResultArtifacts.deviceDraft,
  caseCount: requiredCases.length,
  totals: {
    draftEvidence: totalDraftEvidence,
    presentEvidence: totalPresentEvidence,
    missingEvidence: totalMissingEvidence,
    missingRequiredEvidence: totalMissingRequiredEvidence,
    missingRequiredSteps: totalMissingRequiredSteps,
    missingExpectedResults: totalMissingExpectedResults,
    missingRequiredOutcomeNotes: totalMissingRequiredOutcomeNotes,
    staleAppSourceFingerprintEvidence: totalStaleAppSourceFingerprintEvidence,
    staleAppSourceFingerprintRecoveryInstructions: totalStaleAppSourceFingerprintRecoveryInstructions,
    localFixtureFilesReady: localFixtures.length,
  },
  fixtureStaging: {
    file: "docs/test-cases/native-fixture-staging-report.json",
    status: fixtureStagingReport.status,
    result: fixtureStagingReport.assessment.result,
    deviceDirectory: fixtureStagingReport.deviceDirectory,
    fixturesReadyOnDevice: fixtureStagingReport.assessment.fixturesReadyOnDevice,
    localFixtureFilesReady: localFixtures.length,
  },
  appLaunchPrep: {
    file: "docs/test-cases/native-app-launch-prep-report.json",
    status: appLaunchPrepReport.status,
    result: appLaunchPrepReport.assessment.result,
    packageName: appLaunchPrepReport.app.packageName,
    mainActivity: appLaunchPrepReport.app.mainActivity,
    launchReady: appLaunchPrepReport.assessment.launchReady,
  },
  caseEvidenceCapture: {
    file: "docs/test-cases/native-case-evidence-capture-report.json",
    result: caseEvidenceCaptureReport.assessment.result,
    commandExamples: caseEvidenceCaptureReport.commandExamples,
    captureCommands: caseEvidenceCaptureReport.captureCommands,
    notesTemplates: caseEvidenceCaptureReport.notesTemplates,
  },
  caseGaps,
  completionBoundary: nativeManualEvidenceGapCompletionBoundary,
  resultEntryCompletionBoundary: nativeManualResultEntryCompletionBoundary,
  nextCommands: [
    "npm run test:native-fixture-staging",
    "npm run test:native-app-launch-prep",
    ...executableCaptureCommands,
    "npm run test:native-manual-evidence-gaps",
    nativeManualResultArtifactCommands.placeholderApply,
  ],
  manualCasesStillRequired: true,
  limitation:
    "This read-only gap report compares the native/manual plan and generated draft with files currently present in docs/test-cases/native-device-evidence. It does not execute native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows; it does not edit manual-native-results.json; and it must not be treated as completion evidence.",
};

assert.deepEqual(report.rerunGate, nativeUnblockerReport.rerunGate, "native/manual gap report rerun gate must match native unblocker report");
assert.equal(
  report.rerunGate.shouldRepeatBlockedNativeAttempts,
  report.rerunGate.status === "native_target_signal_available",
  "native/manual gap report rerun flag must follow current target availability",
);
assert.deepEqual(
  report.completionBoundary,
  nativeManualEvidenceGapCompletionBoundary,
  "native/manual gap report must expose its read-only non-completion boundary",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native rerun gate: ${report.rerunGate.status}`);
console.log(`Repeat blocked native attempts: ${String(report.rerunGate.shouldRepeatBlockedNativeAttempts)}`);
console.log(`Native rerun gate reason: ${report.rerunGate.reason}`);
console.log("Acceptable new native target signals:");
for (const signal of report.rerunGate.acceptableNewSignals) {
  console.log(`- ${signal}`);
}
const missingEvidenceLabel = totalMissingEvidence === 1 ? "missing evidence entry" : "missing evidence entries";
console.log(`Native manual evidence gap report generated: ${totalMissingEvidence} ${missingEvidenceLabel}.`);
