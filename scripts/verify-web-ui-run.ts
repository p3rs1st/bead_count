import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type JsonReporterSpec = {
  title: string;
  tests?: Array<{
    projectName?: string;
    results?: Array<{
      status?: string;
      duration?: number;
      errors?: unknown[];
    }>;
  }>;
};

type JsonReporterSuite = {
  suites?: JsonReporterSuite[];
  specs?: JsonReporterSpec[];
};

type TestSummary = {
  project: string;
  title: string;
  status: string;
  durationMs: number;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "web-ui-run-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-web-ui-run.ts",
  "tests/web-ui.spec.ts",
  "playwright.config.ts",
  "package.json",
] as const;

const expectedProjects = ["desktop", "mobile"] as const;
const playwrightRunTimeoutMs = 240_000;
const expectedTitles = [
  "inventory, query, patterns, data, and accounts render without layout regressions",
  "long inventory and pattern lists render in expandable windows",
  "single and batch inventory edits plus account creation work from UI controls",
  "account rename and safe delete work from UI controls",
  "Excel inventory import merges deltas from the web file picker",
  "pattern image import recognizes a local file from the web picker",
  "real downloaded WebP pattern imports through the web picker",
  "pattern recognition can be rerun without deleting the pattern",
  "failed pattern recognition can recover through re-recognition",
  "full backup import merges inventory and patterns into the active web account",
  "busy states disable long-action controls before file selection completes",
  "UI changes persist across reloads and stay account-isolated",
  "key screens pass automated layout quality checks",
  "empty successful pattern labels unavailable actions as no usage",
  "pattern deduct, rollback, force deduct, and delete work from UI controls",
] as const;

const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");

const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const collectSpecs = (suite: JsonReporterSuite, specs: JsonReporterSpec[] = []) => {
  for (const spec of suite.specs ?? []) {
    specs.push(spec);
  }
  for (const child of suite.suites ?? []) {
    collectSpecs(child, specs);
  }
  return specs;
};

const parseJsonReporterOutput = (stdout: string) => {
  const jsonStart = stdout.indexOf("{");
  assert(jsonStart >= 0, "Playwright JSON reporter output did not contain JSON");
  return JSON.parse(stdout.slice(jsonStart)) as { suites?: JsonReporterSuite[]; stats?: unknown };
};

const appUrl = process.env.APP_URL ?? "http://localhost:8082";
const command = "npx playwright test --reporter=json";
const result = spawnSync("npx", ["playwright", "test", "--reporter=json"], {
  cwd: process.cwd(),
  encoding: "utf8",
  timeout: playwrightRunTimeoutMs,
  env: {
    ...process.env,
    APP_URL: appUrl,
    CI: "1",
    FORCE_COLOR: "0",
    NO_COLOR: "1",
  },
});

assert.equal(
  result.status,
  0,
  `Playwright Web UI run failed with status ${result.status}, signal ${result.signal ?? "none"}, error ${result.error?.message ?? "none"}:\n${result.stderr}\n${result.stdout}`,
);

const parsed = parseJsonReporterOutput(result.stdout);
const specs = (parsed.suites ?? []).flatMap((suite) => collectSpecs(suite));
const tests: TestSummary[] = [];
for (const spec of specs) {
  for (const test of spec.tests ?? []) {
    const firstResult = test.results?.[0];
    tests.push({
      project: test.projectName ?? "unknown",
      title: spec.title,
      status: firstResult?.status ?? "unknown",
      durationMs: firstResult?.duration ?? 0,
    });
  }
}

const expectedTestKeys = expectedProjects.flatMap((project) => expectedTitles.map((title) => `${project}::${title}`)).sort();
const actualTestKeys = tests.map((test) => `${test.project}::${test.title}`).sort();
assert.deepEqual(actualTestKeys, expectedTestKeys, "Playwright Web UI run did not execute the expected project/title matrix");
assert.deepEqual(
  tests.filter((test) => test.status !== "passed"),
  [],
  "Playwright Web UI run has non-passed tests",
);
assert(tests.every((test) => test.durationMs > 0), "Playwright Web UI run must record positive test durations");

const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  command,
  timeoutMs: playwrightRunTimeoutMs,
  appUrl,
  passed: true,
  projectCount: expectedProjects.length,
  titleCount: expectedTitles.length,
  testCount: tests.length,
  expectedProjects,
  expectedTitles,
  tests,
  stdoutTail: result.stdout.trim().split(/\r?\n/).slice(-12),
  stderrTail: result.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-12),
  limitation:
    "This report is a fresh Playwright Web UI execution against APP_URL. It does not execute native picker, share-sheet, gesture, or real-device visual review cases.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Web UI run verification passed: ${tests.length} tests across ${expectedProjects.length} projects.`);
