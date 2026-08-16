import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import type { Stats } from "node:fs";
import path from "node:path";
import { nativeManualResultCandidateGateBoundary, nativeManualResultEntryCompletionBoundary } from "./nativeManualCompletionBoundary";
import { findPassedResultsWithInvalidCaptureProvenanceEvidence } from "./nativeManualCaptureProvenance";
import { findPassedResultsWithInvalidMediaEvidenceContent } from "./nativeManualMediaEvidence";
import { nativeManualResultArtifactCommands, nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type ReadinessStatus =
  | "not_requested"
  | "candidate_rejected"
  | "blocked_missing_queue_evidence"
  | "ready_for_apply";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type AppSourceFingerprint = {
  algorithm: "sha256";
  value: string;
  files: string[];
};

type ManualPlanReportGate = {
  path: string;
  appSourceFingerprint: AppSourceFingerprint;
  appSourceFingerprintCurrent: boolean;
  sourceSnapshotsCurrent: boolean;
  manualCompletionAchieved: boolean;
};

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type ExecutionQueueReport = {
  passed: boolean;
  status: string;
  rerunGate: NativeRerunGate;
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
  captureEvidenceManifestSummary: {
    commandCount: number;
    readyCommandCount: number;
    notReadyCommandCount: number;
    expectedArtifactCount: number;
    presentArtifactCount: number;
    missingArtifactCount: number;
    invalidArtifactCount?: number;
    allCommandsReady: boolean;
  };
  captureEvidenceManifest: Record<
    string,
    Array<{
      command: string;
      expectedArtifacts: string[];
      presentArtifacts: string[];
      missingArtifacts: string[];
      ready: boolean;
    }>
  >;
  caseQueue: Array<{
    id: string;
    missingEvidenceCount: number;
    missingRequiredEvidenceCount: number;
    missingRequiredStepCount: number;
    missingExpectedResultCount: number;
    missingRequiredOutcomeNoteCount: number;
    readyForResultEntry: string;
    candidateCheckStatus: string;
    candidateBlockedWhileCaseReports: string;
    candidateCheckBlockedReason: string;
  }>;
  finalizationCommands: string[];
  manualCasesStillRequired: boolean;
  limitation: string;
};

type ManualPlan = {
  fixtures: Array<{ id: string; path: string }>;
  cases: Array<{ id: string; fixtures: string[] }>;
};

type ManualResultCandidate = {
  results: Array<{
    caseId: string;
    status: string;
    evidence: string[];
    captureCommands?: string[];
    completionBlockersCoveredWhenPassed: string[];
  }>;
};
type ManualResultsTemplate = {
  results: Array<{ caseId: string; completionBlockersCoveredWhenPassed?: string[] }>;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const RESULTS_PATH = path.join(process.cwd(), nativeManualResultArtifacts.liveResults);
const TEMPLATE_PATH = path.join(process.cwd(), nativeManualResultArtifacts.templateResults);
const DRAFT_PATH = path.join(process.cwd(), nativeManualResultArtifacts.deviceDraft);
const CANDIDATE_SKELETON_PATH = path.join(process.cwd(), nativeManualResultArtifacts.completedCandidateSkeleton);
const TEMPLATE_BASENAME = path.basename(nativeManualResultArtifacts.templateResults);
const DRAFT_BASENAME = path.basename(nativeManualResultArtifacts.deviceDraft);
const CANDIDATE_SKELETON_BASENAME = path.basename(nativeManualResultArtifacts.completedCandidateSkeleton);
const APPLY_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-apply-report.json");
const QUEUE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue-report.json");
const CANDIDATE_INIT_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-candidate-init-report.json");
const MANUAL_PLAN_REPORT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-report.json");
const MANUAL_PLAN_PATH = path.join(ARTIFACT_DIR, "manual-native-plan.json");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-readiness-report.json");
const CANDIDATE_PATH = process.env.MANUAL_NATIVE_RESULTS_PATH;
const validationCommand = "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:manual-plan";
const readinessCommand = "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-readiness";
const applyCommand = "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply";
const DEVICE_EVIDENCE_DIR = "docs/test-cases/native-device-evidence";
const BASE_DEVICE_EVIDENCE = [
  `${DEVICE_EVIDENCE_DIR}/adb-devices.txt`,
  `${DEVICE_EVIDENCE_DIR}/device-props.txt`,
  `${DEVICE_EVIDENCE_DIR}/screenshot-status.txt`,
  `${DEVICE_EVIDENCE_DIR}/current-screen.png`,
  `${DEVICE_EVIDENCE_DIR}/ui-hierarchy-status.txt`,
  `${DEVICE_EVIDENCE_DIR}/current-ui.xml`,
] as const;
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
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/verify-manual-plan.ts",
  "docs/test-cases/manual-native-plan.json",
  nativeManualResultArtifacts.liveResults,
  nativeManualResultArtifacts.templateResults,
  nativeManualResultArtifacts.deviceDraft,
  nativeManualResultArtifacts.completedCandidateSkeleton,
] as const;

const sha256File = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const sha256RepoFile = (relativePath: string) => sha256File(path.join(process.cwd(), relativePath));
const repoRelative = (filePath: string) => path.relative(process.cwd(), filePath);
const buildAppSourceFingerprint = () => {
  const hash = createHash("sha256");
  for (const relativePath of APP_SOURCE_FINGERPRINT_FILES) {
    const absolutePath = path.join(process.cwd(), relativePath);
    assert(existsSync(absolutePath), `app source fingerprint file is missing: ${relativePath}`);
    hash.update(`${relativePath}\0`);
    hash.update(readFileSync(absolutePath));
    hash.update("\0");
  }
  return hash.digest("hex");
};
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const currentAppSourceFingerprintFilesText = `App source fingerprint files: ${APP_SOURCE_FINGERPRINT_FILES.join(", ")}`;
const commandTail = (value: string) => {
  const lines = value.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length <= 24) {
    return lines;
  }
  return [...lines.slice(0, 8), "...", ...lines.slice(-15)];
};
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const unique = (values: string[]) => Array.from(new Set(values));
const isRepoRelativePath = (relativePath: string) =>
  relativePath.trim() === relativePath && !path.isAbsolute(relativePath) && !relativePath.split(/[\\/]+/).includes("..");
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256RepoFile(relativePath),
  }));
const areSourceSnapshotsCurrent = (snapshots: SourceSnapshot[]) =>
  snapshots.every((snapshot) => (
    isRepoRelativePath(snapshot.file) &&
    existsSync(path.join(process.cwd(), snapshot.file)) &&
    sha256RepoFile(snapshot.file) === snapshot.sha256
  ));

const disallowedSources = new Map([
  [path.resolve(RESULTS_PATH), "candidate must be separate from the live manual-native-results.json target"],
  [path.resolve(TEMPLATE_PATH), `candidate must not be the ${TEMPLATE_BASENAME} placeholder`],
  [path.resolve(DRAFT_PATH), `candidate must not be the generated ${DRAFT_BASENAME} file`],
  [path.resolve(CANDIDATE_SKELETON_PATH), `candidate must not be the generated ${CANDIDATE_SKELETON_BASENAME} file`],
  [path.resolve(APPLY_REPORT_PATH), "candidate must not be a native manual result apply report"],
  [path.resolve(QUEUE_REPORT_PATH), "candidate must not be a native manual execution queue report"],
  [path.resolve(CANDIDATE_INIT_REPORT_PATH), "candidate must not be a native manual result candidate init report"],
  [path.resolve(OUTPUT_PATH), "candidate must not be a native manual result readiness report"],
]);
const findDisallowedHardlinkSource = (candidatePath: string, candidateStats: Stats) => {
  for (const [sourcePath, reason] of disallowedSources) {
    if (sourcePath === candidatePath || !existsSync(sourcePath)) {
      continue;
    }
    const sourceStats = statSync(sourcePath);
    if (sourceStats.isFile() && sourceStats.dev === candidateStats.dev && sourceStats.ino === candidateStats.ino) {
      return { sourcePath, reason };
    }
  }
  return null;
};

const hasPlaceholderText = (value: unknown): boolean => {
  if (typeof value === "string") {
    return /\bTODO\b|待填写|after real-device execution|Draft only|No native\/manual case has been executed yet/i.test(value);
  }
  if (Array.isArray(value)) {
    return value.some(hasPlaceholderText);
  }
  if (value && typeof value === "object") {
    return Object.values(value).some(hasPlaceholderText);
  }
  return false;
};
const isIsoLikeTimestamp = (value: string) => !Number.isNaN(Date.parse(value)) && /\d{4}-\d{2}-\d{2}T/.test(value);
const parseIsoLikeTimestampRange = (value: string) => {
  const [start, end] = value.split("/");
  if (!start || !end || value.split("/").length !== 2) {
    return null;
  }
  if (!isIsoLikeTimestamp(start) || !isIsoLikeTimestamp(end)) {
    return null;
  }
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  if (startMs > endMs) {
    return null;
  }
  return { startMs, endMs };
};
const deriveOverallStatus = (statuses: string[]) =>
  statuses.includes("blocked")
    ? "blocked"
    : statuses.includes("failed")
      ? "failed"
      : statuses.includes("pending")
        ? "pending"
        : "passed";
const PASSED_SUMMARY_BLOCKED_LANGUAGE =
  /blocked|pending|cannot execute|could not execute|no real-device evidence|no adb device|FallbackHome|ANR|not usable|仍.*阻塞|无法执行|未完成/i;
const PASSED_RESULT_OBSERVATIONS_BLOCKED_LANGUAGE =
  /blocked|pending|cannot execute|could not execute|仍.*阻塞|无法执行|未完成/i;
const PASSED_RESULT_ENVIRONMENT_BLOCKED_LANGUAGE =
  /no real-device evidence|no adb device|FallbackHome|ANR|not usable/i;
const passedEnvironmentCoverageError = (caseId: string, environment: string) => {
  if (!/com\.anonymous\.bead_count/.test(environment)) {
    return `${caseId} passed environment must include app package com.anonymous.bead_count`;
  }
  if (!/Android/i.test(environment)) {
    return `${caseId} passed environment must identify the Android runtime`;
  }
  if (!/device|simulator|emulator/i.test(environment)) {
    return `${caseId} passed environment must identify the native device or stable simulator`;
  }
  if (!/model|Pixel|SM-|sdk_gphone|emulator|simulator/i.test(environment)) {
    return `${caseId} passed environment must include a device or simulator model`;
  }
  if (!/OS|Android\s+\d+|SDK\s+\d+/i.test(environment)) {
    return `${caseId} passed environment must include Android OS or SDK version`;
  }
  if (!/build|source|commit|revision|sha/i.test(environment)) {
    return `${caseId} passed environment must include app build or source revision`;
  }
  if (!environment.includes(`App source fingerprint: ${currentAppSourceFingerprint}`)) {
    return `${caseId} passed environment must include current app source fingerprint ${currentAppSourceFingerprint}`;
  }
  return null;
};

const assertManualResultsShape = (candidateResults: unknown): string | null => {
  if (!candidateResults || typeof candidateResults !== "object" || Array.isArray(candidateResults)) {
    return "candidate must be a manual native result object";
  }
  const candidateRecord = candidateResults as {
    schemaVersion?: unknown;
    summary?: unknown;
    results?: unknown;
  };
  if (candidateRecord.schemaVersion !== 1) {
    return "candidate must have schemaVersion 1";
  }
  if (!candidateRecord.summary || typeof candidateRecord.summary !== "object" || Array.isArray(candidateRecord.summary)) {
    return "candidate must include a manual native summary object";
  }
  const summaryRecord = candidateRecord.summary as {
    overallStatus?: unknown;
    completionClaim?: unknown;
    testedBy?: unknown;
    executionWindow?: unknown;
    environments?: unknown;
  };
  if (!["pending", "blocked", "failed", "passed"].includes(String(summaryRecord.overallStatus))) {
    return "candidate summary overallStatus must be pending, blocked, failed, or passed";
  }
  if (typeof summaryRecord.completionClaim !== "string" || !summaryRecord.completionClaim.trim()) {
    return "candidate summary must include completionClaim";
  }
  if (typeof summaryRecord.testedBy !== "string" || !summaryRecord.testedBy.trim()) {
    return "candidate summary testedBy must be a non-empty string";
  }
  if (typeof summaryRecord.executionWindow !== "string" || !summaryRecord.executionWindow.trim()) {
    return "candidate summary executionWindow must be a non-empty string";
  }
  const summaryExecutionWindow = parseIsoLikeTimestampRange(summaryRecord.executionWindow);
  if (!summaryExecutionWindow) {
    return "candidate summary executionWindow must be an ISO-like timestamp range";
  }
  if (
    !Array.isArray(summaryRecord.environments) ||
    summaryRecord.environments.length === 0 ||
    !summaryRecord.environments.every((environment) => typeof environment === "string" && environment.trim())
  ) {
    return "candidate summary environments must be a non-empty array of non-empty strings";
  }
  if (!Array.isArray(candidateRecord.results) || candidateRecord.results.length === 0) {
    return "candidate must include manual native result entries";
  }
  const seenCaseIds = new Set<string>();
  for (const [index, result] of candidateRecord.results.entries()) {
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      return `candidate result ${index} must be an object`;
    }
    const resultRecord = result as {
      caseId?: unknown;
      status?: unknown;
      tester?: unknown;
      executedAt?: unknown;
      environment?: unknown;
      completionBlockersCoveredWhenPassed?: unknown;
      evidence?: unknown;
      captureCommands?: unknown;
      observations?: unknown;
    };
    if (typeof resultRecord.caseId !== "string" || !resultRecord.caseId.trim()) {
      return `candidate result ${index} must include caseId`;
    }
    if (!["pending", "blocked", "failed", "passed"].includes(String(resultRecord.status))) {
      return `candidate result ${resultRecord.caseId} has invalid status`;
    }
    if (
      resultRecord.status !== "pending" &&
      (typeof resultRecord.tester !== "string" || !resultRecord.tester.trim())
    ) {
      return `candidate result ${resultRecord.caseId} must include non-empty tester`;
    }
    if (
      resultRecord.status !== "pending" &&
      (typeof resultRecord.executedAt !== "string" || !resultRecord.executedAt.trim())
    ) {
      return `candidate result ${resultRecord.caseId} must include non-empty executedAt`;
    }
    if (
      resultRecord.status !== "pending" &&
      typeof resultRecord.executedAt === "string" &&
      !isIsoLikeTimestamp(resultRecord.executedAt)
    ) {
      return `candidate result ${resultRecord.caseId} executedAt must be an ISO-like timestamp`;
    }
    if (
      resultRecord.status !== "pending" &&
      typeof resultRecord.executedAt === "string" &&
      isIsoLikeTimestamp(resultRecord.executedAt)
    ) {
      const executedAtMs = Date.parse(resultRecord.executedAt);
      if (executedAtMs < summaryExecutionWindow.startMs || executedAtMs > summaryExecutionWindow.endMs) {
        return `candidate result ${resultRecord.caseId} executedAt must fall within candidate summary executionWindow`;
      }
    }
    if (
      resultRecord.status !== "pending" &&
      (typeof resultRecord.environment !== "string" || !resultRecord.environment.trim())
    ) {
      return `candidate result ${resultRecord.caseId} must include non-empty environment`;
    }
    if (!completionBlockersByCase.has(resultRecord.caseId)) {
      return `candidate result ${resultRecord.caseId} is not linked to a known manual/native case`;
    }
    if (seenCaseIds.has(resultRecord.caseId)) {
      return `candidate result ${resultRecord.caseId} is duplicated`;
    }
    seenCaseIds.add(resultRecord.caseId);
    const expectedCompletionBlockers = completionBlockersByCase.get(resultRecord.caseId);
    if (
      !Array.isArray(resultRecord.completionBlockersCoveredWhenPassed) ||
      resultRecord.completionBlockersCoveredWhenPassed.length === 0 ||
      !resultRecord.completionBlockersCoveredWhenPassed.every((requirement) => typeof requirement === "string" && requirement.trim())
    ) {
      return `candidate result ${resultRecord.caseId} must include completionBlockersCoveredWhenPassed`;
    }
    if (
      expectedCompletionBlockers &&
      JSON.stringify(resultRecord.completionBlockersCoveredWhenPassed) !== JSON.stringify(expectedCompletionBlockers)
    ) {
      return `candidate result ${resultRecord.caseId} completionBlockersCoveredWhenPassed must match objective blocker coverage`;
    }
    if (
      !Array.isArray(resultRecord.evidence) ||
      resultRecord.evidence.length === 0 ||
      !resultRecord.evidence.every((evidencePath) => typeof evidencePath === "string" && evidencePath.trim())
    ) {
      return `candidate result ${resultRecord.caseId} must include evidence paths`;
    }
    const evidencePaths = resultRecord.evidence as string[];
    const duplicateEvidencePath = evidencePaths.find((evidencePath, evidenceIndex) => evidencePaths.indexOf(evidencePath) !== evidenceIndex);
    if (duplicateEvidencePath) {
      return `candidate result ${resultRecord.caseId} must not duplicate evidence path ${duplicateEvidencePath}`;
    }
    if (typeof resultRecord.observations !== "string" || !resultRecord.observations.trim()) {
      return `candidate result ${resultRecord.caseId} must include non-empty observations`;
    }
    if (
      resultRecord.status === "passed" &&
      (!Array.isArray(resultRecord.captureCommands) ||
        resultRecord.captureCommands.length === 0 ||
        !resultRecord.captureCommands.every((command) => typeof command === "string" && command.trim()))
    ) {
      return `candidate result ${resultRecord.caseId} passed result must keep capture commands used for evidence collection`;
    }
    if (resultRecord.status === "passed" && Array.isArray(resultRecord.captureCommands)) {
      const captureCommands = resultRecord.captureCommands as string[];
      const duplicateCaptureCommand = captureCommands.find(
        (command, commandIndex) => captureCommands.indexOf(command) !== commandIndex,
      );
      if (duplicateCaptureCommand) {
        return `candidate result ${resultRecord.caseId} passed result must not duplicate capture command ${duplicateCaptureCommand}`;
      }
      const expectedCaptureCommands = expectedCaptureCommandsByCase.get(resultRecord.caseId);
      if (expectedCaptureCommands && JSON.stringify(captureCommands) !== JSON.stringify(expectedCaptureCommands)) {
        return `candidate result ${resultRecord.caseId} passed captureCommands must match native/manual execution queue commands`;
      }
    }
    if (
      resultRecord.status === "passed" &&
      PASSED_RESULT_OBSERVATIONS_BLOCKED_LANGUAGE.test(resultRecord.observations)
    ) {
      return `candidate result ${resultRecord.caseId} passed observations still describe a blocker`;
    }
    if (
      resultRecord.status === "passed" &&
      typeof resultRecord.environment === "string" &&
      PASSED_RESULT_ENVIRONMENT_BLOCKED_LANGUAGE.test(resultRecord.environment)
    ) {
      return `candidate result ${resultRecord.caseId} passed environment still describes blocked runtime evidence`;
    }
    if (resultRecord.status === "passed" && typeof resultRecord.environment === "string") {
      const environmentCoverageError = passedEnvironmentCoverageError(String(resultRecord.caseId), resultRecord.environment);
      if (environmentCoverageError) {
        return `candidate result ${environmentCoverageError}`;
      }
    }
  }
  for (const caseId of completionBlockersByCase.keys()) {
    if (!seenCaseIds.has(caseId)) {
      return `candidate is missing required manual/native case ${caseId}`;
    }
  }
  const derivedOverallStatus = deriveOverallStatus(
    candidateRecord.results.map((result) => String((result as { status?: unknown }).status)),
  );
  if (summaryRecord.overallStatus !== derivedOverallStatus) {
    return "candidate summary overallStatus must match required case result statuses";
  }
  if (summaryRecord.overallStatus === "passed") {
    if (PASSED_SUMMARY_BLOCKED_LANGUAGE.test(`${summaryRecord.completionClaim}\n${summaryRecord.environments.join("\n")}`)) {
      return "candidate summary passed state must not describe blocked runtime evidence";
    }
    for (const environment of summaryRecord.environments) {
      const environmentCoverageError = passedEnvironmentCoverageError("candidate summary", environment);
      if (environmentCoverageError) {
        return environmentCoverageError;
      }
    }
    const summaryTesters = new Set(summaryRecord.testedBy.split(/[,;\n]+/).map((tester) => tester.trim()).filter(Boolean));
    const summaryEnvironments = new Set(summaryRecord.environments);
    for (const result of candidateRecord.results) {
      const resultRecord = result as { caseId?: unknown; status?: unknown; tester?: unknown; environment?: unknown };
      if (resultRecord.status !== "passed") {
        continue;
      }
      if (!summaryTesters.has(String(resultRecord.tester))) {
        return `candidate result ${resultRecord.caseId} passed tester must be listed exactly in candidate summary testedBy`;
      }
      if (!summaryEnvironments.has(String(resultRecord.environment))) {
        return `candidate result ${resultRecord.caseId} passed environment must be listed exactly in candidate summary environments`;
      }
    }
  }
  return null;
};
const buildAllowedPassedEvidenceByCase = (manualPlan: ManualPlan, executionQueueReport: ExecutionQueueReport) => {
  const fixturePathById = new Map(manualPlan.fixtures.map((fixture) => [fixture.id, fixture.path]));
  return new Map(
    manualPlan.cases.map((manualCase) => {
      const allowedEvidence = new Set<string>([
        ...BASE_DEVICE_EVIDENCE,
        `${DEVICE_EVIDENCE_DIR}/${manualCase.id}-notes.txt`,
      ]);
      for (const fixtureId of manualCase.fixtures) {
        const fixturePath = fixturePathById.get(fixtureId);
        if (fixturePath) {
          allowedEvidence.add(fixturePath);
        }
      }
      for (const entry of executionQueueReport.captureEvidenceManifest[manualCase.id] ?? []) {
        for (const artifactPath of entry.expectedArtifacts) {
          allowedEvidence.add(artifactPath);
        }
      }
      if (manualCase.id === "human-visual-review") {
        allowedEvidence.add("docs/test-cases/visual-review-report.json");
        allowedEvidence.add("docs/test-cases/web-visual-review-report.json");
      }
      return [manualCase.id, allowedEvidence];
    }),
  );
};
const findPassedEvidenceOutsideExecutionQueue = (
  candidateResults: ManualResultCandidate,
  allowedPassedEvidenceByCase: Map<string, Set<string>>,
) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const allowedEvidence = allowedPassedEvidenceByCase.get(result.caseId);
    if (!allowedEvidence) {
      return result.evidence.map((evidencePath) => ({ caseId: result.caseId, evidencePath }));
    }
    return result.evidence
      .filter((evidencePath) => !allowedEvidence.has(evidencePath))
      .map((evidencePath) => ({ caseId: result.caseId, evidencePath }));
  });
const requiredPassedEvidenceByCase = (manualPlan: ManualPlan, executionQueueReport: ExecutionQueueReport) =>
  new Map(
    manualPlan.cases.map((manualCase) => [
      manualCase.id,
      [
        ...BASE_DEVICE_EVIDENCE,
        `${DEVICE_EVIDENCE_DIR}/${manualCase.id}-notes.txt`,
        ...(executionQueueReport.captureEvidenceManifest[manualCase.id] ?? []).flatMap((entry) => entry.expectedArtifacts),
      ],
    ]),
  );
const findPassedResultsMissingExecutionQueueEvidence = (
  candidateResults: ManualResultCandidate,
  requiredEvidenceByCase: Map<string, string[]>,
) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const evidence = new Set(result.evidence);
    return (requiredEvidenceByCase.get(result.caseId) ?? [])
      .filter((evidencePath) => !evidence.has(evidencePath))
      .map((evidencePath) => ({ caseId: result.caseId, evidencePath }));
  });
const reviewedEvidenceFileEntries = (notesText: string) => {
  const lines = notesText.split(/\r?\n/);
  const sectionIndexes = lines
    .map((line, index) => (/^\s*Reviewed evidence files\s*:/i.test(line) ? index : -1))
    .filter((index) => index >= 0);
  if (sectionIndexes.length !== 1) {
    return null;
  }
  const entries = new Set<string>();
  const duplicates: string[] = [];
  for (const line of lines.slice(sectionIndexes[0] + 1)) {
    if (/^\s*[A-Z][A-Za-z /-]*\s*:\s*/.test(line) && !/^\s*docs\/test-cases\//.test(line)) {
      break;
    }
    const match = line.trim().match(/^(?:[-*]\s*)?(docs\/test-cases\/\S+)$/);
    if (match?.[1]) {
      if (entries.has(match[1])) {
        duplicates.push(match[1]);
      } else {
        entries.add(match[1]);
      }
    }
  }
  return { entries, duplicates };
};
const findPassedResultsMissingReviewedEvidence = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const notesPath = `${DEVICE_EVIDENCE_DIR}/${result.caseId}-notes.txt`;
    if (!result.evidence.includes(notesPath)) {
      return [{ caseId: result.caseId, evidencePath: notesPath }];
    }
    const absoluteNotesPath = path.join(process.cwd(), notesPath);
    if (!existsSync(absoluteNotesPath) || !statSync(absoluteNotesPath).isFile()) {
      return [{ caseId: result.caseId, evidencePath: notesPath }];
    }
    const reviewedFiles = reviewedEvidenceFileEntries(readFileSync(absoluteNotesPath, "utf8"));
    if (!reviewedFiles) {
      return [{ caseId: result.caseId, evidencePath: notesPath }];
    }
    return result.evidence
      .filter((evidencePath) => evidencePath.startsWith("docs/test-cases/"))
      .filter((evidencePath) => !reviewedFiles.entries.has(evidencePath))
      .map((evidencePath) => ({ caseId: result.caseId, evidencePath }));
  });
const findPassedResultsWithUndeclaredReviewedEvidence = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const notesPath = `${DEVICE_EVIDENCE_DIR}/${result.caseId}-notes.txt`;
    if (!result.evidence.includes(notesPath)) {
      return [];
    }
    const absoluteNotesPath = path.join(process.cwd(), notesPath);
    if (!existsSync(absoluteNotesPath) || !statSync(absoluteNotesPath).isFile()) {
      return [];
    }
    const reviewedFiles = reviewedEvidenceFileEntries(readFileSync(absoluteNotesPath, "utf8"));
    if (!reviewedFiles) {
      return [];
    }
    const declaredEvidence = new Set(result.evidence);
    return [...reviewedFiles.entries]
      .filter((evidencePath) => !declaredEvidence.has(evidencePath))
      .map((evidencePath) => ({ caseId: result.caseId, evidencePath }));
  });
const findPassedResultsWithDuplicateReviewedEvidence = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const notesPath = `${DEVICE_EVIDENCE_DIR}/${result.caseId}-notes.txt`;
    if (!result.evidence.includes(notesPath)) {
      return [];
    }
    const absoluteNotesPath = path.join(process.cwd(), notesPath);
    if (!existsSync(absoluteNotesPath) || !statSync(absoluteNotesPath).isFile()) {
      return [];
    }
    const reviewedFiles = reviewedEvidenceFileEntries(readFileSync(absoluteNotesPath, "utf8"));
    if (!reviewedFiles) {
      return [];
    }
    return reviewedFiles.duplicates.map((evidencePath) => ({ caseId: result.caseId, evidencePath }));
  });
const findPassedResultsMissingNotesAppSourceFingerprint = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const notesPath = `${DEVICE_EVIDENCE_DIR}/${result.caseId}-notes.txt`;
    if (!result.evidence.includes(notesPath)) {
      return [{ caseId: result.caseId, notesPath }];
    }
    const absoluteNotesPath = path.join(process.cwd(), notesPath);
    if (!existsSync(absoluteNotesPath) || !statSync(absoluteNotesPath).isFile()) {
      return [{ caseId: result.caseId, notesPath }];
    }
    const notesText = readFileSync(absoluteNotesPath, "utf8");
    if (!notesText.includes(`App source fingerprint: ${currentAppSourceFingerprint}`)) {
      return [{ caseId: result.caseId, notesPath }];
    }
    return [];
  });
const findPassedResultsMissingNotesAppSourceFingerprintFiles = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const notesPath = `${DEVICE_EVIDENCE_DIR}/${result.caseId}-notes.txt`;
    if (!result.evidence.includes(notesPath)) {
      return [{ caseId: result.caseId, notesPath }];
    }
    const absoluteNotesPath = path.join(process.cwd(), notesPath);
    if (!existsSync(absoluteNotesPath) || !statSync(absoluteNotesPath).isFile()) {
      return [{ caseId: result.caseId, notesPath }];
    }
    const notesText = readFileSync(absoluteNotesPath, "utf8");
    if (!notesText.includes(currentAppSourceFingerprintFilesText)) {
      return [{ caseId: result.caseId, notesPath }];
    }
    return [];
  });
const passedNotesEvidenceReviewedSummaryError = (notesText: string) => {
  const evidenceReviewedLines = notesText.split(/\r?\n/).filter((line) => /^\s*Evidence reviewed\s*:/i.test(line));
  if (evidenceReviewedLines.length !== 1) {
    return "must include exactly one Evidence reviewed summary";
  }
  if (evidenceReviewedLines[0].replace(/^\s*Evidence reviewed\s*:/i, "").trim().length < 24) {
    return "Evidence reviewed summary is too thin";
  }
  return null;
};
const findPassedResultsWithInvalidEvidenceReviewedSummary = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const notesPath = `${DEVICE_EVIDENCE_DIR}/${result.caseId}-notes.txt`;
    if (!result.evidence.includes(notesPath)) {
      return [{ caseId: result.caseId, notesPath, reason: "must include exactly one Evidence reviewed summary" }];
    }
    const absoluteNotesPath = path.join(process.cwd(), notesPath);
    if (!existsSync(absoluteNotesPath) || !statSync(absoluteNotesPath).isFile()) {
      return [{ caseId: result.caseId, notesPath, reason: "must include exactly one Evidence reviewed summary" }];
    }
    const notesText = readFileSync(absoluteNotesPath, "utf8");
    const reason = passedNotesEvidenceReviewedSummaryError(notesText);
    return reason ? [{ caseId: result.caseId, notesPath, reason }] : [];
  });
const commandStdoutLines = (value: string) => {
  const lines = value.split(/\r?\n/);
  const stdoutIndex = lines.findIndex((line) => line.trim() === "stdout:");
  const stderrIndex = lines.findIndex((line, index) => index > stdoutIndex && line.trim() === "stderr:");
  if (stdoutIndex === -1 || stderrIndex === -1) {
    return [];
  }
  return lines.slice(stdoutIndex + 1, stderrIndex).map((line) => line.trim()).filter(Boolean);
};
const onlineAdbDeviceSerials = (value: string) =>
  commandStdoutLines(value).flatMap((line) => {
    if (!line || line.startsWith("$") || line.startsWith("List of devices")) {
      return [];
    }
    const [serial, state] = line.split(/\s+/);
    return serial && state === "device" ? [serial] : [];
  });
const passedBaseDevicePropsError = (devicePropsText: string) => {
  if (!/getprop ro\.product\.manufacturer/.test(devicePropsText)) {
    return "must include device getprop command";
  }
  if (!/exitCode=0/.test(devicePropsText)) {
    return "must include successful device getprop exitCode";
  }
  const props = commandStdoutLines(devicePropsText);
  if (props.length < 5) {
    return "must include manufacturer, model, OS, SDK, and ABI";
  }
  if (!/^\d+$/.test(props[3])) {
    return "must include numeric Android SDK";
  }
  const propLabels = ["manufacturer", "model", "OS", "SDK", "ABI"];
  const placeholderIndex = props
    .slice(0, 5)
    .findIndex((value) => /^(unknown|null|undefined|n\/a|na|-|todo)$/i.test(value));
  return placeholderIndex >= 0 ? `must include non-placeholder ${propLabels[placeholderIndex]}` : null;
};
const findPassedResultsWithInvalidBaseDeviceProps = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const evidencePath = `${DEVICE_EVIDENCE_DIR}/device-props.txt`;
    if (!result.evidence.includes(evidencePath)) {
      return [];
    }
    const absolutePath = path.join(process.cwd(), evidencePath);
    if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
      return [];
    }
    const reason = passedBaseDevicePropsError(readFileSync(absolutePath, "utf8"));
    return reason ? [{ caseId: result.caseId, evidencePath, reason }] : [];
  });
const passedUiHierarchyEvidenceError = (text: string) => {
  const nodeCount = (text.match(/<node\b/g) ?? []).length;
  const textLikeAttributeCount = (text.match(/\b(?:text|content-desc|resource-id)="[^"]+"/g) ?? []).length;
  if (!/^\s*<\?xml\b/.test(text)) {
    return "must start with XML declaration";
  }
  if (!/<hierarchy\b/.test(text)) {
    return "must include a hierarchy root";
  }
  if (nodeCount === 0) {
    return "must include native UI nodes";
  }
  if (textLikeAttributeCount === 0) {
    return "must include text, content-desc, or resource-id attributes";
  }
  return null;
};
const findPassedResultsWithInvalidUiHierarchyEvidence = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    return result.evidence.flatMap((evidencePath) => {
      if (!evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) || !evidencePath.endsWith("-ui.xml")) {
        return [];
      }
      const absolutePath = path.join(process.cwd(), evidencePath);
      if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
        return [];
      }
      const reason = passedUiHierarchyEvidenceError(readFileSync(absolutePath, "utf8"));
      return reason ? [{ caseId: result.caseId, evidencePath, reason }] : [];
    });
  });
const passedGfxinfoEvidenceError = (text: string) => {
  if (!/\bdumpsys\s+gfxinfo\s+com\.anonymous\.bead_count\b/.test(text)) {
    return "must include the adb dumpsys command";
  }
  if (!/exitCode=0/.test(text)) {
    return "must include successful exitCode";
  }
  if (
    !/Profile data in ms|Janky frames|Total frames rendered|Stats since|Draw\s+Prepare\s+Process\s+Execute/i.test(text)
  ) {
    return "must include Android frame timing output";
  }
  return null;
};
const findPassedResultsWithInvalidGfxinfoEvidence = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    return result.evidence.flatMap((evidencePath) => {
      if (!evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) || !evidencePath.endsWith("-gfxinfo.txt")) {
        return [];
      }
      const absolutePath = path.join(process.cwd(), evidencePath);
      if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
        return [];
      }
      const reason = passedGfxinfoEvidenceError(readFileSync(absolutePath, "utf8"));
      return reason ? [{ caseId: result.caseId, evidencePath, reason }] : [];
    });
  });
const externalForegroundMatchersByCapture: Array<{
  caseId: string;
  labels: readonly string[];
  pattern: RegExp;
}> = [
  {
    caseId: "native-pattern-downloaded-webp",
    labels: ["picker"],
    pattern: /com\.android\.providers\.media\.module|PhotoPickerActivity|photopicker/i,
  },
  {
    caseId: "native-export-share-sheets",
    labels: ["inventory-share-sheet", "backup-share-sheet", "pattern-share-sheet"],
    pattern: /com\.android\.intentresolver|ChooserActivity|ResolverActivity|ShareSheet|sharesheet/i,
  },
];
const foregroundMatchesExpectedUi = (caseId: string, label: string, focusText: string, activityText: string) => {
  if (focusText.includes("com.anonymous.bead_count") || activityText.includes("com.anonymous.bead_count")) {
    return true;
  }
  const matcher = externalForegroundMatchersByCapture.find((item) => item.caseId === caseId && item.labels.includes(label));
  return Boolean(matcher?.pattern.test(`${focusText}\n${activityText}`));
};
const focusPathLabel = (caseId: string, focusPath: string) => {
  const stem = path.basename(focusPath, "-focus.txt");
  if (caseId === "human-visual-review" && stem.startsWith("native-visual-review-")) {
    return stem;
  }
  const prefix = `${caseId}-`;
  return stem.startsWith(prefix) ? stem.slice(prefix.length) : "";
};
const passedForegroundEvidenceError = (caseId: string, label: string, focusText: string, activityText: string) => {
  if (!/dumpsys\s+window/.test(focusText)) {
    return "focus evidence must include dumpsys window command";
  }
  if (!/dumpsys\s+activity\s+top/.test(activityText)) {
    return "activity evidence must include dumpsys activity top command";
  }
  if (!/exitCode=0/.test(focusText)) {
    return "focus evidence must include successful exitCode";
  }
  if (!/exitCode=0/.test(activityText)) {
    return "activity evidence must include successful exitCode";
  }
  if (!foregroundMatchesExpectedUi(caseId, label, focusText, activityText)) {
    return "must show com.anonymous.bead_count or the allowed system UI in focus or top activity";
  }
  return null;
};
const foregroundEvidenceSerial = (focusText: string, activityText: string) => {
  const focusSerial = focusText.match(/\badb\s+-s\s+(\S+)\s+shell\s+dumpsys\s+window\b/)?.[1] ?? null;
  const activitySerial = activityText.match(/\badb\s+-s\s+(\S+)\s+shell\s+dumpsys\s+activity\s+top\b/)?.[1] ?? null;
  return focusSerial && activitySerial && focusSerial === activitySerial ? focusSerial : null;
};
const findPassedResultsWithInvalidForegroundEvidence = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const evidence = new Set(result.evidence);
    return result.evidence.flatMap((focusPath) => {
      if (!focusPath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) || !focusPath.endsWith("-focus.txt")) {
        return [];
      }
      const stemPath = focusPath.slice(0, -"-focus.txt".length);
      const activityPath = `${stemPath}-activity-top.txt`;
      if (!evidence.has(activityPath)) {
        return [];
      }
      const absoluteFocusPath = path.join(process.cwd(), focusPath);
      const absoluteActivityPath = path.join(process.cwd(), activityPath);
      if (
        !existsSync(absoluteFocusPath) ||
        !statSync(absoluteFocusPath).isFile() ||
        !existsSync(absoluteActivityPath) ||
        !statSync(absoluteActivityPath).isFile()
      ) {
        return [];
      }
      const reason = passedForegroundEvidenceError(
        result.caseId,
        focusPathLabel(result.caseId, focusPath),
        readFileSync(absoluteFocusPath, "utf8"),
        readFileSync(absoluteActivityPath, "utf8"),
      );
      return reason ? [{ caseId: result.caseId, focusPath, activityPath, reason }] : [];
    });
  });
const outputFingerprintError = (statusText: string, evidencePath: string) => {
  const absolutePath = path.join(process.cwd(), evidencePath);
  if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
    return null;
  }
  const bytes = statSync(absolutePath).size;
  const sha256 = sha256File(absolutePath);
  if (!new RegExp(`^outputBytes=${bytes}$`, "m").test(statusText)) {
    return "must record outputBytes";
  }
  if (!new RegExp(`^outputSha256=${sha256}$`, "m").test(statusText)) {
    return "must record outputSha256";
  }
  return null;
};
const screenshotCommandSerial = (value: string) => {
  const commandLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("$") && /exec-out\s+screencap\s+-p/.test(line));
  return commandLine?.match(/\badb\s+-s\s+(\S+)\s+exec-out\s+screencap\s+-p\b/)?.[1] ?? null;
};
const screenshotCommandWritesPath = (value: string, evidencePath: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .some((line) => {
      if (!line.startsWith("$")) {
        return false;
      }
      const outputPath = line.match(/>\s+(.+)$/)?.[1]?.trim();
      return outputPath === evidencePath || outputPath === path.join(process.cwd(), evidencePath);
    });
const pullCommandWritesPath = (value: string, evidencePath: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .some((line) => {
      if (!line.startsWith("$") || !/\bpull\b/.test(line)) {
        return false;
      }
      const parts = line.split(/\s+/);
      const outputPath = parts.at(-1);
      return outputPath === evidencePath || outputPath === path.join(process.cwd(), evidencePath);
    });
const screenrecordCommandSerial = (value: string) => {
  const commandLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("$") && /\bshell\s+screenrecord\b/.test(line));
  return commandLine?.match(/\badb\s+-s\s+(\S+)\s+shell\s+screenrecord\b/)?.[1] ?? null;
};
const screencapCommandSerials = (value: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("$") && /exec-out\s+screencap\s+-p/.test(line))
    .flatMap((line) => {
      const serial = line.match(/\badb\s+-s\s+(\S+)\s+exec-out\s+screencap\s+-p\b/)?.[1];
      return serial ? [serial] : [];
    });
const screenrecordPullCommandSerial = (value: string) => {
  const commandLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("$") && /\bpull\b/.test(line));
  return commandLine?.match(/\badb\s+-s\s+(\S+)\s+pull\b/)?.[1] ?? null;
};
const captureCommandCaseId = (command: string) => command.match(/\bCASE_ID=([^\s]+)/)?.[1] ?? "";
const captureCommandLabel = (command: string) => command.match(/\bCAPTURE_LABEL=([^\s]+)/)?.[1] ?? "";
const captureCommandNeedsVideo = (command: string) => /\bCAPTURE_VIDEO=1\b/.test(command);
const captureArtifactStem = (caseId: string, label: string) =>
  caseId === "human-visual-review" && label.startsWith("native-visual-review-") ? label : `${caseId}-${label}`;
const caseScreenshotStatusPath = (evidencePath: string) =>
  `${evidencePath.slice(0, -path.extname(evidencePath).length)}-screenshot-status.txt`;
const caseVideoStatusPath = (evidencePath: string) =>
  `${evidencePath.slice(0, -path.extname(evidencePath).length)}-screenrecord-status.txt`;
const captureCommandExpectedScreenshotArtifacts = (command: string) => {
  const caseId = captureCommandCaseId(command);
  const label = captureCommandLabel(command);
  if (!caseId || !label || captureCommandNeedsVideo(command)) {
    return null;
  }
  const mediaPath = `${DEVICE_EVIDENCE_DIR}/${captureArtifactStem(caseId, label)}.png`;
  return {
    caseId,
    mediaPath,
    statusPath: caseScreenshotStatusPath(mediaPath),
  };
};
const captureCommandExpectedVideoArtifacts = (command: string) => {
  const caseId = captureCommandCaseId(command);
  const label = captureCommandLabel(command);
  if (!caseId || !label || !captureCommandNeedsVideo(command)) {
    return null;
  }
  const mediaPath = `${DEVICE_EVIDENCE_DIR}/${captureArtifactStem(caseId, label)}.mp4`;
  return {
    caseId,
    mediaPath,
    statusPath: caseVideoStatusPath(mediaPath),
  };
};
const baseOnlineAdbDeviceSerials = () => {
  const adbDevicesPath = `${DEVICE_EVIDENCE_DIR}/adb-devices.txt`;
  const absolutePath = path.join(process.cwd(), adbDevicesPath);
  if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
    return null;
  }
  return onlineAdbDeviceSerials(readFileSync(absolutePath, "utf8"));
};
const caseScreenshotStatusError = (statusText: string, mediaPath: string, onlineSerials: string[] | null) => {
  if (!/exec-out\s+screencap\s+-p/.test(statusText)) {
    return "must include adb screencap command";
  }
  if (!/exitCode=0/.test(statusText)) {
    return "must include successful adb screencap exitCode";
  }
  if (!screenshotCommandWritesPath(statusText, mediaPath)) {
    return `must write adb screencap to ${mediaPath}`;
  }
  const serial = screenshotCommandSerial(statusText);
  if (!serial) {
    return "must include adb screencap serial";
  }
  if (onlineSerials && !onlineSerials.includes(serial)) {
    return "must use the same online adb device serial";
  }
  return outputFingerprintError(statusText, mediaPath);
};
const caseVideoStatusError = (statusText: string, mediaPath: string, onlineSerials: string[] | null) => {
  if (!/\bshell\s+screenrecord\b/.test(statusText)) {
    return "must include adb screenrecord command";
  }
  if (/^hostEncodedFallback=used$/m.test(statusText)) {
    const frameCount = Number(statusText.match(/^hostEncodedFallbackFrameCount=(\d+)$/m)?.[1] ?? "0");
    if (frameCount < 2) {
      return "must record at least two adb screencap frames for fallback video";
    }
    if (!/hostFfmpegExitCode=0/.test(statusText)) {
      return "must include successful host ffmpeg exitCode";
    }
    if (/^frameExitCode=(?!0$).+/m.test(statusText)) {
      return "must have successful adb screencap frame exitCodes";
    }
    const frameSerials = screencapCommandSerials(statusText);
    if (frameSerials.length < frameCount) {
      return "must include adb screencap serials for fallback video";
    }
    if (onlineSerials && frameSerials.some((serial) => !onlineSerials.includes(serial))) {
      return "must use the same online adb device serial for fallback screencap frames";
    }
    if (new Set(frameSerials).size !== 1) {
      return "must use one adb serial for every fallback screencap frame";
    }
    return outputFingerprintError(statusText, mediaPath);
  }
  if (!/\bpull\b/.test(statusText)) {
    return "must include adb pull command";
  }
  if (!/exitCode=0/.test(statusText)) {
    return "must include successful adb screenrecord exitCode";
  }
  if (!/pullExitCode=0/.test(statusText)) {
    return "must include successful adb pull exitCode";
  }
  if (!pullCommandWritesPath(statusText, mediaPath)) {
    return `must pull screenrecord to ${mediaPath}`;
  }
  const recordSerial = screenrecordCommandSerial(statusText);
  if (!recordSerial) {
    return "must include adb screenrecord serial";
  }
  if (onlineSerials && !onlineSerials.includes(recordSerial)) {
    return "must use the same online adb device serial for screenrecord";
  }
  const pullSerial = screenrecordPullCommandSerial(statusText);
  if (!pullSerial) {
    return "must include adb pull serial";
  }
  if (pullSerial !== recordSerial) {
    return "must use the same adb serial for screenrecord and pull";
  }
  return outputFingerprintError(statusText, mediaPath);
};
const statusMediaSerial = (statusText: string, mediaPath: string) =>
  mediaPath.endsWith(".mp4") ? screenrecordCommandSerial(statusText) : screenshotCommandSerial(statusText);
const findPassedResultsWithMismatchedCaptureForegroundSerial = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const evidence = new Set(result.evidence);
    return (result.captureCommands ?? []).flatMap((command) => {
      const expectedArtifacts =
        captureCommandExpectedVideoArtifacts(command) ?? captureCommandExpectedScreenshotArtifacts(command);
      if (!expectedArtifacts || expectedArtifacts.caseId !== result.caseId) {
        return [];
      }
      const foregroundStemPath = expectedArtifacts.mediaPath.slice(0, -path.extname(expectedArtifacts.mediaPath).length);
      const focusPath = `${foregroundStemPath}-focus.txt`;
      const activityPath = `${foregroundStemPath}-activity-top.txt`;
      if (!evidence.has(expectedArtifacts.statusPath) || !evidence.has(focusPath) || !evidence.has(activityPath)) {
        return [];
      }
      const absoluteStatusPath = path.join(process.cwd(), expectedArtifacts.statusPath);
      const absoluteFocusPath = path.join(process.cwd(), focusPath);
      const absoluteActivityPath = path.join(process.cwd(), activityPath);
      if (
        !existsSync(absoluteStatusPath) ||
        !statSync(absoluteStatusPath).isFile() ||
        !existsSync(absoluteFocusPath) ||
        !statSync(absoluteFocusPath).isFile() ||
        !existsSync(absoluteActivityPath) ||
        !statSync(absoluteActivityPath).isFile()
      ) {
        return [];
      }
      const mediaSerial = statusMediaSerial(readFileSync(absoluteStatusPath, "utf8"), expectedArtifacts.mediaPath);
      const foregroundSerial = foregroundEvidenceSerial(
        readFileSync(absoluteFocusPath, "utf8"),
        readFileSync(absoluteActivityPath, "utf8"),
      );
      return mediaSerial && foregroundSerial && mediaSerial !== foregroundSerial
        ? [{
          caseId: result.caseId,
          statusPath: expectedArtifacts.statusPath,
          focusPath,
          activityPath,
          mediaSerial,
          foregroundSerial,
        }]
        : [];
    });
  });
const findPassedResultsWithInvalidBaseScreenshotStatus = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const statusPath = `${DEVICE_EVIDENCE_DIR}/screenshot-status.txt`;
    const evidencePath = `${DEVICE_EVIDENCE_DIR}/current-screen.png`;
    if (!result.evidence.includes(statusPath) || !result.evidence.includes(evidencePath)) {
      return [];
    }
    const absoluteStatusPath = path.join(process.cwd(), statusPath);
    if (!existsSync(absoluteStatusPath) || !statSync(absoluteStatusPath).isFile()) {
      return [];
    }
    const reason = outputFingerprintError(readFileSync(absoluteStatusPath, "utf8"), evidencePath);
    return reason ? [{ caseId: result.caseId, statusPath, evidencePath, reason }] : [];
  });
const findPassedResultsWithInvalidCaseScreenshotStatus = (candidateResults: ManualResultCandidate) => {
  const onlineSerials = baseOnlineAdbDeviceSerials();
  return candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const evidence = new Set(result.evidence);
    return (result.captureCommands ?? []).flatMap((command) => {
      const expectedArtifacts = captureCommandExpectedScreenshotArtifacts(command);
      if (
        !expectedArtifacts ||
        expectedArtifacts.caseId !== result.caseId ||
        !evidence.has(expectedArtifacts.mediaPath) ||
        !evidence.has(expectedArtifacts.statusPath)
      ) {
        return [];
      }
      const absoluteStatusPath = path.join(process.cwd(), expectedArtifacts.statusPath);
      if (!existsSync(absoluteStatusPath) || !statSync(absoluteStatusPath).isFile()) {
        return [];
      }
      const reason = caseScreenshotStatusError(
        readFileSync(absoluteStatusPath, "utf8"),
        expectedArtifacts.mediaPath,
        onlineSerials,
      );
      return reason
        ? [{
          caseId: result.caseId,
          statusPath: expectedArtifacts.statusPath,
          evidencePath: expectedArtifacts.mediaPath,
          reason,
        }]
        : [];
    });
  });
};
const findPassedResultsWithInvalidCaseVideoStatus = (candidateResults: ManualResultCandidate) => {
  const onlineSerials = baseOnlineAdbDeviceSerials();
  return candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const evidence = new Set(result.evidence);
    return (result.captureCommands ?? []).flatMap((command) => {
      const expectedArtifacts = captureCommandExpectedVideoArtifacts(command);
      if (
        !expectedArtifacts ||
        expectedArtifacts.caseId !== result.caseId ||
        !evidence.has(expectedArtifacts.mediaPath) ||
        !evidence.has(expectedArtifacts.statusPath)
      ) {
        return [];
      }
      const absoluteStatusPath = path.join(process.cwd(), expectedArtifacts.statusPath);
      if (!existsSync(absoluteStatusPath) || !statSync(absoluteStatusPath).isFile()) {
        return [];
      }
      const reason = caseVideoStatusError(
        readFileSync(absoluteStatusPath, "utf8"),
        expectedArtifacts.mediaPath,
        onlineSerials,
      );
      return reason
        ? [{
          caseId: result.caseId,
          statusPath: expectedArtifacts.statusPath,
          evidencePath: expectedArtifacts.mediaPath,
          reason,
        }]
        : [];
    });
  });
};
const findPassedResultsWithInvalidBaseUiHierarchyStatus = (candidateResults: ManualResultCandidate) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const statusPath = `${DEVICE_EVIDENCE_DIR}/ui-hierarchy-status.txt`;
    const evidencePath = `${DEVICE_EVIDENCE_DIR}/current-ui.xml`;
    if (!result.evidence.includes(statusPath) || !result.evidence.includes(evidencePath)) {
      return [];
    }
    const absoluteStatusPath = path.join(process.cwd(), statusPath);
    if (!existsSync(absoluteStatusPath) || !statSync(absoluteStatusPath).isFile()) {
      return [];
    }
    const reason = outputFingerprintError(readFileSync(absoluteStatusPath, "utf8"), evidencePath);
    return reason ? [{ caseId: result.caseId, statusPath, evidencePath, reason }] : [];
  });

const queueReport = readJson<ExecutionQueueReport>(QUEUE_REPORT_PATH);
const manualPlan = readJson<ManualPlan>(MANUAL_PLAN_PATH);
const templateResults = readJson<ManualResultsTemplate>(TEMPLATE_PATH);
const readManualPlanReportGate = (): ManualPlanReportGate => {
  const manualPlanReport = readJson<{
    sourceSnapshots: SourceSnapshot[];
    appSourceFingerprint: AppSourceFingerprint;
    manualCompletionAchieved: boolean;
  }>(MANUAL_PLAN_REPORT_PATH);
  const appSourceFingerprintCurrent =
    manualPlanReport.appSourceFingerprint.algorithm === "sha256" &&
    manualPlanReport.appSourceFingerprint.value === currentAppSourceFingerprint &&
    JSON.stringify(manualPlanReport.appSourceFingerprint.files) === JSON.stringify([...APP_SOURCE_FINGERPRINT_FILES]);
  const sourceSnapshotsCurrent = areSourceSnapshotsCurrent(manualPlanReport.sourceSnapshots);
  assert(
    appSourceFingerprintCurrent,
    "manual-native-plan-report.json app source fingerprint must match current app source before readiness can trust it",
  );
  assert(
    sourceSnapshotsCurrent,
    "manual-native-plan-report.json source snapshots must be current before readiness can trust it",
  );
  return {
    path: repoRelative(MANUAL_PLAN_REPORT_PATH),
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent,
    sourceSnapshotsCurrent,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
  };
};
let manualPlanReportGate = readManualPlanReportGate();
const completionBlockersByCase = new Map(
  templateResults.results.map((result) => [result.caseId, result.completionBlockersCoveredWhenPassed ?? []]),
);
const allowedPassedEvidenceByCase = buildAllowedPassedEvidenceByCase(manualPlan, queueReport);
const requiredEvidenceByCase = requiredPassedEvidenceByCase(manualPlan, queueReport);
const expectedCaptureCommandsByCase = new Map(
  Object.entries(queueReport.captureEvidenceManifest).map(([caseId, entries]) => [
    caseId,
    entries.map((entry) => entry.command),
  ]),
);
assert.equal(queueReport.passed, true, "native manual execution queue report must pass before readiness verification");
assert(
  queueReport.finalizationCommands.includes(nativeManualResultArtifactCommands.placeholderApply),
  "native manual execution queue must document the safe result apply command",
);
const blockedQueueCases = queueReport.caseQueue
  .filter((queueCase) => queueCase.missingEvidenceCount > 0 || queueCase.readyForResultEntry === "missing_evidence_files")
  .map((queueCase) => ({
    id: queueCase.id,
    missingEvidenceCount: queueCase.missingEvidenceCount,
    missingRequiredEvidenceCount: queueCase.missingRequiredEvidenceCount,
    missingRequiredStepCount: queueCase.missingRequiredStepCount,
    missingExpectedResultCount: queueCase.missingExpectedResultCount,
    missingRequiredOutcomeNoteCount: queueCase.missingRequiredOutcomeNoteCount,
    readyForResultEntry: queueCase.readyForResultEntry,
    candidateCheckStatus: queueCase.candidateCheckStatus,
    candidateBlockedWhileCaseReports: queueCase.candidateBlockedWhileCaseReports,
    candidateCheckBlockedReason: queueCase.candidateCheckBlockedReason,
  }));
const queueCaptureManifestComplete =
  queueReport.captureEvidenceManifestSummary.allCommandsReady &&
  queueReport.captureEvidenceManifestSummary.readyCommandCount === queueReport.captureEvidenceManifestSummary.commandCount &&
  queueReport.captureEvidenceManifestSummary.notReadyCommandCount === 0 &&
  queueReport.captureEvidenceManifestSummary.missingArtifactCount === 0 &&
  (queueReport.captureEvidenceManifestSummary.invalidArtifactCount ?? 0) === 0;
const currentCaptureArtifactPaths = unique(
  Object.values(queueReport.captureEvidenceManifest).flatMap((entries) =>
    entries.flatMap((entry) => entry.expectedArtifacts),
  ),
);
const currentMissingCaptureArtifacts = currentCaptureArtifactPaths.filter((artifactPath) => {
  if (!isRepoRelativePath(artifactPath)) {
    return true;
  }
  const absolutePath = path.join(process.cwd(), artifactPath);
  return !existsSync(absolutePath) || !statSync(absolutePath).isFile() || statSync(absolutePath).size === 0;
});
const queueCurrentCaptureArtifactsComplete =
  currentCaptureArtifactPaths.length === queueReport.captureEvidenceManifestSummary.expectedArtifactCount &&
  currentMissingCaptureArtifacts.length === 0;
const queueEvidenceComplete =
  queueReport.totals.missingEvidence === 0 &&
  blockedQueueCases.length === 0 &&
  queueCaptureManifestComplete &&
  queueCurrentCaptureArtifactsComplete;

const writeReport = (
  status: ReadinessStatus,
  fields: {
    passed: boolean;
    candidate?: string | null;
    candidateSha256?: string;
    rejectionReason?: string;
    validationExitCode?: number | null;
    validationStdout?: string;
    validationStderr?: string;
    candidateChecks?: Record<string, boolean | null>;
  },
) => {
  mkdirSync(ARTIFACT_DIR, { recursive: true });
  const report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    passed: fields.passed,
    status,
    readyForApply: status === "ready_for_apply",
    candidate: fields.candidate ?? null,
    candidateSha256: fields.candidateSha256,
    target: repoRelative(RESULTS_PATH),
    manualPlanReport: manualPlanReportGate,
    rerunGate: queueReport.rerunGate,
    queue: {
      status: queueReport.status,
      caseCount: queueReport.totals.caseCount,
      missingEvidence: queueReport.totals.missingEvidence,
      missingRequiredEvidence: queueReport.totals.missingRequiredEvidence,
      missingRequiredSteps: queueReport.totals.missingRequiredSteps,
      missingExpectedResults: queueReport.totals.missingExpectedResults,
      missingRequiredOutcomeNotes: queueReport.totals.missingRequiredOutcomeNotes,
      captureCommandCount: queueReport.totals.captureCommandCount,
      nextActionCount: queueReport.totals.nextActionCount,
      captureManifestReadyCommandCount: queueReport.captureEvidenceManifestSummary.readyCommandCount,
      captureManifestNotReadyCommandCount: queueReport.captureEvidenceManifestSummary.notReadyCommandCount,
      captureManifestExpectedArtifactCount: queueReport.captureEvidenceManifestSummary.expectedArtifactCount,
      captureManifestPresentArtifactCount: queueReport.captureEvidenceManifestSummary.presentArtifactCount,
      captureManifestMissingArtifactCount: queueReport.captureEvidenceManifestSummary.missingArtifactCount,
      captureManifestInvalidArtifactCount: queueReport.captureEvidenceManifestSummary.invalidArtifactCount ?? 0,
      queueCaptureManifestComplete,
      currentCaptureArtifactCount: currentCaptureArtifactPaths.length,
      currentMissingCaptureArtifactCount: currentMissingCaptureArtifacts.length,
      currentMissingCaptureArtifacts,
      queueCurrentCaptureArtifactsComplete,
      queueEvidenceComplete,
      blockedCases: blockedQueueCases,
      manualCasesStillRequired: queueReport.manualCasesStillRequired,
    },
    candidateChecks: fields.candidateChecks ?? {
      safeSourcePath: null,
      regularFile: null,
      validJson: null,
      manualResultShape: null,
      noPlaceholderText: null,
      hasExecutedResult: null,
      passedEvidenceMatchesExecutionQueue: null,
      passedEvidenceCoversExecutionQueue: null,
      passedNotesReviewedEvidenceComplete: null,
      passedNotesReviewedEvidenceDeclared: null,
      passedNotesAppSourceFingerprintCurrent: null,
      passedNotesEvidenceReviewedSummaryComplete: null,
      passedBaseDevicePropsValid: null,
      passedUiHierarchyEvidenceValid: null,
      passedGfxinfoEvidenceValid: null,
      passedForegroundEvidenceValid: null,
      passedCaptureForegroundSerialsMatch: null,
      passedBaseScreenshotStatusCurrent: null,
      passedCaseScreenshotStatusValid: null,
      passedCaseVideoStatusValid: null,
      passedMediaEvidenceContentValid: null,
      passedCaptureProvenanceEvidenceValid: null,
      passedBaseUiHierarchyStatusCurrent: null,
      manualPlanReportAppSourceFingerprintCurrent: manualPlanReportGate.appSourceFingerprintCurrent,
      manualPlanReportSourceSnapshotsCurrent: manualPlanReportGate.sourceSnapshotsCurrent,
      queueCaptureManifestComplete,
      queueCurrentCaptureArtifactsComplete,
      queueEvidenceComplete,
      manualPlanValidationPassed: null,
      manualCompletionAchieved: null,
    },
    resultEntryCompletionBoundary: nativeManualResultEntryCompletionBoundary,
    completionBoundary: nativeManualResultCandidateGateBoundary,
    commands: {
      readinessCommand,
      validationCommand,
      applyCommand,
    },
    rejectionReason: fields.rejectionReason,
    validationExitCode: fields.validationExitCode,
    validationStdoutTail: fields.validationStdout ? commandTail(fields.validationStdout) : [],
    validationStderrTail: fields.validationStderr ? commandTail(fields.validationStderr) : [],
    limitation:
      "This read-only verifier checks whether a tester-supplied manual/native result candidate is safe to hand to the apply helper, including current filesystem checks for every capture artifact referenced by the execution queue. It rejects symlink or directory candidates, the generated template, device draft, candidate skeleton, and candidate-init/apply/queue/readiness report-shaped files. It does not execute native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows; it does not edit manual-native-results.json; and it must not be treated as completion evidence.",
  };
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report), null, 2)}\n`);
};

const rejectCandidate = (
  candidate: string,
  rejectionReason: string,
  candidateChecks: Record<string, boolean | null>,
  candidateSha256?: string,
): never => {
  writeReport("candidate_rejected", {
    passed: false,
    candidate,
    candidateSha256,
    rejectionReason,
    candidateChecks,
  });
  throw new Error(rejectionReason);
};

if (!CANDIDATE_PATH) {
  writeReport("not_requested", { passed: true });
  console.log(
    "Native manual result readiness not requested. Set MANUAL_NATIVE_RESULTS_PATH to a completed candidate file before applying results.",
  );
  process.exit(0);
}

const candidatePath = path.resolve(process.cwd(), CANDIDATE_PATH);
const candidate = repoRelative(candidatePath);
const candidateChecks: Record<string, boolean | null> = {
  safeSourcePath: false,
  regularFile: false,
  validJson: false,
  manualResultShape: false,
  noPlaceholderText: false,
  hasExecutedResult: false,
  passedEvidenceMatchesExecutionQueue: false,
  passedEvidenceCoversExecutionQueue: false,
  passedNotesReviewedEvidenceComplete: false,
  passedNotesReviewedEvidenceUnique: false,
  passedNotesReviewedEvidenceDeclared: false,
  passedNotesAppSourceFingerprintCurrent: false,
  passedNotesEvidenceReviewedSummaryComplete: false,
  passedBaseDevicePropsValid: false,
  passedUiHierarchyEvidenceValid: false,
  passedGfxinfoEvidenceValid: false,
  passedForegroundEvidenceValid: false,
  passedCaptureForegroundSerialsMatch: false,
  passedBaseScreenshotStatusCurrent: false,
  passedCaseScreenshotStatusValid: false,
  passedCaseVideoStatusValid: false,
  passedMediaEvidenceContentValid: false,
  passedCaptureProvenanceEvidenceValid: false,
  passedBaseUiHierarchyStatusCurrent: false,
  manualPlanReportAppSourceFingerprintCurrent: manualPlanReportGate.appSourceFingerprintCurrent,
  manualPlanReportSourceSnapshotsCurrent: manualPlanReportGate.sourceSnapshotsCurrent,
  queueCaptureManifestComplete,
  queueCurrentCaptureArtifactsComplete,
  queueEvidenceComplete,
  manualPlanValidationPassed: null,
  manualCompletionAchieved: null,
};

const disallowedReason = disallowedSources.get(candidatePath);
if (disallowedReason) {
  rejectCandidate(candidate, disallowedReason, candidateChecks);
}
candidateChecks.safeSourcePath = true;

if (!existsSync(candidatePath)) {
  rejectCandidate(candidate, `manual native result candidate is missing: ${candidatePath}`, candidateChecks);
}
if (lstatSync(candidatePath).isSymbolicLink()) {
  rejectCandidate(candidate, `manual native result candidate must be a regular file, not a symlink: ${candidatePath}`, candidateChecks);
}
const candidateStats = statSync(candidatePath);
if (!candidateStats.isFile()) {
  rejectCandidate(candidate, `manual native result candidate must be a file: ${candidatePath}`, candidateChecks);
}
const disallowedHardlinkSource = findDisallowedHardlinkSource(candidatePath, candidateStats);
if (disallowedHardlinkSource) {
  rejectCandidate(
    candidate,
    `${disallowedHardlinkSource.reason}; candidate must not be a hardlink to ${repoRelative(disallowedHardlinkSource.sourcePath)}`,
    candidateChecks,
  );
}
candidateChecks.regularFile = true;

let candidateResults: unknown;
try {
  candidateResults = readJson<unknown>(candidatePath);
  candidateChecks.validJson = true;
} catch {
  rejectCandidate(candidate, "candidate must be valid JSON", candidateChecks);
}
const candidateSha256 = sha256File(candidatePath);
if (hasPlaceholderText(candidateResults)) {
  rejectCandidate(candidate, "candidate must not contain generated draft, template, or TODO placeholder text", candidateChecks, candidateSha256);
}
candidateChecks.noPlaceholderText = true;
const shapeError = assertManualResultsShape(candidateResults);
if (shapeError) {
  rejectCandidate(candidate, shapeError, candidateChecks, candidateSha256);
}
candidateChecks.manualResultShape = true;

const candidateRecord = candidateResults && typeof candidateResults === "object" ? candidateResults as { results?: Array<{ status?: string }> } : {};
if (
  Array.isArray(candidateRecord.results) &&
  candidateRecord.results.length > 0 &&
  candidateRecord.results.every((result) => result.status === "pending")
) {
  rejectCandidate(candidate, "candidate must contain at least one executed manual/native result", candidateChecks, candidateSha256);
}
candidateChecks.hasExecutedResult = true;
const passedEvidenceOutsideExecutionQueue = findPassedEvidenceOutsideExecutionQueue(
  candidateRecord as ManualResultCandidate,
  allowedPassedEvidenceByCase,
);
if (passedEvidenceOutsideExecutionQueue.length > 0) {
  const firstMismatch = passedEvidenceOutsideExecutionQueue[0];
  rejectCandidate(
    candidate,
    `candidate passed result evidence must be produced by the native/manual execution queue: ${firstMismatch.caseId} ${firstMismatch.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedEvidenceMatchesExecutionQueue = true;
const passedEvidenceMissingExecutionQueueEvidence = findPassedResultsMissingExecutionQueueEvidence(
  candidateRecord as ManualResultCandidate,
  requiredEvidenceByCase,
);
if (passedEvidenceMissingExecutionQueueEvidence.length > 0) {
  const firstMissing = passedEvidenceMissingExecutionQueueEvidence[0];
  rejectCandidate(
    candidate,
    `candidate passed result evidence must include every required native/manual execution queue artifact: ${firstMissing.caseId} ${firstMissing.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedEvidenceCoversExecutionQueue = true;

if (!queueEvidenceComplete) {
  const missingQueueReason =
    queueReport.totals.missingEvidence > 0 || blockedQueueCases.length > 0
      ? "candidate cannot be applied while the native/manual execution queue still has missing evidence files"
      : queueCaptureManifestComplete
        ? "candidate cannot be applied while the native/manual execution queue references missing capture artifact files"
        : "candidate cannot be applied while the native/manual execution queue still has missing or invalid capture artifacts";
  writeReport("blocked_missing_queue_evidence", {
    passed: false,
    candidate,
    candidateSha256,
    rejectionReason: missingQueueReason,
    candidateChecks,
  });
  throw new Error(missingQueueReason);
}

const passedEvidenceMissingReviewedEvidence = findPassedResultsMissingReviewedEvidence(candidateRecord as ManualResultCandidate);
if (passedEvidenceMissingReviewedEvidence.length > 0) {
  const firstMissing = passedEvidenceMissingReviewedEvidence[0];
  rejectCandidate(
    candidate,
    `candidate passed result notes must list every declared evidence file: ${firstMissing.caseId} ${firstMissing.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedNotesReviewedEvidenceComplete = true;

const passedResultsWithDuplicateReviewedEvidence = findPassedResultsWithDuplicateReviewedEvidence(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithDuplicateReviewedEvidence.length > 0) {
  const firstDuplicate = passedResultsWithDuplicateReviewedEvidence[0];
  rejectCandidate(
    candidate,
    `candidate passed result notes must not list duplicate reviewed evidence file: ${firstDuplicate.caseId} ${firstDuplicate.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedNotesReviewedEvidenceUnique = true;

const passedResultsWithUndeclaredReviewedEvidence = findPassedResultsWithUndeclaredReviewedEvidence(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithUndeclaredReviewedEvidence.length > 0) {
  const firstUndeclared = passedResultsWithUndeclaredReviewedEvidence[0];
  rejectCandidate(
    candidate,
    `candidate passed result notes must not list undeclared evidence file: ${firstUndeclared.caseId} ${firstUndeclared.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedNotesReviewedEvidenceDeclared = true;

const passedResultsMissingNotesAppSourceFingerprint = findPassedResultsMissingNotesAppSourceFingerprint(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsMissingNotesAppSourceFingerprint.length > 0) {
  const firstMissing = passedResultsMissingNotesAppSourceFingerprint[0];
  rejectCandidate(
    candidate,
    `candidate passed result notes must include current app source fingerprint: ${firstMissing.caseId} ${firstMissing.notesPath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedNotesAppSourceFingerprintCurrent = true;

const passedResultsMissingNotesAppSourceFingerprintFiles = findPassedResultsMissingNotesAppSourceFingerprintFiles(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsMissingNotesAppSourceFingerprintFiles.length > 0) {
  const firstMissing = passedResultsMissingNotesAppSourceFingerprintFiles[0];
  rejectCandidate(
    candidate,
    `candidate passed result notes must include current app source fingerprint files: ${firstMissing.caseId} ${firstMissing.notesPath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedNotesAppSourceFingerprintFilesCurrent = true;

const passedResultsWithInvalidEvidenceReviewedSummary = findPassedResultsWithInvalidEvidenceReviewedSummary(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithInvalidEvidenceReviewedSummary.length > 0) {
  const firstInvalid = passedResultsWithInvalidEvidenceReviewedSummary[0];
  rejectCandidate(
    candidate,
    `candidate passed result notes ${firstInvalid.reason}: ${firstInvalid.caseId} ${firstInvalid.notesPath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedNotesEvidenceReviewedSummaryComplete = true;

const passedResultsWithInvalidBaseDeviceProps = findPassedResultsWithInvalidBaseDeviceProps(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithInvalidBaseDeviceProps.length > 0) {
  const firstInvalid = passedResultsWithInvalidBaseDeviceProps[0];
  rejectCandidate(
    candidate,
    `candidate passed base device props evidence ${firstInvalid.reason}: ${firstInvalid.caseId} ${firstInvalid.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedBaseDevicePropsValid = true;

const passedResultsWithInvalidUiHierarchyEvidence = findPassedResultsWithInvalidUiHierarchyEvidence(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithInvalidUiHierarchyEvidence.length > 0) {
  const firstInvalid = passedResultsWithInvalidUiHierarchyEvidence[0];
  rejectCandidate(
    candidate,
    `candidate passed UI hierarchy evidence ${firstInvalid.reason}: ${firstInvalid.caseId} ${firstInvalid.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedUiHierarchyEvidenceValid = true;

const passedResultsWithInvalidGfxinfoEvidence = findPassedResultsWithInvalidGfxinfoEvidence(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithInvalidGfxinfoEvidence.length > 0) {
  const firstInvalid = passedResultsWithInvalidGfxinfoEvidence[0];
  rejectCandidate(
    candidate,
    `candidate passed gfxinfo evidence ${firstInvalid.reason}: ${firstInvalid.caseId} ${firstInvalid.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedGfxinfoEvidenceValid = true;

const passedResultsWithInvalidForegroundEvidence = findPassedResultsWithInvalidForegroundEvidence(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithInvalidForegroundEvidence.length > 0) {
  const firstInvalid = passedResultsWithInvalidForegroundEvidence[0];
  rejectCandidate(
    candidate,
    `candidate passed foreground evidence ${firstInvalid.reason}: ${firstInvalid.caseId} ${firstInvalid.focusPath} ${firstInvalid.activityPath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedForegroundEvidenceValid = true;

const passedResultsWithInvalidBaseScreenshotStatus = findPassedResultsWithInvalidBaseScreenshotStatus(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithInvalidBaseScreenshotStatus.length > 0) {
  const firstInvalid = passedResultsWithInvalidBaseScreenshotStatus[0];
  rejectCandidate(
    candidate,
    `candidate passed base screenshot status evidence ${firstInvalid.reason}: ${firstInvalid.caseId} ${firstInvalid.statusPath} ${firstInvalid.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedBaseScreenshotStatusCurrent = true;

const passedResultsWithInvalidCaseScreenshotStatus = findPassedResultsWithInvalidCaseScreenshotStatus(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithInvalidCaseScreenshotStatus.length > 0) {
  const firstInvalid = passedResultsWithInvalidCaseScreenshotStatus[0];
  rejectCandidate(
    candidate,
    `candidate passed case screenshot status evidence ${firstInvalid.reason}: ${firstInvalid.caseId} ${firstInvalid.statusPath} ${firstInvalid.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedCaseScreenshotStatusValid = true;

const passedResultsWithInvalidCaseVideoStatus = findPassedResultsWithInvalidCaseVideoStatus(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithInvalidCaseVideoStatus.length > 0) {
  const firstInvalid = passedResultsWithInvalidCaseVideoStatus[0];
  rejectCandidate(
    candidate,
    `candidate passed case video status evidence ${firstInvalid.reason}: ${firstInvalid.caseId} ${firstInvalid.statusPath} ${firstInvalid.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedCaseVideoStatusValid = true;

const passedResultsWithMismatchedCaptureForegroundSerial = findPassedResultsWithMismatchedCaptureForegroundSerial(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithMismatchedCaptureForegroundSerial.length > 0) {
  const firstInvalid = passedResultsWithMismatchedCaptureForegroundSerial[0];
  rejectCandidate(
    candidate,
    `candidate passed capture evidence must use the same adb serial for media and foreground: ${firstInvalid.caseId} ${firstInvalid.statusPath} ${firstInvalid.focusPath} ${firstInvalid.activityPath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedCaptureForegroundSerialsMatch = true;

const passedResultsWithInvalidMediaEvidenceContent = findPassedResultsWithInvalidMediaEvidenceContent(
  candidateRecord as ManualResultCandidate,
  process.cwd(),
  DEVICE_EVIDENCE_DIR,
);
if (passedResultsWithInvalidMediaEvidenceContent.length > 0) {
  const firstInvalid = passedResultsWithInvalidMediaEvidenceContent[0];
  rejectCandidate(
    candidate,
    `candidate passed media evidence ${firstInvalid.reason}: ${firstInvalid.caseId} ${firstInvalid.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedMediaEvidenceContentValid = true;

const passedResultsWithInvalidCaptureProvenanceEvidence = findPassedResultsWithInvalidCaptureProvenanceEvidence(
  candidateRecord as ManualResultCandidate,
  process.cwd(),
  DEVICE_EVIDENCE_DIR,
  currentAppSourceFingerprint,
);
if (passedResultsWithInvalidCaptureProvenanceEvidence.length > 0) {
  const firstInvalid = passedResultsWithInvalidCaptureProvenanceEvidence[0];
  rejectCandidate(
    candidate,
    `candidate passed capture provenance evidence ${firstInvalid.reason}: ${firstInvalid.caseId} ${firstInvalid.provenancePath} ${firstInvalid.mediaPath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedCaptureProvenanceEvidenceValid = true;

const passedResultsWithInvalidBaseUiHierarchyStatus = findPassedResultsWithInvalidBaseUiHierarchyStatus(
  candidateRecord as ManualResultCandidate,
);
if (passedResultsWithInvalidBaseUiHierarchyStatus.length > 0) {
  const firstInvalid = passedResultsWithInvalidBaseUiHierarchyStatus[0];
  rejectCandidate(
    candidate,
    `candidate passed base UI hierarchy status evidence ${firstInvalid.reason}: ${firstInvalid.caseId} ${firstInvalid.statusPath} ${firstInvalid.evidencePath}`,
    candidateChecks,
    candidateSha256,
  );
}
candidateChecks.passedBaseUiHierarchyStatusCurrent = true;

const validation = spawnSync("npm", ["run", "test:manual-plan"], {
  cwd: process.cwd(),
  encoding: "utf8",
  env: {
    ...process.env,
    MANUAL_NATIVE_RESULTS_PATH: candidatePath,
    MANUAL_NATIVE_RESULTS_ALLOW_OVERRIDE_COMPLETION: "1",
  },
  timeout: 120000,
});
candidateChecks.manualPlanValidationPassed = validation.status === 0;

if (validation.status !== 0) {
  writeReport("candidate_rejected", {
    passed: false,
    candidate,
    candidateSha256,
    rejectionReason: "candidate failed manual native result verification",
    validationExitCode: validation.status,
    validationStdout: validation.stdout,
    validationStderr: validation.stderr,
    candidateChecks,
  });
  throw new Error(`manual native result candidate failed verification: ${candidate}`);
}
manualPlanReportGate = readManualPlanReportGate();
candidateChecks.manualPlanReportAppSourceFingerprintCurrent = manualPlanReportGate.appSourceFingerprintCurrent;
candidateChecks.manualPlanReportSourceSnapshotsCurrent = manualPlanReportGate.sourceSnapshotsCurrent;
candidateChecks.manualCompletionAchieved = manualPlanReportGate.manualCompletionAchieved;
if (!manualPlanReportGate.manualCompletionAchieved) {
  writeReport("candidate_rejected", {
    passed: false,
    candidate,
    candidateSha256,
    rejectionReason: "candidate must pass every required manual/native case before it can be applied",
    validationExitCode: validation.status,
    validationStdout: validation.stdout,
    validationStderr: validation.stderr,
    candidateChecks,
  });
  throw new Error("candidate must pass every required manual/native case before it can be applied");
}

writeReport("ready_for_apply", {
  passed: true,
  candidate,
  candidateSha256,
  validationExitCode: validation.status,
  validationStdout: validation.stdout,
  validationStderr: validation.stderr,
  candidateChecks,
});
console.log(`Native manual result candidate is ready for apply: ${candidate}`);
