import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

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

type ObjectiveCoverageSpec = {
  id: string;
  objectivePhrases: string[];
  userRequirement: string;
  testTitles: string[];
};

type CommandResult = {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  error?: Error;
  durationMs: number;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "web-ui-run-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-web-ui-run.ts",
  "App.tsx",
  "tests/web-ui.spec.ts",
  "playwright.config.ts",
  "package.json",
  "src/lib/inventory.ts",
  "src/lib/files.ts",
  "src/lib/storage.ts",
  "src/lib/patternRecognition.ts",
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

const expectedObjectiveCoverage: ObjectiveCoverageSpec[] = [
  {
    id: "inventory-display-query-and-sufficiency",
    objectivePhrases: ["查看库存数量", "查询指定颜色库存数量", "统计拼豆数量是否充足"],
    userRequirement: "Inventory, query, pattern shortage, and sufficiency views are exercised through the Web UI.",
    testTitles: [
      "inventory, query, patterns, data, and accounts render without layout regressions",
      "long inventory and pattern lists render in expandable windows",
      "pattern deduct, rollback, force deduct, and delete work from UI controls",
    ],
  },
  {
    id: "inventory-mutation-workflows",
    objectivePhrases: ["单色/批量增删库存数量"],
    userRequirement: "Single-color edits, batch edits, and imported Excel deltas mutate inventory from UI controls.",
    testTitles: [
      "single and batch inventory edits plus account creation work from UI controls",
      "Excel inventory import merges deltas from the web file picker",
    ],
  },
  {
    id: "pattern-import-and-recognition",
    objectivePhrases: ["导入拼豆图纸", "自动识别拼豆图纸中的拼豆数量"],
    userRequirement: "Generated JPEG, downloaded WebP, rerun, and failed-recovery pattern recognition flows are exercised.",
    testTitles: [
      "pattern image import recognizes a local file from the web picker",
      "real downloaded WebP pattern imports through the web picker",
      "pattern recognition can be rerun without deleting the pattern",
      "failed pattern recognition can recover through re-recognition",
    ],
  },
  {
    id: "recognition-priority-and-method-label",
    objectivePhrases: [
      "识别方式按优先级‘识别图纸上已标注的豆色栏‘>‘按格提取所有拼豆格的rgb颜色并匹配对应的豆色后统计’",
      "识别方式显示标明",
    ],
    userRequirement: "Pattern detail assertions cover legend priority, grid-color fallback, and visible method labels.",
    testTitles: [
      "pattern image import recognizes a local file from the web picker",
      "real downloaded WebP pattern imports through the web picker",
      "pattern recognition can be rerun without deleting the pattern",
    ],
  },
  {
    id: "account-switch-import-export",
    objectivePhrases: ["支持切换账号", "支持导入导出账号内容"],
    userRequirement: "Account creation, rename, deletion, switching, isolation, and full backup import/export flows are exercised.",
    testTitles: [
      "single and batch inventory edits plus account creation work from UI controls",
      "account rename and safe delete work from UI controls",
      "full backup import merges inventory and patterns into the active web account",
      "UI changes persist across reloads and stay account-isolated",
    ],
  },
  {
    id: "nonblocking-long-actions",
    objectivePhrases: [
      "使用过程无卡顿",
      "在使用任何功能按钮时不能出现突然卡住且无提示的情况",
      "较长时间的操作放在后台，完成时提示",
    ],
    userRequirement: "Long-running import, recognition, export, and persistence actions expose busy state and completion feedback.",
    testTitles: [
      "busy states disable long-action controls before file selection completes",
      "Excel inventory import merges deltas from the web file picker",
      "pattern image import recognizes a local file from the web picker",
      "real downloaded WebP pattern imports through the web picker",
      "full backup import merges inventory and patterns into the active web account",
    ],
  },
  {
    id: "modern-usable-ui",
    objectivePhrases: ["方便使用", "UI符合现代审美", "参考流行app的ui配色、框架", "测试所有ui"],
    userRequirement: "Desktop and mobile UI smoke, long-list, layout, direct-action, and empty-action states are exercised.",
    testTitles: [
      "inventory, query, patterns, data, and accounts render without layout regressions",
      "long inventory and pattern lists render in expandable windows",
      "key screens pass automated layout quality checks",
      "empty successful pattern labels unavailable actions as no usage",
    ],
  },
  {
    id: "saved-broad-web-test-evidence",
    objectivePhrases: ["自行生成测试用例", "多次测试，要求保证功能的正确性", "测试所有功能", "测试的用例、方式均保存下来", "测试用例要求尽可能覆盖"],
    userRequirement: "The Web run records the full desktop/mobile matrix for every expected Playwright function group.",
    testTitles: [...expectedTitles],
  },
  {
    id: "downloaded-pattern-fixture",
    objectivePhrases: ["部分功能需要从网上下载测试用例，比如拼豆图纸"],
    userRequirement: "The downloaded Pixelbeads WebP fixture is imported and recognized through the Web UI.",
    testTitles: ["real downloaded WebP pattern imports through the web picker"],
  },
];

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

const runPlaywrightWithProgress = async (): Promise<CommandResult> => {
  const startedAt = Date.now();
  console.log(
    `Starting Playwright Web UI verification against ${appUrl}; timeout ${Math.round(playwrightRunTimeoutMs / 1000)}s.`,
  );

  return await new Promise((resolve) => {
    const child = spawn("npx", ["playwright", "test", "--reporter=json"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        APP_URL: appUrl,
        CI: "1",
        FORCE_COLOR: "0",
        NO_COLOR: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result: Omit<CommandResult, "stdout" | "stderr" | "durationMs">) => {
      if (settled) {
        return;
      }
      settled = true;
      clearInterval(progressTimer);
      clearTimeout(timeoutTimer);
      resolve({
        ...result,
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
      });
    };

    const progressTimer = setInterval(() => {
      const elapsedSeconds = Math.round((Date.now() - startedAt) / 1000);
      console.log(`Playwright Web UI verification still running after ${elapsedSeconds}s...`);
    }, 30_000);

    const timeoutTimer = setTimeout(() => {
      child.kill("SIGTERM");
      finish({
        status: null,
        signal: "SIGTERM",
        error: new Error(`Playwright Web UI run timed out after ${playwrightRunTimeoutMs}ms`),
      });
    }, playwrightRunTimeoutMs);

    child.stdout.on("data", (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      finish({ status: null, signal: null, error });
    });
    child.on("close", (status, signal) => {
      finish({ status, signal });
    });
  });
};

const main = async () => {
  const result = await runPlaywrightWithProgress();
  console.log(`Playwright Web UI verification finished in ${Math.round(result.durationMs / 1000)}s.`);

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

  const passedTestKeys = new Set(tests.map((test) => `${test.project}::${test.title}`));
  const objectiveCoverage = expectedObjectiveCoverage.map((item) => {
    for (const title of item.testTitles) {
      assert(
        expectedTitles.includes(title as (typeof expectedTitles)[number]),
        `${item.id} references an unknown Web UI test title: ${title}`,
      );
    }
    const expectedObjectiveTestKeys = expectedProjects.flatMap((project) =>
      item.testTitles.map((title) => `${project}::${title}`),
    );
    const missingPassedTests = expectedObjectiveTestKeys.filter((key) => !passedTestKeys.has(key));
    assert.deepEqual(missingPassedTests, [], `${item.id} objective coverage has missing passed tests`);
    return {
      ...item,
      projects: [...expectedProjects],
      expectedTestCount: expectedObjectiveTestKeys.length,
      passedTestCount: expectedObjectiveTestKeys.length - missingPassedTests.length,
      status: "passed" as const,
    };
  });
  const coveredTitles = new Set(objectiveCoverage.flatMap((item) => item.testTitles));
  assert.deepEqual(
    [...expectedTitles].filter((title) => !coveredTitles.has(title)),
    [],
    "Every expected Web UI test title must map to at least one objective coverage row",
  );
  const objectiveCoverageSummary = {
    rowCount: objectiveCoverage.length,
    objectivePhraseCount: new Set(objectiveCoverage.flatMap((item) => item.objectivePhrases)).size,
    coveredTitleCount: coveredTitles.size,
    expectedTitleCount: expectedTitles.length,
    expectedProjectCount: expectedProjects.length,
    expectedTestCount: expectedTestKeys.length,
    passedTestCount: tests.length,
    status: "passed" as const,
    limitation:
      "This Web objective coverage matrix maps passed desktop/mobile Playwright tests to user requirements. It does not replace native picker, share-sheet, gesture, responsiveness, or real-device visual-review evidence.",
  };
  const consoleDiagnosticsGate = {
    source: "tests/web-ui.spec.ts auto fixture",
    checkedMessageTypes: ["console.error", "console.warning", "pageerror"],
    expectedProjects: [...expectedProjects],
    expectedTitleCount: expectedTitles.length,
    expectedProjectCount: expectedProjects.length,
    expectedTestCount: expectedTestKeys.length,
    passedTestCount: tests.length,
    status: "passed" as const,
    assertion:
      "Every Web UI Playwright test automatically fails on browser console errors, console warnings, or page errors.",
  };
  assert.equal(
    consoleDiagnosticsGate.passedTestCount,
    consoleDiagnosticsGate.expectedTestCount,
    "Console diagnostics gate must cover every expected Web UI test execution",
  );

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
    objectiveCoverageSummary,
    objectiveCoverage,
    consoleDiagnosticsGate,
    stdoutTail: result.stdout.trim().split(/\r?\n/).slice(-12),
    stderrTail: result.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-12),
    limitation:
      "This report is a fresh Playwright Web UI execution against APP_URL. It does not execute native picker, share-sheet, gesture, or real-device visual review cases.",
  };

  mkdirSync(ARTIFACT_DIR, { recursive: true });
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Web UI run verification passed: ${tests.length} tests across ${expectedProjects.length} projects.`);
};

void main();
