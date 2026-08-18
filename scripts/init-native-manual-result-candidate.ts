import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import type { Stats } from "node:fs";
import path from "node:path";
import { nativeManualResultArtifactCommands, nativeManualResultArtifacts } from "./nativeManualResultArtifacts";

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
const PLAN_REPORT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-report.json");
const SKELETON_PATH = path.join(process.cwd(), nativeManualResultArtifacts.completedCandidateSkeleton);
const DEFAULT_CANDIDATE_PATH = path.join(process.cwd(), nativeManualResultArtifacts.completedCandidate);
const LIVE_RESULTS_PATH = path.join(process.cwd(), nativeManualResultArtifacts.liveResults);
const TEMPLATE_PATH = path.join(process.cwd(), nativeManualResultArtifacts.templateResults);
const DRAFT_PATH = path.join(process.cwd(), nativeManualResultArtifacts.deviceDraft);
const TEMPLATE_BASENAME = path.basename(nativeManualResultArtifacts.templateResults);
const DRAFT_BASENAME = path.basename(nativeManualResultArtifacts.deviceDraft);
const SKELETON_BASENAME = path.basename(nativeManualResultArtifacts.completedCandidateSkeleton);
const REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-candidate-init-report.json");
const EXECUTION_QUEUE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue-report.json");
const READINESS_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-readiness-report.json");
const APPLY_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-apply-report.json");
const requestedCandidatePath = process.env.MANUAL_NATIVE_RESULTS_PATH;
const explicitCandidatePath = requestedCandidatePath?.trim();
const candidatePath = explicitCandidatePath ? path.resolve(process.cwd(), explicitCandidatePath) : DEFAULT_CANDIDATE_PATH;
const reportPath = process.env.MANUAL_NATIVE_RESULT_CANDIDATE_INIT_REPORT_PATH
  ? path.resolve(process.cwd(), process.env.MANUAL_NATIVE_RESULT_CANDIDATE_INIT_REPORT_PATH)
  : REPORT_PATH;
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

const sha256Path = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const repoRelative = (filePath: string) => path.relative(process.cwd(), filePath);
const isDefaultCandidateTarget = () => candidatePath === path.resolve(DEFAULT_CANDIDATE_PATH);
const readJson = <T>(filePath: string): T => JSON.parse(readFileSync(filePath, "utf8")) as T;
const sha256RepoFile = (relativePath: string) => sha256Path(path.join(process.cwd(), relativePath));
const isRepoRelativePath = (value: string) => value.length > 0 && !path.isAbsolute(value) && !value.split(/[\\/]/).includes("..");
const sourceSnapshotsCurrent = (snapshots: SourceSnapshot[]) =>
  snapshots.every(
    (snapshot) =>
      isRepoRelativePath(snapshot.file) &&
      existsSync(path.join(process.cwd(), snapshot.file)) &&
      sha256RepoFile(snapshot.file) === snapshot.sha256,
  );
const readManualPlanReportGate = (): ManualPlanReportGate => {
  const manualPlanReport = readJson<ManualPlanReport>(PLAN_REPORT_PATH);
  return {
    path: repoRelative(PLAN_REPORT_PATH),
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: JSON.stringify(manualPlanReport.appSourceFingerprint) === JSON.stringify(buildAppSourceFingerprint()),
    sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
  };
};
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
const buildSourceSnapshots = () =>
  [
    "scripts/init-native-manual-result-candidate.ts",
    "scripts/nativeManualResultArtifacts.ts",
    "docs/test-cases/native-manual-execution-queue-report.json",
    nativeManualResultArtifacts.completedCandidateSkeleton,
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256Path(path.join(process.cwd(), relativePath)),
  }));
const defaultCandidateEvidenceGate = () => {
  if (!existsSync(EXECUTION_QUEUE_REPORT_PATH)) {
    return {
      ready: false,
      reason: "native manual execution queue report is missing; run npm run test:native-manual-execution-queue first",
    };
  }
  const queueReport = readJson<{
    rerunGate: NativeRerunGate;
    captureEvidenceManifestSummary: {
      allCommandsReady: boolean;
      missingArtifactCount: number;
      invalidArtifactCount?: number;
    };
    caseQueue: Array<{
      id: string;
      resultEntry: {
        canonicalNotesFile: string;
      };
    }>;
  }>(EXECUTION_QUEUE_REPORT_PATH);
  const missingNotes = queueReport.caseQueue
    .map((manualCase) => manualCase.resultEntry.canonicalNotesFile)
    .filter((notesPath) => {
      const absoluteNotesPath = path.join(process.cwd(), notesPath);
      return !existsSync(absoluteNotesPath) || !statSync(absoluteNotesPath).isFile() || statSync(absoluteNotesPath).size === 0;
    });
  const invalidArtifactCount = queueReport.captureEvidenceManifestSummary.invalidArtifactCount ?? 0;
  if (
    !queueReport.captureEvidenceManifestSummary.allCommandsReady ||
    queueReport.captureEvidenceManifestSummary.missingArtifactCount > 0 ||
    invalidArtifactCount > 0
  ) {
    return {
      ready: false,
      reason:
        "default completed-candidate target requires canonical native/manual notes to exist before initialization and requires all current native/manual capture artifacts to exist with current app-source provenance; run the connected-device capture flow first",
      missingArtifactCount: queueReport.captureEvidenceManifestSummary.missingArtifactCount,
      invalidArtifactCount,
      missingCanonicalNotes: missingNotes,
    };
  }
  if (missingNotes.length > 0) {
    return {
      ready: false,
      reason:
        "default completed-candidate target requires canonical native/manual notes to exist before initialization; complete the notes files first",
      missingArtifactCount: queueReport.captureEvidenceManifestSummary.missingArtifactCount,
      invalidArtifactCount,
      missingCanonicalNotes: missingNotes,
    };
  }
  if (!manualPlanReportGate.manualCompletionAchieved) {
    return {
      ready: false,
      reason:
        "default completed-candidate target requires every required manual/native case to be completed and verified before initialization",
      missingArtifactCount: queueReport.captureEvidenceManifestSummary.missingArtifactCount,
      invalidArtifactCount,
      missingCanonicalNotes: missingNotes,
    };
  }
  return {
    ready: true,
    reason: "default completed-candidate evidence gate passed",
    missingArtifactCount: 0,
    invalidArtifactCount: 0,
    missingCanonicalNotes: [],
  };
};
const writeReport = (
  status: "created" | "rejected",
  fields: {
    passed: boolean;
    candidate: string;
    rejectionReason?: string;
    candidateSha256?: string;
  },
) => {
  const queueReport = existsSync(EXECUTION_QUEUE_REPORT_PATH)
    ? readJson<{ rerunGate: NativeRerunGate }>(EXECUTION_QUEUE_REPORT_PATH)
    : null;
  mkdirSync(path.dirname(reportPath), { recursive: true });
  const report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    manualPlanReport: manualPlanReportGate,
    rerunGate: queueReport?.rerunGate ?? null,
    passed: fields.passed,
    status,
    skeleton: repoRelative(SKELETON_PATH),
    candidate: fields.candidate,
    candidateSha256: fields.candidateSha256,
    rejectionReason: fields.rejectionReason,
    completionBoundary: candidateInitCompletionBoundary,
    commands: {
      initCommand: nativeManualResultArtifactCommands.candidatePlaceholderInit,
      readinessCommand: nativeManualResultArtifactCommands.candidatePlaceholderReadiness,
      applyCommand: nativeManualResultArtifactCommands.candidatePlaceholderApply,
    },
    limitation:
      "This helper only initializes a separate completed-candidate JSON from the generated skeleton when MANUAL_NATIVE_RESULTS_PATH explicitly names a target file that does not already exist. It refuses to create the default suggested candidate implicitly, requires all native/manual capture artifacts and canonical notes before creating the explicit default suggested candidate, refuses to overwrite files, symlinks, hardlinks to protected sources, or directories, and rejects the live result, template, draft, and skeleton paths. It does not execute native workflows, remove TODO placeholders, validate manual completion, or edit manual-native-results.json.",
  };
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
};
const reject = (reason: string): never => {
  if (candidatePath !== path.resolve(reportPath)) {
    writeReport("rejected", {
      passed: false,
      candidate: repoRelative(candidatePath),
      rejectionReason: reason,
    });
  }
  throw new Error(reason);
};
const disallowedTargets = [
  [LIVE_RESULTS_PATH, "candidate init target must not be the live manual-native-results.json file"],
  [TEMPLATE_PATH, `candidate init target must not be the ${TEMPLATE_BASENAME} file`],
  [DRAFT_PATH, `candidate init target must not be the generated ${DRAFT_BASENAME} file`],
  [SKELETON_PATH, `candidate init target must not be the generated ${SKELETON_BASENAME} file`],
  [REPORT_PATH, "candidate init target must not be the native manual result candidate init report"],
  [EXECUTION_QUEUE_REPORT_PATH, "candidate init target must not be the native manual execution queue report"],
  [READINESS_REPORT_PATH, "candidate init target must not be the native manual result readiness report"],
  [APPLY_REPORT_PATH, "candidate init target must not be the native manual result apply report"],
] as const;
const findDisallowedHardlinkTarget = (candidateStats: Stats) => {
  for (const [sourcePath, reason] of disallowedTargets) {
    const absoluteSourcePath = path.resolve(sourcePath);
    if (absoluteSourcePath === candidatePath || !existsSync(absoluteSourcePath)) {
      continue;
    }
    const sourceStats = statSync(absoluteSourcePath);
    if (sourceStats.isFile() && sourceStats.dev === candidateStats.dev && sourceStats.ino === candidateStats.ino) {
      return { sourcePath: absoluteSourcePath, reason };
    }
  }
  return null;
};

const manualPlanReportGate = readManualPlanReportGate();
const currentAppSourceFingerprint = buildAppSourceFingerprint();
if (JSON.stringify(manualPlanReportGate.appSourceFingerprint) !== JSON.stringify(currentAppSourceFingerprint)) {
  reject("manual-native-plan-report.json app source fingerprint is stale; run npm run test:manual-plan before initializing a result candidate");
}
if (!manualPlanReportGate.sourceSnapshotsCurrent) {
  reject("manual-native-plan-report.json source snapshots are stale; run npm run test:manual-plan before initializing a result candidate");
}

if (!explicitCandidatePath) {
  reject(
    `MANUAL_NATIVE_RESULTS_PATH must be set to an explicit completed-candidate target; refusing to create ${nativeManualResultArtifacts.completedCandidate} implicitly`,
  );
}
if (!existsSync(SKELETON_PATH) || !statSync(SKELETON_PATH).isFile() || statSync(SKELETON_PATH).size === 0) {
  reject("candidate skeleton is missing or empty; run npm run test:native-manual-execution-queue first");
}
if (candidatePath === path.resolve(reportPath)) {
  reject("candidate init target must not be the candidate init report output path");
}
for (const [disallowedPath, reason] of disallowedTargets) {
  if (candidatePath === path.resolve(disallowedPath)) {
    reject(reason);
  }
}
if (existsSync(candidatePath)) {
  const candidateStats = lstatSync(candidatePath);
  if (candidateStats.isSymbolicLink()) {
    reject(`candidate init target must not be a symlink: ${candidatePath}`);
  }
  if (candidateStats.isDirectory()) {
    reject(`candidate init target must be a file path, not a directory: ${candidatePath}`);
  }
  if (candidateStats.isFile()) {
    const disallowedHardlinkTarget = findDisallowedHardlinkTarget(statSync(candidatePath));
    if (disallowedHardlinkTarget) {
      reject(
        `${disallowedHardlinkTarget.reason}; candidate init target must not be a hardlink to ${repoRelative(disallowedHardlinkTarget.sourcePath)}`,
      );
    }
  }
  reject(`candidate init target already exists and will not be overwritten: ${candidatePath}`);
}
if (isDefaultCandidateTarget()) {
  const evidenceGate = defaultCandidateEvidenceGate();
  if (!evidenceGate.ready) {
    reject(evidenceGate.reason);
  }
}

mkdirSync(path.dirname(candidatePath), { recursive: true });
copyFileSync(SKELETON_PATH, candidatePath);
const candidateSha256 = sha256Path(candidatePath);
writeReport("created", {
  passed: true,
  candidate: repoRelative(candidatePath),
  candidateSha256,
});
console.log(`Native manual result candidate initialized: ${repoRelative(candidatePath)}`);
