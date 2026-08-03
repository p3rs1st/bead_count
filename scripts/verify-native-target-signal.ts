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

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type NativeUnblockerReport = {
  rerunGate: NativeRerunGate;
  assessment: {
    localUnblockerAvailable: boolean;
    result: string;
  };
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-target-signal-report.json");
const NATIVE_UNBLOCKER_REPORT_PATH = path.join(ARTIFACT_DIR, "native-unblocker-report.json");
const SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const ADB = path.join(SDK_ROOT, "platform-tools", "adb");
const EMULATOR = path.join(SDK_ROOT, "emulator", "emulator");
const sourceSnapshotPaths = [
  "scripts/verify-native-target-signal.ts",
  "docs/test-cases/native-unblocker-report.json",
] as const;

const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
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

assert(existsSync(NATIVE_UNBLOCKER_REPORT_PATH), "native unblocker report must exist before target signal check");
const nativeUnblockerReport = JSON.parse(readFileSync(NATIVE_UNBLOCKER_REPORT_PATH, "utf8")) as NativeUnblockerReport;
const adbDevicesResult = runCommand(ADB, ["devices", "-l"]);
const accelCheckResult = runCommand(EMULATOR, ["-accel-check"]);
const adbDevices = parseAdbDevices(adbDevicesResult.stdoutTail);
const onlineAdbDevices = adbDevices.filter((device) => device.state === "device");
const devKvmExists = existsSync("/dev/kvm");
const hasHardwareAcceleratedEmulator = devKvmExists && accelCheckResult.exitCode === 0;
const localTargetSignalAvailable = onlineAdbDevices.length > 0 || hasHardwareAcceleratedEmulator;
const rerunGate: NativeRerunGate = {
  ...nativeUnblockerReport.rerunGate,
  status: localTargetSignalAvailable ? "native_target_signal_available" : "blocked_until_new_native_target_signal",
  shouldRepeatBlockedNativeAttempts: localTargetSignalAvailable,
  hasOnlineAdbDevice: onlineAdbDevices.length > 0,
  hasHardwareAcceleratedEmulator,
  reason: localTargetSignalAvailable
    ? "A native target signal is currently available, so the native/manual capture sequence can be attempted."
    : nativeUnblockerReport.rerunGate.reason,
};

const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status: localTargetSignalAvailable ? "native_target_signal_available" : "blocked_until_new_native_target_signal",
  mirrorsNativeUnblocker: rerunGate.status === nativeUnblockerReport.rerunGate.status,
  rerunGate,
  observedSignals: {
    adbCommand: adbDevicesResult.command,
    adbExitCode: adbDevicesResult.exitCode,
    adbSignal: adbDevicesResult.signal,
    onlineAdbDeviceCount: onlineAdbDevices.length,
    adbDevices,
    adbStdoutTail: adbDevicesResult.stdoutTail,
    adbStderrTail: adbDevicesResult.stderrTail,
    devKvmExists,
    emulatorAccelCommand: accelCheckResult.command,
    emulatorAccelExitCode: accelCheckResult.exitCode,
    emulatorAccelSignal: accelCheckResult.signal,
    emulatorAccelStdoutTail: accelCheckResult.stdoutTail,
    emulatorAccelStderrTail: accelCheckResult.stderrTail,
    localTargetSignalAvailable,
  },
  nextCommands: localTargetSignalAvailable
    ? [
        "npm run test:native-unblocker",
        "npm run test:native-manual-session-preflight",
        "NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
        "npm run test:native-manual-session-preflight",
        "NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
        "NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
        "npm run test:native-manual-result-entry-checklist",
        "npm run test:completion-audit",
      ]
    : [
        "Do not repeat prior blocked native attempts until an online adb device, KVM-capable host, or stable simulator signal is available.",
        "Connect a real Android device or move to a host where /dev/kvm exists and emulator -accel-check succeeds.",
        "Then rerun npm run test:native-target-signal followed by npm run test:native-unblocker.",
      ],
  completionBoundary: {
    isCompletionEvidence: false,
    launchesApp: false,
    runsPicker: false,
    runsShareSheet: false,
    recordsManualCaseEvidence: false,
    requiresRealNativeManualEvidence: true,
  },
  limitation:
    "This target-signal check only reads adb and emulator acceleration signals. It does not install or launch the app, run OS pickers, run share sheets, test gestures, or replace native/manual validation.",
};

assert.equal(report.rerunGate.acceptableNewSignals.length, 3, "target signal check must preserve canonical signal list");
assert(report.rerunGate.acceptableNewSignals.some((signal) => /adb device/.test(signal)), "target signal check must cover adb devices");
assert(report.rerunGate.acceptableNewSignals.some((signal) => /\/dev\/kvm|KVM/.test(signal)), "target signal check must cover KVM");
assert(
  report.rerunGate.acceptableNewSignals.some((signal) => /stable simulator/.test(signal)),
  "target signal check must cover stable simulator sessions",
);
assert.equal(report.completionBoundary.isCompletionEvidence, false, "target signal check must not be completion evidence");
assert(/does not install or launch the app/.test(report.limitation), "target signal limitation must keep app execution gap explicit");
assert.deepEqual(
  report.rerunGate.acceptableNewSignals,
  nativeUnblockerReport.rerunGate.acceptableNewSignals,
  "target signal check must mirror native unblocker acceptable signals",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native target signal check generated: ${report.status}.`);
