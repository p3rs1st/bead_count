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
  captureCommands: string[];
  canonicalNotesFile: string;
  readinessCommand: string;
  applyCommand: string;
  readyForResultEntryStatuses: string[];
  candidateCheckStatuses: string[];
  candidateBlockedWhileCaseReports: string[];
  blockedUntil: string;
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
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const COMPLETION_AUDIT_PATH = "docs/test-cases/completion-audit-report.json";
const OUTPUT_JSON_PATH = path.join(ARTIFACT_DIR, "native-manual-blocker-action-matrix.json");
const OUTPUT_MARKDOWN_PATH = path.join(ARTIFACT_DIR, "native-manual-blocker-action-matrix.md");
const sourceSnapshotPaths = [
  "scripts/verify-native-manual-blocker-action-matrix.ts",
  "scripts/stableGeneratedReport.ts",
  COMPLETION_AUDIT_PATH,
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

const completionAudit = readJson<CompletionAuditReport>(COMPLETION_AUDIT_PATH);
const matrix = completionAudit.nativeManualBlockerActionMatrix;
const finalizationSummary = completionAudit.nativeManualFinalizationSequenceAudit.commandSequenceSummary;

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
const uniqueCaptureCommands = [...new Set(matrix.rows.flatMap((row) => row.cases.map((manualCase) => manualCase.firstMissingCaptureCommand)))];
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
  const canonicalNotesFiles = uniqueSorted(casesForCase.map((manualCase) => manualCase.canonicalNotesFile));
  const readinessCommands = uniqueSorted(casesForCase.map((manualCase) => manualCase.readinessCommand));
  const applyCommands = uniqueSorted(casesForCase.map((manualCase) => manualCase.applyCommand));
  const blockedUntilValues = uniqueSorted(rowsForCase.map((row) => row.blockedUntil));

  assert.equal(canonicalNotesFiles.length, 1, `${caseId} must have exactly one canonical notes file`);
  assert.equal(readinessCommands.length, 1, `${caseId} must have exactly one readiness command`);
  assert.equal(applyCommands.length, 1, `${caseId} must have exactly one apply command`);
  assert.equal(blockedUntilValues.length, 1, `${caseId} must have exactly one blocked-until boundary`);

  return {
    caseId,
    blockerRequirements: uniqueSorted(rowsForCase.map((row) => row.requirement)),
    captureCommands: uniqueSorted(casesForCase.map((manualCase) => manualCase.firstMissingCaptureCommand)),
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
  nativeCaseActionIndex.reduce((total, entry) => total + entry.captureCommands.length, 0),
  matrix.uniqueCaptureCommandCount,
  "native case action index capture command count must match the matrix",
);

for (const row of matrix.rows) {
  assert.equal(row.gateClosed, true, `${row.requirement} must remain gate-closed until real native evidence exists`);
  assert.equal(row.caseCount, row.cases.length, `${row.requirement} case count mismatch`);
  assert.equal(row.blockedCaseCount + row.readyCaseCount, row.caseCount, `${row.requirement} case status counts must add up`);
  assert.deepEqual(row.nativeCaseIds, row.cases.map((manualCase) => manualCase.caseId), `${row.requirement} case order mismatch`);
  assert(row.firstBlockedCaseId !== "None", `${row.requirement} must expose a first blocked case`);
  assert.equal(row.firstCaptureCommand, row.cases[0].firstMissingCaptureCommand, `${row.requirement} first capture mismatch`);
  assert(row.blockedUntil.includes("zero-blocker completion audit"), `${row.requirement} must name final audit boundary`);
  assert.equal(row.finalizationCommandCount, matrix.finalizationCommandCount, `${row.requirement} finalization count mismatch`);
  assert.equal(row.finalizationFirstCommand, matrix.finalizationFirstCommand, `${row.requirement} finalization first command mismatch`);
  assert.equal(row.finalizationLastCommand, matrix.finalizationLastCommand, `${row.requirement} finalization last command mismatch`);
  for (const manualCase of row.cases) {
    assert(
      manualCase.completionBlockersCoveredWhenPassed.includes(row.requirement),
      `${manualCase.caseId} must list ${row.requirement} as covered when passed`,
    );
    assert(manualCase.firstMissingCaptureCommand.startsWith(`CASE_ID=${manualCase.caseId} `));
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
  completionBoundary: {
    isCompletionEvidence: false,
    reason:
      "This standalone matrix only extracts command guidance from the completion audit. It does not execute native/manual workflows or replace real device evidence.",
  },
};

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
  `- Finalization commands: ${matrix.finalizationCommandCount}`,
  `- First finalization command: \`${matrix.finalizationFirstCommand}\``,
  `- Last finalization command: \`${matrix.finalizationLastCommand}\``,
  "",
  "## Finalization Commands",
  "",
  formatCommandSequence(matrix.finalizationOrderedCommands),
  "",
  "## Native Case Action Index",
  "",
  ...nativeCaseActionIndex.flatMap((entry) => [
    `- ${entry.caseId}`,
    `  - Blocking requirements: ${entry.blockerRequirements.join("; ")}`,
    `  - Capture commands:`,
    formatNestedCommandSequence(entry.captureCommands),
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
    `  - First capture: \`${row.firstCaptureCommand}\``,
    `  - Candidate readiness: \`${row.candidateReadinessCommand}\``,
    `  - Candidate apply: \`${row.candidateApplyCommand}\``,
    `  - Native cases: ${row.nativeCaseIds.join(", ")}`,
    `  - Blocked until: ${row.blockedUntil}`,
  ]),
  "",
  "## Completion Boundary",
  "",
  `- Completion evidence: ${output.completionBoundary.isCompletionEvidence}`,
  `- Reason: ${output.completionBoundary.reason}`,
  "",
].join("\n");

mkdirSync(ARTIFACT_DIR, { recursive: true });
const stableOutput = reuseGeneratedAtWhenUnchanged(OUTPUT_JSON_PATH, output);
writeFileSync(OUTPUT_JSON_PATH, `${JSON.stringify(stableOutput, null, 2)}\n`);
writeFileSync(OUTPUT_MARKDOWN_PATH, markdown.replace(output.generatedAt, stableOutput.generatedAt));
console.log(`Native manual blocker action matrix verified: ${matrix.rowCount} blocker rows, ${matrix.uniqueNativeCaseCount} native cases.`);
