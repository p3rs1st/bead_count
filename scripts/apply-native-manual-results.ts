import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

type ApplyStatus = "not_requested" | "rejected" | "applied";

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const RESULTS_PATH = path.join(ARTIFACT_DIR, "manual-native-results.json");
const TEMPLATE_PATH = path.join(ARTIFACT_DIR, "manual-native-results.template.json");
const DRAFT_PATH = path.join(ARTIFACT_DIR, "manual-native-results.device-draft.json");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-apply-report.json");
const CANDIDATE_PATH = process.env.MANUAL_NATIVE_RESULTS_PATH;
const FORCE_POSTCHECK_FAILURE = process.env.MANUAL_NATIVE_RESULT_APPLY_FORCE_POSTCHECK_FAILURE === "1";
const validationCommand = "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:manual-plan";
const applyCommand = "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply";

const sha256File = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const repoRelative = (filePath: string) => path.relative(process.cwd(), filePath);
const buildSourceSnapshots = () =>
  [
    "scripts/apply-native-manual-results.ts",
    "scripts/verify-manual-plan.ts",
    "docs/test-cases/manual-native-plan.json",
    "docs/test-cases/manual-native-results.template.json",
    "docs/test-cases/manual-native-results.device-draft.json",
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(path.join(process.cwd(), relativePath)),
  }));

const commandTail = (value: string) => value.trim().split(/\r?\n/).filter(Boolean).slice(-8);
const writeReport = (
  status: ApplyStatus,
  fields: {
    passed: boolean;
    candidate?: string;
    rejectionReason?: string;
    rolledBack?: boolean;
    validationExitCode?: number | null;
    validationStdout?: string;
    validationStderr?: string;
    postApplyExitCode?: number | null;
    postApplyStdout?: string;
    postApplyStderr?: string;
    appliedSha256?: string;
  },
) => {
  mkdirSync(ARTIFACT_DIR, { recursive: true });
  const report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    passed: fields.passed,
    status,
    applied: status === "applied",
    candidate: fields.candidate ?? null,
    target: repoRelative(RESULTS_PATH),
    validationCommand,
    applyCommand,
    rejectionReason: fields.rejectionReason,
    rolledBack: fields.rolledBack ?? false,
    validationExitCode: fields.validationExitCode,
    validationStdoutTail: fields.validationStdout ? commandTail(fields.validationStdout) : [],
    validationStderrTail: fields.validationStderr ? commandTail(fields.validationStderr) : [],
    postApplyExitCode: fields.postApplyExitCode,
    postApplyStdoutTail: fields.postApplyStdout ? commandTail(fields.postApplyStdout) : [],
    postApplyStderrTail: fields.postApplyStderr ? commandTail(fields.postApplyStderr) : [],
    appliedSha256: fields.appliedSha256,
    limitation:
      "This helper only applies a tester-supplied candidate result file after the manual plan verifier accepts it. It does not execute native picker, share-sheet, gesture, responsiveness, or visual-review workflows, and it rejects the generated template and device draft as direct sources.",
  };
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
};

const disallowedSources = new Map([
  [path.resolve(RESULTS_PATH), "candidate must be separate from the live manual-native-results.json target"],
  [path.resolve(TEMPLATE_PATH), "candidate must not be the manual-native-results.template.json placeholder"],
  [path.resolve(DRAFT_PATH), "candidate must not be the generated manual-native-results.device-draft.json file"],
]);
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
const rejectCandidate = (candidate: string, rejectionReason: string): never => {
  writeReport("rejected", {
    passed: false,
    candidate,
    rejectionReason,
  });
  throw new Error(rejectionReason);
};

if (!CANDIDATE_PATH) {
  writeReport("not_requested", { passed: true });
  console.log(
    "Native manual result apply not requested. Set MANUAL_NATIVE_RESULTS_PATH to a validated candidate file to apply it.",
  );
  process.exit(0);
}

const candidatePath = path.resolve(process.cwd(), CANDIDATE_PATH);
const candidate = repoRelative(candidatePath);
const disallowedReason = disallowedSources.get(candidatePath);
if (disallowedReason) {
  rejectCandidate(candidate, disallowedReason);
}

if (!existsSync(candidatePath)) {
  rejectCandidate(candidate, `manual native result candidate is missing: ${candidatePath}`);
}
if (!statSync(candidatePath).isFile()) {
  rejectCandidate(candidate, `manual native result candidate must be a file: ${candidatePath}`);
}
let candidateResults: unknown;
try {
  candidateResults = JSON.parse(readFileSync(candidatePath, "utf8"));
} catch {
  rejectCandidate(candidate, "candidate must be valid JSON");
}
if (hasPlaceholderText(candidateResults)) {
  rejectCandidate(candidate, "candidate must not contain generated draft, template, or TODO placeholder text");
}
const candidateRecord = candidateResults && typeof candidateResults === "object" ? candidateResults as { results?: Array<{ status?: string }> } : {};
if (
  Array.isArray(candidateRecord.results) &&
  candidateRecord.results.length > 0 &&
  candidateRecord.results.every((result) => result.status === "pending")
) {
  rejectCandidate(candidate, "candidate must contain at least one executed manual/native result");
}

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

if (validation.status !== 0) {
  writeReport("rejected", {
    passed: false,
    candidate,
    rejectionReason: "candidate failed manual native result verification",
    validationExitCode: validation.status,
    validationStdout: validation.stdout,
    validationStderr: validation.stderr,
  });
  throw new Error(`manual native result candidate failed verification: ${candidate}`);
}

const previousResultsText = readFileSync(RESULTS_PATH, "utf8");
const tempPath = `${RESULTS_PATH}.tmp-${process.pid}`;
writeFileSync(tempPath, `${JSON.stringify(candidateResults, null, 2)}\n`);
renameSync(tempPath, RESULTS_PATH);

const postApply = spawnSync("npm", ["run", "test:manual-plan"], {
  cwd: process.cwd(),
  encoding: "utf8",
  timeout: 120000,
});
if (postApply.status !== 0 || FORCE_POSTCHECK_FAILURE) {
  writeFileSync(RESULTS_PATH, previousResultsText);
  const postApplyExitCode = FORCE_POSTCHECK_FAILURE ? 1 : postApply.status;
  const postApplyStderr = FORCE_POSTCHECK_FAILURE
    ? `${postApply.stderr}\nforced post-apply verification failure for rollback coverage`
    : postApply.stderr;
  writeReport("rejected", {
    passed: false,
    candidate,
    rejectionReason: "applied manual native results failed verification and were rolled back",
    rolledBack: true,
    validationExitCode: validation.status,
    validationStdout: validation.stdout,
    validationStderr: validation.stderr,
    postApplyExitCode,
    postApplyStdout: postApply.stdout,
    postApplyStderr,
  });
  throw new Error(`applied manual native results failed verification and were rolled back: ${candidate}`);
}

writeReport("applied", {
  passed: true,
  candidate,
  validationExitCode: validation.status,
  validationStdout: validation.stdout,
  validationStderr: validation.stderr,
  postApplyExitCode: postApply.status,
  postApplyStdout: postApply.stdout,
  postApplyStderr: postApply.stderr,
  appliedSha256: sha256File(RESULTS_PATH),
});
console.log(`Native manual result candidate applied: ${candidate}`);
