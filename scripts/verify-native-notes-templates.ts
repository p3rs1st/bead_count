import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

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
  }>;
  limitation: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-notes-template-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-native-notes-templates.ts",
  "scripts/capture-native-case-evidence.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/native-manual-prompts.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/native-case-evidence-capture-report.json",
  "docs/test-cases/native-manual-result-draft-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
] as const;

const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const readJson = <T>(relativePath: string) => JSON.parse(readText(relativePath)) as T;
const fileExists = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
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
const captureReport = readJson<NativeCaseEvidenceCaptureReport>("docs/test-cases/native-case-evidence-capture-report.json");
const draftReport = readJson<NativeManualDraftReport>("docs/test-cases/native-manual-result-draft-report.json");
const queueReport = readJson<NativeManualExecutionQueueReport>("docs/test-cases/native-manual-execution-queue-report.json");

const requiredCases = plan.cases.filter((manualCase) => manualCase.required);
const requiredCaseIds = requiredCases.map((manualCase) => manualCase.id);
assert(requiredCaseIds.length > 0, "native notes template verification requires manual cases");
assertUnique("native notes template case ids", requiredCaseIds);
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
  assert(templateText.includes("Representative capture command:"), `${manualCase.id} notes template must include representative capture command guidance`);
  assert(templateText.includes("All capture commands for this case:"), `${manualCase.id} notes template must include all capture command guidance`);
  assert(templateText.includes("Expected capture artifacts by label:"), `${manualCase.id} notes template must include expected capture artifact guidance`);
  assert(templateText.includes("Required fixtures from plan:"), `${manualCase.id} notes template must include fixture guidance`);
  assert(templateText.includes("Required execution steps from plan:"), `${manualCase.id} notes template must include step guidance`);
  assert(templateText.includes("Expected results from plan:"), `${manualCase.id} notes template must include expected-result guidance`);
  assert(templateText.includes("Required evidence from plan:"), `${manualCase.id} notes template must include evidence guidance`);
  assert(templateText.includes("Required outcome notes:"), `${manualCase.id} notes template must include outcome guidance`);
  assert(templateText.includes("Observations:"), `${manualCase.id} notes template must include observation guidance`);
  assert(templateText.includes("ISO timestamp"), `${manualCase.id} notes template must request timestamp`);
  assert(templateText.includes("Android OS version"), `${manualCase.id} notes template must request Android OS`);
  assert(templateText.includes("SDK level"), `${manualCase.id} notes template must request SDK level`);
  assert(templateText.includes("adb serial"), `${manualCase.id} notes template must request adb serial`);
  assert(templateText.includes("app package com.anonymous.bead_count"), `${manualCase.id} notes template must request app package`);
  assert(templateText.includes("App build/source revision:"), `${manualCase.id} notes template must request build/source revision`);
  assert(templateText.includes("App source fingerprint:"), `${manualCase.id} notes template must request app fingerprint`);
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
  };
});

const totals = {
  caseCount: caseResults.length,
  fixtureCount: caseResults.reduce((total, result) => total + result.fixtureCount, 0),
  captureCommandCount: caseResults.reduce((total, result) => total + result.captureCommandCount, 0),
  expectedArtifactPromptCount: caseResults.reduce((total, result) => total + result.expectedArtifactPromptCount, 0),
  requiredEvidenceCount: caseResults.reduce((total, result) => total + result.requiredEvidenceCount, 0),
  requiredStepCount: caseResults.reduce((total, result) => total + result.requiredStepCount, 0),
  expectedResultCount: caseResults.reduce((total, result) => total + result.expectedResultCount, 0),
  requiredOutcomeNoteCount: caseResults.reduce((total, result) => total + result.requiredOutcomeNoteCount, 0),
};

const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  plan: "docs/test-cases/manual-native-plan.json",
  templateSource: "docs/test-cases/native-case-evidence-capture-report.json",
  draftSource: "docs/test-cases/native-manual-result-draft-report.json",
  queueSource: "docs/test-cases/native-manual-execution-queue-report.json",
  totals,
  cases: caseResults,
  limitation:
    "This verifier checks native/manual notes template coverage against the plan, draft prompts, and execution queue. It does not execute native picker, document-picker, share-sheet, gesture, responsiveness, visual-review, or adb capture workflows, and notes templates remain prompts rather than completion evidence.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native notes template verification passed: ${caseResults.length} templates checked.`);
