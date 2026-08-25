import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { spawn } from "node:child_process";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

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
  durationRecorded: boolean;
};

type ObjectiveCoverageSpec = {
  id: string;
  objectivePhrases: string[];
  userRequirement: string;
  testTitles: string[];
};

type SavedUiEvidenceSpec = {
  id: string;
  userRequirement: string;
  reportKinds: string[];
  checkedItems: string[];
};

type SavedUiReport = {
  checked?: string[];
};

type CommandResult = {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  error?: Error;
  durationMs: number;
};

type WebServerHandle = {
  mode: "provided" | "existing-default" | "managed-default";
  appUrl: string;
  logPath?: string;
  stop: () => Promise<void>;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const UI_ARTIFACT_DIR = path.join(ARTIFACT_DIR, "ui");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "web-ui-run-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-web-ui-run.ts",
  "scripts/stableGeneratedReport.ts",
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
const defaultPlaywrightRunTimeoutMs = 240_000;
const parsePositiveIntegerEnv = (value: string | undefined, fallback: number) => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};
const playwrightRunTimeoutMs = parsePositiveIntegerEnv(process.env.WEB_UI_RUN_TIMEOUT_MS, defaultPlaywrightRunTimeoutMs);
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

const expectedSavedUiEvidence: SavedUiEvidenceSpec[] = [
  {
    id: "inventory-and-backup-export-feedback",
    userRequirement: "Inventory and full-backup exports record download content, start notices, busy progress, completion notices, failure notices, and retry recovery.",
    reportKinds: ["report"],
    checkedItems: [
      "inventory workbook download through UI",
      "inventory workbook downloaded content matches active account",
      "inventory export shows busy progress and disables duplicate data actions while preparing workbook",
      "inventory export download failure shows error notice and clears busy state",
      "inventory export succeeds after download failure retry",
      "full backup download through UI",
      "full backup downloaded content contains account, inventory, pattern, and image",
      "full backup export shows busy progress and disables duplicate data actions while preparing ZIP",
      "full backup export download failure shows error notice and clears busy state",
      "full backup export succeeds after download failure retry",
    ],
  },
  {
    id: "excel-import-feedback",
    userRequirement: "Excel inventory import records active-account scope, completion feedback, save-failure recovery, retry success, and invalid-file preservation.",
    reportKinds: ["excel-import-report"],
    checkedItems: [
      "web file picker opens from the Excel import button",
      "visible completion notice after Excel import",
      "Excel import save failure restores inventory and clears busy state",
      "Excel import button recovers after save failure",
      "Excel import succeeds after save failure retry",
      "empty Excel import shows actionable failure notice and preserves inventory",
    ],
  },
  {
    id: "pattern-import-recognition-feedback",
    userRequirement: "Generated JPEG and downloaded WebP imports record recognition method, totals, completion notices, failure recovery, and real fixture coverage.",
    reportKinds: ["pattern-import-report", "real-pattern-import-report", "pattern-rerun-report", "failed-pattern-rerun-report"],
    checkedItems: [
      "generated JPEG pattern imports into pattern management",
      "visible completion notice after pattern image import",
      "pattern import completion notice shows recognition method",
      "pattern import save failure preserves name and leaves no pattern record",
      "pattern import succeeds after save failure retry",
      "pattern import recognition failure keeps the in-page pattern retryable when failure-state save fails",
      "persisted interrupted pattern recognition is recovered as failed on reload",
      "invalid pattern image shows failure notice and clears busy state",
      "real downloaded WebP pattern opens from the web file picker",
      "visible completion notice after real WebP pattern import",
      "second downloaded WebP fixture imports through the same browser picker flow",
      "pattern re-recognition start notice explains background recognition, account scope, and no inventory deduction",
      "pattern re-recognition completion notice shows recognition method",
      "failed pattern recovery detail note states the successful recognition method",
    ],
  },
  {
    id: "backup-import-feedback",
    userRequirement: "Full-backup import records merge behavior, completion totals, save-failure recovery, invalid backup handling, and account isolation.",
    reportKinds: ["backup-import-report"],
    checkedItems: [
      "web file picker opens from the backup import button",
      "backup zip fixture imports into the active account",
      "backup import completion summarizes imported inventory and pattern totals",
      "backup import save failure restores account data and clears busy state",
      "backup import button recovers after save failure",
      "backup import succeeds after save failure retry",
      "source account remains isolated after importing into the backup account",
      "invalid backup import shows friendly failure notice and preserves account data",
      "invalid backup imports preserve active account data snapshot",
    ],
  },
  {
    id: "long-action-busy-feedback",
    userRequirement: "Long-running file and save actions record live progress, disabled conflicting controls, cancellation feedback, blocked notice dismissal, and completion feedback.",
    reportKinds: ["busy-interactions-report"],
    checkedItems: [
      "busy live region is exposed as a progressbar",
      "busy live region explains completion feedback",
      "busy live region explains failure feedback",
      "Excel import button is disabled while the file picker is pending",
      "backup import disables data action buttons while the file picker is pending",
      "pattern import button is disabled while the file picker is pending",
      "notice dismissal is blocked with an explicit no-change message while a long action is pending",
      "file picker cancellation shows a completion notice and clears busy state",
      "long file-based actions still show completion notices after fixture selection",
    ],
  },
  {
    id: "pattern-action-feedback",
    userRequirement: "Pattern deduct, rollback, shortage-fill, force-deduct, export, and delete actions record preview, busy, completion, failure-recovery, and retry evidence.",
    reportKinds: ["pattern-actions-report"],
    checkedItems: [
      "pattern deduct start notice confirms inventory, pattern status, account data, and page drafts stay unchanged before confirmation",
      "pattern deduct completion summarizes affected colors and bead totals",
      "pattern deduct succeeds after save failure retry",
      "pattern rollback completion summarizes restored colors and bead totals",
      "pattern rollback succeeds after save failure retry",
      "shortage copy notice summarizes pattern name and total missing bead count",
      "force pattern deduct clamps missing inventory through UI",
      "pattern workbook download through UI",
      "pattern export download failure shows error notice and clears busy state",
      "pattern export succeeds after download failure retry",
      "pattern delete succeeds after save failure retry",
      "visible completion notices after pattern actions",
    ],
  },
  {
    id: "persistence-layout-and-empty-states",
    userRequirement: "Persistence, account isolation, layout quality, long lists, and unavailable empty-pattern states are saved as desktop/mobile UI evidence.",
    reportKinds: ["persistence-report", "layout-audit-report", "windowed-lists-report", "empty-success-pattern-report"],
    checkedItems: [
      "startup loading state exposes an accessible progress label",
      "inventory edit persists after page reload",
      "secondary account inventory remains isolated from default account",
      "secondary account patterns remain isolated from default account",
      "visible text contrast against rendered backgrounds",
      "interactive element overlap",
      "inventory show-more expands hidden rows without changing inventory",
      "pattern detail show-more expands hidden rows without changing patterns or inventory",
      "account show-more expands hidden rows without switching accounts",
      "empty successful pattern export action labels no usable pattern usage",
    ],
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

const readSavedUiReport = (project: string, reportKind: string) => {
  const reportPath = path.join(UI_ARTIFACT_DIR, `${project}-${reportKind}.json`);
  return JSON.parse(readFileSync(reportPath, "utf8")) as SavedUiReport;
};

const defaultAppUrl = "http://localhost:8082";
const appUrl = process.env.APP_URL ?? defaultAppUrl;
const command = "npx playwright test --reporter=json";

const isUrlReachable = (url: string, timeoutMs = 1_000) =>
  new Promise<boolean>((resolve) => {
    const parsed = new URL(url);
    const client = parsed.protocol === "https:" ? https : http;
    const request = client.get(parsed, (response) => {
      response.resume();
      resolve(true);
    });
    request.on("error", () => resolve(false));
    request.setTimeout(timeoutMs, () => {
      request.destroy();
      resolve(false);
    });
  });

const waitForReachableUrl = async (url: string, timeoutMs: number) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isUrlReachable(url)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`Timed out waiting for Web app at ${url}`);
};

const stopChild = (child: ReturnType<typeof spawn>) =>
  new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }

    const killTimer = setTimeout(() => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, 5_000);

    child.once("close", () => {
      clearTimeout(killTimer);
      resolve();
    });
    try {
      process.kill(-child.pid!, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
  });

const ensureWebServer = async (): Promise<WebServerHandle> => {
  if (process.env.APP_URL) {
    return {
      mode: "provided",
      appUrl,
      stop: async () => {},
    };
  }

  if (await isUrlReachable(appUrl)) {
    console.log(`Using existing Expo Web server at ${appUrl}.`);
    return {
      mode: "existing-default",
      appUrl,
      stop: async () => {},
    };
  }

  const parsed = new URL(appUrl);
  const port = parsed.port || "8082";
  const logPath = path.join("/tmp", `bead_count_expo_web_${process.pid}.log`);
  const logStream = createWriteStream(logPath, { flags: "w" });
  console.log(`Starting temporary Expo Web server at ${appUrl}; log: ${logPath}`);
  const child = spawn("npx", ["expo", "start", "--web", "--port", port], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      CI: "1",
      FORCE_COLOR: "0",
      NO_COLOR: "1",
    },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(logStream);
  child.stderr.pipe(logStream);
  child.unref();

  let serverReady = false;
  const exitEarly = new Promise<never>((_, reject) => {
    child.once("close", (status, signal) => {
      if (!serverReady) {
        reject(
          new Error(
            `Temporary Expo Web server exited before it was reachable: status=${status}, signal=${signal}, log=${logPath}`,
          ),
        );
      }
    });
    child.once("error", reject);
  });

  try {
    await Promise.race([waitForReachableUrl(appUrl, 120_000), exitEarly]);
    serverReady = true;
  } catch (error) {
    await stopChild(child);
    logStream.end();
    throw error;
  }

  return {
    mode: "managed-default",
    appUrl,
    logPath,
    stop: async () => {
      await stopChild(child);
      await new Promise<void>((resolve) => logStream.end(resolve));
    },
  };
};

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
  const webServer = await ensureWebServer();
  const result = await (async () => {
    try {
      return await runPlaywrightWithProgress();
    } finally {
      await webServer.stop();
    }
  })();
  console.log(`Playwright Web UI verification finished in ${Math.round(result.durationMs / 1000)}s.`);

  assert.equal(
    result.status,
    0,
    `Playwright Web UI run failed with status ${result.status}, signal ${result.signal ?? "none"}, error ${result.error?.message ?? "none"}:\n${result.stderr}\n${result.stdout}`,
  );

  const parsed = parseJsonReporterOutput(result.stdout);
  const specs = (parsed.suites ?? []).flatMap((suite) => collectSpecs(suite));
  const tests: TestSummary[] = [];
  const durationMeasurements: number[] = [];
  for (const spec of specs) {
    for (const test of spec.tests ?? []) {
      const firstResult = test.results?.[0];
      const durationMs = firstResult?.duration ?? 0;
      durationMeasurements.push(durationMs);
      tests.push({
        project: test.projectName ?? "unknown",
        title: spec.title,
        status: firstResult?.status ?? "unknown",
        durationRecorded: durationMs > 0,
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
  assert(durationMeasurements.every((durationMs) => durationMs > 0), "Playwright Web UI run must record positive test durations");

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

  const savedUiEvidenceGate = expectedSavedUiEvidence.map((item) => {
    const checkedByReport = expectedProjects.map((project) => {
      const checkedItems = new Set<string>();
      const reports = item.reportKinds.map((reportKind) => {
        const reportFile = `${project}-${reportKind}.json`;
        const checked = readSavedUiReport(project, reportKind).checked ?? [];
        for (const checkedItem of checked) {
          checkedItems.add(checkedItem);
        }
        return reportFile;
      });
      const missingCheckedItems = item.checkedItems.filter((checkedItem) => !checkedItems.has(checkedItem));
      assert.deepEqual(
        missingCheckedItems,
        [],
        `${item.id} missing saved checked UI evidence for ${project}`,
      );
      return {
        project,
        reports,
        reportCount: reports.length,
        checkedItemCount: checkedItems.size,
        status: "passed" as const,
      };
    });
    return {
      ...item,
      projects: [...expectedProjects],
      expectedProjectCount: expectedProjects.length,
      expectedReportCount: item.reportKinds.length * expectedProjects.length,
      expectedCheckedItemCount: item.checkedItems.length,
      checkedByReport,
      status: "passed" as const,
    };
  });
  const savedUiEvidenceSummary = {
    rowCount: savedUiEvidenceGate.length,
    expectedProjectCount: expectedProjects.length,
    expectedReportReferenceCount: savedUiEvidenceGate.reduce((total, item) => total + item.expectedReportCount, 0),
    expectedCheckedItemReferenceCount: savedUiEvidenceGate.reduce(
      (total, item) => total + item.expectedCheckedItemCount * expectedProjects.length,
      0,
    ),
    status: "passed" as const,
    limitation:
      "This saved Web UI evidence gate verifies generated Playwright UI report checked items. It does not replace native picker, share-sheet, gesture, responsiveness, or real-device visual-review evidence.",
  };

  let report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    command,
    timeoutMs: playwrightRunTimeoutMs,
    appUrl,
    passed: true,
    durationRecorded: result.durationMs > 0,
    webServer: {
      mode: webServer.mode,
      appUrl: webServer.appUrl,
      logPath: webServer.logPath ? "<tmp>/bead_count_expo_web_<pid>.log" : undefined,
    },
    projectCount: expectedProjects.length,
    titleCount: expectedTitles.length,
    testCount: tests.length,
    expectedProjects,
    expectedTitles,
    tests,
    objectiveCoverageSummary,
    objectiveCoverage,
    consoleDiagnosticsGate,
    savedUiEvidenceSummary,
    savedUiEvidenceGate,
    playwrightStats: {
      expected: expectedTestKeys.length,
      skipped: 0,
      unexpected: 0,
      flaky: 0,
    },
    stderrTail: result.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-12),
    limitation:
      "This report is a fresh Playwright Web UI execution against APP_URL. It does not execute native picker, share-sheet, gesture, or real-device visual review cases.",
  };
  report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);

  mkdirSync(ARTIFACT_DIR, { recursive: true });
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Web UI run verification passed: ${tests.length} tests across ${expectedProjects.length} projects.`);
};

void main();
