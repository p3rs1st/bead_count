import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { acquireNativeManualMutationLock } from "./nativeManualMutationLock";
import { nativeManualCompletionBlockedUntil } from "./nativeManualCompletionBoundary";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type QueueReport = {
  caseQueue: Array<{
    id: string;
    captureEvidenceManifest: Array<{
      command: string;
      label: string;
      expectedArtifacts: string[];
      presentArtifacts: string[];
      missingArtifacts: string[];
      ready: boolean;
    }>;
    captureEvidenceManifestSummary: {
      presentArtifactCount: number;
      missingArtifactCount: number;
    };
  }>;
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
  captureEvidenceManifestSummary: {
    presentArtifactCount: number;
    missingArtifactCount: number;
  };
  nextActions: Array<{
    id: string;
    captureEvidenceManifest: Array<{
      command: string;
      label: string;
      expectedArtifacts: string[];
      presentArtifacts: string[];
      missingArtifacts: string[];
      ready: boolean;
    }>;
    captureEvidenceManifestSummary: {
      presentArtifactCount: number;
      missingArtifactCount: number;
    };
  }>;
};

type DraftReport = {
  evidenceCounts: Record<string, number>;
  evidence: Record<string, string[]>;
  captureCommands: Record<string, string[]>;
};

type EvidenceGapsReport = {
  totals: {
    draftEvidence: number;
    missingEvidence: number;
  };
  caseGaps: Array<{
    id: string;
    draftEvidenceCount: number;
    missingEvidenceCount: number;
    missingEvidence: Array<{
      path: string;
      kind: string;
    }>;
    missingEvidenceRecoveryInstructions: Array<{
      path: string;
      kind: string;
      action: "wait_for_real_native_execution";
      notesTemplate: string;
      canonicalNotesFile: string;
      nextCaptureCommand: string;
      rule: string;
    }>;
    nextCaptureCommand: string;
    notesTemplate: string;
    readyForResultEntry: string;
    candidateCheckStatus: string;
    candidateBlockedWhileCaseReports: string;
    candidateCheckBlockedReason: string;
  }>;
};

type HandoffReport = {
  evidenceGaps: {
    missingEvidence: number;
  };
  caseHandoff: Array<{
    id: string;
    draftEvidenceCount: number;
    draftCaptureCommands: string[];
  }>;
};

type QueueRunResult = {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue-negative-report.json");
const QUEUE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue-report.json");
const QUEUE_CHECKLIST_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue.md");
const CANDIDATE_SKELETON_PATH = path.join(process.cwd(), nativeManualResultArtifacts.completedCandidateSkeleton);
const DRAFT_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-draft-report.json");
const EVIDENCE_GAPS_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-evidence-gaps-report.json");
const HANDOFF_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-handoff-report.json");
const releaseMutationLock = acquireNativeManualMutationLock("verify-native-manual-execution-queue-negative");
const sourceSnapshotPaths = [
  "scripts/verify-native-manual-execution-queue-negative.ts",
  "scripts/nativeManualMutationLock.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/verify-native-manual-execution-queue.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/native-manual-result-draft-report.json",
  "docs/test-cases/native-manual-evidence-gaps-report.json",
  "docs/test-cases/native-manual-handoff-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  nativeManualResultArtifacts.completedCandidateSkeleton,
] as const;

const sha256Path = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const sha256File = (relativePath: string) => sha256Path(path.join(process.cwd(), relativePath));
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const writeJson = (filePath: string, value: unknown) => writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
const commandTail = (value: string) => {
  const lines = value.trim().split(/\r?\n/).filter(Boolean);
  return lines.length <= 24 ? lines : [...lines.slice(0, 8), "...", ...lines.slice(-15)];
};
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const originalQueueReportText = readFileSync(QUEUE_REPORT_PATH, "utf8");
const originalQueueChecklistText = readFileSync(QUEUE_CHECKLIST_PATH, "utf8");
const originalCandidateSkeletonText = readFileSync(CANDIDATE_SKELETON_PATH, "utf8");
const originalDraftReportText = readFileSync(DRAFT_REPORT_PATH, "utf8");
const originalEvidenceGapsReportText = readFileSync(EVIDENCE_GAPS_REPORT_PATH, "utf8");
const originalHandoffReportText = readFileSync(HANDOFF_REPORT_PATH, "utf8");
const originalHashes = {
  queueReport: sha256Path(QUEUE_REPORT_PATH),
  queueChecklist: sha256Path(QUEUE_CHECKLIST_PATH),
  candidateSkeleton: sha256Path(CANDIDATE_SKELETON_PATH),
  draftReport: sha256Path(DRAFT_REPORT_PATH),
  evidenceGapsReport: sha256Path(EVIDENCE_GAPS_REPORT_PATH),
  handoffReport: sha256Path(HANDOFF_REPORT_PATH),
};

const queueReportBefore = JSON.parse(originalQueueReportText) as QueueReport;
const selectedCase = queueReportBefore.caseQueue.find((queueCase) => queueCase.captureEvidenceManifest.length > 0);
assert(selectedCase, "native manual execution queue negative verifier requires at least one queued case");
const selectedEntry = selectedCase.captureEvidenceManifest[0];
assert(selectedEntry, "native manual execution queue negative verifier requires at least one capture manifest entry");
const mediaArtifact = selectedEntry.expectedArtifacts.find((artifact) => artifact.endsWith(".png") || artifact.endsWith(".mp4"));
assert(mediaArtifact, "native manual execution queue negative verifier requires a media artifact stem");
const uiHierarchyStatusArtifact = selectedEntry.expectedArtifacts.find((artifact) => artifact.endsWith("-ui-hierarchy-status.txt"));
assert(uiHierarchyStatusArtifact, "native manual execution queue negative verifier requires a UI hierarchy status artifact");
const emptyArtifact = mediaArtifact.replace(/\.(png|mp4)$/i, "-empty-artifact-status.txt");
assert(emptyArtifact !== mediaArtifact, "empty artifact path must be distinct from the selected media artifact");
const emptyArtifactPath = path.join(process.cwd(), emptyArtifact);
assert(!existsSync(emptyArtifactPath), `empty-artifact negative verifier must not overwrite existing evidence: ${emptyArtifact}`);

const draftReport = JSON.parse(originalDraftReportText) as DraftReport;
const evidenceGapsReport = JSON.parse(originalEvidenceGapsReportText) as EvidenceGapsReport;
const handoffReport = JSON.parse(originalHandoffReportText) as HandoffReport;
const draftEvidence = draftReport.evidence[selectedCase.id];
assert(draftEvidence, `${selectedCase.id} draft evidence is missing`);
assert(!draftEvidence.includes(emptyArtifact), `${selectedCase.id} draft evidence already includes empty artifact`);
draftEvidence.push(emptyArtifact);
draftReport.evidenceCounts[selectedCase.id] += 1;
const caseGap = evidenceGapsReport.caseGaps.find((gap) => gap.id === selectedCase.id);
assert(caseGap, `${selectedCase.id} evidence gap is missing`);
caseGap.draftEvidenceCount += 1;
caseGap.missingEvidenceCount += 1;
caseGap.missingEvidence.push({ path: emptyArtifact, kind: "status" });
const canonicalNotesFile = caseGap.notesTemplate.replace("-notes.template.txt", "-notes.txt");
caseGap.missingEvidenceRecoveryInstructions.push({
  path: emptyArtifact,
  kind: "status",
  action: "wait_for_real_native_execution",
  notesTemplate: caseGap.notesTemplate,
  canonicalNotesFile,
  nextCaptureCommand: caseGap.nextCaptureCommand,
  rule:
    `Do not pre-create ${emptyArtifact}. After the native case runs on a real device or stable simulator, ` +
    `copy ${caseGap.notesTemplate} to ${canonicalNotesFile}, replace every TODO with observed results, and list only ` +
    `the canonical notes file in completed-candidate evidence.`,
});
caseGap.readyForResultEntry = "missing_evidence_files";
caseGap.candidateBlockedWhileCaseReports = caseGap.readyForResultEntry;
evidenceGapsReport.totals.draftEvidence += 1;
evidenceGapsReport.totals.missingEvidence += 1;
const handoffCase = handoffReport.caseHandoff.find((handoff) => handoff.id === selectedCase.id);
assert(handoffCase, `${selectedCase.id} handoff entry is missing`);
handoffCase.draftEvidenceCount += 1;
handoffReport.evidenceGaps.missingEvidence += 1;

let queueResult: QueueRunResult | undefined;
let missingManifestResult: QueueRunResult | undefined;
let duplicateCommandResult: QueueRunResult | undefined;
let malformedLabelResult: QueueRunResult | undefined;
try {
  writeJson(DRAFT_REPORT_PATH, draftReport);
  writeJson(EVIDENCE_GAPS_REPORT_PATH, evidenceGapsReport);
  writeJson(HANDOFF_REPORT_PATH, handoffReport);
  mkdirSync(path.dirname(emptyArtifactPath), { recursive: true });
  writeFileSync(emptyArtifactPath, "");
  assert.equal(statSync(emptyArtifactPath).size, 0, "negative verifier fixture must be a zero-byte artifact");

  queueResult = spawnSync("npm", ["run", "test:native-manual-execution-queue"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(
    queueResult.status,
    0,
    `native manual execution queue failed with an empty artifact fixture:\n${queueResult.stderr}`,
  );

  const negativeQueueReport = readJson<QueueReport>(QUEUE_REPORT_PATH);
  const negativeCase = negativeQueueReport.caseQueue.find((queueCase) => queueCase.id === selectedCase.id);
  const negativeNextAction = negativeQueueReport.nextActions.find((action) => action.id === selectedCase.id);
  const negativeTopEntry = negativeQueueReport.captureEvidenceManifest[selectedCase.id]?.find(
    (entry) => entry.command === selectedEntry.command,
  );
  const negativeCaseEntry = negativeCase?.captureEvidenceManifest.find((entry) => entry.command === selectedEntry.command);
  const negativeNextEntry = negativeNextAction?.captureEvidenceManifest.find((entry) => entry.command === selectedEntry.command);
  for (const [label, entry] of [
    ["top-level", negativeTopEntry],
    ["case queue", negativeCaseEntry],
    ["next action", negativeNextEntry],
  ] as const) {
    assert(entry, `negative queue report is missing ${label} capture manifest entry`);
    assert(entry.expectedArtifacts.includes(emptyArtifact), `${label} manifest must include the zero-byte expected artifact`);
    assert(!entry.presentArtifacts.includes(emptyArtifact), `${label} manifest must not count a zero-byte artifact as present`);
    assert(entry.missingArtifacts.includes(emptyArtifact), `${label} manifest must keep a zero-byte artifact in missingArtifacts`);
    assert.equal(entry.ready, false, `${label} manifest must not be ready with a zero-byte artifact`);
  }
  assert.equal(
    negativeQueueReport.captureEvidenceManifestSummary.presentArtifactCount,
    queueReportBefore.captureEvidenceManifestSummary.presentArtifactCount,
    "zero-byte artifact must not increase the top-level present artifact count",
  );
  assert.equal(
    negativeQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
    queueReportBefore.captureEvidenceManifestSummary.missingArtifactCount + 1,
    "zero-byte artifact must increase the top-level missing artifact count",
  );
  assert.equal(
    negativeCase?.captureEvidenceManifestSummary.presentArtifactCount,
    selectedCase.captureEvidenceManifestSummary.presentArtifactCount,
    "zero-byte artifact must not increase the case present artifact count",
  );
  assert.equal(
    negativeCase?.captureEvidenceManifestSummary.missingArtifactCount,
    selectedCase.captureEvidenceManifestSummary.missingArtifactCount + 1,
    "zero-byte artifact must increase the case missing artifact count",
  );
} finally {
  writeFileSync(QUEUE_REPORT_PATH, originalQueueReportText);
  writeFileSync(QUEUE_CHECKLIST_PATH, originalQueueChecklistText);
  writeFileSync(CANDIDATE_SKELETON_PATH, originalCandidateSkeletonText);
  writeFileSync(DRAFT_REPORT_PATH, originalDraftReportText);
  writeFileSync(EVIDENCE_GAPS_REPORT_PATH, originalEvidenceGapsReportText);
  writeFileSync(HANDOFF_REPORT_PATH, originalHandoffReportText);
  rmSync(emptyArtifactPath, { force: true });
}

const missingManifestDraftReport = JSON.parse(originalDraftReportText) as DraftReport;
const missingManifestEvidenceGapsReport = JSON.parse(originalEvidenceGapsReportText) as EvidenceGapsReport;
const missingManifestHandoffReport = JSON.parse(originalHandoffReportText) as HandoffReport;
const missingManifestDraftEvidence = missingManifestDraftReport.evidence[selectedCase.id];
assert(missingManifestDraftEvidence, `${selectedCase.id} draft evidence is missing for manifest negative case`);
const removedDraftEvidence = missingManifestDraftEvidence.filter((artifact) => artifact !== uiHierarchyStatusArtifact);
assert.equal(
  removedDraftEvidence.length,
  missingManifestDraftEvidence.length - 1,
  `${selectedCase.id} draft evidence must include ${uiHierarchyStatusArtifact}`,
);
missingManifestDraftReport.evidence[selectedCase.id] = removedDraftEvidence;
missingManifestDraftReport.evidenceCounts[selectedCase.id] -= 1;

const missingManifestCaseGap = missingManifestEvidenceGapsReport.caseGaps.find((gap) => gap.id === selectedCase.id);
assert(missingManifestCaseGap, `${selectedCase.id} evidence gap is missing for manifest negative case`);
missingManifestCaseGap.draftEvidenceCount -= 1;
const removedMissingEvidence = missingManifestCaseGap.missingEvidence.filter((evidence) => evidence.path !== uiHierarchyStatusArtifact);
const removedMissingEvidenceCount = missingManifestCaseGap.missingEvidence.length - removedMissingEvidence.length;
if (removedMissingEvidenceCount > 0) {
  missingManifestCaseGap.missingEvidence = removedMissingEvidence;
  missingManifestCaseGap.missingEvidenceRecoveryInstructions =
    missingManifestCaseGap.missingEvidenceRecoveryInstructions.filter((instruction) => instruction.path !== uiHierarchyStatusArtifact);
  missingManifestCaseGap.missingEvidenceCount -= removedMissingEvidenceCount;
  missingManifestEvidenceGapsReport.totals.missingEvidence -= removedMissingEvidenceCount;
}
missingManifestEvidenceGapsReport.totals.draftEvidence -= 1;

const missingManifestHandoffCase = missingManifestHandoffReport.caseHandoff.find((handoff) => handoff.id === selectedCase.id);
assert(missingManifestHandoffCase, `${selectedCase.id} handoff entry is missing for manifest negative case`);
missingManifestHandoffCase.draftEvidenceCount -= 1;
if (removedMissingEvidenceCount > 0) {
  missingManifestHandoffReport.evidenceGaps.missingEvidence -= removedMissingEvidenceCount;
}

try {
  writeJson(DRAFT_REPORT_PATH, missingManifestDraftReport);
  writeJson(EVIDENCE_GAPS_REPORT_PATH, missingManifestEvidenceGapsReport);
  writeJson(HANDOFF_REPORT_PATH, missingManifestHandoffReport);

  missingManifestResult = spawnSync("npm", ["run", "test:native-manual-execution-queue"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
  });
  assert.notEqual(
    missingManifestResult.status,
    0,
    "native manual execution queue must fail when a capture manifest omits the UI hierarchy status artifact",
  );
  assert(
    /capture manifest must include (media, status, UI XML, and UI status artifacts|UI hierarchy status evidence)/.test(
      missingManifestResult.stderr,
    ),
    `missing-manifest negative case must fail on a capture manifest completeness assertion:\n${missingManifestResult.stderr}`,
  );
} finally {
  writeFileSync(QUEUE_REPORT_PATH, originalQueueReportText);
  writeFileSync(QUEUE_CHECKLIST_PATH, originalQueueChecklistText);
  writeFileSync(CANDIDATE_SKELETON_PATH, originalCandidateSkeletonText);
  writeFileSync(DRAFT_REPORT_PATH, originalDraftReportText);
  writeFileSync(EVIDENCE_GAPS_REPORT_PATH, originalEvidenceGapsReportText);
  writeFileSync(HANDOFF_REPORT_PATH, originalHandoffReportText);
}

const duplicateCommandDraftReport = JSON.parse(originalDraftReportText) as DraftReport;
const duplicateCommandHandoffReport = JSON.parse(originalHandoffReportText) as HandoffReport;
const duplicateDraftCommands = duplicateCommandDraftReport.captureCommands[selectedCase.id];
assert(duplicateDraftCommands, `${selectedCase.id} draft capture commands are missing for duplicate-command negative case`);
assert(
  duplicateDraftCommands.includes(selectedEntry.command),
  `${selectedCase.id} draft capture commands must include selected command for duplicate-command negative case`,
);
duplicateDraftCommands.push(selectedEntry.command);
const duplicateCommandHandoffCase = duplicateCommandHandoffReport.caseHandoff.find((handoff) => handoff.id === selectedCase.id);
assert(duplicateCommandHandoffCase, `${selectedCase.id} handoff entry is missing for duplicate-command negative case`);
assert(
  duplicateCommandHandoffCase.draftCaptureCommands.includes(selectedEntry.command),
  `${selectedCase.id} handoff capture commands must include selected command for duplicate-command negative case`,
);
duplicateCommandHandoffCase.draftCaptureCommands.push(selectedEntry.command);

try {
  writeJson(DRAFT_REPORT_PATH, duplicateCommandDraftReport);
  writeJson(HANDOFF_REPORT_PATH, duplicateCommandHandoffReport);

  duplicateCommandResult = spawnSync("npm", ["run", "test:native-manual-execution-queue"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
  });
  assert.notEqual(
    duplicateCommandResult.status,
    0,
    "native manual execution queue must fail when upstream draft and handoff reports contain a duplicate capture command",
  );
  assert.equal(
    duplicateCommandResult.status,
    1,
    `duplicate-command negative case must fail with exit code 1:\n${duplicateCommandResult.stderr}`,
  );
  assert(
    /native\/manual capture commands must not contain duplicates/.test(duplicateCommandResult.stderr),
    `duplicate-command negative case must fail on capture command uniqueness:\n${duplicateCommandResult.stderr}`,
  );
} finally {
  writeFileSync(QUEUE_REPORT_PATH, originalQueueReportText);
  writeFileSync(QUEUE_CHECKLIST_PATH, originalQueueChecklistText);
  writeFileSync(CANDIDATE_SKELETON_PATH, originalCandidateSkeletonText);
  writeFileSync(DRAFT_REPORT_PATH, originalDraftReportText);
  writeFileSync(EVIDENCE_GAPS_REPORT_PATH, originalEvidenceGapsReportText);
  writeFileSync(HANDOFF_REPORT_PATH, originalHandoffReportText);
}

const malformedLabelDraftReport = JSON.parse(originalDraftReportText) as DraftReport;
const malformedLabelEvidenceGapsReport = JSON.parse(originalEvidenceGapsReportText) as EvidenceGapsReport;
const malformedLabelHandoffReport = JSON.parse(originalHandoffReportText) as HandoffReport;
const malformedLabel = `${selectedEntry.label}!`;
const malformedCommand = selectedEntry.command.replace(`CAPTURE_LABEL=${selectedEntry.label}`, `CAPTURE_LABEL=${malformedLabel}`);
assert.notEqual(malformedCommand, selectedEntry.command, "malformed-label negative case must mutate the selected capture command");
const malformedLabelDraftCommands = malformedLabelDraftReport.captureCommands[selectedCase.id];
assert(malformedLabelDraftCommands, `${selectedCase.id} draft capture commands are missing for malformed-label negative case`);
assert(
  malformedLabelDraftCommands.includes(selectedEntry.command),
  `${selectedCase.id} draft capture commands must include selected command for malformed-label negative case`,
);
malformedLabelDraftReport.captureCommands[selectedCase.id] = malformedLabelDraftCommands.map((command) =>
  command === selectedEntry.command ? malformedCommand : command,
);
const malformedLabelCaseGap = malformedLabelEvidenceGapsReport.caseGaps.find((gap) => gap.id === selectedCase.id);
assert(malformedLabelCaseGap, `${selectedCase.id} evidence gap is missing for malformed-label negative case`);
if (malformedLabelCaseGap.nextCaptureCommand === selectedEntry.command) {
  malformedLabelCaseGap.nextCaptureCommand = malformedCommand;
}
const malformedLabelHandoffCase = malformedLabelHandoffReport.caseHandoff.find((handoff) => handoff.id === selectedCase.id);
assert(malformedLabelHandoffCase, `${selectedCase.id} handoff entry is missing for malformed-label negative case`);
assert(
  malformedLabelHandoffCase.draftCaptureCommands.includes(selectedEntry.command),
  `${selectedCase.id} handoff capture commands must include selected command for malformed-label negative case`,
);
malformedLabelHandoffCase.draftCaptureCommands = malformedLabelHandoffCase.draftCaptureCommands.map((command) =>
  command === selectedEntry.command ? malformedCommand : command,
);

try {
  writeJson(DRAFT_REPORT_PATH, malformedLabelDraftReport);
  writeJson(EVIDENCE_GAPS_REPORT_PATH, malformedLabelEvidenceGapsReport);
  writeJson(HANDOFF_REPORT_PATH, malformedLabelHandoffReport);

  malformedLabelResult = spawnSync("npm", ["run", "test:native-manual-execution-queue"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
  });
  assert.notEqual(
    malformedLabelResult.status,
    0,
    "native manual execution queue must fail when upstream draft and handoff reports contain a malformed capture label",
  );
  assert.equal(
    malformedLabelResult.status,
    1,
    `malformed-label negative case must fail with exit code 1:\n${malformedLabelResult.stderr}`,
  );
  assert(
    /capture command CAPTURE_LABEL must be a simple queue value/.test(malformedLabelResult.stderr) &&
      malformedLabelResult.stderr.includes(`CAPTURE_LABEL=${malformedLabel}`),
    `malformed-label negative case must fail on capture label validation:\n${malformedLabelResult.stderr}`,
  );
} finally {
  writeFileSync(QUEUE_REPORT_PATH, originalQueueReportText);
  writeFileSync(QUEUE_CHECKLIST_PATH, originalQueueChecklistText);
  writeFileSync(CANDIDATE_SKELETON_PATH, originalCandidateSkeletonText);
  writeFileSync(DRAFT_REPORT_PATH, originalDraftReportText);
  writeFileSync(EVIDENCE_GAPS_REPORT_PATH, originalEvidenceGapsReportText);
  writeFileSync(HANDOFF_REPORT_PATH, originalHandoffReportText);
}

const restoredHashes = {
  queueReport: sha256Path(QUEUE_REPORT_PATH),
  queueChecklist: sha256Path(QUEUE_CHECKLIST_PATH),
  candidateSkeleton: sha256Path(CANDIDATE_SKELETON_PATH),
  draftReport: sha256Path(DRAFT_REPORT_PATH),
  evidenceGapsReport: sha256Path(EVIDENCE_GAPS_REPORT_PATH),
  handoffReport: sha256Path(HANDOFF_REPORT_PATH),
};
assert.deepEqual(restoredHashes, originalHashes, "native manual execution queue negative verifier must restore all edited inputs and queue outputs");
assert(!existsSync(emptyArtifactPath), "native manual execution queue negative verifier must remove the zero-byte fixture");

const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  caseId: selectedCase.id,
  captureLabel: selectedEntry.label,
  emptyArtifact,
  missingManifestArtifact: uiHierarchyStatusArtifact,
  command: selectedEntry.command,
  queueRun: {
    exitCode: queueResult?.status ?? null,
    signal: queueResult?.signal ?? null,
    stdoutTail: commandTail(queueResult?.stdout ?? ""),
    stderrTail: commandTail(queueResult?.stderr ?? ""),
  },
  missingManifestRun: {
    exitCode: missingManifestResult?.status ?? null,
    signal: missingManifestResult?.signal ?? null,
    stdoutTail: commandTail(missingManifestResult?.stdout ?? ""),
    stderrTail: commandTail(missingManifestResult?.stderr ?? ""),
  },
  duplicateCommandRun: {
    exitCode: duplicateCommandResult?.status ?? null,
    signal: duplicateCommandResult?.signal ?? null,
    stdoutTail: commandTail(duplicateCommandResult?.stdout ?? ""),
    stderrTail: commandTail(duplicateCommandResult?.stderr ?? ""),
  },
  malformedLabelRun: {
    command: malformedCommand,
    label: malformedLabel,
    exitCode: malformedLabelResult?.status ?? null,
    signal: malformedLabelResult?.signal ?? null,
    stdoutTail: commandTail(malformedLabelResult?.stdout ?? ""),
    stderrTail: commandTail(malformedLabelResult?.stderr ?? ""),
  },
  preservedReports: restoredHashes,
  assertions: [
    "a zero-byte expected capture artifact remains in missingArtifacts",
    "a zero-byte expected capture artifact is not counted in presentArtifacts",
    "top-level, case queue, and next-action capture manifests all preserve the non-empty artifact rule",
    "a capture manifest missing its UI hierarchy status artifact fails queue generation on manifest completeness",
    "duplicated upstream capture commands fail queue generation on command uniqueness",
    "malformed upstream capture labels fail queue generation before result entry",
    "temporary queue inputs, queue outputs, and the zero-byte fixture are restored before this report is written",
  ],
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
    "This negative verifier mutates queue input reports only inside temporary try/finally blocks to prove zero-byte capture artifacts are not accepted as present evidence, incomplete capture manifests fail queue generation, duplicated upstream capture commands are rejected before result entry, and malformed upstream capture labels are rejected before result entry. It does not execute native picker, document-picker, share-sheet, gesture, responsiveness, visual-review, or adb capture workflows.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report), null, 2)}\n`);
console.log(`Native manual execution queue negative verification passed: zero-byte artifact remained missing for ${selectedCase.id}.`);
