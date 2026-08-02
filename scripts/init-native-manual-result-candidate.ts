import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const SKELETON_PATH = path.join(ARTIFACT_DIR, "manual-native-results.completed-candidate.skeleton.json");
const DEFAULT_CANDIDATE_PATH = path.join(ARTIFACT_DIR, "manual-native-results.completed-candidate.json");
const LIVE_RESULTS_PATH = path.join(ARTIFACT_DIR, "manual-native-results.json");
const TEMPLATE_PATH = path.join(ARTIFACT_DIR, "manual-native-results.template.json");
const DRAFT_PATH = path.join(ARTIFACT_DIR, "manual-native-results.device-draft.json");
const REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-candidate-init-report.json");
const EXECUTION_QUEUE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue-report.json");
const requestedCandidatePath = process.env.MANUAL_NATIVE_RESULTS_PATH;
const explicitCandidatePath = requestedCandidatePath?.trim();
const candidatePath = explicitCandidatePath ? path.resolve(process.cwd(), explicitCandidatePath) : DEFAULT_CANDIDATE_PATH;
const reportPath = process.env.MANUAL_NATIVE_RESULT_CANDIDATE_INIT_REPORT_PATH
  ? path.resolve(process.cwd(), process.env.MANUAL_NATIVE_RESULT_CANDIDATE_INIT_REPORT_PATH)
  : REPORT_PATH;

const sha256Path = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const repoRelative = (filePath: string) => path.relative(process.cwd(), filePath);
const isDefaultCandidateTarget = () => candidatePath === path.resolve(DEFAULT_CANDIDATE_PATH);
const readJson = <T>(filePath: string): T => JSON.parse(readFileSync(filePath, "utf8")) as T;
const buildSourceSnapshots = () =>
  [
    "scripts/init-native-manual-result-candidate.ts",
    "docs/test-cases/native-manual-execution-queue-report.json",
    "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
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
    captureEvidenceManifestSummary: {
      allCommandsReady: boolean;
      missingArtifactCount: number;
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
  if (!queueReport.captureEvidenceManifestSummary.allCommandsReady || queueReport.captureEvidenceManifestSummary.missingArtifactCount > 0) {
    return {
      ready: false,
      reason:
        "default completed-candidate target requires all native/manual capture artifacts to exist before initialization; run the connected-device capture flow first",
      missingArtifactCount: queueReport.captureEvidenceManifestSummary.missingArtifactCount,
      missingCanonicalNotes: missingNotes,
    };
  }
  if (missingNotes.length > 0) {
    return {
      ready: false,
      reason:
        "default completed-candidate target requires canonical native/manual notes to exist before initialization; complete the notes files first",
      missingArtifactCount: queueReport.captureEvidenceManifestSummary.missingArtifactCount,
      missingCanonicalNotes: missingNotes,
    };
  }
  return {
    ready: true,
    reason: "default completed-candidate evidence gate passed",
    missingArtifactCount: 0,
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
  mkdirSync(path.dirname(reportPath), { recursive: true });
  const report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    passed: fields.passed,
    status,
    skeleton: repoRelative(SKELETON_PATH),
    candidate: fields.candidate,
    candidateSha256: fields.candidateSha256,
    rejectionReason: fields.rejectionReason,
    commands: {
      initCommand: "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-candidate-init",
      readinessCommand: "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-readiness",
      applyCommand: "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply",
    },
    limitation:
      "This helper only initializes a separate completed-candidate JSON from the generated skeleton when MANUAL_NATIVE_RESULTS_PATH explicitly names a target file that does not already exist. It refuses to create the default suggested candidate implicitly, requires all native/manual capture artifacts and canonical notes before creating the explicit default suggested candidate, refuses to overwrite files, symlinks, or directories, and rejects the live result, template, draft, and skeleton paths. It does not execute native workflows, remove TODO placeholders, validate manual completion, or edit manual-native-results.json.",
  };
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
};
const reject = (reason: string): never => {
  writeReport("rejected", {
    passed: false,
    candidate: repoRelative(candidatePath),
    rejectionReason: reason,
  });
  throw new Error(reason);
};

if (!explicitCandidatePath) {
  reject(
    "MANUAL_NATIVE_RESULTS_PATH must be set to an explicit completed-candidate target; refusing to create docs/test-cases/manual-native-results.completed-candidate.json implicitly",
  );
}
if (!existsSync(SKELETON_PATH) || !statSync(SKELETON_PATH).isFile() || statSync(SKELETON_PATH).size === 0) {
  reject("candidate skeleton is missing or empty; run npm run test:native-manual-execution-queue first");
}
for (const [disallowedPath, reason] of [
  [LIVE_RESULTS_PATH, "candidate init target must not be the live manual-native-results.json file"],
  [TEMPLATE_PATH, "candidate init target must not be the manual-native-results.template.json file"],
  [DRAFT_PATH, "candidate init target must not be the generated manual-native-results.device-draft.json file"],
  [SKELETON_PATH, "candidate init target must not be the generated manual-native-results.completed-candidate.skeleton.json file"],
] as const) {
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
