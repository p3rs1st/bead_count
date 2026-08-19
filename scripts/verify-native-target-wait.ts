import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type WaitReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: "native_target_signal_available" | "still_blocked";
  currentRun: {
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
    isCompletionEvidence: boolean;
    requiresFreshTargetSignalReport: boolean;
  };
  attemptCount: number;
  maxAttempts: number;
  intervalSeconds: number;
  recommendedWaitCommand: string;
  singleProbeIsRecommendedWaitRun: boolean;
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
    executesNativeManualCases: boolean;
    collectsNativeEvidence: boolean;
    createsOrAppliesCompletedCandidate: boolean;
    editsLiveManualResults: boolean;
    recordsManualCaseEvidence: boolean;
    requiresRealNativeManualEvidence: boolean;
    requiresZeroBlockerCompletionAudit: boolean;
    blockedUntil: string;
  };
  waitEvidenceBoundary: {
    completionEvidence: boolean;
    doesNotLaunchApp: boolean;
    doesNotRecordManualCaseEvidence: boolean;
    requiresPostSignalRefresh: boolean;
  };
  preservedLatestRun?: {
    reason: string;
    preservedAt: string;
    savedStatus: "native_target_signal_available" | "still_blocked";
    savedAttemptCount: number;
    currentRunStatus: "native_target_signal_available" | "still_blocked";
    currentRunAttemptCount: number;
    currentRunMaxAttempts: number;
    currentRunIntervalSeconds: number;
    currentRunFinalProbe: {
      adb: {
        onlineDeviceCount: number;
      };
      acceleration: {
        devKvmExists: boolean;
        hardwareAcceleratedEmulatorAvailable: boolean;
      };
      localTargetSignalAvailable: boolean;
    };
    currentRunIsCompletionEvidence: boolean;
    requiresFreshTargetSignalReport: boolean;
  };
  limitation: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-target-wait-report.json");
const WAIT_REPORT_PATH = path.join(ARTIFACT_DIR, "native-target-signal-wait-report.json");
const VERIFIER_TEMP_DIR = mkdtempSync(path.join(os.tmpdir(), "bead-count-native-target-wait-"));
const VERIFIER_WAIT_REPORT_PATH = path.join(VERIFIER_TEMP_DIR, "native-target-signal-wait-report.json");
const WAIT_SCRIPT = "scripts/wait-native-target-signal.ts";
const SINGLE_PROBE_COMMAND =
  "NATIVE_TARGET_WAIT_ATTEMPTS=1 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=1 NATIVE_TARGET_WAIT_REPORT_PATH=<temp> npm run native-target-wait";
const RECOMMENDED_WAIT_COMMAND =
  "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait";
const sourceSnapshotPaths = ["scripts/verify-native-target-wait.ts", "scripts/stableGeneratedReport.ts", WAIT_SCRIPT] as const;
const completionBoundary = {
  isCompletionEvidence: false,
  verifierOnly: true,
  waitsForTarget: false,
  launchesApp: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  recordsManualCaseEvidence: false,
  writesManualResults: false,
  requiresRecommendedWaitRunOrTargetSignal: true,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "The recommended bounded wait observes a native target signal, post-signal native target gates refresh, native/manual cases run on a real device or stable simulator, result apply succeeds, and completion audit has zero blockers.",
};

const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const outputTail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const withoutCheckedAt = <T>(value: T): T => {
  if (!value || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => withoutCheckedAt(item)) as T;
  }
  const normalized: Record<string, unknown> = {};
  for (const [key, nestedValue] of Object.entries(value)) {
    if (key !== "checkedAt") {
      normalized[key] = withoutCheckedAt(nestedValue);
    }
  }
  return normalized as T;
};
const runWait = (extraEnv: Record<string, string> = {}) =>
  spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "native-target-wait"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      ...extraEnv,
    },
  });

try {
  const singleProbe = runWait({
    NATIVE_TARGET_WAIT_ATTEMPTS: "1",
    NATIVE_TARGET_WAIT_INTERVAL_SECONDS: "1",
    NATIVE_TARGET_WAIT_REPORT_PATH: VERIFIER_WAIT_REPORT_PATH,
  });
  assert.equal(singleProbe.status, 0, `native target wait single probe must pass: ${singleProbe.stderr}`);
  assert(
    /Native target wait progress: attempt=1\/1, onlineAdb=\d+, devKvm=(?:true|false), accel=(?:true|false), signal=(?:true|false)/.test(
      singleProbe.stdout,
    ),
    "native target wait single probe must print visible progress",
  );
  assert(existsSync(VERIFIER_WAIT_REPORT_PATH), "native target wait verifier temp report must be generated");
  assert(existsSync(WAIT_REPORT_PATH), "native target wait report must be generated");

  const waitReport = readJson<WaitReport>(WAIT_REPORT_PATH);
  assert.equal(waitReport.passed, true, "native target wait report must pass");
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

  const verifierWaitReport = readJson<WaitReport>(VERIFIER_WAIT_REPORT_PATH);
  assert.equal(verifierWaitReport.passed, true, "native target wait verifier temp report must pass");
  assert.equal(verifierWaitReport.attemptCount, 1, "single-probe verifier temp report must record one attempt");
  assert.equal(verifierWaitReport.maxAttempts, 1, "single-probe verifier temp report must record maxAttempts=1");
  assert.equal(verifierWaitReport.intervalSeconds, 1, "single-probe verifier temp report must record intervalSeconds=1");
  assert.equal(verifierWaitReport.currentRun.status, verifierWaitReport.status, "single-probe current run status must mirror report status");
  assert.equal(
    verifierWaitReport.currentRun.isCompletionEvidence,
    false,
    "single-probe current run must not be completion evidence",
  );
  assert.equal(
    verifierWaitReport.singleProbeIsRecommendedWaitRun,
    false,
    "single-probe verifier temp report must not be treated as the recommended wait run",
  );
  assert.equal(
    verifierWaitReport.completionBoundary.requiresZeroBlockerCompletionAudit,
    true,
    "single-probe verifier temp report must require final zero-blocker completion audit",
  );
  assert(
    /native target signal/.test(verifierWaitReport.completionBoundary.blockedUntil) &&
      /completion audit has zero blockers/.test(verifierWaitReport.completionBoundary.blockedUntil),
    "single-probe verifier temp report boundary must preserve target signal and final audit requirements",
  );

  const waitReportBeforeDefaultSingleProbe = readJson<WaitReport>(WAIT_REPORT_PATH);
  const defaultSingleProbe = runWait({
    NATIVE_TARGET_WAIT_ATTEMPTS: "1",
    NATIVE_TARGET_WAIT_INTERVAL_SECONDS: "1",
  });
  assert.equal(defaultSingleProbe.status, 0, `native target wait default single probe must pass: ${defaultSingleProbe.stderr}`);
  assert(
    /Native target wait progress: attempt=1\/1, onlineAdb=\d+, devKvm=(?:true|false), accel=(?:true|false), signal=(?:true|false)/.test(
      defaultSingleProbe.stdout,
    ),
    "native target wait default single probe must print visible progress even when preserving saved evidence",
  );
  assert(
    defaultSingleProbe.stdout.includes("preserved existing") ||
      waitReportBeforeDefaultSingleProbe.status === "native_target_signal_available",
    "default single-probe run must report preserved evidence unless it found a target signal",
  );
  const waitReportAfterDefaultSingleProbe = readJson<WaitReport>(WAIT_REPORT_PATH);
  assert.equal(
    waitReportAfterDefaultSingleProbe.completionBoundary.requiresZeroBlockerCompletionAudit,
    true,
    "native target wait must require final zero-blocker completion audit after metadata refresh",
  );
  assert(
    /native target signal/.test(waitReportAfterDefaultSingleProbe.completionBoundary.blockedUntil) &&
      /completion audit has zero blockers/.test(waitReportAfterDefaultSingleProbe.completionBoundary.blockedUntil),
    "native target wait completion boundary must preserve target signal and final audit requirements after metadata refresh",
  );
  assert.equal(
    waitReportAfterDefaultSingleProbe.status,
    waitReportBeforeDefaultSingleProbe.status,
    "default single-probe wait must preserve saved wait status",
  );
  if (
    waitReportBeforeDefaultSingleProbe.currentRun.status === "still_blocked" &&
    waitReportBeforeDefaultSingleProbe.currentRun.attemptCount > 1 &&
    waitReportAfterDefaultSingleProbe.preservedLatestRun?.currentRunStatus === "still_blocked"
  ) {
    assert.equal(
      waitReportAfterDefaultSingleProbe.currentRun.attemptCount,
      waitReportBeforeDefaultSingleProbe.currentRun.attemptCount,
      "default single-probe wait must not downgrade a stronger still-blocked current run",
    );
  } else {
    assert.equal(
      waitReportAfterDefaultSingleProbe.currentRun.status,
      waitReportAfterDefaultSingleProbe.currentRun.finalProbe.localTargetSignalAvailable
        ? "native_target_signal_available"
        : "still_blocked",
      "default single-probe wait must expose the latest current run status independently of preserved saved status",
    );
  }
  assert.equal(
    waitReportAfterDefaultSingleProbe.currentRun.isCompletionEvidence,
    false,
    "default single-probe current run must not be completion evidence",
  );
  assert.equal(
    waitReportAfterDefaultSingleProbe.currentRun.requiresFreshTargetSignalReport,
    true,
    "default single-probe current run must require a fresh target-signal report before native/manual work",
  );
  assert.equal(
    waitReportAfterDefaultSingleProbe.attemptCount,
    waitReportBeforeDefaultSingleProbe.attemptCount,
    "default single-probe wait must preserve saved attempt count",
  );
  assert.equal(
    waitReportAfterDefaultSingleProbe.maxAttempts,
    waitReportBeforeDefaultSingleProbe.maxAttempts,
    "default single-probe wait must preserve saved max attempts",
  );
  assert.deepEqual(
    withoutCheckedAt(waitReportAfterDefaultSingleProbe.finalProbe),
    withoutCheckedAt(waitReportBeforeDefaultSingleProbe.finalProbe),
    "default single-probe wait must preserve saved final probe evidence except volatile probe timestamps",
  );
  assert.deepEqual(
    withoutCheckedAt(waitReportAfterDefaultSingleProbe.attempts),
    withoutCheckedAt(waitReportBeforeDefaultSingleProbe.attempts),
    "default single-probe wait must preserve saved wait attempt evidence except volatile probe timestamps",
  );
  assert.deepEqual(
    waitReportAfterDefaultSingleProbe.sourceSnapshots,
    [{ file: WAIT_SCRIPT, sha256: sha256File(WAIT_SCRIPT) }],
    "default single-probe wait may refresh saved wait report metadata source snapshots",
  );
  assert.equal(
    waitReportAfterDefaultSingleProbe.recommendedWaitCommand,
    RECOMMENDED_WAIT_COMMAND,
    "native target wait report must expose the recommended bounded wait command",
  );
  assert.equal(
    waitReportAfterDefaultSingleProbe.waitEvidenceBoundary.completionEvidence,
    false,
    "native target wait evidence must not be completion evidence",
  );
  assert.equal(
    waitReportAfterDefaultSingleProbe.waitEvidenceBoundary.requiresPostSignalRefresh,
    true,
    "native target wait evidence must require post-signal target/unblocker refresh",
  );
  if (waitReportAfterDefaultSingleProbe.preservedLatestRun) {
    const previousPreservedLatestRun = waitReportBeforeDefaultSingleProbe.preservedLatestRun;
    assert.equal(
      waitReportAfterDefaultSingleProbe.preservedLatestRun.savedStatus,
      waitReportBeforeDefaultSingleProbe.status,
      "preserved wait metadata must record the saved wait status",
    );
    if (
      previousPreservedLatestRun &&
      previousPreservedLatestRun.currentRunStatus === "still_blocked" &&
      previousPreservedLatestRun.currentRunAttemptCount > 1
    ) {
      assert.equal(
        waitReportAfterDefaultSingleProbe.preservedLatestRun.currentRunAttemptCount,
        previousPreservedLatestRun.currentRunAttemptCount,
        "default single-probe preserve metadata must not downgrade a longer still-blocked wait run",
      );
    } else {
      assert.equal(
        waitReportAfterDefaultSingleProbe.preservedLatestRun.currentRunAttemptCount,
        1,
        "default single-probe preserve metadata must record the latest one-attempt probe when no stronger run exists",
      );
    }
    assert.equal(
      waitReportAfterDefaultSingleProbe.preservedLatestRun.currentRunStatus,
      waitReportAfterDefaultSingleProbe.preservedLatestRun.currentRunFinalProbe.localTargetSignalAvailable
        ? "native_target_signal_available"
        : "still_blocked",
      "preserved wait metadata current status must follow its latest final probe",
    );
    assert.equal(
      waitReportAfterDefaultSingleProbe.preservedLatestRun.currentRunIsCompletionEvidence,
      false,
      "preserved latest run must stay outside completion evidence",
    );
    assert.equal(
      waitReportAfterDefaultSingleProbe.preservedLatestRun.requiresFreshTargetSignalReport,
      true,
      "preserved latest run must require a fresh target-signal report before native/manual work",
    );
  }

  const invalidAttempts = runWait({
    NATIVE_TARGET_WAIT_ATTEMPTS: "0",
    NATIVE_TARGET_WAIT_REPORT_PATH: path.join(VERIFIER_TEMP_DIR, "invalid-attempts.json"),
  });
  assert.notEqual(invalidAttempts.status, 0, "native target wait must reject zero attempts");
  assert(
    invalidAttempts.stderr.includes("NATIVE_TARGET_WAIT_ATTEMPTS must be between 1 and 120"),
    "native target wait zero-attempt rejection message changed",
  );

  const invalidInterval = runWait({
    NATIVE_TARGET_WAIT_INTERVAL_SECONDS: "abc",
    NATIVE_TARGET_WAIT_REPORT_PATH: path.join(VERIFIER_TEMP_DIR, "invalid-interval.json"),
  });
  assert.notEqual(invalidInterval.status, 0, "native target wait must reject nonnumeric intervals");
  assert(
    invalidInterval.stderr.includes("NATIVE_TARGET_WAIT_INTERVAL_SECONDS must be a positive integer"),
    "native target wait nonnumeric interval rejection message changed",
  );

  let report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    passed: true,
    waitScript: WAIT_SCRIPT,
    waitReport: path.relative(process.cwd(), WAIT_REPORT_PATH),
    verifierMode: {
      id: "single-probe-verifier",
      command: SINGLE_PROBE_COMMAND,
      recommendedWaitCommand: RECOMMENDED_WAIT_COMMAND,
      wroteWaitReport: "<temp>/native-target-signal-wait-report.json",
      preservedWaitReport: path.relative(process.cwd(), WAIT_REPORT_PATH),
      mustNotBeTreatedAsRecommendedWaitRun: true,
    },
    singleProbe: {
      exitCode: singleProbe.status,
      stdoutTail: outputTail(singleProbe.stdout),
      stderrTail: outputTail(singleProbe.stderr),
      tempReport: {
        status: verifierWaitReport.status,
        attemptCount: verifierWaitReport.attemptCount,
        maxAttempts: verifierWaitReport.maxAttempts,
      },
    },
    defaultSingleProbe: {
      exitCode: defaultSingleProbe.status,
      stdoutTail: outputTail(defaultSingleProbe.stdout),
      stderrTail: outputTail(defaultSingleProbe.stderr),
      preservedWaitReport: path.relative(process.cwd(), WAIT_REPORT_PATH),
    },
    currentWaitReport: {
      status: waitReportAfterDefaultSingleProbe.status,
      attemptCount: waitReportAfterDefaultSingleProbe.attemptCount,
      maxAttempts: waitReportAfterDefaultSingleProbe.maxAttempts,
      recommendedWaitCommand: waitReportAfterDefaultSingleProbe.recommendedWaitCommand,
      singleProbeIsRecommendedWaitRun: waitReportAfterDefaultSingleProbe.singleProbeIsRecommendedWaitRun,
      currentRun: {
        status: waitReportAfterDefaultSingleProbe.currentRun.status,
        attemptCount: waitReportAfterDefaultSingleProbe.currentRun.attemptCount,
        maxAttempts: waitReportAfterDefaultSingleProbe.currentRun.maxAttempts,
        intervalSeconds: waitReportAfterDefaultSingleProbe.currentRun.intervalSeconds,
        onlineAdbDeviceCount: waitReportAfterDefaultSingleProbe.currentRun.finalProbe.adb.onlineDeviceCount,
        devKvmExists: waitReportAfterDefaultSingleProbe.currentRun.finalProbe.acceleration.devKvmExists,
        hardwareAcceleratedEmulatorAvailable:
          waitReportAfterDefaultSingleProbe.currentRun.finalProbe.acceleration.hardwareAcceleratedEmulatorAvailable,
        isCompletionEvidence: waitReportAfterDefaultSingleProbe.currentRun.isCompletionEvidence,
        requiresFreshTargetSignalReport: waitReportAfterDefaultSingleProbe.currentRun.requiresFreshTargetSignalReport,
      },
      onlineAdbDeviceCount: waitReportAfterDefaultSingleProbe.finalProbe.adb.onlineDeviceCount,
      devKvmExists: waitReportAfterDefaultSingleProbe.finalProbe.acceleration.devKvmExists,
      hardwareAcceleratedEmulatorAvailable:
        waitReportAfterDefaultSingleProbe.finalProbe.acceleration.hardwareAcceleratedEmulatorAvailable,
      preservedLatestRun: waitReportAfterDefaultSingleProbe.preservedLatestRun
        ? {
            reason: waitReportAfterDefaultSingleProbe.preservedLatestRun.reason,
            savedStatus: waitReportAfterDefaultSingleProbe.preservedLatestRun.savedStatus,
            savedAttemptCount: waitReportAfterDefaultSingleProbe.preservedLatestRun.savedAttemptCount,
            currentRunStatus: waitReportAfterDefaultSingleProbe.preservedLatestRun.currentRunStatus,
            currentRunAttemptCount: waitReportAfterDefaultSingleProbe.preservedLatestRun.currentRunAttemptCount,
            currentRunOnlineAdbDeviceCount:
              waitReportAfterDefaultSingleProbe.preservedLatestRun.currentRunFinalProbe.adb.onlineDeviceCount,
            currentRunDevKvmExists:
              waitReportAfterDefaultSingleProbe.preservedLatestRun.currentRunFinalProbe.acceleration.devKvmExists,
            currentRunHardwareAcceleratedEmulatorAvailable:
              waitReportAfterDefaultSingleProbe.preservedLatestRun.currentRunFinalProbe.acceleration
                .hardwareAcceleratedEmulatorAvailable,
            currentRunIsCompletionEvidence: waitReportAfterDefaultSingleProbe.preservedLatestRun.currentRunIsCompletionEvidence,
            requiresFreshTargetSignalReport: waitReportAfterDefaultSingleProbe.preservedLatestRun.requiresFreshTargetSignalReport,
          }
        : null,
    },
    completionBoundary,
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
      "native target wait helper can be exercised in bounded single-probe mode without overwriting the saved wait evidence",
      "native target wait helper prints visible progress for each probe",
      "default single-probe wait preserves stronger saved wait evidence while refreshing metadata snapshots",
      "preserved saved wait evidence records the latest non-completion probe so stale target signals are not mistaken for current execution permission",
      "top-level current-run evidence keeps a stronger still-blocked wait run when a short verifier probe is weaker",
      "short verifier probes do not downgrade a longer preserved still-blocked wait run",
      "single-probe verifier output is explicitly separated from the recommended 120-attempt native target wait command",
      "wait report status follows adb or hardware-accelerated emulator availability",
      "wait helper rejects invalid polling attempt and interval values",
      "wait report is not completion evidence and does not replace native/manual capture",
    ],
    limitation:
      "This verifier exercises the wait helper in single-probe mode only and writes that probe to a temporary report. It does not wait for or create a native target, launch the app, or collect native/manual evidence.",
  };

  report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
  assert.equal(report.completionBoundary.isCompletionEvidence, false, "native target wait verifier must not be completion evidence");
  assert.equal(report.completionBoundary.verifierOnly, true, "native target wait verifier must identify verifier-only mode");
  assert.equal(report.completionBoundary.waitsForTarget, false, "single-probe verifier must not claim to run the recommended wait");
  assert.equal(report.completionBoundary.launchesApp, false, "native target wait verifier must not launch the app");
  assert.equal(report.completionBoundary.executesNativeManualCases, false, "native target wait verifier must not execute native/manual cases");
  assert.equal(report.completionBoundary.collectsNativeEvidence, false, "native target wait verifier must not collect native evidence");
  assert.equal(
    report.completionBoundary.createsOrAppliesCompletedCandidate,
    false,
    "native target wait verifier must not create or apply completed candidates",
  );
  assert.equal(report.completionBoundary.editsLiveManualResults, false, "native target wait verifier must not edit live manual results");
  assert.equal(
    report.completionBoundary.recordsManualCaseEvidence,
    false,
    "native target wait verifier must not record native/manual case evidence",
  );
  assert.equal(
    report.completionBoundary.requiresZeroBlockerCompletionAudit,
    true,
    "native target wait verifier must require final zero-blocker completion audit",
  );
  assert(
    /completion audit has zero blockers/.test(report.completionBoundary.blockedUntil),
    "native target wait verifier boundary must point to the zero-blocker audit",
  );
  const currentWaitRunSummary =
    `saved=${report.currentWaitReport.status}; currentRun=${report.currentWaitReport.currentRun.status}; ` +
    `attempts=${report.currentWaitReport.currentRun.attemptCount}/${report.currentWaitReport.currentRun.maxAttempts}; ` +
    `onlineAdb=${report.currentWaitReport.currentRun.onlineAdbDeviceCount}; ` +
    `devKvm=${report.currentWaitReport.currentRun.devKvmExists}; ` +
    `accel=${report.currentWaitReport.currentRun.hardwareAcceleratedEmulatorAvailable}; ` +
    `completionEvidence=${report.currentWaitReport.currentRun.isCompletionEvidence}; ` +
    `requiresFreshTargetSignalReport=${report.currentWaitReport.currentRun.requiresFreshTargetSignalReport}`;
  assert(
    currentWaitRunSummary.includes("currentRun=") && currentWaitRunSummary.includes("completionEvidence=false"),
    "native target wait verifier stdout summary must include current-run and non-completion-evidence state",
  );

  mkdirSync(ARTIFACT_DIR, { recursive: true });
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Native target wait verifier generated: ${currentWaitRunSummary}.`);
} finally {
  rmSync(VERIFIER_TEMP_DIR, { recursive: true, force: true });
}
