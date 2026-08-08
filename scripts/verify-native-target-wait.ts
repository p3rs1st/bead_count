import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type WaitReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: "native_target_signal_available" | "still_blocked";
  attemptCount: number;
  maxAttempts: number;
  intervalSeconds: number;
  finalProbe: {
    adb: {
      onlineDeviceCount: number;
    };
    acceleration: {
      devKvmExists: boolean;
      hardwareAcceleratedEmulatorAvailable: boolean;
    };
    localTargetSignalAvailable: boolean;
  };
  attempts: unknown[];
  nextCommands: string[];
  completionBoundary: {
    isCompletionEvidence: boolean;
    launchesApp: boolean;
    recordsManualCaseEvidence: boolean;
    requiresRealNativeManualEvidence: boolean;
  };
  limitation: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-target-wait-report.json");
const WAIT_REPORT_PATH = path.join(ARTIFACT_DIR, "native-target-signal-wait-report.json");
const WAIT_SCRIPT = "scripts/wait-native-target-signal.ts";
const SINGLE_PROBE_COMMAND =
  "NATIVE_TARGET_WAIT_ATTEMPTS=1 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=1 npx tsx scripts/wait-native-target-signal.ts";
const RECOMMENDED_WAIT_COMMAND =
  "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npx tsx scripts/wait-native-target-signal.ts";
const sourceSnapshotPaths = ["scripts/verify-native-target-wait.ts", WAIT_SCRIPT] as const;

const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const outputTail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const runWait = (extraEnv: Record<string, string> = {}) =>
  spawnSync("npx", ["tsx", WAIT_SCRIPT], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      ...extraEnv,
    },
  });

const singleProbe = runWait({
  NATIVE_TARGET_WAIT_ATTEMPTS: "1",
  NATIVE_TARGET_WAIT_INTERVAL_SECONDS: "1",
});
assert.equal(singleProbe.status, 0, `native target wait single probe must pass: ${singleProbe.stderr}`);
assert(existsSync(WAIT_REPORT_PATH), "native target wait report must be generated");

const waitReport = readJson<WaitReport>(WAIT_REPORT_PATH);
assert.equal(waitReport.passed, true, "native target wait report must pass");
assert.equal(waitReport.attemptCount, 1, "single-probe wait report must record one attempt");
assert.equal(waitReport.maxAttempts, 1, "single-probe wait report must record maxAttempts=1");
assert.equal(waitReport.intervalSeconds, 1, "single-probe wait report must record intervalSeconds=1");
assert.equal(
  waitReport.status,
  waitReport.finalProbe.localTargetSignalAvailable ? "native_target_signal_available" : "still_blocked",
  "native target wait status must follow final probe availability",
);
assert.equal(
  waitReport.finalProbe.localTargetSignalAvailable,
  waitReport.finalProbe.adb.onlineDeviceCount > 0 ||
    waitReport.finalProbe.acceleration.hardwareAcceleratedEmulatorAvailable,
  "native target wait availability must come only from online adb or accelerated emulator",
);
assert.equal(waitReport.completionBoundary.isCompletionEvidence, false, "native target wait must not be completion evidence");
assert.equal(waitReport.completionBoundary.launchesApp, false, "native target wait must not launch app");
assert.equal(
  waitReport.completionBoundary.recordsManualCaseEvidence,
  false,
  "native target wait must not record native/manual case evidence",
);
assert(
  /does not install or launch the app/.test(waitReport.limitation) &&
    /replace native\/manual evidence/.test(waitReport.limitation),
  "native target wait limitation must keep native/manual evidence boundary explicit",
);

const invalidAttempts = runWait({ NATIVE_TARGET_WAIT_ATTEMPTS: "0" });
assert.notEqual(invalidAttempts.status, 0, "native target wait must reject zero attempts");
assert(
  invalidAttempts.stderr.includes("NATIVE_TARGET_WAIT_ATTEMPTS must be between 1 and 120"),
  "native target wait zero-attempt rejection message changed",
);

const invalidInterval = runWait({ NATIVE_TARGET_WAIT_INTERVAL_SECONDS: "abc" });
assert.notEqual(invalidInterval.status, 0, "native target wait must reject nonnumeric intervals");
assert(
  invalidInterval.stderr.includes("NATIVE_TARGET_WAIT_INTERVAL_SECONDS must be a positive integer"),
  "native target wait nonnumeric interval rejection message changed",
);

const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  waitScript: WAIT_SCRIPT,
  waitReport: path.relative(process.cwd(), WAIT_REPORT_PATH),
  verifierMode: {
    id: "single-probe-verifier",
    command: SINGLE_PROBE_COMMAND,
    recommendedWaitCommand: RECOMMENDED_WAIT_COMMAND,
    wroteWaitReport: path.relative(process.cwd(), WAIT_REPORT_PATH),
    mustNotBeTreatedAsRecommendedWaitRun: true,
  },
  singleProbe: {
    exitCode: singleProbe.status,
    stdoutTail: outputTail(singleProbe.stdout),
    stderrTail: outputTail(singleProbe.stderr),
  },
  invalidAttempts: {
    exitCode: invalidAttempts.status,
    stdoutTail: outputTail(invalidAttempts.stdout),
    stderrTail: outputTail(invalidAttempts.stderr),
  },
  invalidInterval: {
    exitCode: invalidInterval.status,
    stdoutTail: outputTail(invalidInterval.stdout),
    stderrTail: outputTail(invalidInterval.stderr),
  },
  assertions: [
    "native target wait helper defaults to a bounded single probe under verification",
    "single-probe verifier output is explicitly separated from the recommended 120-attempt native target wait command",
    "wait report status follows adb or hardware-accelerated emulator availability",
    "wait helper rejects invalid polling attempt and interval values",
    "wait report is not completion evidence and does not replace native/manual capture",
  ],
  limitation:
    "This verifier exercises the wait helper in single-probe mode only. It does not wait for or create a native target, launch the app, or collect native/manual evidence.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native target wait verifier generated: ${waitReport.status}.`);
