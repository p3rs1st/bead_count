import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type HistoricalRetryReport = {
  status: string;
  executionGate: {
    enabled: boolean;
  };
  actions: {
    historicalConnects: Array<{
      endpoint: string;
      attempted: boolean;
    }>;
  };
  completionBoundary: {
    isCompletionEvidence: boolean;
  };
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "wireless-adb-preservation-report.json");
const HISTORICAL_RETRY_REPORT_PATH = path.join(ARTIFACT_DIR, "wireless-adb-historical-retry-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-wireless-adb-preservation.ts",
  "scripts/verify-wireless-adb-target.ts",
  "scripts/stableGeneratedReport.ts",
] as const;

const sha256Buffer = (buffer: Buffer) => createHash("sha256").update(buffer).digest("hex");
const sha256File = (relativePath: string) =>
  sha256Buffer(readFileSync(path.join(process.cwd(), relativePath)));
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const tail = (text: string, lines = 24) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);

assert.equal(
  existsSync(HISTORICAL_RETRY_REPORT_PATH),
  true,
  "wireless adb historical retry sidecar must exist before running the preservation regression",
);

const beforeBytes = readFileSync(HISTORICAL_RETRY_REPORT_PATH);
const beforeHash = sha256Buffer(beforeBytes);
const beforeReport = JSON.parse(beforeBytes.toString("utf8")) as HistoricalRetryReport;
const beforeAttemptedCount = beforeReport.actions.historicalConnects.filter((result) => result.attempted).length;

assert.equal(
  beforeReport.completionBoundary.isCompletionEvidence,
  false,
  "wireless adb historical retry sidecar must stay diagnostic-only",
);
assert(
  beforeAttemptedCount > 0,
  "wireless adb historical retry sidecar must contain prior attempted endpoints before preservation can be checked",
);

const env = { ...process.env };
delete env.RUN_WIRELESS_ADB;
delete env.WIRELESS_ADB_RETRY_HISTORICAL;
delete env.WIRELESS_ADB_CONNECT_TARGET;
delete env.WIRELESS_ADB_CONNECT_HOSTPORT;
delete env.WIRELESS_ADB_PAIR_TARGET;
delete env.WIRELESS_ADB_PAIR_HOSTPORT;
delete env.WIRELESS_ADB_PAIR_CODE;

const result = spawnSync("npm", ["run", "test:wireless-adb-target"], {
  cwd: process.cwd(),
  env,
  encoding: "utf8",
  timeout: 30000,
});
assert.equal(result.status, 0, `ordinary wireless adb discovery failed: ${result.stderr}`);

const afterBytes = readFileSync(HISTORICAL_RETRY_REPORT_PATH);
const afterHash = sha256Buffer(afterBytes);
const afterReport = JSON.parse(afterBytes.toString("utf8")) as HistoricalRetryReport;
const afterAttemptedCount = afterReport.actions.historicalConnects.filter((entry) => entry.attempted).length;

const report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: beforeHash === afterHash,
  ordinaryDiscoveryCommand: "npm run test:wireless-adb-target",
  historicalRetryReport: "docs/test-cases/wireless-adb-historical-retry-report.json",
  before: {
    sha256: beforeHash,
    status: beforeReport.status,
    executionGateEnabled: beforeReport.executionGate.enabled,
    attemptedEndpointCount: beforeAttemptedCount,
  },
  after: {
    sha256: afterHash,
    status: afterReport.status,
    executionGateEnabled: afterReport.executionGate.enabled,
    attemptedEndpointCount: afterAttemptedCount,
  },
  discoveryResult: {
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
  },
  completionBoundary: {
    isCompletionEvidence: false,
    targetDiscoveryRegressionOnly: true,
    launchesApp: false,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    clearsCompletionAuditBlockers: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
  },
  limitation:
    "This regression only proves ordinary wireless adb discovery preserves the historical retry sidecar. It does not install or launch the app, run native/manual workflows, collect native evidence, apply results, or replace the zero-blocker completion audit.",
});

assert.equal(report.passed, true, "ordinary wireless adb discovery must not rewrite the historical retry sidecar");
assert.equal(
  report.after.attemptedEndpointCount,
  report.before.attemptedEndpointCount,
  "ordinary wireless adb discovery must preserve attempted historical retry endpoint results",
);
assert.equal(report.completionBoundary.isCompletionEvidence, false);
assert.equal(report.completionBoundary.clearsCompletionAuditBlockers, false);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);

console.log(
  `Wireless adb preservation verified: unchanged=${report.passed}, attempted=${report.after.attemptedEndpointCount}.`,
);
