import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

type CommandResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdoutTail: string[];
  stderrTail: string[];
};

type ProbeResult = {
  checkedAt: string;
  adb: CommandResult & {
    onlineDeviceCount: number;
    devices: Array<{ serial: string; state: string; raw: string }>;
  };
  acceleration: CommandResult & {
    devKvmExists: boolean;
    hardwareAcceleratedEmulatorAvailable: boolean;
  };
  localTargetSignalAvailable: boolean;
};

type WaitReport = {
  [key: string]: unknown;
  status?: "native_target_signal_available" | "still_blocked";
  currentRun?: {
    status: "native_target_signal_available" | "still_blocked";
    attemptCount: number;
    maxAttempts?: number;
    intervalSeconds?: number;
    finalProbe: ProbeResult;
    isCompletionEvidence: boolean;
    requiresFreshTargetSignalReport: boolean;
  };
  attemptCount?: number;
  maxAttempts?: number;
  intervalSeconds?: number;
  recommendedWaitCommand?: string;
  singleProbeIsRecommendedWaitRun?: boolean;
  waitEvidenceBoundary?: {
    completionEvidence: boolean;
    doesNotLaunchApp: boolean;
    doesNotRecordManualCaseEvidence: boolean;
    requiresPostSignalRefresh: boolean;
  };
  preservedLatestRun?: {
    reason: string;
    preservedAt: string;
    savedStatus?: "native_target_signal_available" | "still_blocked";
    savedAttemptCount: number;
    currentRunStatus?: "native_target_signal_available" | "still_blocked";
    currentRunAttemptCount: number;
    currentRunMaxAttempts?: number;
    currentRunIntervalSeconds?: number;
    currentRunFinalProbe?: ProbeResult;
    currentRunIsCompletionEvidence: boolean;
    requiresFreshTargetSignalReport: boolean;
  };
  sourceSnapshots?: Array<{ file: string; sha256: string }>;
  nextCommands?: string[];
  completionBoundary?: {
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
  limitation?: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const DEFAULT_OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-target-signal-wait-report.json");
const RECOMMENDED_WAIT_COMMAND =
  "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait";
const COMPLETION_BLOCKED_UNTIL =
  "The recommended bounded wait observes a native target signal, post-signal native target gates refresh, native/manual cases run on a real device or stable simulator, result apply succeeds, and completion audit has zero blockers.";
const OUTPUT_PATH = process.env.NATIVE_TARGET_WAIT_REPORT_PATH
  ? path.resolve(process.env.NATIVE_TARGET_WAIT_REPORT_PATH)
  : DEFAULT_OUTPUT_PATH;
const DEFAULT_SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const resolveSdkRoot = () => {
  if (process.env.ANDROID_SDK_ROOT) {
    return {
      root: process.env.ANDROID_SDK_ROOT,
      source: process.env.ANDROID_SDK_ROOT === DEFAULT_SDK_ROOT ? ("default" as const) : ("ANDROID_SDK_ROOT" as const),
    };
  }
  if (process.env.ANDROID_HOME) {
    return {
      root: process.env.ANDROID_HOME,
      source: process.env.ANDROID_HOME === DEFAULT_SDK_ROOT ? ("default" as const) : ("ANDROID_HOME" as const),
    };
  }
  return { root: DEFAULT_SDK_ROOT, source: "default" as const };
};
const resolvedSdk = resolveSdkRoot();
const SDK_ROOT = resolvedSdk.root;
const ADB = path.join(SDK_ROOT, "platform-tools", "adb");
const EMULATOR = path.join(SDK_ROOT, "emulator", "emulator");
const sourceSnapshotPaths = ["scripts/wait-native-target-signal.ts"] as const;

const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
const commandString = (command: string, args: string[]) =>
  [command, ...args.map((arg) => (/\s|;|\||&|>|<|\(|\)|'|"/.test(arg) ? shellQuote(arg) : arg))].join(" ");
const runCommand = (command: string, args: string[], timeout = 15000): CommandResult => {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout,
    env: {
      ...process.env,
      ANDROID_HOME: SDK_ROOT,
      ANDROID_SDK_ROOT: SDK_ROOT,
    },
  });

  return {
    command: commandString(command, args),
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
  };
};

const parseAdbDevices = (stdoutTail: string[]) => {
  const lines = stdoutTail.map((line) => line.trim()).filter((line) => line && !line.startsWith("List of devices"));
  return lines.map((line) => {
    const [serial = "unknown", state = "unknown"] = line.split(/\s+/);
    return { serial, state, raw: line };
  });
};
const formatProbeProgress = (attemptIndex: number, maxAttempts: number, result: ProbeResult) =>
  `Native target wait progress: attempt=${attemptIndex + 1}/${maxAttempts}, onlineAdb=${result.adb.onlineDeviceCount}, devKvm=${result.acceleration.devKvmExists}, accel=${result.acceleration.hardwareAcceleratedEmulatorAvailable}, signal=${result.localTargetSignalAvailable}`;

const readPositiveInteger = (name: string, fallback: number, max: number) => {
  const rawValue = process.env[name];
  if (!rawValue) {
    return fallback;
  }
  assert(/^\d+$/.test(rawValue), `${name} must be a positive integer`);
  const value = Number(rawValue);
  assert(value >= 1 && value <= max, `${name} must be between 1 and ${max}`);
  return value;
};

const readExistingWaitReport = (): WaitReport | undefined => {
  if (!existsSync(OUTPUT_PATH)) {
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(OUTPUT_PATH, "utf8")) as WaitReport;
  } catch {
    return undefined;
  }
};

const shouldPreserveExistingWaitReport = (existingReport: WaitReport | undefined, nextReport: WaitReport) => {
  if (process.env.NATIVE_TARGET_WAIT_ALLOW_DOWNGRADE === "1") {
    return false;
  }
  if (!existingReport) {
    return false;
  }
  if (nextReport.status === "native_target_signal_available") {
    return false;
  }
  if (existingReport.status === "native_target_signal_available") {
    return true;
  }
  if (existingReport.status !== "still_blocked" || nextReport.status !== "still_blocked") {
    return false;
  }
  const existingAttempts = existingReport.attemptCount ?? existingReport.maxAttempts ?? 0;
  const nextAttempts = nextReport.attemptCount ?? nextReport.maxAttempts ?? 0;
  return existingAttempts > nextAttempts;
};

const buildPreservedLatestRun = (existingReport: WaitReport, nextReport: WaitReport): NonNullable<WaitReport["preservedLatestRun"]> => ({
  reason:
    existingReport.status === "native_target_signal_available"
      ? "existing_native_target_signal_available_report_preserved_to_avoid_downgrade"
      : "longer_existing_still_blocked_report_preserved_to_avoid_replacing_it_with_a_shorter_probe",
  preservedAt: String(nextReport.generatedAt),
  savedStatus: existingReport.status,
  savedAttemptCount: existingReport.attemptCount ?? existingReport.maxAttempts ?? 0,
  currentRunStatus: nextReport.status,
  currentRunAttemptCount: nextReport.attemptCount ?? nextReport.maxAttempts ?? 0,
  currentRunMaxAttempts: nextReport.maxAttempts,
  currentRunIntervalSeconds: nextReport.intervalSeconds,
  currentRunFinalProbe: nextReport.finalProbe as ProbeResult | undefined,
  currentRunIsCompletionEvidence: false,
  requiresFreshTargetSignalReport: true,
});

const choosePreservedLatestRun = (
  existingReport: WaitReport,
  nextReport: WaitReport,
): NonNullable<WaitReport["preservedLatestRun"]> => {
  const existingPreserved = existingReport.preservedLatestRun;
  const nextPreserved = buildPreservedLatestRun(existingReport, nextReport);
  if (!existingPreserved) {
    return nextPreserved;
  }
  if (existingPreserved.currentRunStatus === "still_blocked" && nextPreserved.currentRunStatus === "native_target_signal_available") {
    return nextPreserved;
  }
  if (
    existingPreserved.currentRunStatus === nextPreserved.currentRunStatus &&
    existingPreserved.currentRunAttemptCount > nextPreserved.currentRunAttemptCount
  ) {
    return existingPreserved;
  }
  return nextPreserved;
};

const chooseCurrentRun = (existingReport: WaitReport, nextReport: WaitReport): NonNullable<WaitReport["currentRun"]> => {
  const existingCurrentRun = existingReport.currentRun;
  const nextCurrentRun = nextReport.currentRun;
  const existingPreserved = existingReport.preservedLatestRun;
  if (
    existingPreserved?.currentRunStatus === "still_blocked" &&
    nextCurrentRun?.status === "still_blocked" &&
    existingPreserved.currentRunAttemptCount > nextCurrentRun.attemptCount &&
    existingPreserved.currentRunFinalProbe
  ) {
    return {
      status: existingPreserved.currentRunStatus,
      attemptCount: existingPreserved.currentRunAttemptCount,
      maxAttempts: existingPreserved.currentRunMaxAttempts,
      intervalSeconds: existingPreserved.currentRunIntervalSeconds,
      finalProbe: existingPreserved.currentRunFinalProbe,
      isCompletionEvidence: existingPreserved.currentRunIsCompletionEvidence,
      requiresFreshTargetSignalReport: existingPreserved.requiresFreshTargetSignalReport,
    };
  }
  if (
    existingCurrentRun &&
    nextCurrentRun &&
    existingCurrentRun.status === "still_blocked" &&
    nextCurrentRun.status === "still_blocked" &&
    existingCurrentRun.attemptCount > nextCurrentRun.attemptCount
  ) {
    return existingCurrentRun;
  }
  return nextCurrentRun as NonNullable<WaitReport["currentRun"]>;
};

const refreshPreservedWaitReportMetadata = (existingReport: WaitReport, nextReport: WaitReport): WaitReport => ({
  ...existingReport,
  recommendedWaitCommand: nextReport.recommendedWaitCommand,
  singleProbeIsRecommendedWaitRun:
    (existingReport.maxAttempts ?? 0) === 1
      ? false
      : existingReport.maxAttempts === 120 && existingReport.intervalSeconds === 5,
  sourceSnapshots: nextReport.sourceSnapshots,
  androidSdk: nextReport.androidSdk,
  nextCommands: nextReport.nextCommands,
  completionBoundary: nextReport.completionBoundary,
  waitEvidenceBoundary: nextReport.waitEvidenceBoundary,
  currentRun: chooseCurrentRun(existingReport, nextReport),
  preservedLatestRun: choosePreservedLatestRun(existingReport, nextReport),
  limitation: nextReport.limitation,
});

const probe = (): ProbeResult => {
  const adbDevicesResult = runCommand(ADB, ["devices", "-l"]);
  const accelCheckResult = runCommand(EMULATOR, ["-accel-check"]);
  const devices = parseAdbDevices(adbDevicesResult.stdoutTail);
  const onlineDevices = devices.filter((device) => device.state === "device");
  const devKvmExists = existsSync("/dev/kvm");
  const hardwareAcceleratedEmulatorAvailable = devKvmExists && accelCheckResult.exitCode === 0;

  return {
    checkedAt: new Date().toISOString(),
    adb: {
      ...adbDevicesResult,
      onlineDeviceCount: onlineDevices.length,
      devices,
    },
    acceleration: {
      ...accelCheckResult,
      devKvmExists,
      hardwareAcceleratedEmulatorAvailable,
    },
    localTargetSignalAvailable: onlineDevices.length > 0 || hardwareAcceleratedEmulatorAvailable,
  };
};

const run = async () => {
  const maxAttempts = readPositiveInteger("NATIVE_TARGET_WAIT_ATTEMPTS", 1, 120);
  const intervalSeconds = readPositiveInteger("NATIVE_TARGET_WAIT_INTERVAL_SECONDS", 5, 300);
  const attempts: ProbeResult[] = [];

  for (let attemptIndex = 0; attemptIndex < maxAttempts; attemptIndex += 1) {
    const result = probe();
    attempts.push(result);
    console.log(formatProbeProgress(attemptIndex, maxAttempts, result));
    if (result.localTargetSignalAvailable || attemptIndex === maxAttempts - 1) {
      break;
    }
    console.log(`Native target wait sleeping: nextAttempt=${attemptIndex + 2}/${maxAttempts}, seconds=${intervalSeconds}`);
    await sleep(intervalSeconds * 1000);
  }

  const lastAttempt = attempts[attempts.length - 1];
  assert(lastAttempt, "native target wait must record at least one probe");
  const status: WaitReport["status"] = lastAttempt.localTargetSignalAvailable
    ? "native_target_signal_available"
    : "still_blocked";
  const currentRun = {
    status,
    attemptCount: attempts.length,
    maxAttempts,
    intervalSeconds,
    finalProbe: lastAttempt,
    isCompletionEvidence: false,
    requiresFreshTargetSignalReport: true,
  };
  const report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    passed: true,
    status,
    currentRun,
    androidSdk: {
      root: SDK_ROOT,
      rootSource: resolvedSdk.source,
      defaultRoot: DEFAULT_SDK_ROOT,
      adbPath: ADB,
      emulatorPath: EMULATOR,
    },
    attemptCount: attempts.length,
    maxAttempts,
    intervalSeconds,
    recommendedWaitCommand: RECOMMENDED_WAIT_COMMAND,
    singleProbeIsRecommendedWaitRun: maxAttempts === 1 ? false : maxAttempts === 120 && intervalSeconds === 5,
    finalProbe: lastAttempt,
    attempts,
    nextCommands: lastAttempt.localTargetSignalAvailable
      ? [
          "npm run test:native-target-signal",
          "npm run test:native-unblocker",
          "npm run test:native-target-signal",
          "npm run test:native-manual-session-script",
          "npm run native-manual-post-signal-check",
        ]
      : [
          "Leave npm run native-target-wait running with NATIVE_TARGET_WAIT_ATTEMPTS and NATIVE_TARGET_WAIT_INTERVAL_SECONDS while connecting a device.",
          "After a signal appears, run npm run test:native-target-signal, npm run test:native-unblocker, npm run test:native-target-signal, npm run test:native-manual-session-script, and npm run native-manual-post-signal-check before preparing device fixtures.",
        ],
    completionBoundary: {
      isCompletionEvidence: false,
      launchesApp: false,
      executesNativeManualCases: false,
      collectsNativeEvidence: false,
      createsOrAppliesCompletedCandidate: false,
      editsLiveManualResults: false,
      recordsManualCaseEvidence: false,
      requiresRealNativeManualEvidence: true,
      requiresZeroBlockerCompletionAudit: true,
      blockedUntil: COMPLETION_BLOCKED_UNTIL,
    },
    waitEvidenceBoundary: {
      completionEvidence: false,
      doesNotLaunchApp: true,
      doesNotRecordManualCaseEvidence: true,
      requiresPostSignalRefresh: true,
    },
    limitation:
      "This helper only waits for adb/KVM target availability. It does not install or launch the app, run OS pickers, capture screenshots, fill manual results, or replace native/manual evidence.",
  };

  assert.equal(report.completionBoundary.isCompletionEvidence, false, "wait helper must not be completion evidence");
  assert(
    ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.androidSdk.rootSource),
    "wait helper must record a supported Android SDK root source",
  );
  assert.equal(report.androidSdk.defaultRoot, DEFAULT_SDK_ROOT, "wait helper must record the default SDK root");
  assert.equal(
    report.androidSdk.adbPath,
    path.join(report.androidSdk.root, "platform-tools", "adb"),
    "wait helper adb path must derive from the resolved SDK root",
  );
  assert.equal(
    report.androidSdk.emulatorPath,
    path.join(report.androidSdk.root, "emulator", "emulator"),
    "wait helper emulator path must derive from the resolved SDK root",
  );
  assert.equal(report.completionBoundary.executesNativeManualCases, false, "wait helper must not execute native/manual cases");
  assert.equal(report.completionBoundary.collectsNativeEvidence, false, "wait helper must not collect native evidence");
  assert.equal(
    report.completionBoundary.createsOrAppliesCompletedCandidate,
    false,
    "wait helper must not create or apply completed candidates",
  );
  assert.equal(report.completionBoundary.editsLiveManualResults, false, "wait helper must not edit live manual results");
  assert.equal(
    report.completionBoundary.requiresZeroBlockerCompletionAudit,
    true,
    "wait helper must require final zero-blocker completion audit",
  );
  assert(
    /native target signal/.test(report.completionBoundary.blockedUntil) &&
      /completion audit has zero blockers/.test(report.completionBoundary.blockedUntil),
    "wait helper completion boundary must preserve target signal and final audit requirements",
  );
  assert.equal(report.waitEvidenceBoundary.completionEvidence, false, "wait helper wait evidence must not be completion evidence");
  assert.equal(report.waitEvidenceBoundary.requiresPostSignalRefresh, true, "wait helper must require post-signal refresh");
  assert.equal(
    report.singleProbeIsRecommendedWaitRun,
    maxAttempts === 1 ? false : maxAttempts === 120 && intervalSeconds === 5,
    "wait helper must distinguish single-probe verifier runs from the recommended wait command",
  );
  assert.equal(
    report.status,
    report.finalProbe.localTargetSignalAvailable ? "native_target_signal_available" : "still_blocked",
    "wait helper status must follow the final probe",
  );
  assert.equal(report.currentRun.status, report.status, "wait helper current run status must follow the final probe");
  assert.equal(
    report.currentRun.finalProbe.localTargetSignalAvailable,
    report.finalProbe.localTargetSignalAvailable,
    "wait helper current run final probe must mirror the current execution probe",
  );
  assert.equal(report.currentRun.isCompletionEvidence, false, "wait helper current run must not be completion evidence");
  assert.equal(
    report.currentRun.requiresFreshTargetSignalReport,
    true,
    "wait helper current run must require a fresh target-signal report before native/manual work",
  );

  mkdirSync(ARTIFACT_DIR, { recursive: true });
  const existingReport = readExistingWaitReport();
  if (shouldPreserveExistingWaitReport(existingReport, report)) {
    writeFileSync(
      OUTPUT_PATH,
      `${JSON.stringify(refreshPreservedWaitReportMetadata(existingReport as WaitReport, report), null, 2)}\n`,
    );
    console.log(
      `Native target wait ${report.status}: attempts=${report.attemptCount}, onlineAdb=${lastAttempt.adb.onlineDeviceCount}, devKvm=${lastAttempt.acceleration.devKvmExists}, accel=${lastAttempt.acceleration.hardwareAcceleratedEmulatorAvailable}; preserved existing ${existingReport?.status} report with attempts=${existingReport?.attemptCount ?? existingReport?.maxAttempts}.`,
    );
    return;
  }

  writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `Native target wait ${report.status}: attempts=${report.attemptCount}, onlineAdb=${lastAttempt.adb.onlineDeviceCount}, devKvm=${lastAttempt.acceleration.devKvmExists}, accel=${lastAttempt.acceleration.hardwareAcceleratedEmulatorAvailable}.`,
  );
};

run().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
