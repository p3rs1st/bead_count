import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type ManualCase = {
  id: string;
  category: string;
  required: boolean;
  fixtures: string[];
  requiredEvidence: string[];
};

type ManualPlan = {
  schemaVersion: number;
  fixtures: Array<{ id: string; path: string; required: boolean }>;
  cases: ManualCase[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const PLAN_PATH = path.join(ARTIFACT_DIR, "manual-native-plan.json");
const RUNBOOK_PATH = path.join(ARTIFACT_DIR, "native-manual-runbook.md");
const DRAFT_PATH = path.join(ARTIFACT_DIR, "manual-native-results.device-draft.json");
const DRAFT_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-draft-report.json");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-runbook-report.json");

const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const existsInRepo = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));
const countMatches = (text: string, needle: string) => text.split(needle).length - 1;

assert(existsSync(PLAN_PATH), "manual-native-plan.json is missing");
assert(existsSync(RUNBOOK_PATH), "native-manual-runbook.md is missing");
assert(existsSync(DRAFT_PATH), "manual-native-results.device-draft.json is missing");
assert(existsSync(DRAFT_REPORT_PATH), "native-manual-result-draft-report.json is missing");

const plan = readJson<ManualPlan>(PLAN_PATH);
const runbook = readFileSync(RUNBOOK_PATH, "utf8");
const draft = readJson<{
  schemaVersion: number;
  summary: {
    overallStatus: string;
    completionClaim: string;
  };
  results: Array<{ caseId: string; status: string; evidence: string[]; observations: string }>;
}>(DRAFT_PATH);
const draftReport = readJson<{
  passed: boolean;
  draft: string;
  plan: string;
  caseCount: number;
  resultStatus: {
    overallStatus: string;
    pending: number;
  };
  evidenceCounts: Record<string, number>;
  limitation: string;
}>(DRAFT_REPORT_PATH);

assert.equal(plan.schemaVersion, 1, "manual plan schema version changed unexpectedly");
assert(plan.cases.length >= 7, "manual plan must cover all native/manual cases");
assert.equal(
  plan.cases.filter((manualCase) => manualCase.required).length,
  plan.cases.length,
  "all manual/native cases should stay required until final completion",
);

const requiredFiles = [
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-results.json",
  "docs/test-cases/manual-native-results.template.json",
  "docs/test-cases/manual-native-results.device-draft.json",
  "docs/test-cases/native-manual-result-draft-report.json",
  "docs/test-cases/native-device-evidence/",
  "docs/test-cases/native-unblocker-report.json",
  "docs/test-cases/native-device-evidence-report.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/completion-audit-report.json",
];
for (const relativePath of requiredFiles) {
  assert(runbook.includes(relativePath), `runbook does not reference ${relativePath}`);
  if (!relativePath.endsWith("/")) {
    assert(existsInRepo(relativePath), `${relativePath} is missing`);
  }
}

for (const fixture of plan.fixtures) {
  if (fixture.required) {
    assert(existsInRepo(fixture.path), `required fixture is missing: ${fixture.path}`);
    assert(runbook.includes(fixture.path), `runbook does not reference required fixture ${fixture.path}`);
  }
}

const requiredCommands = [
  "/data00/home/liucaiyu/Android/Sdk/platform-tools/adb devices -l",
  "npm run test:native-device-evidence",
  "npm run test:native-result-draft",
  "npm run typecheck",
  "npm run test:manual-plan",
  "npm run test:completion-audit",
  "git diff --check",
];
for (const command of requiredCommands) {
  assert(runbook.includes(command), `runbook does not reference required command: ${command}`);
}

const requiredLiterals = [
  "com.anonymous.bead_count",
  "com.anonymous.bead_count/.MainActivity",
  "does not execute native picker, share-sheet, gesture, responsiveness, or visual-review cases by itself",
  "Do not mark a case as `passed` from collector output alone",
  "valid PNG signature and positive width and height",
  "must not be visually flat, mostly blank white, or mostly blank dark",
  "parseable JSON",
  "nonblank text",
  "at least 1024 bytes",
  "Use an ISO-like timestamp for `executedAt`",
  "any `blocked` case means `blocked`",
  "summary.executionWindow` must be a start/end ISO-like timestamp range",
  "summary.overallStatus",
  "summary.completionClaim",
  "manual-native-results.device-draft.json",
  "manualCompletionAchieved",
  "completionAchieved",
];
for (const literal of requiredLiterals) {
  assert(runbook.includes(literal), `runbook does not include required boundary text: ${literal}`);
}

const caseCoverage = plan.cases.map((manualCase) => {
  const occurrences = countMatches(runbook, manualCase.id);
  assert(occurrences >= 2, `${manualCase.id} must appear in the evidence table and execution checklist`);
  assert(
    runbook.includes(`${manualCase.id}-notes.txt`),
    `${manualCase.id} must have a suggested notes evidence file`,
  );
  assert(
    manualCase.requiredEvidence.length >= 3,
    `${manualCase.id} must keep concrete required evidence in the plan`,
  );
  return {
    id: manualCase.id,
    category: manualCase.category,
    fixtureCount: manualCase.fixtures.length,
    requiredEvidenceCount: manualCase.requiredEvidence.length,
    runbookOccurrences: occurrences,
  };
});

const requiredCategories = [
  "native-pattern-import",
  "native-backup",
  "native-export",
  "native-responsiveness",
  "native-gesture",
  "manual-visual-review",
];
const categories = Array.from(new Set(plan.cases.map((manualCase) => manualCase.category))).sort();
for (const category of requiredCategories) {
  assert(categories.includes(category), `manual plan is missing category ${category}`);
}

assert.equal(draft.schemaVersion, 1, "native manual result draft schema version changed unexpectedly");
assert.equal(draft.summary.overallStatus, "pending", "native manual result draft must stay pending");
assert(
  /Draft only/.test(draft.summary.completionClaim),
  "native manual result draft must clearly state it is not execution evidence",
);
assert.equal(draft.results.length, plan.cases.length, "native manual result draft must include every case");
assert.deepEqual(
  draft.results.map((result) => result.status),
  plan.cases.map(() => "pending"),
  "native manual result draft must not mark any case passed, blocked, or failed",
);
assert.equal(draftReport.passed, true, "native manual result draft report must pass");
assert.equal(
  draftReport.draft,
  "docs/test-cases/manual-native-results.device-draft.json",
  "native manual result draft report path changed unexpectedly",
);
assert.equal(
  draftReport.plan,
  "docs/test-cases/manual-native-plan.json",
  "native manual result draft report plan path changed unexpectedly",
);
assert.equal(draftReport.caseCount, plan.cases.length, "native manual result draft report case count mismatch");
assert.equal(draftReport.resultStatus.overallStatus, "pending", "native manual result draft report must stay pending");
assert.equal(
  draftReport.resultStatus.pending,
  plan.cases.length,
  "native manual result draft report must keep all cases pending",
);
assert(
  /must not be treated as completion evidence/.test(draftReport.limitation),
  "native manual result draft report limitation must keep completion boundary explicit",
);

const report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  runbook: path.relative(process.cwd(), RUNBOOK_PATH),
  plan: path.relative(process.cwd(), PLAN_PATH),
  caseCount: plan.cases.length,
  fixtureCount: plan.fixtures.length,
  categories,
  caseCoverage,
  verifiedReferences: {
    files: requiredFiles,
    fixturePaths: plan.fixtures.filter((fixture) => fixture.required).map((fixture) => fixture.path),
    commands: requiredCommands,
  },
  draft: {
    file: path.relative(process.cwd(), DRAFT_PATH),
    report: path.relative(process.cwd(), DRAFT_REPORT_PATH),
    pending: draft.results.length,
    evidenceCounts: draftReport.evidenceCounts,
  },
  limitation:
    "This verifier checks that the real-device manual runbook stays synchronized with the manual/native plan and preserves the manual execution boundary. It does not execute native picker, share-sheet, gesture, responsiveness, or visual-review cases.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native manual runbook verification passed: ${plan.cases.length} cases documented.`);
