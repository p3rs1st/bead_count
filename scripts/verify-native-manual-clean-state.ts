import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nativeManualCleanStateBoundary } from "./nativeManualCompletionBoundary";
import { acquireNativeManualMutationLock } from "./nativeManualMutationLock";
import { forbiddenNativeManualEvidenceFiles } from "./nativeManualProtectedArtifacts";
import { nativeManualResultArtifactCommands, nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type ReadinessReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: "not_requested" | "candidate_rejected" | "blocked_missing_queue_evidence" | "ready_for_apply";
  readyForApply: boolean;
  candidate: string | null;
  target: string;
  queue: {
    missingEvidence: number;
    captureManifestMissingArtifactCount: number;
    captureManifestInvalidArtifactCount?: number;
    queueEvidenceComplete: boolean;
    manualCasesStillRequired: boolean;
  };
  limitation: string;
};

type ApplyReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: "not_requested" | "rejected" | "applied";
  applied: boolean;
  candidate: string | null;
  target: string;
  queue: {
    missingEvidence: number;
    captureManifestMissingArtifactCount: number;
    captureManifestInvalidArtifactCount?: number;
    queueEvidenceComplete: boolean;
    manualCasesStillRequired: boolean;
  };
  limitation: string;
};

type CandidateInitReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  suggestedCandidate: string;
  defaultCandidateExists: boolean;
  limitation: string;
};

type NegativeReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  caseCount: number;
  limitation: string;
};

type ExecutionQueueReport = {
  finalizationCommands: string[];
  candidateSkeleton: {
    file: string;
    suggestedCandidateFile: string;
    liveResultFile: string;
  };
  caseQueue: Array<{
    id: string;
    resultEntry: {
      liveResultFile: string;
      draftSourceFile: string;
      candidateSkeletonFile: string;
      suggestedCandidateFile: string;
      initializationCommand: string;
      readinessCommand: string;
      applyCommand: string;
    };
  }>;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-clean-state-report.json");
const LIVE_RESULTS_RELATIVE_PATH = nativeManualResultArtifacts.liveResults;
const LIVE_RESULTS_PATH = path.join(process.cwd(), LIVE_RESULTS_RELATIVE_PATH);
const DEFAULT_CANDIDATE_PATH = path.join(process.cwd(), nativeManualResultArtifacts.completedCandidate);
const sourceSnapshotPaths = [
  "scripts/verify-native-manual-clean-state.ts",
  "scripts/nativeManualMutationLock.ts",
  "scripts/nativeManualProtectedArtifacts.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/verify-native-manual-result-candidate-init.ts",
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/verify-native-manual-result-readiness-negative.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/verify-native-manual-result-apply-negative.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-manual-result-candidate-init-report.json",
  "docs/test-cases/native-manual-result-readiness-report.json",
  "docs/test-cases/native-manual-result-readiness-negative-report.json",
  "docs/test-cases/native-manual-result-apply-report.json",
  "docs/test-cases/native-manual-result-apply-negative-report.json",
] as const;
const knownNativeManualTempEntries = [
  "docs/test-cases/.tmp-native-result-candidate-init",
  "docs/test-cases/.tmp-native-result-readiness-negative",
  "docs/test-cases/.tmp-native-result-apply-negative",
  "docs/test-cases/.tmp-manual-negative",
] as const;
const assertions = [
  "the default completed native/manual result candidate is absent",
  "known native/manual negative-verifier temporary directories are absent",
  "no docs/test-cases .tmp-* entries remain after guardrail runs",
  "no transient manual-native-results.json.tmp-* apply files remain under docs/test-cases after guardrail runs",
  "forbidden native/manual evidence files are absent until real execution creates them",
  "the protected live native/manual results file matches the tracked git HEAD copy",
  "readiness remains a no-op and not ready for apply without a tester candidate",
  "apply remains a no-op and does not update manual-native-results.json without a tester candidate",
  "candidate init, readiness negative, and apply negative guardrail reports passed before this clean-state report",
  "execution queue, candidate-init, readiness, and apply reports agree on native/manual result artifact paths and finalization commands",
] as const;
const releaseMutationLock = acquireNativeManualMutationLock("verify-native-manual-clean-state");

const sha256RepoFile = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const sha256Buffer = (buffer: Buffer) => createHash("sha256").update(buffer).digest("hex");
const repoRelative = (absolutePath: string) => path.relative(process.cwd(), absolutePath);
const readJson = <T>(relativePath: string) => JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256RepoFile(relativePath),
  }));
const entryIsResidualTemp = (entryName: string) =>
  entryName.startsWith(".tmp-") || /^manual-native-results\.json\.tmp-\d+$/.test(entryName);
const readGitHeadFile = (relativePath: string) => {
  const result = spawnSync("git", ["show", `HEAD:${relativePath}`], {
    cwd: process.cwd(),
    encoding: "buffer",
    maxBuffer: 1024 * 1024 * 4,
  });
  assert.equal(result.status, 0, `git HEAD copy must be readable for protected native/manual file: ${relativePath}`);
  return result.stdout;
};
const walkDirEntries = (directory: string): Array<{ absolutePath: string; name: string; isDirectory: boolean; isFile: boolean }> =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(directory, entry.name);
    const current = {
      absolutePath,
      name: entry.name,
      isDirectory: entry.isDirectory(),
      isFile: entry.isFile(),
    };
    if (entry.isDirectory()) {
      return [current, ...walkDirEntries(absolutePath)];
    }
    return [current];
  });

const candidateInitReport = readJson<CandidateInitReport>("docs/test-cases/native-manual-result-candidate-init-report.json");
const executionQueueReport = readJson<ExecutionQueueReport>("docs/test-cases/native-manual-execution-queue-report.json");
const readinessReport = readJson<ReadinessReport>("docs/test-cases/native-manual-result-readiness-report.json");
const readinessNegativeReport = readJson<NegativeReport>("docs/test-cases/native-manual-result-readiness-negative-report.json");
const applyReport = readJson<ApplyReport>("docs/test-cases/native-manual-result-apply-report.json");
const applyNegativeReport = readJson<NegativeReport>("docs/test-cases/native-manual-result-apply-negative-report.json");
const expectedResultEntry = {
  liveResultFile: nativeManualResultArtifacts.liveResults,
  draftSourceFile: nativeManualResultArtifacts.deviceDraft,
  candidateSkeletonFile: nativeManualResultArtifacts.completedCandidateSkeleton,
  suggestedCandidateFile: nativeManualResultArtifacts.completedCandidate,
  initializationCommand: nativeManualResultArtifactCommands.completedCandidateInit,
  readinessCommand: nativeManualResultArtifactCommands.completedCandidateReadiness,
  applyCommand: nativeManualResultArtifactCommands.completedCandidateApply,
};
const queuePathConsistencyRows = executionQueueReport.caseQueue.map((queueCase) => ({
  id: queueCase.id,
  pathsMatch: (
    queueCase.resultEntry.liveResultFile === expectedResultEntry.liveResultFile &&
    queueCase.resultEntry.draftSourceFile === expectedResultEntry.draftSourceFile &&
    queueCase.resultEntry.candidateSkeletonFile === expectedResultEntry.candidateSkeletonFile &&
    queueCase.resultEntry.suggestedCandidateFile === expectedResultEntry.suggestedCandidateFile
  ),
  commandsMatch: (
    queueCase.resultEntry.initializationCommand === expectedResultEntry.initializationCommand &&
    queueCase.resultEntry.readinessCommand === expectedResultEntry.readinessCommand &&
    queueCase.resultEntry.applyCommand === expectedResultEntry.applyCommand
  ),
}));
const resultPathConsistency = {
  expectedArtifacts: nativeManualResultArtifacts,
  expectedCommands: nativeManualResultArtifactCommands,
  executionQueue: {
    candidateSkeletonFile: executionQueueReport.candidateSkeleton.file,
    suggestedCandidateFile: executionQueueReport.candidateSkeleton.suggestedCandidateFile,
    liveResultFile: executionQueueReport.candidateSkeleton.liveResultFile,
    finalizationCommands: executionQueueReport.finalizationCommands,
    caseCount: executionQueueReport.caseQueue.length,
    matchingCaseCount: queuePathConsistencyRows.filter((row) => row.pathsMatch && row.commandsMatch).length,
    mismatches: queuePathConsistencyRows.filter((row) => !row.pathsMatch || !row.commandsMatch),
  },
  reports: {
    candidateInitSuggestedCandidate: candidateInitReport.suggestedCandidate,
    readinessTarget: readinessReport.target,
    applyTarget: applyReport.target,
  },
  pathsMatch: true,
  commandsMatch: true,
};
resultPathConsistency.pathsMatch = (
  resultPathConsistency.executionQueue.candidateSkeletonFile === nativeManualResultArtifacts.completedCandidateSkeleton &&
  resultPathConsistency.executionQueue.suggestedCandidateFile === nativeManualResultArtifacts.completedCandidate &&
  resultPathConsistency.executionQueue.liveResultFile === nativeManualResultArtifacts.liveResults &&
  resultPathConsistency.reports.candidateInitSuggestedCandidate === nativeManualResultArtifacts.completedCandidate &&
  resultPathConsistency.reports.readinessTarget === nativeManualResultArtifacts.liveResults &&
  resultPathConsistency.reports.applyTarget === nativeManualResultArtifacts.liveResults &&
  resultPathConsistency.executionQueue.mismatches.length === 0
);
resultPathConsistency.commandsMatch = (
  resultPathConsistency.executionQueue.finalizationCommands.includes(nativeManualResultArtifactCommands.placeholderReadiness) &&
  resultPathConsistency.executionQueue.finalizationCommands.includes(nativeManualResultArtifactCommands.placeholderApply) &&
  resultPathConsistency.executionQueue.mismatches.length === 0
);

const liveResultsBuffer = readFileSync(LIVE_RESULTS_PATH);
const liveResultsGitHeadBuffer = readGitHeadFile(LIVE_RESULTS_RELATIVE_PATH);
const liveResultsSha256 = sha256Buffer(liveResultsBuffer);
const liveResultsGitHeadSha256 = sha256Buffer(liveResultsGitHeadBuffer);
const defaultCandidateExists = existsSync(DEFAULT_CANDIDATE_PATH);
const knownTempEntries = knownNativeManualTempEntries.map((relativePath) => ({
  path: relativePath,
  exists: existsSync(path.join(process.cwd(), relativePath)),
}));
const forbiddenEvidenceEntries = forbiddenNativeManualEvidenceFiles.map((relativePath) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  return {
    path: relativePath,
    exists: existsSync(absolutePath),
  };
});
const residualTempEntries = walkDirEntries(ARTIFACT_DIR)
  .filter((entry) => entryIsResidualTemp(entry.name))
  .map((entry) => {
    return {
      path: repoRelative(entry.absolutePath),
      type: entry.isDirectory ? "directory" : entry.isFile ? "file" : "other",
      bytes: entry.isFile ? statSync(entry.absolutePath).size : null,
    };
  })
  .sort((left, right) => left.path.localeCompare(right.path));

assert.equal(defaultCandidateExists, false, "default completed candidate must remain absent until real native/manual execution");
assert.deepEqual(
  knownTempEntries.filter((entry) => entry.exists),
  [],
  "known native/manual temporary directories must not remain after guardrail runs",
);
assert.deepEqual(
  forbiddenEvidenceEntries.filter((entry) => entry.exists),
  [],
  "forbidden native/manual evidence files must not exist until real execution creates them",
);
assert.equal(
  liveResultsSha256,
  liveResultsGitHeadSha256,
  "protected live manual-native-results.json must match git HEAD; use the completed-candidate apply flow and commit real native/manual results intentionally",
);
assert.deepEqual(residualTempEntries, [], "native/manual clean state must not leave temp entries under docs/test-cases");
assert.equal(candidateInitReport.passed, true, "candidate init report must pass before clean-state verification");
assert.equal(candidateInitReport.defaultCandidateExists, false, "candidate init report must record absent default candidate");
assert.equal(
  candidateInitReport.suggestedCandidate,
  nativeManualResultArtifacts.completedCandidate,
  "candidate init report suggested candidate changed unexpectedly",
);
assert.equal(
  executionQueueReport.candidateSkeleton.file,
  nativeManualResultArtifacts.completedCandidateSkeleton,
  "execution queue candidate skeleton path must match the shared native/manual result artifact path",
);
assert.equal(
  executionQueueReport.candidateSkeleton.suggestedCandidateFile,
  nativeManualResultArtifacts.completedCandidate,
  "execution queue suggested candidate path must match the shared native/manual result artifact path",
);
assert.equal(
  executionQueueReport.candidateSkeleton.liveResultFile,
  nativeManualResultArtifacts.liveResults,
  "execution queue live result path must match the shared native/manual result artifact path",
);
assert.deepEqual(
  resultPathConsistency.executionQueue.mismatches,
  [],
  "execution queue per-case result entries must use the shared native/manual result artifact paths and commands",
);
assert.equal(
  readinessReport.target,
  nativeManualResultArtifacts.liveResults,
  "readiness report target must match the shared native/manual live result path",
);
assert.equal(
  applyReport.target,
  nativeManualResultArtifacts.liveResults,
  "apply report target must match the shared native/manual live result path",
);
assert.equal(resultPathConsistency.pathsMatch, true, "native/manual result artifact paths must stay consistent across reports");
assert.equal(resultPathConsistency.commandsMatch, true, "native/manual result finalization commands must stay consistent across reports");
assert.equal(readinessNegativeReport.passed, true, "readiness negative guardrail report must pass before clean-state verification");
assert.equal(applyNegativeReport.passed, true, "apply negative guardrail report must pass before clean-state verification");
assert.equal(readinessReport.passed, true, "readiness report must pass in no-op mode");
assert.equal(readinessReport.status, "not_requested", "readiness clean state must be no-op without a candidate");
assert.equal(readinessReport.readyForApply, false, "readiness clean state must not be ready for apply");
assert.equal(readinessReport.candidate, null, "readiness clean state must not retain a candidate path");
assert.equal(readinessReport.queue.queueEvidenceComplete, false, "readiness clean state must preserve incomplete queue evidence");
assert(readinessReport.queue.missingEvidence > 0, "readiness clean state must keep missing native/manual evidence visible");
assert.equal(readinessReport.queue.manualCasesStillRequired, true, "readiness clean state must keep manual cases required");
assert(
  /must not be treated as completion evidence/.test(readinessReport.limitation),
  "readiness limitation must preserve completion-evidence boundary",
);
assert.equal(applyReport.passed, true, "apply report must pass in no-op mode");
assert.equal(applyReport.status, "not_requested", "apply clean state must be no-op without a candidate");
assert.equal(applyReport.applied, false, "apply clean state must not apply native/manual results");
assert.equal(applyReport.candidate, null, "apply clean state must not retain a candidate path");
assert.equal(applyReport.queue.queueEvidenceComplete, false, "apply clean state must preserve incomplete queue evidence");
assert(applyReport.queue.missingEvidence > 0, "apply clean state must keep missing native/manual evidence visible");
assert.equal(applyReport.queue.manualCasesStillRequired, true, "apply clean state must keep manual cases required");
assert(/does not execute native picker/.test(applyReport.limitation), "apply limitation must preserve native execution boundary");

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  defaultCandidate: {
    path: repoRelative(DEFAULT_CANDIDATE_PATH),
    exists: defaultCandidateExists,
  },
  liveResults: {
    path: LIVE_RESULTS_RELATIVE_PATH,
    bytes: liveResultsBuffer.length,
    sha256: liveResultsSha256,
    gitHeadSha256: liveResultsGitHeadSha256,
    matchesGitHead: liveResultsSha256 === liveResultsGitHeadSha256,
    protectedUntilCompletedCandidateApply: true,
  },
  knownTempEntries,
  forbiddenEvidenceEntries,
  residualTempEntries,
  resultPathConsistency,
  guardrailReports: {
    candidateInit: {
      passed: candidateInitReport.passed,
      suggestedCandidate: candidateInitReport.suggestedCandidate,
      defaultCandidateExists: candidateInitReport.defaultCandidateExists,
    },
    readiness: {
      passed: readinessReport.passed,
      status: readinessReport.status,
      readyForApply: readinessReport.readyForApply,
      candidate: readinessReport.candidate,
      queueEvidenceComplete: readinessReport.queue.queueEvidenceComplete,
      missingEvidence: readinessReport.queue.missingEvidence,
      captureManifestMissingArtifactCount: readinessReport.queue.captureManifestMissingArtifactCount,
      captureManifestInvalidArtifactCount: readinessReport.queue.captureManifestInvalidArtifactCount ?? 0,
      manualCasesStillRequired: readinessReport.queue.manualCasesStillRequired,
    },
    readinessNegative: {
      passed: readinessNegativeReport.passed,
      caseCount: readinessNegativeReport.caseCount,
    },
    apply: {
      passed: applyReport.passed,
      status: applyReport.status,
      applied: applyReport.applied,
      candidate: applyReport.candidate,
      queueEvidenceComplete: applyReport.queue.queueEvidenceComplete,
      missingEvidence: applyReport.queue.missingEvidence,
      captureManifestMissingArtifactCount: applyReport.queue.captureManifestMissingArtifactCount,
      captureManifestInvalidArtifactCount: applyReport.queue.captureManifestInvalidArtifactCount ?? 0,
      manualCasesStillRequired: applyReport.queue.manualCasesStillRequired,
    },
    applyNegative: {
      passed: applyNegativeReport.passed,
      caseCount: applyNegativeReport.caseCount,
    },
  },
  assertions,
  completionBoundary: nativeManualCleanStateBoundary,
  limitation:
    "This verifier checks that native/manual result guardrails leave a clean local state: no default completed candidate, no temporary native/manual result directories or apply files anywhere under docs/test-cases, no forbidden native/manual evidence files, no readiness candidate, and no applied result. It does not execute native/manual workflows and must not be treated as native/manual completion evidence.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
releaseMutationLock();
console.log("Native manual clean-state verification passed: no candidate or temporary result artifacts remain.");
