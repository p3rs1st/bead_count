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

type ManualFixture = {
  id: string;
  path: string;
  required: boolean;
  purpose: string;
};

type ManualCase = {
  id: string;
  title: string;
  required: boolean;
  fixtures: string[];
  steps: string[];
  expectedResults: string[];
  requiredEvidence: string[];
};

type ManualPlan = {
  fixtures: ManualFixture[];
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

type NativeCaseEvidenceCaptureReport = {
  passed: boolean;
  caseCount: number;
  commandExamples: Record<string, string>;
  notesTemplates: Record<string, string>;
  limitation: string;
};

type NativeManualDraftReport = {
  passed: boolean;
  requiredOutcomeNotes: Record<string, string[]>;
  limitation: string;
};

type NativeManualExecutionQueueReport = {
  passed: boolean;
  plan: {
    caseCount: number;
    requiredCaseCount: number;
    caseIds: string[];
  };
  caseQueue: Array<{
    id: string;
    completionBlockersCoveredWhenPassed: string[];
    requiredEvidenceChecklist: string[];
    requiredStepChecklist: string[];
    expectedResultChecklist: string[];
    requiredOutcomeNotes: string[];
    allCaptureCommands: string[];
    nextCaptureCommand: string;
    captureEvidenceManifest: Array<{
      label: string;
      expectedArtifacts: string[];
    }>;
    notesTemplate: string;
    resultEntry: {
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
    readyForResultEntry: string;
  }>;
  limitation: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-notes-template-report.json");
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
  "scripts/verify-native-notes-templates.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/capture-native-case-evidence.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/native-manual-prompts.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-case-evidence-capture-report.json",
  "docs/test-cases/native-manual-result-draft-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
] as const;

const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const readJson = <T>(relativePath: string) => JSON.parse(readText(relativePath)) as T;
const fileExists = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));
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
const todoLineIncludes = (templateText: string, prefix: string, value: string) =>
  templateText.includes(`- TODO: ${prefix}: ${value}`);
const captureLabelFromCommand = (command: string) => {
  const match = command.match(/\bCAPTURE_LABEL=([^\s]+)/);
  assert(match, `capture command must include CAPTURE_LABEL: ${command}`);
  return match[1];
};
const lineAfterHeader = (templateText: string, header: string) => {
  const lines = templateText.split(/\r?\n/);
  const headerIndex = lines.findIndex((line) => line === header);
  assert.notEqual(headerIndex, -1, `template must include header: ${header}`);
  return lines[headerIndex + 1] ?? "";
};
const extractIndentedListAfterLine = (templateText: string, marker: string) => {
  const lines = templateText.split(/\r?\n/);
  const markerIndex = lines.findIndex((line) => line === marker);
  assert.notEqual(markerIndex, -1, `template must include list marker: ${marker}`);

  const values: string[] = [];
  for (const line of lines.slice(markerIndex + 1)) {
    if (!line.startsWith("  - ")) {
      break;
    }
    values.push(line.slice("  - ".length));
  }

  return values;
};
const extractListAfterLine = (templateText: string, marker: string) => {
  const lines = templateText.split(/\r?\n/);
  const markerIndex = lines.findIndex((line) => line === marker);
  assert.notEqual(markerIndex, -1, `template must include list marker: ${marker}`);

  const values: string[] = [];
  for (const line of lines.slice(markerIndex + 1)) {
    if (!line.startsWith("- ")) {
      break;
    }
    values.push(line.slice("- ".length));
  }

  return values;
};
const extractReviewedEvidenceTodoPaths = (templateText: string) => {
  const lines = templateText.split(/\r?\n/);
  const markerIndex = lines.findIndex((line) => line === "Reviewed evidence files:");
  assert.notEqual(markerIndex, -1, "template must include reviewed evidence files marker");

  const values: string[] = [];
  for (const line of lines.slice(markerIndex + 1)) {
    if (line === "" || (!line.startsWith("- ") && !line.startsWith("  - "))) {
      break;
    }
    const match = line.match(/^- TODO: review (docs\/test-cases\/\S+)$/);
    if (match?.[1]) {
      values.push(match[1]);
    }
  }

  return values;
};
const assertUnique = (label: string, values: readonly string[]) => {
  const duplicates = values.filter((value, index) => values.indexOf(value) !== index);
  assert.deepEqual([...new Set(duplicates)], [], `${label} must not contain duplicates`);
};
const extractTemplateArtifactsForLabel = (templateText: string, label: string) => {
  const lines = templateText.split(/\r?\n/);
  const labelIndex = lines.findIndex((line) => line === `- ${label}:`);
  assert.notEqual(labelIndex, -1, `template must include artifact label: ${label}`);

  const artifactLines: string[] = [];
  for (const line of lines.slice(labelIndex + 1)) {
    if (line === "" || (line.startsWith("- ") && !line.startsWith("  - "))) {
      break;
    }
    if (line.startsWith("  - docs/test-cases/")) {
      artifactLines.push(line.slice("  - ".length));
    }
  }

  return artifactLines;
};

const plan = readJson<ManualPlan>("docs/test-cases/manual-native-plan.json");
const planReport = readJson<ManualPlanReport>("docs/test-cases/manual-native-plan-report.json");
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const manualPlanReportGate: ManualPlanReportGate = {
  path: "docs/test-cases/manual-native-plan-report.json",
  appSourceFingerprint: planReport.appSourceFingerprint,
  appSourceFingerprintCurrent: JSON.stringify(planReport.appSourceFingerprint) === JSON.stringify(currentAppSourceFingerprint),
  sourceSnapshotsCurrent: sourceSnapshotsCurrent(planReport.sourceSnapshots),
  manualCompletionAchieved: planReport.manualCompletionAchieved === true,
};
const captureReport = readJson<NativeCaseEvidenceCaptureReport>("docs/test-cases/native-case-evidence-capture-report.json");
const draftReport = readJson<NativeManualDraftReport>("docs/test-cases/native-manual-result-draft-report.json");
const queueReport = readJson<NativeManualExecutionQueueReport>("docs/test-cases/native-manual-execution-queue-report.json");

const requiredCases = plan.cases.filter((manualCase) => manualCase.required);
const requiredCaseIds = requiredCases.map((manualCase) => manualCase.id);
assert(requiredCaseIds.length > 0, "native notes template verification requires manual cases");
assertUnique("native notes template case ids", requiredCaseIds);
assert.equal(planReport.appSourceFingerprint.algorithm, "sha256", "manual plan report must expose a sha256 app source fingerprint");
assert.match(planReport.appSourceFingerprint.value, /^[a-f0-9]{64}$/, "manual plan report app source fingerprint must be a sha256 hex string");
assert(planReport.appSourceFingerprint.files.includes("App.tsx"), "manual plan report app source fingerprint must include App.tsx");
assert(
  manualPlanReportGate.appSourceFingerprintCurrent,
  "native notes template guidance requires manual-native-plan-report.json app source fingerprint to match current app source before printing guidance",
);
assert(
  manualPlanReportGate.sourceSnapshotsCurrent,
  "native notes template guidance requires current manual-native-plan-report.json source snapshots",
);
assert.equal(captureReport.passed, true, "native case evidence capture report must pass before notes template verification");
assert.equal(draftReport.passed, true, "native manual draft report must pass before notes template verification");
assert.equal(queueReport.passed, true, "native manual execution queue report must pass before notes template verification");
assert.equal(captureReport.caseCount, requiredCases.length, "capture report case count must match required manual cases");
assert.equal(queueReport.plan.requiredCaseCount, requiredCases.length, "queue required case count must match manual cases");
assert.deepEqual(queueReport.plan.caseIds, requiredCaseIds, "queue case order must match manual plan");
assert.deepEqual(
  Object.keys(captureReport.notesTemplates).sort(),
  [...requiredCaseIds].sort(),
  "capture report notes templates must cover exactly the required cases",
);

const fixtureById = new Map(plan.fixtures.map((fixture) => [fixture.id, fixture]));
const queueCaseById = new Map(queueReport.caseQueue.map((manualCase) => [manualCase.id, manualCase]));

const caseResults = requiredCases.map((manualCase) => {
  const notesTemplate = captureReport.notesTemplates[manualCase.id];
  const queueCase = queueCaseById.get(manualCase.id);
  const requiredOutcomeNotes = draftReport.requiredOutcomeNotes[manualCase.id] ?? [];
  assert(notesTemplate, `${manualCase.id} notes template path is missing`);
  assert(queueCase, `${manualCase.id} queue case is missing`);
  assert(fileExists(notesTemplate), `${manualCase.id} notes template file is missing: ${notesTemplate}`);
  assert.equal(notesTemplate, queueCase.notesTemplate, `${manualCase.id} notes template path must match execution queue`);
  assert(notesTemplate.startsWith("docs/test-cases/native-device-evidence/"), `${manualCase.id} notes template must be repo-relative`);
  assert(notesTemplate.endsWith(`${manualCase.id}-notes.template.txt`), `${manualCase.id} notes template must stay separate from passed notes`);
  assert(requiredOutcomeNotes.length > 0, `${manualCase.id} must have required outcome prompts`);
  assert.deepEqual(
    queueCase.requiredOutcomeNotes,
    requiredOutcomeNotes,
    `${manualCase.id} queue outcome prompts must match draft prompts`,
  );

  const templateText = readText(notesTemplate);
  assert(templateText.includes(`Case: ${manualCase.id}`), `${manualCase.id} notes template must include the case id`);
  assert(templateText.includes(`Title: ${manualCase.title}`), `${manualCase.id} notes template must include the case title`);
  assert(templateText.includes("Do not list this template as passed evidence"), `${manualCase.id} notes template must keep evidence boundary explicit`);
  assert(templateText.includes(`${manualCase.id}-notes.txt`), `${manualCase.id} notes template must point to the canonical passed notes file`);
  assert(templateText.includes("Evidence reviewed:"), `${manualCase.id} notes template must include evidence reviewed guidance`);
  assert(templateText.includes("Reviewed evidence files:"), `${manualCase.id} notes template must include reviewed evidence guidance`);
  assert(
    templateText.includes("readiness only accepts non-TODO reviewed evidence paths"),
    `${manualCase.id} notes template must keep reviewed evidence TODO prompts out of readiness evidence parsing`,
  );
  assert(
    templateText.includes("Completion blockers covered when passed:"),
    `${manualCase.id} notes template must include completion blocker coverage guidance`,
  );
  assert(templateText.includes("Representative capture command:"), `${manualCase.id} notes template must include representative capture command guidance`);
  assert(templateText.includes("All capture commands for this case:"), `${manualCase.id} notes template must include all capture command guidance`);
  assert(templateText.includes("Expected capture artifacts by label:"), `${manualCase.id} notes template must include expected capture artifact guidance`);
  assert(templateText.includes("Required fixtures from plan:"), `${manualCase.id} notes template must include fixture guidance`);
  assert(templateText.includes("Required execution steps from plan:"), `${manualCase.id} notes template must include step guidance`);
  assert(templateText.includes("Expected results from plan:"), `${manualCase.id} notes template must include expected-result guidance`);
  assert(templateText.includes("Required evidence from plan:"), `${manualCase.id} notes template must include evidence guidance`);
  assert(templateText.includes("Required outcome notes:"), `${manualCase.id} notes template must include outcome guidance`);
  assert(templateText.includes("Observations:"), `${manualCase.id} notes template must include observation guidance`);
  assert(templateText.includes("Result entry guidance:"), `${manualCase.id} notes template must include result-entry guidance`);
  assert(templateText.includes("ISO timestamp"), `${manualCase.id} notes template must request timestamp`);
  assert(templateText.includes("Android OS version"), `${manualCase.id} notes template must request Android OS`);
  assert(templateText.includes("SDK level"), `${manualCase.id} notes template must request SDK level`);
  assert(templateText.includes("adb serial"), `${manualCase.id} notes template must request adb serial`);
  assert(templateText.includes("app package com.anonymous.bead_count"), `${manualCase.id} notes template must request app package`);
  assert(templateText.includes("App build/source revision:"), `${manualCase.id} notes template must request build/source revision`);
  assert(templateText.includes("App source fingerprint:"), `${manualCase.id} notes template must request app fingerprint`);
  assert(
    templateText.includes(`App source fingerprint: ${planReport.appSourceFingerprint.value}`),
    `${manualCase.id} notes template must include the current app source fingerprint`,
  );
  assert(
    templateText.includes(`App source fingerprint files: ${planReport.appSourceFingerprint.files.join(", ")}`),
    `${manualCase.id} notes template must include the current app source fingerprint files`,
  );
  assert(
    templateText.includes("current value from docs/test-cases/manual-native-plan-report.json"),
    `${manualCase.id} notes template must name the fingerprint source report`,
  );
  const representativeCaptureCommand = captureReport.commandExamples[manualCase.id];
  assert(representativeCaptureCommand, `${manualCase.id} capture report must include a representative capture command`);
  assert.equal(
    lineAfterHeader(templateText, "Representative capture command:"),
    `- ${representativeCaptureCommand}`,
    `${manualCase.id} representative capture command must match the capture report command example`,
  );
  assert(
    queueCase.allCaptureCommands.includes(representativeCaptureCommand),
    `${manualCase.id} representative capture command must come from all capture commands`,
  );
  assert(
    templateText.includes(`Capture label: ${captureLabelFromCommand(representativeCaptureCommand)}`),
    `${manualCase.id} notes template capture label must match the representative capture command`,
  );
  assert(
    templateText.includes(queueCase.nextCaptureCommand),
    `${manualCase.id} notes template must include the next capture command from the execution queue`,
  );
  assert(
    queueCase.allCaptureCommands.every((command) => templateText.includes(command)),
    `${manualCase.id} notes template must include every capture command from the execution queue`,
  );
  assert(
    queueCase.allCaptureCommands.includes(queueCase.nextCaptureCommand),
    `${manualCase.id} queue next capture command must come from all capture commands`,
  );
  const candidateCheckBlockedReason = `Candidate init, readiness, and apply are blocked for ${manualCase.id} until every listed capture artifact exists and ${queueCase.resultEntry.canonicalNotesFile} is completed.`;
  assert.equal(
    queueCase.resultEntry.notesTemplate,
    notesTemplate,
    `${manualCase.id} result-entry notes template must match the queue template`,
  );
  assert(
    queueCase.resultEntry.canonicalNotesFile.endsWith(`${manualCase.id}-notes.txt`),
    `${manualCase.id} result-entry canonical notes file must use the case notes suffix`,
  );
  assert.notEqual(
    queueCase.resultEntry.canonicalNotesFile,
    notesTemplate,
    `${manualCase.id} result-entry canonical notes file must stay separate from the template`,
  );
  assert(
    queueCase.resultEntry.evidenceToList.includes(queueCase.resultEntry.canonicalNotesFile),
    `${manualCase.id} result-entry evidence must include canonical notes`,
  );
  assert(queueCase.resultEntry.queueArtifactEvidence.length > 0, `${manualCase.id} result-entry must expose queue artifacts`);
  assert(
    queueCase.completionBlockersCoveredWhenPassed.length > 0,
    `${manualCase.id} queue must expose completion blocker coverage`,
  );
  const templateCompletionBlockers = extractListAfterLine(templateText, "Completion blockers covered when passed:");
  assert.deepEqual(
    templateCompletionBlockers,
    queueCase.completionBlockersCoveredWhenPassed,
    `${manualCase.id} notes template completion blocker coverage must match the execution queue`,
  );
  for (const artifact of queueCase.resultEntry.queueArtifactEvidence) {
    assert(
      queueCase.resultEntry.evidenceToList.includes(artifact),
      `${manualCase.id} result-entry evidence must include queue artifact: ${artifact}`,
    );
  }
  assert(templateText.includes(`- Notes template: ${queueCase.resultEntry.notesTemplate}`), `${manualCase.id} result guidance must include notes template`);
  assert(
    templateText.includes(`- Canonical notes file: ${queueCase.resultEntry.canonicalNotesFile}`),
    `${manualCase.id} result guidance must include canonical notes`,
  );
  assert(
    templateText.includes(`- Suggested completed candidate: ${queueCase.resultEntry.suggestedCandidateFile}`),
    `${manualCase.id} result guidance must include suggested candidate`,
  );
  assert(
    !templateText.includes(`- Live results target: ${queueCase.resultEntry.liveResultFile}`),
    `${manualCase.id} result guidance must not present the live result file as a direct manual target`,
  );
  assert(
    templateText.includes(`- Live results target written by apply helper: ${queueCase.resultEntry.liveResultFile}`),
    `${manualCase.id} result guidance must state that apply writes the live result target`,
  );
  assert(
    templateText.includes(`- Ready for result entry: ${queueCase.readyForResultEntry}`),
    `${manualCase.id} result guidance must include readiness status`,
  );
  assert(
    templateText.includes("- Candidate checks: blocked_missing_evidence_files"),
    `${manualCase.id} result guidance must include blocked candidate check status`,
  );
  assert(
    templateText.includes(`- Candidate checks blocked while case reports: ${queueCase.readyForResultEntry}`),
    `${manualCase.id} result guidance must include the readiness status that blocks candidate checks`,
  );
  assert(
    templateText.includes(`- Candidate blocked reason: ${candidateCheckBlockedReason}`),
    `${manualCase.id} result guidance must include blocked candidate reason`,
  );
  assert(
    templateText.includes(`- Candidate initialization command: ${queueCase.resultEntry.initializationCommand}`),
    `${manualCase.id} result guidance must include candidate initialization command`,
  );
  assert(
    templateText.includes(`- Candidate readiness command: ${queueCase.resultEntry.readinessCommand}`),
    `${manualCase.id} result guidance must include candidate readiness command`,
  );
  assert(
    templateText.includes(`- Candidate apply command: ${queueCase.resultEntry.applyCommand}`),
    `${manualCase.id} result guidance must include candidate apply command`,
  );
  assert(
    templateText.includes(`- Evidence entries to list in candidate: ${queueCase.resultEntry.evidenceToList.length}`),
    `${manualCase.id} result guidance must include candidate evidence count`,
  );
  assert(
    templateText.includes(`- Queue artifact evidence entries: ${queueCase.resultEntry.queueArtifactEvidence.length}`),
    `${manualCase.id} result guidance must include queue artifact evidence count`,
  );
  assert.deepEqual(
    extractIndentedListAfterLine(templateText, "- Candidate evidence files:"),
    queueCase.resultEntry.evidenceToList,
    `${manualCase.id} result guidance candidate evidence must match the execution queue`,
  );
  assert.deepEqual(
    extractReviewedEvidenceTodoPaths(templateText),
    queueCase.resultEntry.evidenceToList,
    `${manualCase.id} reviewed evidence TODO prompts must match candidate evidence files`,
  );
  assert.deepEqual(
    extractIndentedListAfterLine(templateText, "- Queue artifact evidence files:"),
    queueCase.resultEntry.queueArtifactEvidence,
    `${manualCase.id} result guidance queue artifacts must match the execution queue`,
  );
  assert(queueCase.captureEvidenceManifest.length > 0, `${manualCase.id} queue must expose capture artifact manifest`);
  for (const entry of queueCase.captureEvidenceManifest) {
    assert(templateText.includes(`- ${entry.label}:`), `${manualCase.id} notes template must include artifact label: ${entry.label}`);
    assert(entry.expectedArtifacts.length > 0, `${manualCase.id}/${entry.label} queue manifest must list expected artifacts`);
    assertUnique(`${manualCase.id}/${entry.label} queue expected artifacts`, entry.expectedArtifacts);
    const templateArtifacts = extractTemplateArtifactsForLabel(templateText, entry.label);
    assert(templateArtifacts.length > 0, `${manualCase.id}/${entry.label} template must list expected artifacts`);
    assertUnique(`${manualCase.id}/${entry.label} template artifact prompts`, templateArtifacts);
    assert.deepEqual(
      templateArtifacts,
      entry.expectedArtifacts,
      `${manualCase.id}/${entry.label} template artifact prompts must match queue manifest`,
    );
    for (const artifact of entry.expectedArtifacts) {
      assert(
        templateText.includes(artifact),
        `${manualCase.id} notes template must include expected capture artifact: ${artifact}`,
      );
    }
  }

  const expectedFixtureDetails = manualCase.fixtures.map((fixtureId) => {
    const fixture = fixtureById.get(fixtureId);
    assert(fixture, `${manualCase.id} references unknown fixture: ${fixtureId}`);
    return fixture;
  });
  if (expectedFixtureDetails.length === 0) {
    assert(templateText.includes("- None required by this manual case."), `${manualCase.id} notes template must state no fixtures`);
  }
  for (const fixture of expectedFixtureDetails) {
    assert(templateText.includes(fixture.id), `${manualCase.id} notes template missing fixture id: ${fixture.id}`);
    assert(templateText.includes(fixture.path), `${manualCase.id} notes template missing fixture path: ${fixture.path}`);
    assert(templateText.includes(fixture.purpose), `${manualCase.id} notes template missing fixture purpose: ${fixture.id}`);
  }

  const requiredEvidenceChecklist = manualCase.requiredEvidence.map((item, index) => `E${index + 1}: ${item}`);
  const requiredStepChecklist = manualCase.steps.map((item, index) => `S${index + 1}: ${item}`);
  const expectedResultChecklist = manualCase.expectedResults.map((item, index) => `R${index + 1}: ${item}`);
  const requiredOutcomeChecklist = requiredOutcomeNotes.map((item, index) => `Q${index + 1}: ${item}`);
  assert.deepEqual(queueCase.requiredEvidenceChecklist, requiredEvidenceChecklist, `${manualCase.id} queue E prompts must match plan`);
  assert.deepEqual(queueCase.requiredStepChecklist, requiredStepChecklist, `${manualCase.id} queue S prompts must match plan`);
  assert.deepEqual(queueCase.expectedResultChecklist, expectedResultChecklist, `${manualCase.id} queue R prompts must match plan`);

  for (const [index, item] of manualCase.requiredEvidence.entries()) {
    assert(todoLineIncludes(templateText, `E${index + 1}`, item), `${manualCase.id} notes template missing E${index + 1}: ${item}`);
  }
  for (const [index, item] of manualCase.steps.entries()) {
    assert(todoLineIncludes(templateText, `S${index + 1}`, item), `${manualCase.id} notes template missing S${index + 1}: ${item}`);
  }
  for (const [index, item] of manualCase.expectedResults.entries()) {
    assert(todoLineIncludes(templateText, `R${index + 1}`, item), `${manualCase.id} notes template missing R${index + 1}: ${item}`);
  }
  for (const [index, item] of requiredOutcomeNotes.entries()) {
    assert(todoLineIncludes(templateText, `Q${index + 1}`, item), `${manualCase.id} notes template missing Q${index + 1}: ${item}`);
  }

  return {
    id: manualCase.id,
    notesTemplate,
    completionBlockerReferenceCount: queueCase.completionBlockersCoveredWhenPassed.length,
    fixtureCount: expectedFixtureDetails.length,
    captureCommandCount: queueCase.allCaptureCommands.length,
    expectedArtifactPromptCount: queueCase.captureEvidenceManifest.reduce(
      (total, entry) => total + entry.expectedArtifacts.length,
      0,
    ),
    requiredEvidenceCount: requiredEvidenceChecklist.length,
    requiredStepCount: requiredStepChecklist.length,
    expectedResultCount: expectedResultChecklist.length,
    requiredOutcomeNoteCount: requiredOutcomeChecklist.length,
    readyForResultEntry: queueCase.readyForResultEntry,
    candidateCheckStatus: "blocked_missing_evidence_files",
    candidateBlockedWhileCaseReports: queueCase.readyForResultEntry,
    candidateCheckBlockedReason,
    canonicalNotesFile: queueCase.resultEntry.canonicalNotesFile,
    suggestedCandidateFile: queueCase.resultEntry.suggestedCandidateFile,
    candidateInitializationCommand: queueCase.resultEntry.initializationCommand,
    candidateReadinessCommand: queueCase.resultEntry.readinessCommand,
    candidateApplyCommand: queueCase.resultEntry.applyCommand,
    resultEntryEvidenceCount: queueCase.resultEntry.evidenceToList.length,
    reviewedEvidenceTodoPromptCount: extractReviewedEvidenceTodoPaths(templateText).length,
    resultEntryQueueArtifactEvidenceCount: queueCase.resultEntry.queueArtifactEvidence.length,
  };
});

const totals = {
  caseCount: caseResults.length,
  fixtureCount: caseResults.reduce((total, result) => total + result.fixtureCount, 0),
  completionBlockerReferenceCount: caseResults.reduce(
    (total, result) => total + result.completionBlockerReferenceCount,
    0,
  ),
  captureCommandCount: caseResults.reduce((total, result) => total + result.captureCommandCount, 0),
  expectedArtifactPromptCount: caseResults.reduce((total, result) => total + result.expectedArtifactPromptCount, 0),
  requiredEvidenceCount: caseResults.reduce((total, result) => total + result.requiredEvidenceCount, 0),
  requiredStepCount: caseResults.reduce((total, result) => total + result.requiredStepCount, 0),
  expectedResultCount: caseResults.reduce((total, result) => total + result.expectedResultCount, 0),
  requiredOutcomeNoteCount: caseResults.reduce((total, result) => total + result.requiredOutcomeNoteCount, 0),
  resultEntryEvidenceCount: caseResults.reduce((total, result) => total + result.resultEntryEvidenceCount, 0),
  reviewedEvidenceTodoPromptCount: caseResults.reduce((total, result) => total + result.reviewedEvidenceTodoPromptCount, 0),
  resultEntryQueueArtifactEvidenceCount: caseResults.reduce(
    (total, result) => total + result.resultEntryQueueArtifactEvidenceCount,
    0,
  ),
};

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  plan: "docs/test-cases/manual-native-plan.json",
  manualPlanReport: manualPlanReportGate,
  templateSource: "docs/test-cases/native-case-evidence-capture-report.json",
  draftSource: "docs/test-cases/native-manual-result-draft-report.json",
  queueSource: "docs/test-cases/native-manual-execution-queue-report.json",
  totals,
  cases: caseResults,
  resultEntryCompletionBoundary: nativeManualResultEntryCompletionBoundary,
  limitation:
    "This verifier checks native/manual notes template coverage against the plan, draft prompts, and execution queue. It does not execute native picker, document-picker, share-sheet, gesture, responsiveness, visual-review, or adb capture workflows, and notes templates remain prompts rather than completion evidence.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native notes template verification passed: ${caseResults.length} templates checked.`);
