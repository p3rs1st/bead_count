import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type Report = {
  project?: string;
  checked?: string[];
  consoleErrors?: string[];
  dialogMessages?: string[];
  issues?: unknown[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const UI_DIR = path.join(ARTIFACT_DIR, "ui");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "ui-artifact-report.json");

const projects = ["desktop", "mobile"] as const;
const requiredScreens = [
  "inventory",
  "accounts",
  "direct-actions",
  "account-management",
  "excel-import",
  "pattern-actions",
  "pattern-import",
  "real-pattern-import",
  "backup-import",
] as const;
const requiredReports = [
  "report",
  "direct-actions-report",
  "account-management-report",
  "excel-import-report",
  "pattern-actions-report",
  "pattern-import-report",
  "real-pattern-import-report",
  "backup-import-report",
  "layout-audit-report",
] as const;

const readJson = (filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as Report;

const assertPng = (filePath: string) => {
  const buffer = readFileSync(filePath);
  assert(buffer.length > 1024, `${filePath} is unexpectedly small`);
  assert.equal(buffer[0], 0x89, `${filePath} is not a PNG`);
  assert.equal(buffer[1], 0x50, `${filePath} is not a PNG`);
  assert.equal(buffer[2], 0x4e, `${filePath} is not a PNG`);
  assert.equal(buffer[3], 0x47, `${filePath} is not a PNG`);
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  assert(width > 0, `${filePath} has invalid width`);
  assert(height > 0, `${filePath} has invalid height`);
  return { bytes: buffer.length, width, height };
};

const validateReport = (filePath: string, expectedProject: string) => {
  const report = readJson(filePath);
  assert.equal(report.project, expectedProject, `${filePath} project mismatch`);
  assert(Array.isArray(report.checked), `${filePath} missing checked list`);
  assert(report.checked.length >= 5, `${filePath} checked list is too small`);
  if (report.consoleErrors) {
    assert.deepEqual(report.consoleErrors, [], `${filePath} has console errors`);
  }
  if (report.dialogMessages) {
    assert.deepEqual(report.dialogMessages, [], `${filePath} has unexpected dialogs`);
  }
  if (report.issues) {
    assert.deepEqual(report.issues, [], `${filePath} has layout issues`);
  }
  return {
    checkedCount: report.checked.length,
    hasConsoleErrorsField: Array.isArray(report.consoleErrors),
    hasDialogMessagesField: Array.isArray(report.dialogMessages),
    hasIssuesField: Array.isArray(report.issues),
  };
};

mkdirSync(ARTIFACT_DIR, { recursive: true });

const summary = {
  generatedAt: new Date().toISOString(),
  screenshots: [] as Array<{ file: string; project: string; view: string; bytes: number; width: number; height: number }>,
  reports: [] as Array<{
    file: string;
    project: string;
    kind: string;
    checkedCount: number;
    hasConsoleErrorsField: boolean;
    hasDialogMessagesField: boolean;
    hasIssuesField: boolean;
  }>,
  fixtures: [] as Array<{ file: string; bytes: number }>,
  assertions: [
    "all expected desktop and mobile screenshots exist",
    "all screenshots are valid non-empty PNG files",
    "all expected JSON reports exist and contain checked coverage lists",
    "reports with consoleErrors have no errors",
    "reports with dialogMessages have no unexpected dialogs",
    "layout audit reports have no text overflow, low contrast text, small touch target, or overlap issues",
    "web Excel import fixture exists and is non-empty",
    "web backup import ZIP fixture exists and is non-empty",
  ],
};

for (const project of projects) {
  for (const screen of requiredScreens) {
    const file = path.join(UI_DIR, `${project}-${screen}.png`);
    const png = assertPng(file);
    summary.screenshots.push({
      file: path.relative(process.cwd(), file),
      project,
      view: screen,
      ...png,
    });
  }
  for (const reportKind of requiredReports) {
    const file = path.join(UI_DIR, `${project}-${reportKind}.json`);
    const report = validateReport(file, project);
    summary.reports.push({
      file: path.relative(process.cwd(), file),
      project,
      kind: reportKind,
      ...report,
    });
  }
}

const backupFixturePath = path.join(UI_DIR, "web-import-backup.zip");
const excelFixturePath = path.join(UI_DIR, "web-import-deltas.xlsx");
const excelFixture = readFileSync(excelFixturePath);
assert(excelFixture.length > 1024, "web Excel import fixture is unexpectedly small");
summary.fixtures.push({
  file: path.relative(process.cwd(), excelFixturePath),
  bytes: excelFixture.length,
});

const backupFixture = readFileSync(backupFixturePath);
assert(backupFixture.length > 1024, "web backup import ZIP fixture is unexpectedly small");
summary.fixtures.push({
  file: path.relative(process.cwd(), backupFixturePath),
  bytes: backupFixture.length,
});

writeFileSync(OUTPUT_PATH, `${JSON.stringify(summary, null, 2)}\n`);
console.log(`UI artifact verification passed: ${summary.screenshots.length} screenshots, ${summary.reports.length} reports.`);
