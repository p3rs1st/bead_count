import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nativeManualResultArtifactCommands, nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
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

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type CandidateInitCompletionBoundary = {
  isCompletionEvidence: boolean;
  candidateInitOnly: boolean;
  createsCompletedCandidate: boolean;
  createdCandidateIsPendingSkeleton: boolean;
  connectsToDevice: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  replacesTodoPlaceholders: boolean;
  validatesCandidateReadiness: boolean;
  appliesCandidate: boolean;
  editsLiveManualResults: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-candidate-init-report.json");
const PLAN_REPORT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-report.json");
const SKELETON_PATH = path.join(process.cwd(), nativeManualResultArtifacts.completedCandidateSkeleton);
const DEFAULT_CANDIDATE_PATH = path.join(process.cwd(), nativeManualResultArtifacts.completedCandidate);
const LIVE_RESULTS_PATH = path.join(process.cwd(), nativeManualResultArtifacts.liveResults);
const TEMPLATE_PATH = path.join(process.cwd(), nativeManualResultArtifacts.templateResults);
const DRAFT_PATH = path.join(process.cwd(), nativeManualResultArtifacts.deviceDraft);
const EXECUTION_QUEUE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue-report.json");
const READINESS_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-readiness-report.json");
const APPLY_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-apply-report.json");
const TEMP_DIR = path.join(ARTIFACT_DIR, ".tmp-native-result-candidate-init");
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

const sha256Path = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const sha256RepoFile = (relativePath: string) => sha256Path(path.join(process.cwd(), relativePath));
const repoRelative = (filePath: string) => path.relative(process.cwd(), filePath);
const commandTail = (value: string) => value.trim().split(/\r?\n/).filter(Boolean).slice(-8);
const isRepoRelativePath = (value: string) => value.length > 0 && !path.isAbsolute(value) && !value.split(/[\\/]/).includes("..");
const sourceSnapshotsCurrent = (snapshots: SourceSnapshot[]) =>
  snapshots.every(
    (snapshot) =>
      isRepoRelativePath(snapshot.file) &&
      existsSync(path.join(process.cwd(), snapshot.file)) &&
      sha256RepoFile(snapshot.file) === snapshot.sha256,
  );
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
const readManualPlanReportGate = (): ManualPlanReportGate => {
  const manualPlanReport = JSON.parse(readFileSync(PLAN_REPORT_PATH, "utf8")) as ManualPlanReport;
  return {
    path: repoRelative(PLAN_REPORT_PATH),
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: JSON.stringify(manualPlanReport.appSourceFingerprint) === JSON.stringify(buildAppSourceFingerprint()),
    sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
  };
};
const readNativeRerunGate = () =>
  (JSON.parse(readFileSync(EXECUTION_QUEUE_REPORT_PATH, "utf8")) as { rerunGate: NativeRerunGate }).rerunGate;
const expectedManualPlanReportGate = readManualPlanReportGate();
const nativeRerunGate = readNativeRerunGate();
const candidateInitCompletionBoundary: CandidateInitCompletionBoundary = {
  isCompletionEvidence: false,
  candidateInitOnly: true,
  createsCompletedCandidate: true,
  createdCandidateIsPendingSkeleton: true,
  connectsToDevice: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  replacesTodoPlaceholders: false,
  validatesCandidateReadiness: false,
  appliesCandidate: false,
  editsLiveManualResults: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "A real device or stable simulator has completed every native/manual case, all TODO placeholders are replaced with observed evidence, candidate readiness passes, result apply succeeds, and completion audit has zero blockers.",
};
const assertManualPlanReportGate = (manualPlanReportGate: ManualPlanReportGate | undefined, context: string) => {
  assert(manualPlanReportGate, `${context} report must include manual-native-plan-report freshness gate`);
  assert.deepEqual(
    manualPlanReportGate,
    expectedManualPlanReportGate,
    `${context} report manual-native-plan-report gate must match the current plan report`,
  );
  assert.equal(
    manualPlanReportGate.appSourceFingerprintCurrent,
    true,
    `${context} report must verify current manual-native-plan-report app source fingerprint`,
  );
  assert.equal(
    manualPlanReportGate.sourceSnapshotsCurrent,
    true,
    `${context} report must verify current manual-native-plan-report source snapshots`,
  );
  assert.equal(
    manualPlanReportGate.manualCompletionAchieved,
    expectedManualPlanReportGate.manualCompletionAchieved,
    `${context} report must mirror manual-native-plan-report completion status`,
  );
};
const expectedInitReportSourceSnapshotFiles = [
  "scripts/init-native-manual-result-candidate.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "docs/test-cases/native-manual-execution-queue-report.json",
  nativeManualResultArtifacts.completedCandidateSkeleton,
] as const;
const assertInitReportSourceSnapshots = (
  sourceSnapshots: SourceSnapshot[] | undefined,
  context: string,
) => {
  assert(sourceSnapshots, `${context} report must include source snapshots`);
  assert.deepEqual(
    sourceSnapshots.map((snapshot) => snapshot.file),
    expectedInitReportSourceSnapshotFiles,
    `${context} report source snapshot file list mismatch`,
  );
  for (const snapshot of sourceSnapshots) {
    assert.equal(snapshot.sha256, sha256RepoFile(snapshot.file), `${context} report source snapshot is stale for ${snapshot.file}`);
  }
};
const readSkeleton = () =>
  JSON.parse(readFileSync(SKELETON_PATH, "utf8")) as {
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
      observations: string;
    }>;
  };
const countTodos = (value: unknown): number => {
  if (typeof value === "string") {
    return (value.match(/\bTODO\b/g) ?? []).length;
  }
  if (Array.isArray(value)) {
    return value.reduce((sum, item) => sum + countTodos(item), 0);
  }
  if (value && typeof value === "object") {
    return Object.values(value).reduce((sum, item) => sum + countTodos(item), 0);
  }
  return 0;
};
const buildSourceSnapshots = (): SourceSnapshot[] =>
  [
    "scripts/verify-native-manual-result-candidate-init.ts",
    "scripts/stableGeneratedReport.ts",
    "scripts/init-native-manual-result-candidate.ts",
    "scripts/nativeManualResultArtifacts.ts",
    "scripts/nativeManualCaptureProvenance.ts",
    "scripts/nativeManualMediaEvidence.ts",
    "docs/test-cases/native-manual-execution-queue-report.json",
    nativeManualResultArtifacts.completedCandidateSkeleton,
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256RepoFile(relativePath),
  }));
const runInit = (candidatePath: string, reportPath: string) =>
  spawnSync("npm", ["run", "test:native-result-candidate-init"], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      ...process.env,
      MANUAL_NATIVE_RESULTS_PATH: candidatePath,
      MANUAL_NATIVE_RESULT_CANDIDATE_INIT_REPORT_PATH: reportPath,
    },
    timeout: 30000,
  });
const runInitWithoutCandidatePath = (reportPath: string) => {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    MANUAL_NATIVE_RESULT_CANDIDATE_INIT_REPORT_PATH: reportPath,
  };
  delete env.MANUAL_NATIVE_RESULTS_PATH;
  return spawnSync("npm", ["run", "test:native-result-candidate-init"], {
    cwd: process.cwd(),
    encoding: "utf8",
    env,
    timeout: 30000,
  });
};

try {
  assert(existsSync(SKELETON_PATH), "candidate skeleton is missing");
  assert(statSync(SKELETON_PATH).isFile(), "candidate skeleton must be a file");
  assert(statSync(SKELETON_PATH).size > 0, "candidate skeleton must not be empty");
  assert(!existsSync(DEFAULT_CANDIDATE_PATH), "default completed candidate must not already exist in the repository");
  const skeleton = readSkeleton();
  const skeletonTodoCount = countTodos(skeleton);
  assert.equal(skeleton.summary.overallStatus, "pending", "candidate skeleton must start pending");
  assert(
    /Candidate skeleton only/.test(skeleton.summary.completionClaim) &&
      /not execution evidence/.test(skeleton.summary.completionClaim) &&
      /must not be applied as-is/.test(skeleton.summary.completionClaim),
    "candidate skeleton summary must clearly reject use as completion evidence",
  );
  assert.equal(skeleton.results.length, 8, "candidate skeleton must contain all required native/manual cases");
  assert(
    skeleton.results.every(
      (result) =>
        result.status === "pending" &&
        result.observations.includes("TODO: execute") &&
        result.observations.includes("real device or stable simulator"),
    ),
    "candidate skeleton cases must start pending with real-device TODO instructions",
  );
  assert(skeletonTodoCount > 0, "candidate skeleton must contain TODO placeholders for the real tester to fill");

  rmSync(TEMP_DIR, { recursive: true, force: true });
  mkdirSync(TEMP_DIR, { recursive: true });
  const missingPathReportPath = path.join(TEMP_DIR, "missing-path-report.json");
  const missingPathResult = runInitWithoutCandidatePath(missingPathReportPath);
  assert.notEqual(missingPathResult.status, 0, "candidate init must reject when MANUAL_NATIVE_RESULTS_PATH is missing");
  assert(
    /MANUAL_NATIVE_RESULTS_PATH must be set to an explicit completed-candidate target/.test(
      `${missingPathResult.stdout}\n${missingPathResult.stderr}`,
    ),
    "candidate init missing-path rejection reason mismatch",
  );
  assert(!existsSync(DEFAULT_CANDIDATE_PATH), "missing MANUAL_NATIVE_RESULTS_PATH must not create the default completed candidate");
  const missingPathReport = JSON.parse(readFileSync(missingPathReportPath, "utf8")) as {
    sourceSnapshots?: SourceSnapshot[];
    manualPlanReport?: ManualPlanReportGate;
    completionBoundary?: CandidateInitCompletionBoundary;
    passed: boolean;
    status: string;
    candidate: string;
    rejectionReason: string;
  };
  assertInitReportSourceSnapshots(missingPathReport.sourceSnapshots, "missing-path candidate init");
  assertManualPlanReportGate(missingPathReport.manualPlanReport, "missing-path candidate init");
  assert.deepEqual(
    missingPathReport.completionBoundary,
    candidateInitCompletionBoundary,
    "missing-path candidate init report must keep the candidate-init completion boundary explicit",
  );
  assert.equal(missingPathReport.passed, false, "missing-path candidate init report must fail");
  assert.equal(missingPathReport.status, "rejected", "missing-path candidate init report must record rejection");
  assert.equal(
    missingPathReport.candidate,
    repoRelative(DEFAULT_CANDIDATE_PATH),
    "missing-path candidate init report must identify the refused default candidate",
  );
  assert(
    /refusing to create docs\/test-cases\/manual-native-results\.completed-candidate\.json implicitly/.test(
      missingPathReport.rejectionReason,
    ),
    "missing-path candidate init report rejection reason mismatch",
  );

  const defaultTargetBlockedReportPath = path.join(TEMP_DIR, "default-target-blocked-report.json");
  const defaultTargetBlockedResult = runInit(repoRelative(DEFAULT_CANDIDATE_PATH), defaultTargetBlockedReportPath);
  assert.notEqual(
    defaultTargetBlockedResult.status,
    0,
    "candidate init must reject the default suggested candidate while native/manual capture evidence is incomplete",
  );
  assert(!existsSync(DEFAULT_CANDIDATE_PATH), "blocked default target init must not create the default completed candidate");
  assert(
    (/requires all current native\/manual capture artifacts/.test(`${defaultTargetBlockedResult.stdout}\n${defaultTargetBlockedResult.stderr}`) &&
      /canonical native\/manual notes/.test(`${defaultTargetBlockedResult.stdout}\n${defaultTargetBlockedResult.stderr}`)) ||
      /requires every required manual\/native case/.test(`${defaultTargetBlockedResult.stdout}\n${defaultTargetBlockedResult.stderr}`),
    "candidate init default target rejection reason mismatch",
  );
  const defaultTargetBlockedReport = JSON.parse(readFileSync(defaultTargetBlockedReportPath, "utf8")) as {
    sourceSnapshots?: SourceSnapshot[];
    manualPlanReport?: ManualPlanReportGate;
    rerunGate?: NativeRerunGate | null;
    completionBoundary?: CandidateInitCompletionBoundary;
    passed: boolean;
    status: string;
    candidate: string;
    rejectionReason: string;
  };
  assertInitReportSourceSnapshots(defaultTargetBlockedReport.sourceSnapshots, "default target blocked candidate init");
  assertManualPlanReportGate(defaultTargetBlockedReport.manualPlanReport, "default target blocked candidate init");
  assert.deepEqual(
    defaultTargetBlockedReport.completionBoundary,
    candidateInitCompletionBoundary,
    "default target blocked candidate init report must keep the candidate-init completion boundary explicit",
  );
  assert.deepEqual(
    defaultTargetBlockedReport.rerunGate,
    nativeRerunGate,
    "default target blocked candidate init report must inherit the native rerun gate",
  );
  assert.equal(defaultTargetBlockedReport.passed, false, "default target blocked candidate init report must fail");
  assert.equal(defaultTargetBlockedReport.status, "rejected", "default target blocked candidate init report must record rejection");
  assert.equal(
    defaultTargetBlockedReport.candidate,
    repoRelative(DEFAULT_CANDIDATE_PATH),
    "default target blocked candidate init report must identify the refused default candidate",
  );
  assert(
    (/requires all current native\/manual capture artifacts/.test(defaultTargetBlockedReport.rejectionReason) &&
      /canonical native\/manual notes/.test(defaultTargetBlockedReport.rejectionReason)) ||
      /requires every required manual\/native case/.test(defaultTargetBlockedReport.rejectionReason),
    "default target blocked candidate init report rejection reason mismatch",
  );

  const tempCandidatePath = path.join(TEMP_DIR, path.basename(nativeManualResultArtifacts.completedCandidate));
  const tempReportPath = path.join(TEMP_DIR, "candidate-init-report.json");
  const createResult = runInit(tempCandidatePath, tempReportPath);
  assert.equal(createResult.status, 0, `candidate init must create a temp candidate: ${createResult.stderr}`);
  assert(existsSync(tempCandidatePath), "candidate init must write the temp candidate");
  assert.equal(sha256Path(tempCandidatePath), sha256Path(SKELETON_PATH), "candidate init output must match the skeleton");
  const tempReport = JSON.parse(readFileSync(tempReportPath, "utf8")) as {
    sourceSnapshots?: SourceSnapshot[];
    manualPlanReport?: ManualPlanReportGate;
    rerunGate?: NativeRerunGate | null;
    completionBoundary?: CandidateInitCompletionBoundary;
    passed: boolean;
    status: string;
    skeleton: string;
    candidate: string;
    candidateSha256: string;
    commands: Record<string, string>;
    limitation: string;
  };
  assertInitReportSourceSnapshots(tempReport.sourceSnapshots, "temp candidate init");
  assertManualPlanReportGate(tempReport.manualPlanReport, "temp candidate init");
  assert.deepEqual(
    tempReport.completionBoundary,
    candidateInitCompletionBoundary,
    "temp candidate init report must keep the candidate-init completion boundary explicit",
  );
  assert.deepEqual(tempReport.rerunGate, nativeRerunGate, "temp candidate init report must inherit the native rerun gate");
  assert.equal(tempReport.passed, true, "temp candidate init report must pass");
  assert.equal(tempReport.status, "created", "temp candidate init report must record creation");
  assert.equal(tempReport.skeleton, repoRelative(SKELETON_PATH), "temp candidate init report skeleton path mismatch");
  assert.equal(tempReport.candidate, repoRelative(tempCandidatePath), "temp candidate init report candidate path mismatch");
  assert.equal(tempReport.candidateSha256, sha256Path(SKELETON_PATH), "temp candidate init report candidate hash mismatch");
  assert(
    tempReport.commands.readinessCommand.includes("MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-readiness") &&
      tempReport.commands.applyCommand.includes("MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply"),
    "candidate init report must expose readiness and apply commands",
  );
  assert(
    /refuses to overwrite files/.test(tempReport.limitation) &&
      /refuses to create the default suggested candidate implicitly/.test(tempReport.limitation) &&
      /symlinks, hardlinks to protected sources, or directories/.test(tempReport.limitation) &&
      /does not execute native workflows/.test(tempReport.limitation) &&
      /does not.*edit manual-native-results\.json/.test(tempReport.limitation),
    "candidate init report limitation must keep execution and live-result boundaries explicit",
  );

  const overwriteResult = runInit(tempCandidatePath, path.join(TEMP_DIR, "overwrite-report.json"));
  assert.notEqual(overwriteResult.status, 0, "candidate init must reject an existing target");
  assert(
    /already exists and will not be overwritten/.test(`${overwriteResult.stdout}\n${overwriteResult.stderr}`),
    "candidate init existing-target rejection reason mismatch",
  );
  assert.equal(sha256Path(tempCandidatePath), sha256Path(SKELETON_PATH), "candidate init overwrite rejection must not alter the existing target");

  const symlinkTargetPath = path.join(TEMP_DIR, "symlink-target.json");
  const symlinkResult = runInit(symlinkTargetPath, path.join(TEMP_DIR, "symlink-report.json"));
  assert.equal(symlinkResult.status, 0, `candidate init must create a temp symlink target source: ${symlinkResult.stderr}`);
  const symlinkCandidatePath = path.join(TEMP_DIR, "symlink-candidate.json");
  symlinkSync(symlinkTargetPath, symlinkCandidatePath);
  const symlinkRejectResult = runInit(symlinkCandidatePath, path.join(TEMP_DIR, "symlink-reject-report.json"));
  assert.notEqual(symlinkRejectResult.status, 0, "candidate init must reject a symlink target");
  assert(
    /candidate init target must not be a symlink/.test(`${symlinkRejectResult.stdout}\n${symlinkRejectResult.stderr}`),
    "candidate init symlink-target rejection reason mismatch",
  );
  assert.equal(sha256Path(symlinkTargetPath), sha256Path(SKELETON_PATH), "candidate init symlink rejection must not alter the link target");

  const liveResultShaBefore = sha256Path(LIVE_RESULTS_PATH);
  const hardlinkCandidatePath = path.join(TEMP_DIR, "hardlink-live-result.json");
  linkSync(LIVE_RESULTS_PATH, hardlinkCandidatePath);
  const hardlinkRejectResult = runInit(hardlinkCandidatePath, path.join(TEMP_DIR, "hardlink-reject-report.json"));
  assert.notEqual(hardlinkRejectResult.status, 0, "candidate init must reject a hardlink to a protected target");
  assert(
    /candidate init target must not be a hardlink to docs\/test-cases\/manual-native-results\.json/.test(
      `${hardlinkRejectResult.stdout}\n${hardlinkRejectResult.stderr}`,
    ),
    "candidate init hardlink-target rejection reason mismatch",
  );
  assert.equal(sha256Path(LIVE_RESULTS_PATH), liveResultShaBefore, "candidate init hardlink rejection must not alter live results");

  const directoryCandidatePath = path.join(TEMP_DIR, "directory-candidate");
  mkdirSync(directoryCandidatePath, { recursive: true });
  const directoryRejectResult = runInit(directoryCandidatePath, path.join(TEMP_DIR, "directory-reject-report.json"));
  assert.notEqual(directoryRejectResult.status, 0, "candidate init must reject a directory target");
  assert(
    /candidate init target must be a file path, not a directory/.test(`${directoryRejectResult.stdout}\n${directoryRejectResult.stderr}`),
    "candidate init directory-target rejection reason mismatch",
  );

  const disallowedCases = [
    {
      id: "reject-live-target",
      candidatePath: LIVE_RESULTS_PATH,
      expectedError: /candidate init target must not be the live manual-native-results\.json file/,
    },
    {
      id: "reject-template-target",
      candidatePath: TEMPLATE_PATH,
      expectedError: /candidate init target must not be the manual-native-results\.template\.json file/,
    },
    {
      id: "reject-draft-target",
      candidatePath: DRAFT_PATH,
      expectedError: /candidate init target must not be the generated manual-native-results\.device-draft\.json file/,
    },
    {
      id: "reject-skeleton-target",
      candidatePath: SKELETON_PATH,
      expectedError: /candidate init target must not be the generated manual-native-results\.completed-candidate\.skeleton\.json file/,
    },
    {
      id: "reject-init-report-target",
      candidatePath: OUTPUT_PATH,
      expectedError: /candidate init target must not be the native manual result candidate init report/,
    },
    {
      id: "reject-queue-report-target",
      candidatePath: EXECUTION_QUEUE_REPORT_PATH,
      expectedError: /candidate init target must not be the native manual execution queue report/,
    },
    {
      id: "reject-readiness-report-target",
      candidatePath: READINESS_REPORT_PATH,
      expectedError: /candidate init target must not be the native manual result readiness report/,
    },
    {
      id: "reject-apply-report-target",
      candidatePath: APPLY_REPORT_PATH,
      expectedError: /candidate init target must not be the native manual result apply report/,
    },
  ];
  const disallowedResults = disallowedCases.map((testCase) => {
    const result = runInit(testCase.candidatePath, path.join(TEMP_DIR, `${testCase.id}-report.json`));
    const output = `${result.stdout}\n${result.stderr}`;
    assert.notEqual(result.status, 0, `${testCase.id} must fail`);
    assert(testCase.expectedError.test(output), `${testCase.id} failed with unexpected output: ${output}`);
    return {
      id: testCase.id,
      candidate: repoRelative(testCase.candidatePath),
      exitCode: result.status,
      signal: result.signal,
      stdoutTail: commandTail(result.stdout),
      stderrTail: commandTail(result.stderr),
    };
  });

  const report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    manualPlanReport: expectedManualPlanReportGate,
    rerunGate: nativeRerunGate,
    passed: true,
    skeleton: repoRelative(SKELETON_PATH),
    suggestedCandidate: repoRelative(DEFAULT_CANDIDATE_PATH),
    defaultCandidateExists: existsSync(DEFAULT_CANDIDATE_PATH),
    createdTempCandidate: repoRelative(tempCandidatePath),
    createdTempCandidateSha256: sha256Path(SKELETON_PATH),
    missingExplicitPathRejected: missingPathResult.status !== 0,
    missingExplicitPathReport: {
      candidate: missingPathReport.candidate,
      rejectionReason: missingPathReport.rejectionReason,
    },
    defaultSuggestedCandidateBlocked: defaultTargetBlockedResult.status !== 0,
    defaultSuggestedCandidateBlockedReport: {
      candidate: defaultTargetBlockedReport.candidate,
      rejectionReason: defaultTargetBlockedReport.rejectionReason,
    },
    overwriteRejected: overwriteResult.status !== 0,
    symlinkRejected: symlinkRejectResult.status !== 0,
    hardlinkRejected: hardlinkRejectResult.status !== 0,
    directoryRejected: directoryRejectResult.status !== 0,
    disallowedTargetCases: disallowedResults,
    candidateSafety: {
      skeletonOverallStatus: skeleton.summary.overallStatus,
      skeletonCompletionClaim: skeleton.summary.completionClaim,
      skeletonRequiredCaseCount: skeleton.results.length,
      skeletonPendingCaseCount: skeleton.results.filter((result) => result.status === "pending").length,
      skeletonTodoCount,
      createdCandidateIsSkeletonCopy: true,
      requiresRealNativeExecution: true,
      requiresTodoReplacement: true,
      requiresReadinessBeforeApply: true,
      notCompletionEvidence: true,
    },
    completionBoundary: candidateInitCompletionBoundary,
    commands: {
      initCommand: nativeManualResultArtifactCommands.completedCandidateInit,
      readinessCommand: nativeManualResultArtifactCommands.completedCandidateReadiness,
      applyCommand: nativeManualResultArtifactCommands.completedCandidateApply,
    },
    limitation:
      "This verifier tests candidate initialization with temporary files only. It confirms the helper requires an explicit MANUAL_NATIVE_RESULTS_PATH, refuses the explicit default suggested candidate until current native/manual capture artifacts, canonical notes, and verified manual completion exist, copies the pending TODO skeleton only for an explicit temporary target, refuses to overwrite existing files, symlinks, hardlinks to protected sources, or directories, rejects live/template/draft/skeleton and native/manual report targets, and leaves the real suggested completed-candidate file absent until a tester intentionally initializes it after real native/manual capture artifacts and notes exist.",
  };

  assert.equal(report.completionBoundary.isCompletionEvidence, false, "candidate init report must not be completion evidence");
  assert.equal(report.completionBoundary.candidateInitOnly, true, "candidate init report must mark itself as candidate-init only");
  assert.equal(report.completionBoundary.createdCandidateIsPendingSkeleton, true, "candidate init report must expose pending skeleton boundary");
  assert.equal(report.completionBoundary.executesNativeManualCases, false, "candidate init report must not claim native/manual case execution");
  assert.equal(report.completionBoundary.collectsNativeEvidence, false, "candidate init report must not claim native/manual evidence capture");
  assert.equal(report.completionBoundary.replacesTodoPlaceholders, false, "candidate init report must not claim TODO replacement");
  assert.equal(report.completionBoundary.validatesCandidateReadiness, false, "candidate init report must not claim readiness validation");
  assert.equal(report.completionBoundary.appliesCandidate, false, "candidate init report must not claim result application");
  assert.equal(report.completionBoundary.editsLiveManualResults, false, "candidate init report must not claim live result edits");
  assert.equal(report.completionBoundary.requiresRealNativeManualEvidence, true, "candidate init report must still require real native/manual evidence");
  assert.equal(
    report.completionBoundary.requiresZeroBlockerCompletionAudit,
    true,
    "candidate init report must require final zero-blocker completion audit",
  );

  mkdirSync(ARTIFACT_DIR, { recursive: true });
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report), null, 2)}\n`);
  console.log(
    "Native manual result candidate init verification passed: explicit path required, temp candidate created, and unsafe targets rejected.",
  );
} finally {
  rmSync(TEMP_DIR, { recursive: true, force: true });
}
