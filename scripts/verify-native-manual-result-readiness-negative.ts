import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  cleanupNativeManualSerialMismatchFixture,
  writeNativeManualBlockedRuntimeEnvironmentFixture,
  writeNativeManualBlockedRuntimeLanguageFixture,
  writeNativeManualDuplicateCaptureCommandFixture,
  writeNativeManualDuplicateReviewedEvidencePathFixture,
  writeNativeManualMismatchedCaptureCommandsFixture,
  writeNativeManualMissingCaptureCommandsFixture,
  writeNativeManualDuplicateReviewedEvidenceSectionFixture,
  writeNativeManualMissingEvidenceReviewSummaryFixture,
  writeNativeManualMissingHumanReviewNativeScreenFixture,
  writeNativeManualMissingHumanReviewReviewedWebReportFixture,
  writeNativeManualMissingHumanReviewAccountExportUiStatusFixture,
  writeNativeManualMissingNotesAppSourceFingerprintFixture,
  writeNativeManualMissingNotesAppSourceFingerprintFilesFixture,
  writeNativeManualFlatScreenshotFixture,
  writeNativeManualInvalidDevicePropsFixture,
  writeNativeManualInvalidGfxinfoFixture,
  writeNativeManualInvalidUiHierarchyFixture,
  writeNativeManualInvalidCaptureProvenanceFixture,
  writeNativeManualInvalidVideoFixture,
  writeNativeManualMissingForegroundFocusFixture,
  writeNativeManualMissingReviewedBaseDeviceEvidenceFixture,
  writeNativeManualMissingReviewedNotesEvidenceFixture,
  writeNativeManualMissingReviewedEvidenceFixture,
  writeNativeManualNarrativeOnlyReviewedEvidenceFixture,
  writeNativeManualPullSerialMismatchVideoStatusFixture,
  writeNativeManualSerialMismatchFixture,
  writeNativeManualSerialMismatchCaseScreenshotStatusFixture,
  writeNativeManualSerialMismatchVideoStatusFixture,
  writeNativeManualStaleVideoStatusFixture,
  writeNativeManualStaleBaseScreenshotStatusFixture,
  writeNativeManualStaleBaseUiHierarchyStatusFixture,
  writeNativeManualStaleCaseScreenshotStatusFixture,
  writeNativeManualStaleFingerprintFixture,
  writeNativeManualEnvironmentMissingPackageFixture,
  writeNativeManualThinEvidenceReviewSummaryFixture,
  writeNativeManualUndeclaredReviewedEvidenceFixture,
  writeNativeManualWrongAppForegroundFixture,
  writeNativeManualWrongOutputCaseScreenshotStatusFixture,
  writeNativeManualWrongOutputVideoStatusFixture,
} from "./nativeManualSerialMismatchFixture";
import { nativeManualResultNegativeGuardrailBoundary } from "./nativeManualCompletionBoundary";
import { acquireNativeManualMutationLock } from "./nativeManualMutationLock";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";

type NegativeCase = {
  id: string;
  candidatePath: string;
  expectedError: RegExp;
  expectedValidationError?: RegExp;
  expectedReadinessStatus?: string;
  expectedQueueMissingEvidence?: boolean;
  expectedCaptureManifestComplete?: boolean;
  expectedCurrentCaptureArtifactsComplete?: boolean;
  prepare?: () => void;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const LIVE_RESULTS_PATH = path.join(process.cwd(), nativeManualResultArtifacts.liveResults);
const TEMPLATE_PATH = path.join(process.cwd(), nativeManualResultArtifacts.templateResults);
const DRAFT_PATH = path.join(process.cwd(), nativeManualResultArtifacts.deviceDraft);
const CANDIDATE_SKELETON_PATH = path.join(process.cwd(), nativeManualResultArtifacts.completedCandidateSkeleton);
const TEMPLATE_BASENAME = path.basename(nativeManualResultArtifacts.templateResults);
const DRAFT_BASENAME = path.basename(nativeManualResultArtifacts.deviceDraft);
const CANDIDATE_SKELETON_BASENAME = path.basename(nativeManualResultArtifacts.completedCandidateSkeleton);
const APPLY_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-apply-report.json");
const QUEUE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue-report.json");
const READINESS_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-readiness-report.json");
const CANDIDATE_INIT_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-candidate-init-report.json");
const MANUAL_PLAN_REPORT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-report.json");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-readiness-negative-report.json");
const TEMP_DIR = path.join(ARTIFACT_DIR, ".tmp-native-result-readiness-negative");
const releaseMutationLock = acquireNativeManualMutationLock("verify-native-manual-result-readiness-negative");

const sha256Path = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const sha256File = (relativePath: string) => sha256Path(path.join(process.cwd(), relativePath));
const repoRelative = (filePath: string) => path.relative(process.cwd(), filePath);
const commandTail = (value: string) => value.trim().split(/\r?\n/).filter(Boolean).slice(-8);
const progressLogIntervalMs = 30_000;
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
const buildAppSourceFingerprint = () => {
  const hash = createHash("sha256");
  for (const relativePath of APP_SOURCE_FINGERPRINT_FILES) {
    hash.update(`${relativePath}\0`);
    hash.update(readFileSync(path.join(process.cwd(), relativePath)));
    hash.update("\0");
  }
  return hash.digest("hex");
};
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const buildPassedEnvironmentFixture = (label: string) =>
  `Android device model Pixel 8 emulator, Android OS 35 SDK 35, app package com.anonymous.bead_count, source revision ${label}, App source fingerprint: ${currentAppSourceFingerprint}`;
const passedEnvironmentFixture = (label: string) => buildPassedEnvironmentFixture(label);
const placeholderCaptureArtifacts = new Set<string>();
const QUEUE_EVIDENCE_BLOCK_ERROR =
  /candidate cannot be applied while the native\/manual execution queue still has missing (evidence files|or invalid capture artifacts)/;
const QUEUE_OR_REQUIRED_CASE_BLOCK_ERROR =
  /candidate cannot be applied while the native\/manual execution queue still has missing (evidence files|or invalid capture artifacts)|candidate must pass every required manual\/native case before it can be applied/;
const QUEUE_CAPTURE_ARTIFACT_FILE_BLOCK_ERROR =
  /candidate cannot be applied while the native\/manual execution queue (references missing capture artifact files|still has missing or invalid capture artifacts)/;
type ManualResultFixture = {
  caseId: string;
  completionBlockersCoveredWhenPassed?: string[];
};
type ManualResultsFixture = {
  results: ManualResultFixture[];
};
type ManualResultsWithSummaryFixture = ManualResultsFixture & {
  summary: {
    overallStatus: unknown;
    completionClaim: unknown;
    testedBy: unknown;
    executionWindow: unknown;
    environments: unknown;
  };
};
type ManualResultsLooseFixture = Omit<ManualResultsWithSummaryFixture, "results"> & {
  results: unknown[];
};
const templateResults = JSON.parse(readFileSync(TEMPLATE_PATH, "utf8")) as ManualResultsFixture;
const completionBlockersByCase = new Map(
  templateResults.results.map((result) => [result.caseId, result.completionBlockersCoveredWhenPassed ?? []]),
);
const fillCompletionBlockerCoverage = <T extends ManualResultsFixture>(results: T): T => {
  for (const result of results.results) {
    const coverage = completionBlockersByCase.get(result.caseId);
    if (coverage?.length) {
      result.completionBlockersCoveredWhenPassed = [...coverage];
    }
  }
  return results;
};
const writeManualResultsFixture = (candidatePath: string, results: ManualResultsFixture) => {
  writeFileSync(candidatePath, `${JSON.stringify(fillCompletionBlockerCoverage(results), null, 2)}\n`);
};
const writeLiveManualResultsFixture = (candidatePath: string) => {
  writeManualResultsFixture(candidatePath, JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResultsFixture);
};
const writeMalformedSummaryFixture = (
  candidatePath: string,
  mutateSummary: (summary: ManualResultsWithSummaryFixture["summary"]) => void,
) => {
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResultsWithSummaryFixture;
  mutateSummary(liveResults.summary);
  writeManualResultsFixture(candidatePath, liveResults);
};
const writeMalformedResultFixture = (
  candidatePath: string,
  mutateResults: (results: Array<Record<string, unknown> | unknown>) => void,
) => {
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResultsLooseFixture;
  for (const result of liveResults.results) {
    if (result && typeof result === "object" && !Array.isArray(result)) {
      const resultRecord = result as Record<string, unknown>;
      const caseId = resultRecord.caseId;
      const coverage = typeof caseId === "string" ? completionBlockersByCase.get(caseId) : undefined;
      if (coverage?.length) {
        resultRecord.completionBlockersCoveredWhenPassed = [...coverage];
      }
    }
  }
  mutateResults(liveResults.results as Array<Record<string, unknown> | unknown>);
  writeFileSync(candidatePath, `${JSON.stringify(liveResults, null, 2)}\n`);
};
const buildValidSummaryFixture = (label: string) => ({
  overallStatus: "blocked",
  completionClaim: `${label} negative verification fixture.`,
  testedBy: "TRAE CLI",
  executionWindow: "2026-07-30T00:00:00Z/2026-07-30T00:01:00Z",
  environments: [label],
});
const queueCaptureCommandsForCase = (caseId: string) => {
  const queueReport = JSON.parse(readFileSync(QUEUE_REPORT_PATH, "utf8")) as {
    captureEvidenceManifest: Record<string, Array<{ command?: unknown }>>;
  };
  return (queueReport.captureEvidenceManifest[caseId] ?? []).flatMap((entry) =>
    typeof entry.command === "string" && entry.command.trim() ? [entry.command] : [],
  );
};
const writePassedAllSummaryTraceabilityFixture = (
  candidatePath: string,
  mutateSummary: (summary: ManualResultsWithSummaryFixture["summary"]) => void,
) => {
  const environment = buildPassedEnvironmentFixture("summary-traceability-negative-fixture");
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResultsWithSummaryFixture;
  liveResults.summary.overallStatus = "passed";
  liveResults.summary.completionClaim = "Passed summary traceability negative verification fixture.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [environment];
  for (const result of liveResults.results as Array<Record<string, unknown>>) {
    result.status = "passed";
    result.tester = "TRAE CLI";
    result.environment = environment;
    result.executedAt = "2026-07-30T00:00:00Z";
    if (!Array.isArray(result.evidence) || result.evidence.length === 0) {
      result.evidence = ["docs/test-cases/manual-native-plan.json"];
    }
    result.captureCommands = queueCaptureCommandsForCase(String(result.caseId));
    result.observations = "Passed summary traceability fixture records completed native result details for summary alignment checks.";
  }
  mutateSummary(liveResults.summary);
  writeManualResultsFixture(candidatePath, liveResults);
};
const writeLooseCandidateFixture = (candidatePath: string, candidate: unknown) => {
  writeFileSync(candidatePath, `${JSON.stringify(candidate, null, 2)}\n`);
};
const buildSourceSnapshots = () =>
  [
    "scripts/verify-native-manual-result-readiness-negative.ts",
    "scripts/nativeManualMutationLock.ts",
    "scripts/verify-native-manual-result-readiness.ts",
    "scripts/verify-manual-plan.ts",
    "scripts/nativeManualResultArtifacts.ts",
    "scripts/nativeManualCaptureProvenance.ts",
    "scripts/nativeManualMediaEvidence.ts",
    "scripts/nativeManualSerialMismatchFixture.ts",
    nativeManualResultArtifacts.liveResults,
    nativeManualResultArtifacts.templateResults,
    nativeManualResultArtifacts.deviceDraft,
    nativeManualResultArtifacts.completedCandidateSkeleton,
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const buildLiveQueueEnv = () => {
  const env = { ...process.env };
  delete env.MANUAL_NATIVE_RESULTS_PATH;
  delete env.MANUAL_NATIVE_RESULTS_ALLOW_OVERRIDE_COMPLETION;
  return env;
};

assert(existsSync(LIVE_RESULTS_PATH), "manual-native-results.json is missing");
assert(existsSync(TEMPLATE_PATH), `${TEMPLATE_BASENAME} is missing`);
assert(existsSync(DRAFT_PATH), `${DRAFT_BASENAME} is missing`);
assert(existsSync(CANDIDATE_SKELETON_PATH), `${CANDIDATE_SKELETON_BASENAME} is missing`);
assert(existsSync(APPLY_REPORT_PATH), "native-manual-result-apply-report.json is missing");
assert(existsSync(QUEUE_REPORT_PATH), "native-manual-execution-queue-report.json is missing");
assert(existsSync(READINESS_REPORT_PATH), "native-manual-result-readiness-report.json is missing");

const manualPlanReportTextBefore = readFileSync(MANUAL_PLAN_REPORT_PATH, "utf8");
const queueReportReset = spawnSync("npm", ["run", "test:native-manual-execution-queue"], {
  cwd: process.cwd(),
  encoding: "utf8",
  env: buildLiveQueueEnv(),
  timeout: 120000,
});
assert.equal(queueReportReset.status, 0, `failed to reset native manual execution queue report: ${queueReportReset.stderr}`);
const queueReportTextBefore = readFileSync(QUEUE_REPORT_PATH, "utf8");
const queueReportBefore = JSON.parse(queueReportTextBefore) as {
  status: string;
  totals: { missingEvidence: number };
  caseQueue: Array<{ missingEvidenceCount: number; readyForResultEntry: string }>;
};
assert.equal(queueReportBefore.status, "missing_native_manual_evidence", "readiness negative queue fixture must start missing evidence");
assert(queueReportBefore.totals.missingEvidence > 0, "readiness negative queue fixture must expose missing evidence");
assert(
  queueReportBefore.caseQueue.some(
    (queueCase) => queueCase.missingEvidenceCount > 0 || queueCase.readyForResultEntry === "missing_evidence_files",
  ),
  "readiness negative queue fixture must expose blocked cases",
);

mkdirSync(TEMP_DIR, { recursive: true });
const copiedDraftPath = path.join(TEMP_DIR, "copied-device-draft.json");
const copiedTemplatePath = path.join(TEMP_DIR, "copied-template.json");
const invalidJsonCandidatePath = path.join(TEMP_DIR, "invalid-candidate.json");
const reportShapeCandidatePath = path.join(TEMP_DIR, "report-shape-candidate.json");
const missingSchemaVersionCandidatePath = path.join(TEMP_DIR, "missing-schema-version-candidate.json");
const wrongSchemaVersionCandidatePath = path.join(TEMP_DIR, "wrong-schema-version-candidate.json");
const nonObjectCandidatePath = path.join(TEMP_DIR, "non-object-candidate.json");
const missingSummaryObjectCandidatePath = path.join(TEMP_DIR, "missing-summary-object-candidate.json");
const arraySummaryObjectCandidatePath = path.join(TEMP_DIR, "array-summary-object-candidate.json");
const nonObjectSummaryCandidatePath = path.join(TEMP_DIR, "non-object-summary-candidate.json");
const malformedSummaryCandidatePath = path.join(TEMP_DIR, "malformed-summary-candidate.json");
const mismatchedSummaryOverallStatusCandidatePath = path.join(TEMP_DIR, "mismatched-summary-overall-status-candidate.json");
const missingSummaryCompletionClaimCandidatePath = path.join(TEMP_DIR, "missing-summary-completion-claim-candidate.json");
const nonStringSummaryTestedByCandidatePath = path.join(TEMP_DIR, "non-string-summary-tested-by-candidate.json");
const blankSummaryTestedByCandidatePath = path.join(TEMP_DIR, "blank-summary-tested-by-candidate.json");
const summaryMissingPassedTesterCandidatePath = path.join(TEMP_DIR, "summary-missing-passed-tester-candidate.json");
const summaryMissingPassedEnvironmentCandidatePath = path.join(TEMP_DIR, "summary-missing-passed-environment-candidate.json");
const passedSummaryBlockedLanguageCandidatePath = path.join(TEMP_DIR, "passed-summary-blocked-language-candidate.json");
const passedSummaryMissingFingerprintCandidatePath = path.join(TEMP_DIR, "passed-summary-missing-fingerprint-candidate.json");
const nonStringSummaryExecutionWindowCandidatePath = path.join(TEMP_DIR, "non-string-summary-execution-window-candidate.json");
const blankSummaryExecutionWindowCandidatePath = path.join(TEMP_DIR, "blank-summary-execution-window-candidate.json");
const malformedSummaryExecutionWindowCandidatePath = path.join(TEMP_DIR, "malformed-summary-execution-window-candidate.json");
const reversedSummaryExecutionWindowCandidatePath = path.join(TEMP_DIR, "reversed-summary-execution-window-candidate.json");
const nonStringSummaryEnvironmentCandidatePath = path.join(TEMP_DIR, "non-string-summary-environment-candidate.json");
const emptySummaryEnvironmentsCandidatePath = path.join(TEMP_DIR, "empty-summary-environments-candidate.json");
const blankSummaryEnvironmentCandidatePath = path.join(TEMP_DIR, "blank-summary-environment-candidate.json");
const missingResultEntriesCandidatePath = path.join(TEMP_DIR, "missing-result-entries-candidate.json");
const emptyResultEntriesCandidatePath = path.join(TEMP_DIR, "empty-result-entries-candidate.json");
const nonArrayResultEntriesCandidatePath = path.join(TEMP_DIR, "non-array-result-entries-candidate.json");
const nonObjectResultEntryCandidatePath = path.join(TEMP_DIR, "non-object-result-entry-candidate.json");
const missingResultCaseIdCandidatePath = path.join(TEMP_DIR, "missing-result-case-id-candidate.json");
const invalidResultStatusCandidatePath = path.join(TEMP_DIR, "invalid-result-status-candidate.json");
const missingResultTesterCandidatePath = path.join(TEMP_DIR, "missing-result-tester-candidate.json");
const nonStringResultTesterCandidatePath = path.join(TEMP_DIR, "non-string-result-tester-candidate.json");
const blankResultTesterCandidatePath = path.join(TEMP_DIR, "blank-result-tester-candidate.json");
const missingResultExecutedAtCandidatePath = path.join(TEMP_DIR, "missing-result-executed-at-candidate.json");
const nonStringResultExecutedAtCandidatePath = path.join(TEMP_DIR, "non-string-result-executed-at-candidate.json");
const blankResultExecutedAtCandidatePath = path.join(TEMP_DIR, "blank-result-executed-at-candidate.json");
const malformedResultExecutedAtCandidatePath = path.join(TEMP_DIR, "malformed-result-executed-at-candidate.json");
const resultExecutedAtOutsideSummaryWindowCandidatePath = path.join(
  TEMP_DIR,
  "result-executed-at-outside-summary-window-candidate.json",
);
const missingResultEnvironmentCandidatePath = path.join(TEMP_DIR, "missing-result-environment-candidate.json");
const nonStringResultEnvironmentCandidatePath = path.join(TEMP_DIR, "non-string-result-environment-candidate.json");
const blankResultEnvironmentCandidatePath = path.join(TEMP_DIR, "blank-result-environment-candidate.json");
const missingResultBlockerCoverageCandidatePath = path.join(TEMP_DIR, "missing-result-blocker-coverage-candidate.json");
const emptyResultBlockerCoverageCandidatePath = path.join(TEMP_DIR, "empty-result-blocker-coverage-candidate.json");
const nonStringResultBlockerCoverageCandidatePath = path.join(TEMP_DIR, "non-string-result-blocker-coverage-candidate.json");
const missingResultObservationsCandidatePath = path.join(TEMP_DIR, "missing-result-observations-candidate.json");
const nonStringResultObservationsCandidatePath = path.join(TEMP_DIR, "non-string-result-observations-candidate.json");
const blankResultObservationsCandidatePath = path.join(TEMP_DIR, "blank-result-observations-candidate.json");
const malformedResultCandidatePath = path.join(TEMP_DIR, "malformed-result-candidate.json");
const nonArrayResultEvidenceCandidatePath = path.join(TEMP_DIR, "non-array-result-evidence-candidate.json");
const emptyResultEvidenceCandidatePath = path.join(TEMP_DIR, "empty-result-evidence-candidate.json");
const nonStringResultEvidenceCandidatePath = path.join(TEMP_DIR, "non-string-result-evidence-candidate.json");
const duplicateResultEvidenceCandidatePath = path.join(TEMP_DIR, "duplicate-result-evidence-candidate.json");
const wrongCompletionBlockerCoverageCandidatePath = path.join(TEMP_DIR, "wrong-completion-blocker-coverage-candidate.json");
const pendingOnlyCandidatePath = path.join(TEMP_DIR, "pending-only-candidate.json");
const blockedByQueueCandidatePath = path.join(TEMP_DIR, "blocked-by-queue-candidate.json");
const blockedByCaptureManifestCandidatePath = path.join(TEMP_DIR, "blocked-by-capture-manifest-candidate.json");
const blockedByMissingArtifactFilesCandidatePath = path.join(TEMP_DIR, "blocked-by-missing-artifact-files-candidate.json");
const incompleteWithCompleteQueueCandidatePath = path.join(TEMP_DIR, "incomplete-with-complete-queue-candidate.json");
const duplicateCaseWithCompleteQueueCandidatePath = path.join(TEMP_DIR, "duplicate-case-with-complete-queue-candidate.json");
const unknownCaseWithCompleteQueueCandidatePath = path.join(TEMP_DIR, "unknown-case-with-complete-queue-candidate.json");
const missingRequiredCaseWithCompleteQueueCandidatePath = path.join(
  TEMP_DIR,
  "missing-required-case-with-complete-queue-candidate.json",
);
const passedMissingQueueEvidenceCandidatePath = path.join(TEMP_DIR, "passed-missing-queue-evidence-candidate.json");
const passedWithOutsideEvidenceCandidatePath = path.join(TEMP_DIR, "passed-with-outside-evidence-candidate.json");
const passedWithSerialMismatchCandidatePath = path.join(TEMP_DIR, "passed-with-serial-mismatch-candidate.json");
const passedWithStaleFingerprintCandidatePath = path.join(TEMP_DIR, "passed-with-stale-fingerprint-candidate.json");
const passedWithBlockedRuntimeLanguageCandidatePath = path.join(TEMP_DIR, "passed-with-blocked-runtime-language-candidate.json");
const passedWithBlockedRuntimeEnvironmentCandidatePath = path.join(TEMP_DIR, "passed-with-blocked-runtime-environment-candidate.json");
const passedWithMissingCaptureCommandsCandidatePath = path.join(TEMP_DIR, "passed-with-missing-capture-commands-candidate.json");
const passedWithDuplicateCaptureCommandCandidatePath = path.join(TEMP_DIR, "passed-with-duplicate-capture-command-candidate.json");
const passedWithMismatchedCaptureCommandsCandidatePath = path.join(TEMP_DIR, "passed-with-mismatched-capture-commands-candidate.json");
const passedWithEnvironmentMissingPackageCandidatePath = path.join(TEMP_DIR, "passed-with-environment-missing-package-candidate.json");
const passedWithInvalidCaptureProvenanceCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-invalid-capture-provenance-candidate.json",
);
const passedWithMissingReviewedEvidenceCandidatePath = path.join(TEMP_DIR, "passed-with-missing-reviewed-evidence-candidate.json");
const passedWithMissingReviewedBaseDeviceEvidenceCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-missing-reviewed-base-device-evidence-candidate.json",
);
const passedWithNarrativeOnlyReviewedEvidenceCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-narrative-only-reviewed-evidence-candidate.json",
);
const passedWithMissingReviewedNotesEvidenceCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-missing-reviewed-notes-evidence-candidate.json",
);
const passedWithUndeclaredReviewedEvidenceCandidatePath = path.join(TEMP_DIR, "passed-with-undeclared-reviewed-evidence-candidate.json");
const passedWithDuplicateReviewedEvidencePathCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-duplicate-reviewed-evidence-path-candidate.json",
);
const passedWithDuplicateReviewedEvidenceSectionCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-duplicate-reviewed-evidence-section-candidate.json",
);
const passedWithMissingEvidenceReviewSummaryCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-missing-evidence-review-summary-candidate.json",
);
const passedWithThinEvidenceReviewSummaryCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-thin-evidence-review-summary-candidate.json",
);
const passedWithMissingNotesAppSourceFingerprintCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-missing-notes-app-source-fingerprint-candidate.json",
);
const passedWithMissingNotesAppSourceFingerprintFilesCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-missing-notes-app-source-fingerprint-files-candidate.json",
);
const passedWithFlatScreenshotCandidatePath = path.join(TEMP_DIR, "passed-with-flat-screenshot-candidate.json");
const passedWithInvalidVideoCandidatePath = path.join(TEMP_DIR, "passed-with-invalid-video-candidate.json");
const passedWithWrongOutputVideoStatusCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-wrong-output-video-status-candidate.json",
);
const passedWithSerialMismatchVideoStatusCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-serial-mismatch-video-status-candidate.json",
);
const passedWithPullSerialMismatchVideoStatusCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-pull-serial-mismatch-video-status-candidate.json",
);
const passedWithStaleVideoStatusCandidatePath = path.join(TEMP_DIR, "passed-with-stale-video-status-candidate.json");
const passedWithMissingHumanReviewNativeScreenCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-missing-human-review-native-screen-candidate.json",
);
const passedWithMissingHumanReviewReviewedWebReportCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-missing-human-review-reviewed-web-report-candidate.json",
);
const passedWithMissingHumanReviewAccountExportUiStatusCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-missing-human-review-account-export-ui-status-candidate.json",
);
const passedWithInvalidGfxinfoCandidatePath = path.join(TEMP_DIR, "passed-with-invalid-gfxinfo-candidate.json");
const passedWithInvalidUiHierarchyCandidatePath = path.join(TEMP_DIR, "passed-with-invalid-ui-hierarchy-candidate.json");
const passedWithInvalidDevicePropsCandidatePath = path.join(TEMP_DIR, "passed-with-invalid-device-props-candidate.json");
const passedWithStaleBaseScreenshotStatusCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-stale-base-screenshot-status-candidate.json",
);
const passedWithStaleBaseUiHierarchyStatusCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-stale-base-ui-hierarchy-status-candidate.json",
);
const passedWithStaleCaseScreenshotStatusCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-stale-case-screenshot-status-candidate.json",
);
const passedWithWrongOutputCaseScreenshotStatusCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-wrong-output-case-screenshot-status-candidate.json",
);
const passedWithSerialMismatchCaseScreenshotStatusCandidatePath = path.join(
  TEMP_DIR,
  "passed-with-serial-mismatch-case-screenshot-status-candidate.json",
);
const passedWithWrongAppForegroundCandidatePath = path.join(TEMP_DIR, "passed-with-wrong-app-foreground-candidate.json");
const passedWithMissingForegroundFocusCandidatePath = path.join(TEMP_DIR, "passed-with-missing-foreground-focus-candidate.json");
const missingCandidatePath = path.join(TEMP_DIR, "missing-candidate.json");
const symlinkCandidatePath = path.join(TEMP_DIR, "symlink-live-result.json");
const hardlinkCandidatePath = path.join(TEMP_DIR, "hardlink-live-result.json");
const directoryCandidatePath = path.join(TEMP_DIR, "directory-candidate");
const writePlaceholderCaptureArtifact = (artifactPath: string) => {
  const absolutePath = path.join(process.cwd(), artifactPath);
  if (existsSync(absolutePath)) {
    return;
  }
  mkdirSync(path.dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, `placeholder capture artifact for negative verifier: ${artifactPath}\n`);
  placeholderCaptureArtifacts.add(absolutePath);
};
const removedCaptureArtifacts = new Map<string, Buffer>();
const removeCurrentCaptureArtifact = (artifactPath: string) => {
  const absolutePath = path.join(process.cwd(), artifactPath);
  assert(existsSync(absolutePath), `capture artifact must exist before removal: ${artifactPath}`);
  if (!removedCaptureArtifacts.has(absolutePath)) {
    removedCaptureArtifacts.set(absolutePath, readFileSync(absolutePath));
  }
  rmSync(absolutePath, { force: true });
};
const removeFirstCurrentCaptureArtifact = () => {
  const queueReport = JSON.parse(readFileSync(QUEUE_REPORT_PATH, "utf8")) as {
    captureEvidenceManifest: Record<string, Array<{ expectedArtifacts: string[] }>>;
  };
  const artifactPath = Object.values(queueReport.captureEvidenceManifest)
    .flat()
    .flatMap((entry) => entry.expectedArtifacts)
    .find((candidatePath) => existsSync(path.join(process.cwd(), candidatePath)));
  assert(artifactPath, "missing-artifact fixture must find a current capture artifact to remove");
  removeCurrentCaptureArtifact(artifactPath);
};
const cleanupPlaceholderCaptureArtifacts = () => {
  for (const artifactPath of placeholderCaptureArtifacts) {
    rmSync(artifactPath, { force: true });
  }
  placeholderCaptureArtifacts.clear();
  for (const [artifactPath, content] of removedCaptureArtifacts) {
    writeFileSync(artifactPath, content);
  }
  removedCaptureArtifacts.clear();
};

const writeQueueCompleteReportFixture = () => {
  const queueReport = JSON.parse(queueReportTextBefore) as {
    status: string;
    totals: {
      missingEvidence: number;
      missingRequiredEvidence: number;
      missingRequiredSteps: number;
      missingExpectedResults: number;
    };
    nextActions: unknown[];
    captureEvidenceManifest: Record<
      string,
      Array<{
        expectedArtifacts: string[];
        presentArtifacts: string[];
        missingArtifacts: string[];
        invalidArtifacts?: string[];
        ready: boolean;
      }>
    >;
    captureEvidenceManifestSummary: {
      commandCount: number;
      readyCommandCount: number;
      notReadyCommandCount: number;
      presentArtifactCount: number;
      missingArtifactCount: number;
      invalidArtifactCount?: number;
      allCommandsReady: boolean;
    };
    caseQueue: Array<{
      missingEvidenceCount: number;
      missingRequiredEvidenceCount: number;
      missingRequiredStepCount: number;
      missingExpectedResultCount: number;
      readyForResultEntry: string;
      captureEvidenceManifest: Array<{
        expectedArtifacts: string[];
        presentArtifacts: string[];
        missingArtifacts: string[];
        invalidArtifacts?: string[];
        ready: boolean;
      }>;
      captureEvidenceManifestSummary: {
        commandCount: number;
        readyCommandCount: number;
        notReadyCommandCount: number;
        presentArtifactCount: number;
        missingArtifactCount: number;
        invalidArtifactCount?: number;
        allCommandsReady: boolean;
      };
    }>;
  };
  queueReport.status = "ready_for_result_entry";
  queueReport.totals.missingEvidence = 0;
  queueReport.totals.missingRequiredEvidence = 0;
  queueReport.totals.missingRequiredSteps = 0;
  queueReport.totals.missingExpectedResults = 0;
  queueReport.nextActions = [];
  for (const queueCase of queueReport.caseQueue) {
    queueCase.missingEvidenceCount = 0;
    queueCase.missingRequiredEvidenceCount = 0;
    queueCase.missingRequiredStepCount = 0;
    queueCase.missingExpectedResultCount = 0;
    queueCase.readyForResultEntry = "ready";
    for (const entry of queueCase.captureEvidenceManifest) {
      entry.presentArtifacts = [...entry.presentArtifacts, ...entry.missingArtifacts];
      entry.missingArtifacts = [];
      entry.invalidArtifacts = [];
      entry.ready = true;
    }
    queueCase.captureEvidenceManifestSummary.readyCommandCount = queueCase.captureEvidenceManifestSummary.commandCount;
    queueCase.captureEvidenceManifestSummary.notReadyCommandCount = 0;
    queueCase.captureEvidenceManifestSummary.presentArtifactCount += queueCase.captureEvidenceManifestSummary.missingArtifactCount;
    queueCase.captureEvidenceManifestSummary.missingArtifactCount = 0;
    queueCase.captureEvidenceManifestSummary.invalidArtifactCount = 0;
    queueCase.captureEvidenceManifestSummary.allCommandsReady = true;
  }
  for (const entries of Object.values(queueReport.captureEvidenceManifest)) {
    for (const entry of entries) {
      entry.presentArtifacts = [...entry.presentArtifacts, ...entry.missingArtifacts];
      entry.missingArtifacts = [];
      entry.invalidArtifacts = [];
      entry.ready = true;
    }
  }
  queueReport.captureEvidenceManifestSummary.readyCommandCount = queueReport.captureEvidenceManifestSummary.commandCount;
  queueReport.captureEvidenceManifestSummary.notReadyCommandCount = 0;
  queueReport.captureEvidenceManifestSummary.presentArtifactCount += queueReport.captureEvidenceManifestSummary.missingArtifactCount;
  queueReport.captureEvidenceManifestSummary.missingArtifactCount = 0;
  queueReport.captureEvidenceManifestSummary.invalidArtifactCount = 0;
  queueReport.captureEvidenceManifestSummary.allCommandsReady = true;
  writeFileSync(QUEUE_REPORT_PATH, `${JSON.stringify(queueReport, null, 2)}\n`);
};

const writeQueueCompleteFixture = () => {
  writeQueueCompleteReportFixture();
  const queueReport = JSON.parse(readFileSync(QUEUE_REPORT_PATH, "utf8")) as {
    captureEvidenceManifest: Record<string, Array<{ expectedArtifacts: string[] }>>;
  };
  for (const entries of Object.values(queueReport.captureEvidenceManifest)) {
    for (const entry of entries) {
      for (const artifactPath of entry.expectedArtifacts) {
        writePlaceholderCaptureArtifact(artifactPath);
      }
    }
  }
};

const requiredEvidenceForCase = (queueReport: { captureEvidenceManifest: Record<string, Array<{ expectedArtifacts: string[] }>> }, caseId: string) => [
  "docs/test-cases/native-device-evidence/adb-devices.txt",
  "docs/test-cases/native-device-evidence/device-props.txt",
  "docs/test-cases/native-device-evidence/screenshot-status.txt",
  "docs/test-cases/native-device-evidence/current-screen.png",
  "docs/test-cases/native-device-evidence/ui-hierarchy-status.txt",
  "docs/test-cases/native-device-evidence/current-ui.xml",
  `docs/test-cases/native-device-evidence/${caseId}-notes.txt`,
  ...(queueReport.captureEvidenceManifest[caseId] ?? []).flatMap((entry) => entry.expectedArtifacts),
];

const writePassedMissingQueueEvidenceCandidate = (candidatePath: string) => {
  writeQueueCompleteFixture();
  const queueReport = JSON.parse(readFileSync(QUEUE_REPORT_PATH, "utf8")) as {
    captureEvidenceManifest: Record<string, Array<{ expectedArtifacts: string[] }>>;
  };
  const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as {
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
      captureCommands?: string[];
      observations: string;
    }>;
  };
  const caseId = liveResults.results[0].caseId;
  liveResults.summary.overallStatus = "blocked";
  liveResults.summary.completionClaim = "Invalid passed candidate fixture missing one required queue evidence path.";
  liveResults.summary.testedBy = "TRAE CLI";
  liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
  liveResults.summary.environments = [
    passedEnvironmentFixture("missing-queue-evidence-negative-fixture"),
  ];
  liveResults.results[0].status = "passed";
  liveResults.results[0].tester = "TRAE CLI";
  liveResults.results[0].executedAt = "2026-07-30T00:00:00Z";
  liveResults.results[0].environment =
    passedEnvironmentFixture("missing-queue-evidence-negative-fixture");
  liveResults.results[0].captureCommands = queueCaptureCommandsForCase(caseId);
  liveResults.results[0].evidence = requiredEvidenceForCase(queueReport, caseId).slice(1);
  liveResults.results[0].observations = "Invalid passed candidate fixture missing one required native/manual execution queue artifact.";
  writeManualResultsFixture(candidatePath, liveResults);
};

const writeQueueCountsCompleteButCaptureManifestMissingFixture = () => {
  const queueReport = JSON.parse(queueReportTextBefore) as {
    status: string;
    totals: {
      missingEvidence: number;
      missingRequiredEvidence: number;
      missingRequiredSteps: number;
      missingExpectedResults: number;
    };
    nextActions: unknown[];
    captureEvidenceManifest: Record<
      string,
      Array<{
        expectedArtifacts: string[];
        presentArtifacts: string[];
        missingArtifacts: string[];
        ready: boolean;
      }>
    >;
    captureEvidenceManifestSummary: {
      commandCount: number;
      readyCommandCount: number;
      notReadyCommandCount: number;
      presentArtifactCount: number;
      missingArtifactCount: number;
      allCommandsReady: boolean;
    };
    caseQueue: Array<{
      missingEvidenceCount: number;
      missingRequiredEvidenceCount: number;
      missingRequiredStepCount: number;
      missingExpectedResultCount: number;
      readyForResultEntry: string;
      captureEvidenceManifest?: Array<{
        expectedArtifacts: string[];
        presentArtifacts: string[];
        missingArtifacts: string[];
        ready: boolean;
      }>;
      captureEvidenceManifestSummary?: {
        commandCount: number;
        readyCommandCount: number;
        notReadyCommandCount: number;
        presentArtifactCount: number;
        missingArtifactCount: number;
        allCommandsReady: boolean;
      };
    }>;
  };
  queueReport.status = "ready_for_result_entry";
  queueReport.totals.missingEvidence = 0;
  queueReport.totals.missingRequiredEvidence = 0;
  queueReport.totals.missingRequiredSteps = 0;
  queueReport.totals.missingExpectedResults = 0;
  queueReport.nextActions = [];
  for (const queueCase of queueReport.caseQueue) {
    queueCase.missingEvidenceCount = 0;
    queueCase.missingRequiredEvidenceCount = 0;
    queueCase.missingRequiredStepCount = 0;
    queueCase.missingExpectedResultCount = 0;
    queueCase.readyForResultEntry = "ready";
    if (queueCase.captureEvidenceManifestSummary) {
      queueCase.captureEvidenceManifestSummary.readyCommandCount = queueCase.captureEvidenceManifestSummary.commandCount;
      queueCase.captureEvidenceManifestSummary.notReadyCommandCount = 0;
      queueCase.captureEvidenceManifestSummary.presentArtifactCount += queueCase.captureEvidenceManifestSummary.missingArtifactCount;
      queueCase.captureEvidenceManifestSummary.missingArtifactCount = 0;
      queueCase.captureEvidenceManifestSummary.allCommandsReady = true;
    }
    for (const entry of queueCase.captureEvidenceManifest ?? []) {
      entry.presentArtifacts = [...entry.presentArtifacts, ...entry.missingArtifacts];
      entry.missingArtifacts = [];
      entry.ready = true;
    }
  }
  for (const entries of Object.values(queueReport.captureEvidenceManifest)) {
    for (const entry of entries) {
      entry.presentArtifacts = [...entry.presentArtifacts, ...entry.missingArtifacts];
      entry.missingArtifacts = [];
      entry.ready = true;
    }
  }
  queueReport.captureEvidenceManifestSummary.readyCommandCount = queueReport.captureEvidenceManifestSummary.commandCount;
  queueReport.captureEvidenceManifestSummary.notReadyCommandCount = 0;
  queueReport.captureEvidenceManifestSummary.presentArtifactCount += queueReport.captureEvidenceManifestSummary.missingArtifactCount;
  queueReport.captureEvidenceManifestSummary.missingArtifactCount = 0;
  queueReport.captureEvidenceManifestSummary.allCommandsReady = true;

  const firstCase = queueReport.caseQueue.find((queueCase) => queueCase.captureEvidenceManifest?.length);
  const firstCaseEntry = firstCase?.captureEvidenceManifest?.[0];
  const firstGlobalEntry = Object.values(queueReport.captureEvidenceManifest).flat()[0];
  const missingArtifact = firstGlobalEntry?.expectedArtifacts[0];
  assert(firstCase?.captureEvidenceManifestSummary, "capture manifest missing fixture must have a case manifest summary");
  assert(firstCaseEntry, "capture manifest missing fixture must have a case manifest entry");
  assert(firstGlobalEntry, "capture manifest missing fixture must have a global manifest entry");
  assert(missingArtifact, "capture manifest missing fixture must have an artifact to mark missing");
  const markMissing = (entry: { expectedArtifacts: string[]; presentArtifacts: string[]; missingArtifacts: string[]; ready: boolean }) => {
    entry.presentArtifacts = entry.expectedArtifacts.filter((artifactPath) => artifactPath !== missingArtifact);
    entry.missingArtifacts = [missingArtifact];
    entry.ready = false;
  };
  markMissing(firstCaseEntry);
  markMissing(firstGlobalEntry);
  firstCase.captureEvidenceManifestSummary.readyCommandCount -= 1;
  firstCase.captureEvidenceManifestSummary.notReadyCommandCount = 1;
  firstCase.captureEvidenceManifestSummary.presentArtifactCount -= 1;
  firstCase.captureEvidenceManifestSummary.missingArtifactCount = 1;
  firstCase.captureEvidenceManifestSummary.allCommandsReady = false;
  queueReport.captureEvidenceManifestSummary.readyCommandCount -= 1;
  queueReport.captureEvidenceManifestSummary.notReadyCommandCount = 1;
  queueReport.captureEvidenceManifestSummary.presentArtifactCount -= 1;
  queueReport.captureEvidenceManifestSummary.missingArtifactCount = 1;
  queueReport.captureEvidenceManifestSummary.allCommandsReady = false;
  writeFileSync(QUEUE_REPORT_PATH, `${JSON.stringify(queueReport, null, 2)}\n`);
};

const negativeCases: NegativeCase[] = [
  {
    id: "reject-live-result-target",
    candidatePath: LIVE_RESULTS_PATH,
    expectedError: /candidate must be separate from the live manual-native-results\.json target/,
  },
  {
    id: "reject-generated-draft-path",
    candidatePath: DRAFT_PATH,
    expectedError: /candidate must not be the generated manual-native-results\.device-draft\.json file/,
  },
  {
    id: "reject-candidate-skeleton-path",
    candidatePath: CANDIDATE_SKELETON_PATH,
    expectedError: /candidate must not be the generated manual-native-results\.completed-candidate\.skeleton\.json file/,
  },
  {
    id: "reject-template-path",
    candidatePath: TEMPLATE_PATH,
    expectedError: /candidate must not be the manual-native-results\.template\.json placeholder/,
  },
  {
    id: "reject-apply-report-path",
    candidatePath: APPLY_REPORT_PATH,
    expectedError: /candidate must not be a native manual result apply report/,
  },
  {
    id: "reject-queue-report-path",
    candidatePath: QUEUE_REPORT_PATH,
    expectedError: /candidate must not be a native manual execution queue report/,
  },
  {
    id: "reject-candidate-init-report-path",
    candidatePath: CANDIDATE_INIT_REPORT_PATH,
    expectedError: /candidate must not be a native manual result candidate init report/,
  },
  {
    id: "reject-readiness-report-path",
    candidatePath: READINESS_REPORT_PATH,
    expectedError: /candidate must not be a native manual result readiness report/,
  },
  {
    id: "reject-copied-draft-placeholder",
    candidatePath: copiedDraftPath,
    expectedError: /candidate must not contain generated draft, template, or TODO placeholder text/,
    prepare: () => {
      writeFileSync(copiedDraftPath, readFileSync(DRAFT_PATH));
    },
  },
  {
    id: "reject-copied-template-placeholder",
    candidatePath: copiedTemplatePath,
    expectedError: /candidate must not contain generated draft, template, or TODO placeholder text/,
    prepare: () => {
      writeFileSync(copiedTemplatePath, readFileSync(TEMPLATE_PATH));
    },
  },
  {
    id: "reject-invalid-json-candidate",
    candidatePath: invalidJsonCandidatePath,
    expectedError: /candidate must be valid JSON/,
    prepare: () => {
      writeFileSync(invalidJsonCandidatePath, "{not-json");
    },
  },
  {
    id: "reject-symlink-candidate",
    candidatePath: symlinkCandidatePath,
    expectedError: /manual native result candidate must be a regular file, not a symlink/,
    prepare: () => {
      symlinkSync(LIVE_RESULTS_PATH, symlinkCandidatePath);
    },
  },
  {
    id: "reject-hardlink-candidate",
    candidatePath: hardlinkCandidatePath,
    expectedError: /candidate must not be a hardlink to docs\/test-cases\/manual-native-results\.json/,
    prepare: () => {
      linkSync(LIVE_RESULTS_PATH, hardlinkCandidatePath);
    },
  },
  {
    id: "reject-directory-candidate",
    candidatePath: directoryCandidatePath,
    expectedError: /manual native result candidate must be a file/,
    prepare: () => {
      mkdirSync(directoryCandidatePath, { recursive: true });
    },
  },
  {
    id: "reject-report-shape-candidate",
    candidatePath: reportShapeCandidatePath,
    expectedError: /candidate must have schemaVersion 1/,
    prepare: () => {
      writeFileSync(reportShapeCandidatePath, readFileSync(READINESS_REPORT_PATH));
    },
  },
  {
    id: "reject-missing-schema-version",
    candidatePath: missingSchemaVersionCandidatePath,
    expectedError: /candidate must have schemaVersion 1/,
    prepare: () => {
      writeLooseCandidateFixture(missingSchemaVersionCandidatePath, {
        summary: buildValidSummaryFixture("Missing schema version"),
        results: [{ caseId: "native-pattern-generated-grid" }],
      });
    },
  },
  {
    id: "reject-wrong-schema-version",
    candidatePath: wrongSchemaVersionCandidatePath,
    expectedError: /candidate must have schemaVersion 1/,
    prepare: () => {
      writeLooseCandidateFixture(wrongSchemaVersionCandidatePath, {
        schemaVersion: 2,
        summary: buildValidSummaryFixture("Wrong schema version"),
        results: [{ caseId: "native-pattern-generated-grid" }],
      });
    },
  },
  {
    id: "reject-non-object-candidate",
    candidatePath: nonObjectCandidatePath,
    expectedError: /candidate must be a manual native result object/,
    prepare: () => {
      writeLooseCandidateFixture(nonObjectCandidatePath, ["manual-native-results"]);
    },
  },
  {
    id: "reject-missing-summary-object",
    candidatePath: missingSummaryObjectCandidatePath,
    expectedError: /candidate must include a manual native summary object/,
    prepare: () => {
      writeLooseCandidateFixture(missingSummaryObjectCandidatePath, {
        schemaVersion: 1,
        results: [],
      });
    },
  },
  {
    id: "reject-array-summary-object",
    candidatePath: arraySummaryObjectCandidatePath,
    expectedError: /candidate must include a manual native summary object/,
    prepare: () => {
      writeLooseCandidateFixture(arraySummaryObjectCandidatePath, {
        schemaVersion: 1,
        summary: [],
        results: [],
      });
    },
  },
  {
    id: "reject-non-object-summary",
    candidatePath: nonObjectSummaryCandidatePath,
    expectedError: /candidate must include a manual native summary object/,
    prepare: () => {
      writeLooseCandidateFixture(nonObjectSummaryCandidatePath, {
        schemaVersion: 1,
        summary: "manual-native-summary",
        results: [],
      });
    },
  },
  {
    id: "reject-malformed-summary-object",
    candidatePath: malformedSummaryCandidatePath,
    expectedError: /candidate summary overallStatus must be pending, blocked, failed, or passed/,
    prepare: () => {
      writeMalformedSummaryFixture(malformedSummaryCandidatePath, (summary) => {
        summary.overallStatus = "complete";
      });
    },
  },
  {
    id: "reject-summary-overall-status-mismatch",
    candidatePath: mismatchedSummaryOverallStatusCandidatePath,
    expectedError: /candidate summary overallStatus must match required case result statuses/,
    prepare: () => {
      writeMalformedSummaryFixture(mismatchedSummaryOverallStatusCandidatePath, (summary) => {
        summary.overallStatus = "passed";
      });
    },
  },
  {
    id: "reject-missing-summary-completion-claim",
    candidatePath: missingSummaryCompletionClaimCandidatePath,
    expectedError: /candidate summary must include completionClaim/,
    prepare: () => {
      writeMalformedSummaryFixture(missingSummaryCompletionClaimCandidatePath, (summary) => {
        summary.completionClaim = "";
      });
    },
  },
  {
    id: "reject-non-string-summary-tested-by",
    candidatePath: nonStringSummaryTestedByCandidatePath,
    expectedError: /candidate summary testedBy must be a non-empty string/,
    prepare: () => {
      writeMalformedSummaryFixture(nonStringSummaryTestedByCandidatePath, (summary) => {
        summary.testedBy = ["TRAE CLI"];
      });
    },
  },
  {
    id: "reject-blank-summary-tested-by",
    candidatePath: blankSummaryTestedByCandidatePath,
    expectedError: /candidate summary testedBy must be a non-empty string/,
    prepare: () => {
      writeMalformedSummaryFixture(blankSummaryTestedByCandidatePath, (summary) => {
        summary.testedBy = "  ";
      });
    },
  },
  {
    id: "reject-summary-missing-passed-tester",
    candidatePath: summaryMissingPassedTesterCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid passed tester must be listed exactly in candidate summary testedBy/,
    prepare: () => {
      writePassedAllSummaryTraceabilityFixture(summaryMissingPassedTesterCandidatePath, (summary) => {
        summary.testedBy = "Another Tester";
      });
    },
  },
  {
    id: "reject-summary-missing-passed-environment",
    candidatePath: summaryMissingPassedEnvironmentCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid passed environment must be listed exactly in candidate summary environments/,
    prepare: () => {
      writePassedAllSummaryTraceabilityFixture(summaryMissingPassedEnvironmentCandidatePath, (summary) => {
        summary.environments = [buildPassedEnvironmentFixture("another-passed-environment")];
      });
    },
  },
  {
    id: "reject-passed-summary-blocked-language",
    candidatePath: passedSummaryBlockedLanguageCandidatePath,
    expectedError: /candidate summary passed state must not describe blocked runtime evidence/,
    prepare: () => {
      writePassedAllSummaryTraceabilityFixture(passedSummaryBlockedLanguageCandidatePath, (summary) => {
        summary.completionClaim = "All cases passed, but no real-device evidence was recorded.";
      });
    },
  },
  {
    id: "reject-passed-summary-missing-app-source-fingerprint",
    candidatePath: passedSummaryMissingFingerprintCandidatePath,
    expectedError: /candidate summary passed environment must include current app source fingerprint/,
    prepare: () => {
      writePassedAllSummaryTraceabilityFixture(passedSummaryMissingFingerprintCandidatePath, (summary) => {
        summary.environments = [
          "Android device model Pixel 8 emulator, Android OS 35 SDK 35, app package com.anonymous.bead_count, source revision missing-fingerprint-negative-fixture",
        ];
      });
    },
  },
  {
    id: "reject-non-string-summary-execution-window",
    candidatePath: nonStringSummaryExecutionWindowCandidatePath,
    expectedError: /candidate summary executionWindow must be a non-empty string/,
    prepare: () => {
      writeMalformedSummaryFixture(nonStringSummaryExecutionWindowCandidatePath, (summary) => {
        summary.executionWindow = ["2026-07-30T00:00:00Z", "2026-07-30T00:01:00Z"];
      });
    },
  },
  {
    id: "reject-blank-summary-execution-window",
    candidatePath: blankSummaryExecutionWindowCandidatePath,
    expectedError: /candidate summary executionWindow must be a non-empty string/,
    prepare: () => {
      writeMalformedSummaryFixture(blankSummaryExecutionWindowCandidatePath, (summary) => {
        summary.executionWindow = " ";
      });
    },
  },
  {
    id: "reject-malformed-summary-execution-window",
    candidatePath: malformedSummaryExecutionWindowCandidatePath,
    expectedError: /candidate summary executionWindow must be an ISO-like timestamp range/,
    prepare: () => {
      writeMalformedSummaryFixture(malformedSummaryExecutionWindowCandidatePath, (summary) => {
        summary.executionWindow = "2026-07-30T00:00:00Z";
      });
    },
  },
  {
    id: "reject-reversed-summary-execution-window",
    candidatePath: reversedSummaryExecutionWindowCandidatePath,
    expectedError: /candidate summary executionWindow must be an ISO-like timestamp range/,
    prepare: () => {
      writeMalformedSummaryFixture(reversedSummaryExecutionWindowCandidatePath, (summary) => {
        summary.executionWindow = "2026-07-30T00:01:00Z/2026-07-30T00:00:00Z";
      });
    },
  },
  {
    id: "reject-non-string-summary-environment",
    candidatePath: nonStringSummaryEnvironmentCandidatePath,
    expectedError: /candidate summary environments must be a non-empty array of non-empty strings/,
    prepare: () => {
      writeMalformedSummaryFixture(nonStringSummaryEnvironmentCandidatePath, (summary) => {
        summary.environments = ["Malformed readiness candidate fixture", 35];
      });
    },
  },
  {
    id: "reject-empty-summary-environments",
    candidatePath: emptySummaryEnvironmentsCandidatePath,
    expectedError: /candidate summary environments must be a non-empty array of non-empty strings/,
    prepare: () => {
      writeMalformedSummaryFixture(emptySummaryEnvironmentsCandidatePath, (summary) => {
        summary.environments = [];
      });
    },
  },
  {
    id: "reject-blank-summary-environment",
    candidatePath: blankSummaryEnvironmentCandidatePath,
    expectedError: /candidate summary environments must be a non-empty array of non-empty strings/,
    prepare: () => {
      writeMalformedSummaryFixture(blankSummaryEnvironmentCandidatePath, (summary) => {
        summary.environments = ["Malformed readiness candidate fixture", " "];
      });
    },
  },
  {
    id: "reject-missing-result-entries",
    candidatePath: missingResultEntriesCandidatePath,
    expectedError: /candidate must include manual native result entries/,
    prepare: () => {
      writeLooseCandidateFixture(missingResultEntriesCandidatePath, {
        schemaVersion: 1,
        summary: buildValidSummaryFixture("Missing result entries"),
      });
    },
  },
  {
    id: "reject-empty-result-entries",
    candidatePath: emptyResultEntriesCandidatePath,
    expectedError: /candidate must include manual native result entries/,
    prepare: () => {
      writeLooseCandidateFixture(emptyResultEntriesCandidatePath, {
        schemaVersion: 1,
        summary: buildValidSummaryFixture("Empty result entries"),
        results: [],
      });
    },
  },
  {
    id: "reject-non-array-result-entries",
    candidatePath: nonArrayResultEntriesCandidatePath,
    expectedError: /candidate must include manual native result entries/,
    prepare: () => {
      writeLooseCandidateFixture(nonArrayResultEntriesCandidatePath, {
        schemaVersion: 1,
        summary: buildValidSummaryFixture("Non-array result entries"),
        results: { caseId: "native-pattern-generated-grid" },
      });
    },
  },
  {
    id: "reject-non-object-result-entry",
    candidatePath: nonObjectResultEntryCandidatePath,
    expectedError: /candidate result 0 must be an object/,
    prepare: () => {
      writeMalformedResultFixture(nonObjectResultEntryCandidatePath, (results) => {
        results[0] = "native-pattern-generated-grid";
      });
    },
  },
  {
    id: "reject-missing-result-case-id",
    candidatePath: missingResultCaseIdCandidatePath,
    expectedError: /candidate result 0 must include caseId/,
    prepare: () => {
      writeMalformedResultFixture(missingResultCaseIdCandidatePath, (results) => {
        delete (results[0] as Record<string, unknown>).caseId;
      });
    },
  },
  {
    id: "reject-invalid-result-status",
    candidatePath: invalidResultStatusCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid has invalid status/,
    prepare: () => {
      writeMalformedResultFixture(invalidResultStatusCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).status = "complete";
      });
    },
  },
  {
    id: "reject-missing-result-tester",
    candidatePath: missingResultTesterCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty tester/,
    prepare: () => {
      writeMalformedResultFixture(missingResultTesterCandidatePath, (results) => {
        delete (results[0] as Record<string, unknown>).tester;
      });
    },
  },
  {
    id: "reject-non-string-result-tester",
    candidatePath: nonStringResultTesterCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty tester/,
    prepare: () => {
      writeMalformedResultFixture(nonStringResultTesterCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).tester = ["TRAE CLI"];
      });
    },
  },
  {
    id: "reject-blank-result-tester",
    candidatePath: blankResultTesterCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty tester/,
    prepare: () => {
      writeMalformedResultFixture(blankResultTesterCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).tester = " ";
      });
    },
  },
  {
    id: "reject-missing-result-executed-at",
    candidatePath: missingResultExecutedAtCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty executedAt/,
    prepare: () => {
      writeMalformedResultFixture(missingResultExecutedAtCandidatePath, (results) => {
        delete (results[0] as Record<string, unknown>).executedAt;
      });
    },
  },
  {
    id: "reject-non-string-result-executed-at",
    candidatePath: nonStringResultExecutedAtCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty executedAt/,
    prepare: () => {
      writeMalformedResultFixture(nonStringResultExecutedAtCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).executedAt = ["2026-07-30T00:00:00Z"];
      });
    },
  },
  {
    id: "reject-blank-result-executed-at",
    candidatePath: blankResultExecutedAtCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty executedAt/,
    prepare: () => {
      writeMalformedResultFixture(blankResultExecutedAtCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).executedAt = " ";
      });
    },
  },
  {
    id: "reject-malformed-result-executed-at",
    candidatePath: malformedResultExecutedAtCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid executedAt must be an ISO-like timestamp/,
    prepare: () => {
      writeMalformedResultFixture(malformedResultExecutedAtCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).executedAt = "2026/07/30 00:00:00";
      });
    },
  },
  {
    id: "reject-result-executed-at-outside-summary-window",
    candidatePath: resultExecutedAtOutsideSummaryWindowCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid executedAt must fall within candidate summary executionWindow/,
    prepare: () => {
      const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResultsLooseFixture;
      liveResults.summary.executionWindow = "2026-07-30T00:00:00Z/2026-07-30T00:01:00Z";
      fillCompletionBlockerCoverage(liveResults as ManualResultsFixture);
      (liveResults.results[0] as Record<string, unknown>).executedAt = "2026-07-30T00:02:00Z";
      writeFileSync(resultExecutedAtOutsideSummaryWindowCandidatePath, `${JSON.stringify(liveResults, null, 2)}\n`);
    },
  },
  {
    id: "reject-missing-result-environment",
    candidatePath: missingResultEnvironmentCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty environment/,
    prepare: () => {
      writeMalformedResultFixture(missingResultEnvironmentCandidatePath, (results) => {
        delete (results[0] as Record<string, unknown>).environment;
      });
    },
  },
  {
    id: "reject-non-string-result-environment",
    candidatePath: nonStringResultEnvironmentCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty environment/,
    prepare: () => {
      writeMalformedResultFixture(nonStringResultEnvironmentCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).environment = ["Android"];
      });
    },
  },
  {
    id: "reject-blank-result-environment",
    candidatePath: blankResultEnvironmentCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty environment/,
    prepare: () => {
      writeMalformedResultFixture(blankResultEnvironmentCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).environment = " ";
      });
    },
  },
  {
    id: "reject-missing-result-blocker-coverage",
    candidatePath: missingResultBlockerCoverageCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include completionBlockersCoveredWhenPassed/,
    prepare: () => {
      writeMalformedResultFixture(missingResultBlockerCoverageCandidatePath, (results) => {
        delete (results[0] as Record<string, unknown>).completionBlockersCoveredWhenPassed;
      });
    },
  },
  {
    id: "reject-empty-result-blocker-coverage",
    candidatePath: emptyResultBlockerCoverageCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include completionBlockersCoveredWhenPassed/,
    prepare: () => {
      writeMalformedResultFixture(emptyResultBlockerCoverageCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).completionBlockersCoveredWhenPassed = [];
      });
    },
  },
  {
    id: "reject-non-string-result-blocker-coverage",
    candidatePath: nonStringResultBlockerCoverageCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include completionBlockersCoveredWhenPassed/,
    prepare: () => {
      writeMalformedResultFixture(nonStringResultBlockerCoverageCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).completionBlockersCoveredWhenPassed = [
          "导入拼豆图纸并自动识别数量",
          35,
        ];
      });
    },
  },
  {
    id: "reject-missing-result-observations",
    candidatePath: missingResultObservationsCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty observations/,
    prepare: () => {
      writeMalformedResultFixture(missingResultObservationsCandidatePath, (results) => {
        delete (results[0] as Record<string, unknown>).observations;
      });
    },
  },
  {
    id: "reject-non-string-result-observations",
    candidatePath: nonStringResultObservationsCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty observations/,
    prepare: () => {
      writeMalformedResultFixture(nonStringResultObservationsCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).observations = ["blocked"];
      });
    },
  },
  {
    id: "reject-blank-result-observations",
    candidatePath: blankResultObservationsCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include non-empty observations/,
    prepare: () => {
      writeMalformedResultFixture(blankResultObservationsCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).observations = " ";
      });
    },
  },
  {
    id: "reject-malformed-result-object",
    candidatePath: malformedResultCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include evidence paths/,
    prepare: () => {
      writeFileSync(
        malformedResultCandidatePath,
        `${JSON.stringify(
          {
            schemaVersion: 1,
            updatedAt: "2026-07-30",
            summary: {
              overallStatus: "blocked",
              completionClaim: "Malformed candidate for readiness negative verification.",
              testedBy: "TRAE CLI",
              executionWindow: "2026-07-30T00:00:00Z/2026-07-30T00:01:00Z",
              environments: ["Malformed readiness candidate fixture"],
            },
            results: [
              {
                caseId: "native-pattern-generated-grid",
                status: "blocked",
                tester: "TRAE CLI",
                executedAt: "2026-07-30T00:00:00Z",
                environment: "Malformed readiness candidate fixture",
                completionBlockersCoveredWhenPassed:
                  completionBlockersByCase.get("native-pattern-generated-grid") ?? [],
                observations: "Blocked malformed candidate fixture.",
              },
            ],
          },
          null,
          2,
        )}\n`,
      );
    },
  },
  {
    id: "reject-non-array-result-evidence",
    candidatePath: nonArrayResultEvidenceCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include evidence paths/,
    prepare: () => {
      writeMalformedResultFixture(nonArrayResultEvidenceCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).evidence = "docs/test-cases/native-manual-runbook.md";
      });
    },
  },
  {
    id: "reject-empty-result-evidence",
    candidatePath: emptyResultEvidenceCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include evidence paths/,
    prepare: () => {
      writeMalformedResultFixture(emptyResultEvidenceCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).evidence = [];
      });
    },
  },
  {
    id: "reject-non-string-result-evidence",
    candidatePath: nonStringResultEvidenceCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must include evidence paths/,
    prepare: () => {
      writeMalformedResultFixture(nonStringResultEvidenceCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).evidence = ["docs/test-cases/native-manual-runbook.md", 35];
      });
    },
  },
  {
    id: "reject-duplicate-result-evidence",
    candidatePath: duplicateResultEvidenceCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid must not duplicate evidence path docs\/test-cases\/native-manual-runbook\.md/,
    prepare: () => {
      writeMalformedResultFixture(duplicateResultEvidenceCandidatePath, (results) => {
        (results[0] as Record<string, unknown>).evidence = [
          "docs/test-cases/native-manual-runbook.md",
          "docs/test-cases/native-manual-runbook.md",
        ];
      });
    },
  },
  {
    id: "reject-wrong-completion-blocker-coverage",
    candidatePath: wrongCompletionBlockerCoverageCandidatePath,
    expectedError:
      /candidate result native-pattern-generated-grid completionBlockersCoveredWhenPassed must match objective blocker coverage/,
    prepare: () => {
      const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as ManualResultsFixture;
      fillCompletionBlockerCoverage(liveResults);
      const target = liveResults.results.find((result) => result.caseId === "native-pattern-generated-grid");
      assert(target, "native-pattern-generated-grid result must exist");
      target.completionBlockersCoveredWhenPassed = ["测试所有功能"];
      writeFileSync(wrongCompletionBlockerCoverageCandidatePath, `${JSON.stringify(liveResults, null, 2)}\n`);
    },
  },
  {
    id: "reject-pending-only-candidate",
    candidatePath: pendingOnlyCandidatePath,
    expectedError: /candidate must contain at least one executed manual\/native result/,
    prepare: () => {
      const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as {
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
          observations: string;
        }>;
      };
      liveResults.summary.overallStatus = "pending";
      liveResults.summary.completionClaim = "Pending-only candidate fixture for readiness negative verification.";
      liveResults.summary.testedBy = "TRAE CLI";
      liveResults.summary.executionWindow = "2026-07-30T00:00:00Z/2026-07-30T00:01:00Z";
      liveResults.summary.environments = ["Pending-only readiness candidate fixture"];
      for (const result of liveResults.results) {
        result.status = "pending";
        result.tester = "";
        result.executedAt = "";
        result.environment = "";
        result.observations = "Pending-only candidate fixture with no executed case.";
      }
      writeManualResultsFixture(pendingOnlyCandidatePath, liveResults as ManualResultsFixture);
    },
  },
  {
    id: "block-valid-shaped-candidate-while-queue-has-missing-evidence",
    candidatePath: blockedByQueueCandidatePath,
    expectedError: QUEUE_OR_REQUIRED_CASE_BLOCK_ERROR,
    expectedReadinessStatus: "blocked_missing_queue_evidence",
    prepare: () => {
      writeLiveManualResultsFixture(blockedByQueueCandidatePath);
    },
  },
  {
    id: "block-valid-shaped-candidate-while-capture-manifest-has-missing-artifacts",
    candidatePath: blockedByCaptureManifestCandidatePath,
    expectedError: QUEUE_OR_REQUIRED_CASE_BLOCK_ERROR,
    expectedReadinessStatus: "blocked_missing_queue_evidence",
    expectedQueueMissingEvidence: false,
    prepare: () => {
      writeQueueCountsCompleteButCaptureManifestMissingFixture();
      writeLiveManualResultsFixture(blockedByCaptureManifestCandidatePath);
    },
  },
  {
    id: "reject-incomplete-candidate-with-complete-queue",
    candidatePath: incompleteWithCompleteQueueCandidatePath,
    expectedError: /candidate must pass every required manual\/native case before it can be applied/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeLiveManualResultsFixture(incompleteWithCompleteQueueCandidatePath);
    },
  },
  {
    id: "reject-candidate-duplicate-case-with-complete-queue",
    candidatePath: duplicateCaseWithCompleteQueueCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid is duplicated/,
    prepare: () => {
      const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as {
        results: Array<{ caseId: string }>;
      };
      liveResults.results = [...liveResults.results, { ...liveResults.results[0] }];
      writeManualResultsFixture(duplicateCaseWithCompleteQueueCandidatePath, liveResults as ManualResultsFixture);
    },
  },
  {
    id: "reject-candidate-unknown-case-with-complete-queue",
    candidatePath: unknownCaseWithCompleteQueueCandidatePath,
    expectedError: /candidate result unknown-native-manual-case is not linked to a known manual\/native case/,
    prepare: () => {
      const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as {
        results: Array<{ caseId: string; completionBlockersCoveredWhenPassed?: string[] }>;
      };
      liveResults.results = [
        ...liveResults.results,
        {
          ...liveResults.results[0],
          caseId: "unknown-native-manual-case",
          completionBlockersCoveredWhenPassed: completionBlockersByCase.get(liveResults.results[0].caseId) ?? [],
        },
      ];
      writeManualResultsFixture(unknownCaseWithCompleteQueueCandidatePath, liveResults as ManualResultsFixture);
    },
  },
  {
    id: "reject-candidate-missing-required-case-with-complete-queue",
    candidatePath: missingRequiredCaseWithCompleteQueueCandidatePath,
    expectedError: /candidate is missing required manual\/native case human-visual-review/,
    prepare: () => {
      const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as {
        results: Array<{ caseId: string }>;
      };
      liveResults.results = liveResults.results.filter((result) => result.caseId !== "human-visual-review");
      writeManualResultsFixture(missingRequiredCaseWithCompleteQueueCandidatePath, liveResults as ManualResultsFixture);
    },
  },
  {
    id: "reject-passed-candidate-missing-execution-queue-evidence",
    candidatePath: passedMissingQueueEvidenceCandidatePath,
    expectedError: /candidate passed result evidence must include every required native\/manual execution queue artifact/,
    prepare: () => {
      writePassedMissingQueueEvidenceCandidate(passedMissingQueueEvidenceCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-evidence-outside-execution-queue",
    candidatePath: passedWithOutsideEvidenceCandidatePath,
    expectedError: /candidate passed result evidence must be produced by the native\/manual execution queue/,
    prepare: () => {
      const liveResults = JSON.parse(readFileSync(LIVE_RESULTS_PATH, "utf8")) as {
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
          captureCommands?: string[];
          observations: string;
        }>;
      };
      liveResults.summary.overallStatus = "blocked";
      liveResults.summary.completionClaim = "Invalid passed candidate fixture for readiness negative verification.";
      liveResults.summary.testedBy = "TRAE CLI";
      liveResults.summary.executionWindow = "2026-07-27T00:00:00Z/2026-08-06T00:00:00Z";
      liveResults.summary.environments = [
        passedEnvironmentFixture("outside-evidence-negative-fixture"),
      ];
      liveResults.results[0].status = "passed";
      liveResults.results[0].tester = "TRAE CLI";
      liveResults.results[0].executedAt = "2026-07-30T00:00:00Z";
      liveResults.results[0].environment =
        passedEnvironmentFixture("outside-evidence-negative-fixture");
      liveResults.results[0].captureCommands = queueCaptureCommandsForCase(liveResults.results[0].caseId);
      liveResults.results[0].evidence = ["docs/test-cases/native-readiness-report.json"];
      liveResults.results[0].observations = "Invalid passed candidate fixture using evidence outside the native execution queue.";
      writeManualResultsFixture(passedWithOutsideEvidenceCandidatePath, liveResults as ManualResultsFixture);
    },
  },
  {
    id: "reject-passed-candidate-with-serial-mismatched-capture-evidence",
    candidatePath: passedWithSerialMismatchCandidatePath,
    expectedError:
      /candidate passed capture evidence must use the same adb serial for media and foreground: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy-screenshot-status\.txt docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy-focus\.txt docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy-activity-top\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualSerialMismatchFixture(passedWithSerialMismatchCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-stale-app-source-fingerprint",
    candidatePath: passedWithStaleFingerprintCandidatePath,
    expectedError:
      /candidate result native-pattern-generated-grid passed environment must include current app source fingerprint/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualStaleFingerprintFixture(passedWithStaleFingerprintCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-blocked-runtime-language",
    candidatePath: passedWithBlockedRuntimeLanguageCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid passed observations still describe a blocker/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualBlockedRuntimeLanguageFixture(passedWithBlockedRuntimeLanguageCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-blocked-runtime-environment",
    candidatePath: passedWithBlockedRuntimeEnvironmentCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid passed environment still describes blocked runtime evidence/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualBlockedRuntimeEnvironmentFixture(passedWithBlockedRuntimeEnvironmentCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-missing-capture-commands",
    candidatePath: passedWithMissingCaptureCommandsCandidatePath,
    expectedError:
      /candidate result native-pattern-generated-grid passed result must keep capture commands used for evidence collection/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMissingCaptureCommandsFixture(passedWithMissingCaptureCommandsCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-duplicate-capture-command",
    candidatePath: passedWithDuplicateCaptureCommandCandidatePath,
    expectedError:
      /candidate result native-pattern-generated-grid passed result must not duplicate capture command CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=[^ ]+ npm run test:native-case-evidence/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualDuplicateCaptureCommandFixture(passedWithDuplicateCaptureCommandCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-mismatched-capture-commands",
    candidatePath: passedWithMismatchedCaptureCommandsCandidatePath,
    expectedError:
      /candidate result native-pattern-generated-grid passed captureCommands must match native\/manual execution queue commands/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMismatchedCaptureCommandsFixture(passedWithMismatchedCaptureCommandsCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-environment-missing-package",
    candidatePath: passedWithEnvironmentMissingPackageCandidatePath,
    expectedError: /candidate result native-pattern-generated-grid passed environment must include app package com\.anonymous\.bead_count/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualEnvironmentMissingPackageFixture(passedWithEnvironmentMissingPackageCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-invalid-capture-provenance",
    candidatePath: passedWithInvalidCaptureProvenanceCandidatePath,
    expectedError:
      /candidate passed capture provenance evidence must record Capture label: busy: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy-capture-provenance\.txt docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy\.png/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualInvalidCaptureProvenanceFixture(passedWithInvalidCaptureProvenanceCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-missing-reviewed-evidence-path",
    candidatePath: passedWithMissingReviewedEvidenceCandidatePath,
    expectedError:
      /candidate passed result notes must list every declared evidence file: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy\.png/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMissingReviewedEvidenceFixture(passedWithMissingReviewedEvidenceCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-missing-reviewed-base-device-evidence-path",
    candidatePath: passedWithMissingReviewedBaseDeviceEvidenceCandidatePath,
    expectedError:
      /candidate passed result notes must list every declared evidence file: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/adb-devices\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMissingReviewedBaseDeviceEvidenceFixture(passedWithMissingReviewedBaseDeviceEvidenceCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-reviewed-evidence-narrative-only",
    candidatePath: passedWithNarrativeOnlyReviewedEvidenceCandidatePath,
    expectedError:
      /candidate passed result notes must list every declared evidence file: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-detail\.png/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualNarrativeOnlyReviewedEvidenceFixture(passedWithNarrativeOnlyReviewedEvidenceCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-missing-reviewed-notes-evidence-path",
    candidatePath: passedWithMissingReviewedNotesEvidenceCandidatePath,
    expectedError:
      /candidate passed result notes must list every declared evidence file: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-notes\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMissingReviewedNotesEvidenceFixture(passedWithMissingReviewedNotesEvidenceCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-undeclared-reviewed-evidence-path",
    candidatePath: passedWithUndeclaredReviewedEvidenceCandidatePath,
    expectedError:
      /candidate passed result notes must not list undeclared evidence file: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-unlisted\.png/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualUndeclaredReviewedEvidenceFixture(passedWithUndeclaredReviewedEvidenceCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-duplicate-reviewed-evidence-path",
    candidatePath: passedWithDuplicateReviewedEvidencePathCandidatePath,
    expectedError:
      /candidate passed result notes must not list duplicate reviewed evidence file: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy\.png/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualDuplicateReviewedEvidencePathFixture(passedWithDuplicateReviewedEvidencePathCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-duplicate-reviewed-evidence-section",
    candidatePath: passedWithDuplicateReviewedEvidenceSectionCandidatePath,
    expectedError:
      /candidate passed result notes must list every declared evidence file: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-notes\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualDuplicateReviewedEvidenceSectionFixture(passedWithDuplicateReviewedEvidenceSectionCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-missing-evidence-review-summary",
    candidatePath: passedWithMissingEvidenceReviewSummaryCandidatePath,
    expectedError:
      /candidate passed result notes must include exactly one Evidence reviewed summary: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-notes\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMissingEvidenceReviewSummaryFixture(passedWithMissingEvidenceReviewSummaryCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-thin-evidence-review-summary",
    candidatePath: passedWithThinEvidenceReviewSummaryCandidatePath,
    expectedError:
      /candidate passed result notes Evidence reviewed summary is too thin: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-notes\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualThinEvidenceReviewSummaryFixture(passedWithThinEvidenceReviewSummaryCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-missing-notes-app-source-fingerprint",
    candidatePath: passedWithMissingNotesAppSourceFingerprintCandidatePath,
    expectedError:
      /candidate passed result notes must include current app source fingerprint: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-notes\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMissingNotesAppSourceFingerprintFixture(passedWithMissingNotesAppSourceFingerprintCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-missing-notes-app-source-fingerprint-files",
    candidatePath: passedWithMissingNotesAppSourceFingerprintFilesCandidatePath,
    expectedError:
      /candidate passed result notes must include current app source fingerprint files: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-notes\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMissingNotesAppSourceFingerprintFilesFixture(
        passedWithMissingNotesAppSourceFingerprintFilesCandidatePath,
      );
    },
  },
  {
    id: "reject-passed-candidate-with-flat-screenshot-evidence",
    candidatePath: passedWithFlatScreenshotCandidatePath,
    expectedError:
      /candidate passed media evidence native-pattern-generated-grid PNG evidence is visually too flat: docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-[^ ]+\.png: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-[^ ]+\.png/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualFlatScreenshotFixture(passedWithFlatScreenshotCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-invalid-video-evidence",
    candidatePath: passedWithInvalidVideoCandidatePath,
    expectedError:
      /candidate passed media evidence native-runtime-responsiveness MP4 evidence (?:has invalid first box size|is missing ftyp signature|is too small to be substantive): docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export\.mp4: native-runtime-responsiveness docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export\.mp4/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualInvalidVideoFixture(passedWithInvalidVideoCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-wrong-output-video-status-evidence",
    candidatePath: passedWithWrongOutputVideoStatusCandidatePath,
    expectedError:
      /candidate passed case video status evidence must pull screenrecord to docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export\.mp4: native-runtime-responsiveness docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export-screenrecord-status\.txt docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export\.mp4/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualWrongOutputVideoStatusFixture(passedWithWrongOutputVideoStatusCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-serial-mismatch-video-status-evidence",
    candidatePath: passedWithSerialMismatchVideoStatusCandidatePath,
    expectedError:
      /candidate passed case video status evidence must use the same online adb device serial for screenrecord: native-runtime-responsiveness docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export-screenrecord-status\.txt docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export\.mp4/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualSerialMismatchVideoStatusFixture(passedWithSerialMismatchVideoStatusCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-pull-serial-mismatch-video-status-evidence",
    candidatePath: passedWithPullSerialMismatchVideoStatusCandidatePath,
    expectedError:
      /candidate passed case video status evidence must use the same adb serial for screenrecord and pull: native-runtime-responsiveness docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export-screenrecord-status\.txt docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export\.mp4/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualPullSerialMismatchVideoStatusFixture(passedWithPullSerialMismatchVideoStatusCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-stale-video-status-evidence",
    candidatePath: passedWithStaleVideoStatusCandidatePath,
    expectedError:
      /candidate passed case video status evidence must record outputSha256: native-runtime-responsiveness docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export-screenrecord-status\.txt docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-export\.mp4/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualStaleVideoStatusFixture(passedWithStaleVideoStatusCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-missing-human-review-native-screen-evidence",
    candidatePath: passedWithMissingHumanReviewNativeScreenCandidatePath,
    expectedError:
      /candidate passed result evidence must include every required native\/manual execution queue artifact: human-visual-review docs\/test-cases\/native-device-evidence\/native-visual-review-inventory\.png/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMissingHumanReviewNativeScreenFixture(passedWithMissingHumanReviewNativeScreenCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-missing-human-review-reviewed-web-report-evidence",
    candidatePath: passedWithMissingHumanReviewReviewedWebReportCandidatePath,
    expectedError:
      /candidate passed result notes must list every declared evidence file: human-visual-review docs\/test-cases\/web-visual-review-report\.json/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMissingHumanReviewReviewedWebReportFixture(passedWithMissingHumanReviewReviewedWebReportCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-missing-human-review-account-export-ui-status-evidence",
    candidatePath: passedWithMissingHumanReviewAccountExportUiStatusCandidatePath,
    expectedError:
      /candidate passed result evidence must include every required native\/manual execution queue artifact: human-visual-review docs\/test-cases\/native-device-evidence\/native-visual-review-account-export-ui-hierarchy-status\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMissingHumanReviewAccountExportUiStatusFixture(
        passedWithMissingHumanReviewAccountExportUiStatusCandidatePath,
      );
    },
  },
  {
    id: "reject-passed-candidate-with-invalid-gfxinfo-evidence",
    candidatePath: passedWithInvalidGfxinfoCandidatePath,
    expectedError:
      /candidate passed gfxinfo evidence must include Android frame timing output: native-runtime-responsiveness docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-backup-import-gfxinfo\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualInvalidGfxinfoFixture(passedWithInvalidGfxinfoCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-invalid-ui-hierarchy-evidence",
    candidatePath: passedWithInvalidUiHierarchyCandidatePath,
    expectedError:
      /candidate passed UI hierarchy evidence must include native UI nodes: native-runtime-responsiveness docs\/test-cases\/native-device-evidence\/native-runtime-responsiveness-recognition-ui\.xml/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualInvalidUiHierarchyFixture(passedWithInvalidUiHierarchyCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-invalid-device-props-evidence",
    candidatePath: passedWithInvalidDevicePropsCandidatePath,
    expectedError:
      /candidate passed base device props evidence must include non-placeholder manufacturer: native-runtime-responsiveness docs\/test-cases\/native-device-evidence\/device-props\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualInvalidDevicePropsFixture(passedWithInvalidDevicePropsCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-stale-base-screenshot-status-evidence",
    candidatePath: passedWithStaleBaseScreenshotStatusCandidatePath,
    expectedError:
      /candidate passed base screenshot status evidence must record outputSha256: native-runtime-responsiveness docs\/test-cases\/native-device-evidence\/screenshot-status\.txt docs\/test-cases\/native-device-evidence\/current-screen\.png/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualStaleBaseScreenshotStatusFixture(passedWithStaleBaseScreenshotStatusCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-stale-base-ui-hierarchy-status-evidence",
    candidatePath: passedWithStaleBaseUiHierarchyStatusCandidatePath,
    expectedError:
      /candidate passed base UI hierarchy status evidence must record outputSha256: native-runtime-responsiveness docs\/test-cases\/native-device-evidence\/ui-hierarchy-status\.txt docs\/test-cases\/native-device-evidence\/current-ui\.xml/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualStaleBaseUiHierarchyStatusFixture(passedWithStaleBaseUiHierarchyStatusCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-stale-case-screenshot-status-evidence",
    candidatePath: passedWithStaleCaseScreenshotStatusCandidatePath,
    expectedError:
      /candidate passed case screenshot status evidence must record outputSha256: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy-screenshot-status\.txt docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy\.png/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualStaleCaseScreenshotStatusFixture(passedWithStaleCaseScreenshotStatusCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-wrong-output-case-screenshot-status-evidence",
    candidatePath: passedWithWrongOutputCaseScreenshotStatusCandidatePath,
    expectedError:
      /candidate passed case screenshot status evidence must write adb screencap to docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy\.png: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy-screenshot-status\.txt docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy\.png/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualWrongOutputCaseScreenshotStatusFixture(passedWithWrongOutputCaseScreenshotStatusCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-serial-mismatch-case-screenshot-status-evidence",
    candidatePath: passedWithSerialMismatchCaseScreenshotStatusCandidatePath,
    expectedError:
      /candidate passed case screenshot status evidence must use the same online adb device serial: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy-screenshot-status\.txt docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy\.png/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualSerialMismatchCaseScreenshotStatusFixture(passedWithSerialMismatchCaseScreenshotStatusCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-wrong-app-foreground-evidence",
    candidatePath: passedWithWrongAppForegroundCandidatePath,
    expectedError:
      /candidate passed foreground evidence must show com\.anonymous\.bead_count or the allowed system UI in focus or top activity: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy-focus\.txt docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy-activity-top\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualWrongAppForegroundFixture(passedWithWrongAppForegroundCandidatePath);
    },
  },
  {
    id: "reject-passed-candidate-with-missing-foreground-focus-evidence",
    candidatePath: passedWithMissingForegroundFocusCandidatePath,
    expectedError: /candidate passed result evidence must include every required native\/manual execution queue artifact: native-pattern-generated-grid docs\/test-cases\/native-device-evidence\/native-pattern-generated-grid-busy-focus\.txt/,
    prepare: () => {
      writeQueueCompleteFixture();
      writeNativeManualMissingForegroundFocusFixture(passedWithMissingForegroundFocusCandidatePath);
    },
  },
  {
    id: "block-valid-shaped-candidate-while-capture-artifact-files-are-missing",
    candidatePath: blockedByMissingArtifactFilesCandidatePath,
    expectedError: QUEUE_CAPTURE_ARTIFACT_FILE_BLOCK_ERROR,
    expectedReadinessStatus: "blocked_missing_queue_evidence",
    expectedQueueMissingEvidence: false,
    expectedCaptureManifestComplete: true,
    expectedCurrentCaptureArtifactsComplete: false,
    prepare: () => {
      writeQueueCompleteReportFixture();
      removeFirstCurrentCaptureArtifact();
      writeLiveManualResultsFixture(blockedByMissingArtifactFilesCandidatePath);
    },
  },
  {
    id: "reject-missing-candidate",
    candidatePath: missingCandidatePath,
    expectedError: /manual native result candidate is missing/,
  },
];

const liveResultShaBefore = sha256Path(LIVE_RESULTS_PATH);
const startedAt = Date.now();
let lastProgressLogAt = 0;
const logProgress = (completed: number, total: number, force = false) => {
  const elapsedMs = Date.now() - startedAt;
  if (!force && completed !== 1 && completed !== total && completed % 10 !== 0 && elapsedMs - lastProgressLogAt < progressLogIntervalMs) {
    return;
  }
  lastProgressLogAt = elapsedMs;
  console.log(
    `Native manual result readiness negative verification progress: ${completed}/${total} invalid candidates checked after ${Math.round(
      elapsedMs / 1000,
    )}s.`,
  );
};
let caseResults: Array<{
  id: string;
  candidate: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  expectedError: string;
  matchedError: string;
  readinessStatus: string;
  stdoutTail: string[];
  stderrTail: string[];
  passed: true;
}> = [];

try {
  console.log(`Native manual result readiness negative verification started: ${negativeCases.length} invalid candidates.`);
  caseResults = negativeCases.map((negativeCase, index) => {
    cleanupNativeManualSerialMismatchFixture();
    cleanupPlaceholderCaptureArtifacts();
    writeFileSync(QUEUE_REPORT_PATH, queueReportTextBefore);
    negativeCase.prepare?.();
    const result = spawnSync("npm", ["run", "test:native-result-readiness"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        ...process.env,
        MANUAL_NATIVE_RESULTS_PATH: negativeCase.candidatePath,
      },
      timeout: 120000,
    });
    const output = `${result.stdout}\n${result.stderr}`;
    const failedAsExpected = result.status !== 0 && negativeCase.expectedError.test(output);
    const matchedError = negativeCase.expectedError.exec(output)?.[0] ?? "";
    assert(
      failedAsExpected,
      `${negativeCase.id} did not fail with expected readiness verifier error. exit=${result.status} stdout=${result.stdout} stderr=${result.stderr}`,
    );
    assert.equal(
      sha256Path(LIVE_RESULTS_PATH),
      liveResultShaBefore,
      `${negativeCase.id} must not modify manual-native-results.json`,
    );
    const readinessReport = JSON.parse(readFileSync(READINESS_REPORT_PATH, "utf8")) as {
      status: string;
      readyForApply: boolean;
      queue: {
        missingEvidence: number;
        queueCaptureManifestComplete: boolean;
        queueCurrentCaptureArtifactsComplete: boolean;
        blockedCases: unknown[];
      };
      validationStdoutTail?: string[];
      validationStderrTail?: string[];
    };
    assert.equal(readinessReport.readyForApply, false, `${negativeCase.id} must not report readyForApply`);
    if (negativeCase.expectedReadinessStatus) {
      assert.equal(readinessReport.status, negativeCase.expectedReadinessStatus, `${negativeCase.id} readiness status mismatch`);
      if (negativeCase.expectedQueueMissingEvidence === false) {
        assert.equal(readinessReport.queue.missingEvidence, 0, `${negativeCase.id} must keep missing queue evidence counts complete`);
        assert.equal(readinessReport.queue.blockedCases.length, 0, `${negativeCase.id} must keep blocked queue cases complete`);
        assert.equal(
          readinessReport.queue.queueCaptureManifestComplete,
          negativeCase.expectedCaptureManifestComplete ?? false,
          `${negativeCase.id} capture manifest completeness mismatch`,
        );
        if (negativeCase.expectedCurrentCaptureArtifactsComplete !== undefined) {
          assert.equal(
            readinessReport.queue.queueCurrentCaptureArtifactsComplete,
            negativeCase.expectedCurrentCaptureArtifactsComplete,
            `${negativeCase.id} current capture artifact completeness mismatch`,
          );
        }
      } else {
        assert(readinessReport.queue.missingEvidence > 0, `${negativeCase.id} must expose missing queue evidence`);
        assert(readinessReport.queue.blockedCases.length > 0, `${negativeCase.id} must expose blocked queue cases`);
      }
    } else {
      assert.equal(readinessReport.status, "candidate_rejected", `${negativeCase.id} readiness status mismatch`);
    }
    if (negativeCase.expectedValidationError) {
      const validationOutput = [
        ...(readinessReport.validationStdoutTail ?? []),
        ...(readinessReport.validationStderrTail ?? []),
      ].join("\n");
      assert(
        negativeCase.expectedValidationError.test(validationOutput),
        `${negativeCase.id} readiness report must include expected manual-plan validation error`,
      );
    }

    const completed = index + 1;
    logProgress(completed, negativeCases.length);

    return {
      id: negativeCase.id,
      candidate: repoRelative(negativeCase.candidatePath),
      exitCode: result.status,
      signal: result.signal,
      expectedError: negativeCase.expectedError.source,
      matchedError,
      readinessStatus: readinessReport.status,
      stdoutTail: commandTail(result.stdout),
      stderrTail: commandTail(result.stderr),
      passed: true,
    };
  });
} finally {
  writeFileSync(QUEUE_REPORT_PATH, queueReportTextBefore);
  writeFileSync(MANUAL_PLAN_REPORT_PATH, manualPlanReportTextBefore);
  cleanupNativeManualSerialMismatchFixture();
  cleanupPlaceholderCaptureArtifacts();
  rmSync(TEMP_DIR, { recursive: true, force: true });
}

const readinessReportReset = spawnSync("npm", ["run", "test:native-result-readiness"], {
  cwd: process.cwd(),
  encoding: "utf8",
  timeout: 120000,
});
assert.equal(
  readinessReportReset.status,
  0,
  `failed to reset native result readiness report: ${readinessReportReset.stderr}`,
);
const finalReadinessReport = JSON.parse(readFileSync(READINESS_REPORT_PATH, "utf8")) as {
  passed: boolean;
  status: string;
  readyForApply: boolean;
  candidate: string | null;
  manualPlanReport: {
    path: string;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  candidateChecks: {
    manualPlanReportAppSourceFingerprintCurrent: boolean | null;
    manualPlanReportSourceSnapshotsCurrent: boolean | null;
  };
  sourceSnapshots: Array<{ file: string; sha256: string }>;
};
assert.equal(finalReadinessReport.passed, true, "reset readiness report must pass");
assert.equal(finalReadinessReport.status, "not_requested", "reset readiness report must be no-op");
assert.equal(finalReadinessReport.readyForApply, false, "reset readiness report must not be ready for apply");
assert.equal(finalReadinessReport.candidate, null, "reset readiness report must not keep a candidate");
assert.equal(
  finalReadinessReport.sourceSnapshots.find((snapshot) => snapshot.file === repoRelative(MANUAL_PLAN_REPORT_PATH))?.sha256,
  undefined,
  "readiness report must not snapshot manual-native-plan-report.json and create a report dependency cycle",
);
assert.deepEqual(
  {
    path: finalReadinessReport.manualPlanReport.path,
    appSourceFingerprintCurrent: finalReadinessReport.manualPlanReport.appSourceFingerprintCurrent,
    sourceSnapshotsCurrent: finalReadinessReport.manualPlanReport.sourceSnapshotsCurrent,
    manualCompletionAchieved: finalReadinessReport.manualPlanReport.manualCompletionAchieved,
    candidateCheckAppSourceFingerprintCurrent:
      finalReadinessReport.candidateChecks.manualPlanReportAppSourceFingerprintCurrent,
    candidateCheckSourceSnapshotsCurrent: finalReadinessReport.candidateChecks.manualPlanReportSourceSnapshotsCurrent,
  },
  {
    path: repoRelative(MANUAL_PLAN_REPORT_PATH),
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: false,
    candidateCheckAppSourceFingerprintCurrent: true,
    candidateCheckSourceSnapshotsCurrent: true,
  },
  "readiness report must expose current manual plan report gates without snapshotting the plan report",
);
assert.equal(
  sha256Path(MANUAL_PLAN_REPORT_PATH),
  createHash("sha256").update(manualPlanReportTextBefore).digest("hex"),
  "readiness negative verification must restore the incoming manual plan report",
);

const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  sourceResults: repoRelative(LIVE_RESULTS_PATH),
  liveResultSha256: liveResultShaBefore,
  durationMs: Date.now() - startedAt,
  progressLogIntervalMs,
  caseCount: caseResults.length,
  cases: caseResults,
  finalReadinessReport: repoRelative(READINESS_REPORT_PATH),
  completionBoundary: nativeManualResultNegativeGuardrailBoundary,
  limitation:
    "This negative verifier confirms the native manual result readiness preflight rejects live, template, generated-draft, candidate-skeleton, candidate-init/apply/queue/readiness report path, copied-placeholder, invalid-JSON, symlink, hardlink-to-disallowed-source, directory, report-shaped, missing or wrong schema version, non-object candidate, missing or non-object summary, missing or non-array result entries, malformed-summary, blank-summary, malformed-result, blank-result-tester, blank-result-executedAt, result-executedAt-outside-summary-window, blank-result-environment, blank-result-observations, duplicate result evidence paths, wrong completion blocker coverage, pending-only, duplicate-case, unknown-case, missing-required-case, passed evidence missing required native/manual execution queue artifacts, passed evidence outside the native/manual execution queue, passed capture evidence with mismatched adb serials, passed evidence with stale app source fingerprints, passed evidence with blocked runtime language, passed evidence with missing capture commands, passed evidence with duplicate capture commands, passed evidence with mismatched capture commands, passed evidence with environment missing app package, passed invalid capture provenance evidence, passed evidence with missing reviewed evidence files, passed evidence with missing reviewed base device evidence files, passed evidence with reviewed evidence mentioned only in notes prose, passed evidence with missing reviewed notes evidence files, passed evidence with undeclared reviewed evidence files, passed evidence with duplicate reviewed evidence file paths, passed evidence with duplicate reviewed evidence sections, passed evidence with missing evidence review summary, passed evidence with thin evidence review summary, passed evidence with missing notes app source fingerprint, passed flat screenshot evidence, passed invalid video evidence, passed wrong output video status evidence, passed serial mismatch video status evidence, passed pull serial mismatch video status evidence, passed stale video status evidence, passed missing human review native screen evidence, passed human review notes missing reviewed Web report evidence, passed missing human review account/export UI status evidence, passed invalid gfxinfo evidence, passed invalid UI hierarchy evidence, passed invalid device props evidence, passed stale base screenshot status evidence, passed stale base UI hierarchy status evidence, passed stale case screenshot status evidence, passed wrong output case screenshot status evidence, passed serial mismatch case screenshot status evidence, passed wrong app foreground evidence, passed missing foreground focus evidence, incomplete, missing, queue-incomplete, capture-manifest-incomplete, and capture-artifact-file-missing candidates without modifying manual-native-results.json, then resets the readiness report to no-op.",
};

writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native manual result readiness negative verification passed: ${caseResults.length} invalid candidates rejected.`);
