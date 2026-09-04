import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { nativeManualResultArtifactCommands, nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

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
  adbMdns: {
    command: string;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    discoveredServiceCount: number;
    services: Array<{
      instance: string;
      service: string;
      endpoint: string;
      raw: string;
    }>;
    stdoutTail: string[];
    stderrTail: string[];
    completionEvidence: boolean;
  };
  assessment: {
    localUnblockerAvailable: boolean;
    result: string;
  };
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-target-signal-report.json");
const MARKDOWN_OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-target-signal.md");
const NATIVE_UNBLOCKER_REPORT_PATH = path.join(ARTIFACT_DIR, "native-unblocker-report.json");
const NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT = "docs/test-cases/native-target-signal-report.json";
const NATIVE_TARGET_SIGNAL_MARKDOWN_ARTIFACT = "docs/test-cases/native-target-signal.md";
const NATIVE_UNBLOCKER_REPORT_ARTIFACT = "docs/test-cases/native-unblocker-report.json";
const NATIVE_HOST_CAPABILITY_COMMAND = "npm run test:native-host-capability";
const NATIVE_HOST_CAPABILITY_ARTIFACT = "docs/test-cases/native-host-capability-report.json";
const NATIVE_TARGET_WAIT_COMMAND =
  "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait";
const WIRELESS_ADB_TARGET_COMMAND = "npm run test:wireless-adb-target";
const WIRELESS_ADB_TARGET_ARTIFACT = "docs/test-cases/wireless-adb-target-report.json";
const WIRELESS_ADB_CONNECT_COMMAND =
  "WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const WIRELESS_ADB_PAIR_COMMAND =
  "WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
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
const sourceSnapshotPaths = [
  "scripts/verify-native-target-signal.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "docs/test-cases/native-unblocker-report.json",
] as const;

const isVolatileAdbDaemonLine = (line: string) =>
  /^\* daemon (?:not running; starting now at tcp:\d+|started successfully)$/.test(line.trim());
const tail = (text: string, lines = 20) =>
  text.trim().split(/\r?\n/).filter((line) => line && !isVolatileAdbDaemonLine(line)).slice(-lines);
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
const parseMdnsServices = (stdoutTail: string[]) => {
  const lines = stdoutTail
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("List of discovered mdns services"));
  return lines.map((line) => {
    const parts = line.split(/\s+/);
    return {
      instance: parts[0] ?? "unknown",
      service: parts[1] ?? "unknown",
      endpoint: parts[2] ?? "unknown",
      raw: line,
    };
  });
};
const parseAvdNames = (stdoutTail: string[]) =>
  stdoutTail.map((line) => line.trim()).filter((line) => line && !/^INFO\s+\|/.test(line));
const formatMarkdownList = (items: readonly string[], empty = "None") =>
  items.length ? items.map((item) => `- ${item}`).join("\n") : `- ${empty}`;
const formatMarkdownCommands = (commands: readonly string[], empty = "None") =>
  commands.length ? commands.map((command) => `- \`${command}\``).join("\n") : `- ${empty}`;
const postSignalVerificationCommands = [
  "npm run test:native-target-signal",
  "npm run test:native-unblocker",
  "npm run test:native-target-signal",
  "npm run test:native-manual-session-script",
  "npm run native-manual-post-signal-check",
  nativeManualResultArtifactCommands.sessionPrepare,
  "npm run test:native-manual-session-preflight",
  nativeManualResultArtifactCommands.sessionCapturePreflight,
  nativeManualResultArtifactCommands.sessionCaptureInteractive,
  "npm run test:native-manual-result-entry-checklist",
  nativeManualResultArtifactCommands.completedCandidateInit,
  nativeManualResultArtifactCommands.completedCandidateReadiness,
  nativeManualResultArtifactCommands.completedCandidateApply,
  "npm run test:completion-audit",
] as const;

assert(existsSync(NATIVE_UNBLOCKER_REPORT_PATH), "native unblocker report must exist before target signal check");
const nativeUnblockerReport = JSON.parse(readFileSync(NATIVE_UNBLOCKER_REPORT_PATH, "utf8")) as NativeUnblockerReport;
const adbDevicesResult = runCommand(ADB, ["devices", "-l"]);
const adbMdnsServicesResult = runCommand(ADB, ["mdns", "services"]);
const avdListResult = runCommand(EMULATOR, ["-list-avds"]);
const accelCheckResult = runCommand(EMULATOR, ["-accel-check"]);
const adbDevices = parseAdbDevices(adbDevicesResult.stdoutTail);
const adbMdnsServices = parseMdnsServices(adbMdnsServicesResult.stdoutTail);
const onlineAdbDevices = adbDevices.filter((device) => device.state === "device");
const availableAvdNames = parseAvdNames(avdListResult.stdoutTail);
const devKvmExists = existsSync("/dev/kvm");
const hasHardwareAcceleratedEmulator = devKvmExists && accelCheckResult.exitCode === 0;
const localTargetSignalAvailable = onlineAdbDevices.length > 0 || hasHardwareAcceleratedEmulator;
const localSignalStatus = localTargetSignalAvailable
  ? "native_target_signal_available"
  : "blocked_until_new_native_target_signal";
const localSignalReason = localTargetSignalAvailable
  ? "A native target signal is currently available, so the native/manual capture sequence can be attempted."
  : "Do not repeat prior blocked emulator, package-reuse, quick-capture, picker, share-sheet, gesture, responsiveness, or visual-review attempts before a new native target signal exists.";
const rerunGate: NativeRerunGate = {
  ...nativeUnblockerReport.rerunGate,
  status: localSignalStatus,
  shouldRepeatBlockedNativeAttempts: localTargetSignalAvailable,
  hasOnlineAdbDevice: onlineAdbDevices.length > 0,
  hasHardwareAcceleratedEmulator,
  reason: localSignalReason,
};
const nativeUnblockerConsistency = {
  statusMatches: rerunGate.status === nativeUnblockerReport.rerunGate.status,
  repeatGateMatches:
    rerunGate.shouldRepeatBlockedNativeAttempts === nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  adbSignalMatches: rerunGate.hasOnlineAdbDevice === nativeUnblockerReport.rerunGate.hasOnlineAdbDevice,
  emulatorSignalMatches:
    rerunGate.hasHardwareAcceleratedEmulator === nativeUnblockerReport.rerunGate.hasHardwareAcceleratedEmulator,
  adbMdnsMatches:
    adbMdnsServicesResult.exitCode === nativeUnblockerReport.adbMdns.exitCode &&
    adbMdnsServices.length === nativeUnblockerReport.adbMdns.discoveredServiceCount &&
    JSON.stringify(adbMdnsServices.map((service) => service.raw)) ===
      JSON.stringify(nativeUnblockerReport.adbMdns.services.map((service) => service.raw)),
  upstreamStatus: nativeUnblockerReport.rerunGate.status,
  localStatus: rerunGate.status,
};
const mirrorsNativeUnblocker = Object.values(nativeUnblockerConsistency)
  .filter((value): value is boolean => typeof value === "boolean")
  .every(Boolean);
const refreshGuidance = mirrorsNativeUnblocker
  ? "The lightweight target signal currently matches the refreshed native-unblocker gate."
  : "Refresh npm run test:native-unblocker and then rerun npm run test:native-target-signal before starting native/manual execution.";
const currentDiagnosticActions = [
  {
    id: "check-native-host-capability",
    action: "Refresh host adb, CPU virtualization, KVM, and emulator acceleration diagnostics while waiting for a native target signal.",
    command: NATIVE_HOST_CAPABILITY_COMMAND,
    evidence: NATIVE_HOST_CAPABILITY_ARTIFACT,
    executableNow: true,
    completionEvidence: false,
  },
  {
    id: "discover-wireless-adb-target",
    action: "Discover wireless adb mDNS services and print guarded pair/connect/historical retry commands for a real Android device.",
    command: WIRELESS_ADB_TARGET_COMMAND,
    evidence: WIRELESS_ADB_TARGET_ARTIFACT,
    executableNow: true,
    completionEvidence: false,
  },
] as const;
const waitEvidenceBoundary = {
  command: NATIVE_TARGET_WAIT_COMMAND,
  evidence: "docs/test-cases/native-target-signal-wait-report.json",
  recommendedWhenBlocked: true,
  completionEvidence: false,
  doesNotLaunchApp: true,
  doesNotRecordManualCaseEvidence: true,
  requiresPostSignalRefresh: true,
} as const;
const unblockSequence = localTargetSignalAvailable
  ? [
      {
        id: "refresh-native-unblocker",
        action: "Refresh the full native unblocker gate now that a target signal is available.",
        command: "npm run test:native-unblocker",
        evidence: NATIVE_UNBLOCKER_REPORT_ARTIFACT,
        executableNow: true,
      },
      {
        id: "confirm-target-signal",
        action: "Confirm the lightweight target-signal report mirrors the refreshed unblocker gate.",
        command: "npm run test:native-target-signal",
        evidence: NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT,
        executableNow: true,
      },
      {
        id: "refresh-native-manual-session-script",
        action: "Regenerate the phase-gated native/manual session helper before using the post-signal gate.",
        command: "npm run test:native-manual-session-script",
        evidence: "docs/test-cases/native-manual-device-session.sh",
        executableNow: true,
      },
      {
        id: "run-native-manual-post-signal-check",
        action: "Run the canonical post-signal native/manual gate refresh before preparing device fixtures.",
        command: "npm run native-manual-post-signal-check",
        evidence: "docs/test-cases/native-manual-session-preflight-report.json",
        executableNow: true,
      },
    ]
  : [
      {
        id: "wait-for-native-target",
        action:
          "Run the bounded native-target wait helper while connecting a real Android device, moving to a KVM-capable host, or providing a stable simulator session.",
        command: NATIVE_TARGET_WAIT_COMMAND,
        evidence: "docs/test-cases/native-target-signal-wait-report.json",
        executableNow: false,
      },
      {
        id: "refresh-target-signal",
        action: "After the bounded wait helper observes a target signal, refresh the lightweight target-signal report.",
        command: "npm run test:native-target-signal",
        evidence: NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT,
        executableNow: false,
      },
      {
        id: "refresh-native-unblocker",
        action: "After a target signal appears, refresh the full native unblocker gate.",
        command: "npm run test:native-unblocker",
        evidence: NATIVE_UNBLOCKER_REPORT_ARTIFACT,
        executableNow: false,
      },
      {
        id: "confirm-target-signal",
        action: "Rerun the lightweight target-signal report and continue only when it mirrors the refreshed unblocker gate.",
        command: "npm run test:native-target-signal",
        evidence: NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT,
        executableNow: false,
      },
      {
        id: "refresh-native-manual-session-script",
        action: "After the refreshed target signal is confirmed, regenerate the phase-gated native/manual session helper.",
        command: "npm run test:native-manual-session-script",
        evidence: "docs/test-cases/native-manual-device-session.sh",
        executableNow: false,
      },
      {
        id: "run-native-manual-post-signal-check",
        action: "Run the canonical post-signal native/manual gate refresh before preparing device fixtures.",
        command: "npm run native-manual-post-signal-check",
        evidence: "docs/test-cases/native-manual-session-preflight-report.json",
        executableNow: false,
      },
    ];

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status: localSignalStatus,
  androidSdk: {
    root: SDK_ROOT,
    rootSource: resolvedSdk.source,
    defaultRoot: DEFAULT_SDK_ROOT,
    adbPath: ADB,
    emulatorPath: EMULATOR,
  },
  mirrorsNativeUnblocker,
  nativeUnblockerConsistency: {
    ...nativeUnblockerConsistency,
    refreshRequired: !mirrorsNativeUnblocker,
    refreshGuidance,
  },
  rerunGate,
  observedSignals: {
    adbCommand: adbDevicesResult.command,
    adbExitCode: adbDevicesResult.exitCode,
    adbSignal: adbDevicesResult.signal,
    onlineAdbDeviceCount: onlineAdbDevices.length,
    adbDevices,
    adbStdoutTail: adbDevicesResult.stdoutTail,
    adbStderrTail: adbDevicesResult.stderrTail,
    adbMdnsCommand: adbMdnsServicesResult.command,
    adbMdnsExitCode: adbMdnsServicesResult.exitCode,
    adbMdnsSignal: adbMdnsServicesResult.signal,
    adbMdnsDiscoveredServiceCount: adbMdnsServices.length,
    adbMdnsServices,
    adbMdnsStdoutTail: adbMdnsServicesResult.stdoutTail,
    adbMdnsStderrTail: adbMdnsServicesResult.stderrTail,
    avdListCommand: avdListResult.command,
    avdListExitCode: avdListResult.exitCode,
    avdListSignal: avdListResult.signal,
    availableAvdNames,
    configuredAvdCount: availableAvdNames.length,
    avdListStdoutTail: avdListResult.stdoutTail,
    avdListStderrTail: avdListResult.stderrTail,
    devKvmExists,
    emulatorAccelCommand: accelCheckResult.command,
    emulatorAccelExitCode: accelCheckResult.exitCode,
    emulatorAccelSignal: accelCheckResult.signal,
    emulatorAccelStdoutTail: accelCheckResult.stdoutTail,
    emulatorAccelStderrTail: accelCheckResult.stderrTail,
    localTargetSignalAvailable,
  },
  nextCommands: localTargetSignalAvailable
    ? [...postSignalVerificationCommands.slice(1)]
    : [
        `Run ${NATIVE_HOST_CAPABILITY_COMMAND} to refresh host adb/KVM/emulator diagnostics; it writes ${NATIVE_HOST_CAPABILITY_ARTIFACT} and is not completion evidence.`,
        `Run ${WIRELESS_ADB_TARGET_COMMAND} to discover wireless adb services; it writes ${WIRELESS_ADB_TARGET_ARTIFACT} and is not completion evidence.`,
        `If the device is already paired, run ${WIRELESS_ADB_CONNECT_COMMAND}.`,
        `If the device shows a pairing code, run ${WIRELESS_ADB_PAIR_COMMAND}; the pair code is redacted from saved reports.`,
        "Do not repeat prior blocked emulator, package-reuse, quick-capture, picker, share-sheet, gesture, responsiveness, or visual-review attempts before a new native target signal exists.",
        "Connect a real Android device or move to a host where /dev/kvm exists and emulator -accel-check succeeds.",
        "Then run npm run test:native-target-signal, npm run test:native-unblocker, npm run test:native-target-signal, npm run test:native-manual-session-script, and npm run native-manual-post-signal-check before preparing device fixtures.",
      ],
  postSignalVerificationCommands,
  currentDiagnosticActions,
  waitEvidenceBoundary,
  unblockSequence,
  completionBoundary: {
    isCompletionEvidence: false,
    launchesApp: false,
    runsPicker: false,
    runsShareSheet: false,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    recordsManualCaseEvidence: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil:
      "A real device or stable simulator target signal is available, post-signal native target gates refresh, native/manual picker, share-sheet, gesture, responsiveness, and visual-review cases run, results are applied from a readiness-accepted completed candidate, and completion audit has zero blockers.",
  },
  limitation:
    "This target-signal check only reads adb and emulator acceleration signals. It does not install or launch the app, run OS pickers, run share sheets, test gestures, or replace native/manual validation.",
};
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);

assert.equal(
  report.status,
  report.observedSignals.localTargetSignalAvailable
    ? "native_target_signal_available"
    : "blocked_until_new_native_target_signal",
  "target signal status must follow the current lightweight adb/KVM probe",
);
assert(
  ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.androidSdk.rootSource),
  "target signal report must record a supported Android SDK root source",
);
assert.equal(report.androidSdk.defaultRoot, DEFAULT_SDK_ROOT, "target signal report must record the default SDK root");
assert.equal(
  report.androidSdk.adbPath,
  path.join(report.androidSdk.root, "platform-tools", "adb"),
  "target signal report adb path must derive from the resolved SDK root",
);
assert.equal(
  report.androidSdk.emulatorPath,
  path.join(report.androidSdk.root, "emulator", "emulator"),
  "target signal report emulator path must derive from the resolved SDK root",
);
assert.equal(
  report.rerunGate.reason,
  report.observedSignals.localTargetSignalAvailable
    ? "A native target signal is currently available, so the native/manual capture sequence can be attempted."
    : "Do not repeat prior blocked emulator, package-reuse, quick-capture, picker, share-sheet, gesture, responsiveness, or visual-review attempts before a new native target signal exists.",
  "target signal reason must follow the current lightweight adb/KVM probe",
);
assert.equal(
  report.nativeUnblockerConsistency.refreshRequired,
  !report.mirrorsNativeUnblocker,
  "target signal report must request a native-unblocker refresh when the upstream gate is stale",
);
assert.equal(report.rerunGate.acceptableNewSignals.length, 3, "target signal check must preserve canonical signal list");
assert(report.rerunGate.acceptableNewSignals.some((signal) => /adb device/.test(signal)), "target signal check must cover adb devices");
assert.equal(
  report.nativeUnblockerConsistency.adbMdnsMatches,
  true,
  "target signal mDNS discovery must mirror native unblocker mDNS discovery",
);
assert.equal(
  report.observedSignals.adbMdnsDiscoveredServiceCount,
  report.observedSignals.adbMdnsServices.length,
  "target signal mDNS discovery count must match parsed services",
);
assert(report.rerunGate.acceptableNewSignals.some((signal) => /\/dev\/kvm|KVM/.test(signal)), "target signal check must cover KVM");
assert(
  report.rerunGate.acceptableNewSignals.some((signal) => /stable simulator/.test(signal)),
  "target signal check must cover stable simulator sessions",
);
assert(
  Array.isArray(report.observedSignals.availableAvdNames) &&
    report.observedSignals.configuredAvdCount === report.observedSignals.availableAvdNames.length,
  "target signal report must expose configured AVD names without treating them as availability",
);
assert.equal(
  report.observedSignals.localTargetSignalAvailable,
  report.observedSignals.onlineAdbDeviceCount > 0 ||
    (report.observedSignals.devKvmExists && report.observedSignals.emulatorAccelExitCode === 0),
  "configured AVD presence alone must not count as a native target signal",
);
assert.equal(
  report.unblockSequence.length,
  report.observedSignals.localTargetSignalAvailable ? 4 : 6,
  "target signal report must expose the target wait/refresh steps plus the post-signal session gate",
);
assert.equal(
  report.unblockSequence[0].id,
  report.observedSignals.localTargetSignalAvailable ? "refresh-native-unblocker" : "wait-for-native-target",
  "target signal unblock sequence must start with the current required action",
);
assert(
  report.unblockSequence.every((step) => step.evidence && typeof step.executableNow === "boolean"),
  "target signal unblock sequence must expose evidence and executable-now state for every step",
);
assert.deepEqual(
  report.currentDiagnosticActions,
  currentDiagnosticActions,
  "target signal report must expose host capability diagnostics as the current executable non-completion action",
);
assert(
  report.currentDiagnosticActions.every((action) => action.executableNow && action.completionEvidence === false),
  "target signal current diagnostic actions must stay executable but not completion evidence",
);
assert.deepEqual(
  report.waitEvidenceBoundary,
  waitEvidenceBoundary,
  "target signal report must keep bounded wait evidence separate from native/manual completion evidence",
);
assert(
  report.unblockSequence.some((step) => step.command === "npm run test:native-manual-session-script") &&
    report.unblockSequence.some((step) => step.command === "npm run native-manual-post-signal-check"),
  "target signal unblock sequence must expose the session helper refresh and post-signal native/manual gate",
);
assert(
  report.observedSignals.localTargetSignalAvailable
    ? report.unblockSequence.every((step) => step.executableNow)
    : report.unblockSequence.every((step) => !step.executableNow),
  "target signal unblock sequence executable flags must follow target availability",
);
assert.equal(report.completionBoundary.isCompletionEvidence, false, "target signal check must not be completion evidence");
assert.equal(report.completionBoundary.executesNativeManualCases, false, "target signal check must not execute native/manual cases");
assert.equal(report.completionBoundary.collectsNativeEvidence, false, "target signal check must not collect native evidence");
assert.equal(
  report.completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "target signal check must not create or apply completed candidates",
);
assert.equal(report.completionBoundary.editsLiveManualResults, false, "target signal check must not edit live manual results");
assert.equal(
  report.completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "target signal check must require final zero-blocker completion audit",
);
assert(
  /real device or stable simulator/.test(report.completionBoundary.blockedUntil) &&
    /completion audit has zero blockers/.test(report.completionBoundary.blockedUntil),
  "target signal completion boundary must preserve native/manual execution and final audit requirements",
);
assert(/does not install or launch the app/.test(report.limitation), "target signal limitation must keep app execution gap explicit");
assert.deepEqual(
  report.rerunGate.acceptableNewSignals,
  nativeUnblockerReport.rerunGate.acceptableNewSignals,
  "target signal check must mirror native unblocker acceptable signals",
);
const nativeTargetSignalMarkdown = [
  "# Native Target Signal",
  "",
  `Generated: ${report.generatedAt}`,
  "",
  `This file is generated by \`npm run test:native-target-signal\` from the same data written to \`${NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT}\`. It only checks local target signals; it is not completion evidence.`,
  "",
  "## Current Signal",
  "",
  `- Status: ${report.status}`,
  `- Mirrors native unblocker: ${report.mirrorsNativeUnblocker}`,
  `- Upstream native-unblocker status: ${report.nativeUnblockerConsistency.upstreamStatus}`,
  `- Local target-signal status: ${report.nativeUnblockerConsistency.localStatus}`,
  `- Refresh native unblocker required: ${report.nativeUnblockerConsistency.refreshRequired}`,
  `- Native rerun gate: ${report.rerunGate.status}`,
  `- Repeat blocked native attempts: ${report.rerunGate.shouldRepeatBlockedNativeAttempts}`,
  `- Reason: ${report.rerunGate.reason}`,
  `- Refresh guidance: ${report.nativeUnblockerConsistency.refreshGuidance}`,
  "",
  "## Observed Signals",
  "",
  `- Online adb devices: ${report.observedSignals.onlineAdbDeviceCount}`,
  `- Wireless adb mDNS services: ${report.observedSignals.adbMdnsDiscoveredServiceCount}`,
  `- Configured AVDs: ${report.observedSignals.configuredAvdCount}`,
  `- /dev/kvm exists: ${report.observedSignals.devKvmExists}`,
  `- Emulator accel exit code: ${report.observedSignals.emulatorAccelExitCode}`,
  `- Local target signal available: ${report.observedSignals.localTargetSignalAvailable}`,
  "",
  "Wireless adb mDNS services:",
  "",
  formatMarkdownList(report.observedSignals.adbMdnsServices.map((service) => service.raw)),
  "",
  "Configured AVD names:",
  "",
  formatMarkdownList(report.observedSignals.availableAvdNames),
  "",
  "## Native Unblocker Consistency",
  "",
  `- Status matches: ${report.nativeUnblockerConsistency.statusMatches}`,
  `- Repeat gate matches: ${report.nativeUnblockerConsistency.repeatGateMatches}`,
  `- adb signal matches: ${report.nativeUnblockerConsistency.adbSignalMatches}`,
  `- adb mDNS discovery matches: ${report.nativeUnblockerConsistency.adbMdnsMatches}`,
  `- Emulator signal matches: ${report.nativeUnblockerConsistency.emulatorSignalMatches}`,
  `- Refresh required: ${report.nativeUnblockerConsistency.refreshRequired}`,
  `- Guidance: ${report.nativeUnblockerConsistency.refreshGuidance}`,
  "",
  "## Acceptable New Native Target Signals",
  "",
  "Acceptable new native target signals:",
  "",
  formatMarkdownList(report.rerunGate.acceptableNewSignals),
  "",
  "## Next Commands",
  "",
  formatMarkdownCommands(report.nextCommands),
  "",
  "## Verification Commands After A New Signal",
  "",
  "Run this complete sequence after a fresh native target signal appears. These commands match the completion audit's native/manual gate sequence and remain required even when the current lightweight check is blocked.",
  "",
  formatMarkdownCommands(report.postSignalVerificationCommands),
  "",
  "## Optional Continuous Capture",
  "",
  `- Command: \`${nativeManualResultArtifactCommands.sessionCaptureContinuous}\``,
  "- Use this only after the matching filtered dry run and preflight command set is known to be safe to run without per-capture prompts.",
  "- The post-signal verification sequence keeps interactive capture as the default path.",
  "",
  "## Current Diagnostic Actions",
  "",
  ...report.currentDiagnosticActions.flatMap((action) => [
    `- ${action.id}: executableNow=${action.executableNow}; completionEvidence=${action.completionEvidence}`,
    `  - Action: ${action.action}`,
    `  - Command: \`${action.command}\``,
    `  - Evidence: \`${action.evidence}\``,
  ]),
  "",
  "## Wait Evidence Boundary",
  "",
  `- Command: \`${report.waitEvidenceBoundary.command}\``,
  `- Evidence: \`${report.waitEvidenceBoundary.evidence}\``,
  `- Recommended when blocked: ${report.waitEvidenceBoundary.recommendedWhenBlocked}`,
  `- Completion evidence: ${report.waitEvidenceBoundary.completionEvidence}`,
  `- Does not launch app: ${report.waitEvidenceBoundary.doesNotLaunchApp}`,
  `- Does not record manual case evidence: ${report.waitEvidenceBoundary.doesNotRecordManualCaseEvidence}`,
  `- Requires post-signal refresh: ${report.waitEvidenceBoundary.requiresPostSignalRefresh}`,
  "",
  "## Unblock Sequence",
  "",
  "The rows below describe the ordered gate sequence. When the current status is blocked, `executableNow=false` means the step is not usable as completion evidence yet; use the wait and diagnostic commands above only to watch for a new target signal.",
  "",
  ...report.unblockSequence.flatMap((step) => [
    `- ${step.id}: executableNow=${step.executableNow}`,
    `  - Action: ${step.action}`,
    `  - Command: \`${step.command}\``,
    `  - Evidence: \`${step.evidence}\``,
  ]),
  "",
  "## Completion Boundary",
  "",
  "- This target-signal check does not install or launch the app.",
  "- It does not run native pickers, share sheets, gestures, responsiveness checks, or visual review.",
  "- Completion still requires real device or stable simulator evidence, completed notes, readiness, apply, and a zero-blocker completion audit.",
  `- Blocked until: ${report.completionBoundary.blockedUntil}`,
  `- Canonical JSON report: \`${NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT}\``,
  `- Generated Markdown signal: \`${NATIVE_TARGET_SIGNAL_MARKDOWN_ARTIFACT}\``,
  `- Upstream gate source: \`${NATIVE_UNBLOCKER_REPORT_ARTIFACT}\``,
  `- Limitation: ${report.limitation}`,
  "",
].join("\n");
assert(
  nativeTargetSignalMarkdown.includes("# Native Target Signal") &&
    nativeTargetSignalMarkdown.includes("## Current Signal") &&
    nativeTargetSignalMarkdown.includes("## Native Unblocker Consistency") &&
    nativeTargetSignalMarkdown.includes("## Acceptable New Native Target Signals") &&
    nativeTargetSignalMarkdown.includes("## Next Commands") &&
    nativeTargetSignalMarkdown.includes("## Optional Continuous Capture") &&
    nativeTargetSignalMarkdown.includes("## Current Diagnostic Actions") &&
    nativeTargetSignalMarkdown.includes("## Wait Evidence Boundary") &&
    nativeTargetSignalMarkdown.includes("## Unblock Sequence") &&
    nativeTargetSignalMarkdown.includes("## Completion Boundary"),
  "native target signal markdown must expose signal, acceptable targets, next commands, and completion boundary sections",
);
assert(
  nativeTargetSignalMarkdown.includes(`Native rerun gate: ${report.rerunGate.status}`) &&
    nativeTargetSignalMarkdown.includes(`Repeat blocked native attempts: ${report.rerunGate.shouldRepeatBlockedNativeAttempts}`) &&
    nativeTargetSignalMarkdown.includes(`Refresh native unblocker required: ${report.nativeUnblockerConsistency.refreshRequired}`) &&
    nativeTargetSignalMarkdown.includes(`Configured AVDs: ${report.observedSignals.configuredAvdCount}`) &&
    nativeTargetSignalMarkdown.includes("not completion evidence"),
  "native target signal markdown must preserve rerun and completion boundaries",
);
assert(
  report.rerunGate.acceptableNewSignals.every((signal) => nativeTargetSignalMarkdown.includes(signal)),
  "native target signal markdown must include every acceptable new native target signal",
);
assert(
  report.nextCommands.every((command) => nativeTargetSignalMarkdown.includes(command)),
  "native target signal markdown must include every next command",
);
assert(
  postSignalVerificationCommands.every((command) => nativeTargetSignalMarkdown.includes(`- \`${command}\``)),
  "native target signal markdown must include every post-signal verification command",
);
assert(
  nativeTargetSignalMarkdown.includes(nativeManualResultArtifactCommands.sessionCaptureContinuous) &&
    nativeTargetSignalMarkdown.includes("The post-signal verification sequence keeps interactive capture as the default path."),
  "native target signal markdown must expose optional continuous capture without making it the default post-signal sequence",
);
assert(
  report.rerunGate.shouldRepeatBlockedNativeAttempts ||
    (report.nextCommands[0].includes(NATIVE_HOST_CAPABILITY_COMMAND) &&
      report.nextCommands[0].includes(NATIVE_HOST_CAPABILITY_ARTIFACT) &&
      nativeTargetSignalMarkdown.includes(NATIVE_HOST_CAPABILITY_COMMAND) &&
      nativeTargetSignalMarkdown.includes(NATIVE_HOST_CAPABILITY_ARTIFACT)),
  "blocked native target signal guidance must expose host capability diagnostics as non-completion evidence",
);
assert(
  report.rerunGate.shouldRepeatBlockedNativeAttempts ||
    (report.nextCommands.some((command) => command.includes(WIRELESS_ADB_TARGET_COMMAND)) &&
      report.nextCommands.some((command) => command.includes(WIRELESS_ADB_CONNECT_COMMAND)) &&
      report.nextCommands.some((command) => command.includes(WIRELESS_ADB_PAIR_COMMAND)) &&
      nativeTargetSignalMarkdown.includes(WIRELESS_ADB_TARGET_COMMAND) &&
      nativeTargetSignalMarkdown.includes(WIRELESS_ADB_TARGET_ARTIFACT)),
  "blocked native target signal guidance must expose wireless adb discovery and guarded pair/connect/historical retry commands",
);
assert(
  report.currentDiagnosticActions.every(
    (action) =>
      nativeTargetSignalMarkdown.includes(
        `- ${action.id}: executableNow=${action.executableNow}; completionEvidence=${action.completionEvidence}`,
      ) &&
      nativeTargetSignalMarkdown.includes(`  - Command: \`${action.command}\``) &&
      nativeTargetSignalMarkdown.includes(`  - Evidence: \`${action.evidence}\``),
  ),
  "native target signal markdown must include every current diagnostic action",
);
assert(
  nativeTargetSignalMarkdown.includes(`- Command: \`${report.waitEvidenceBoundary.command}\``) &&
    nativeTargetSignalMarkdown.includes(`- Evidence: \`${report.waitEvidenceBoundary.evidence}\``) &&
    nativeTargetSignalMarkdown.includes(`- Completion evidence: ${report.waitEvidenceBoundary.completionEvidence}`) &&
    nativeTargetSignalMarkdown.includes(`- Requires post-signal refresh: ${report.waitEvidenceBoundary.requiresPostSignalRefresh}`),
  "native target signal markdown must include the wait evidence boundary",
);
assert(
  report.unblockSequence.every(
    (step) =>
      nativeTargetSignalMarkdown.includes(`- ${step.id}: executableNow=${step.executableNow}`) &&
      nativeTargetSignalMarkdown.includes(`  - Command: \`${step.command}\``) &&
      nativeTargetSignalMarkdown.includes(`  - Evidence: \`${step.evidence}\``),
  ),
  "native target signal markdown must include every structured unblock step",
);
assert(
  report.rerunGate.shouldRepeatBlockedNativeAttempts
    ? report.nextCommands.includes(nativeManualResultArtifactCommands.completedCandidateInit) &&
        report.nextCommands.includes(nativeManualResultArtifactCommands.completedCandidateReadiness) &&
        report.nextCommands.includes(nativeManualResultArtifactCommands.completedCandidateApply)
    : report.nextCommands.every((command) => !command.includes(nativeManualResultArtifacts.completedCandidate)),
  "native target signal next commands must include completed-candidate finalization only when a native target signal is available",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(MARKDOWN_OUTPUT_PATH, `${nativeTargetSignalMarkdown}\n`);
console.log(`Native target signal check generated: ${report.status}.`);
