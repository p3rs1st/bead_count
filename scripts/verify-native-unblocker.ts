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

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-unblocker-report.json");
const MARKDOWN_OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-target-gate.md");
const NATIVE_UNBLOCKER_REPORT_ARTIFACT = "docs/test-cases/native-unblocker-report.json";
const NATIVE_TARGET_GATE_ARTIFACT = "docs/test-cases/native-target-gate.md";
const NATIVE_READINESS_REPORT_ARTIFACT = "docs/test-cases/native-readiness-report.json";
const NATIVE_MANUAL_HANDOFF_ARTIFACT = "docs/test-cases/native-manual-handoff.md";
const NATIVE_HOST_CAPABILITY_ARTIFACT = "docs/test-cases/native-host-capability-report.json";
const NATIVE_HOST_CAPABILITY_COMMAND = "npm run test:native-host-capability";
const WIRELESS_ADB_TARGET_ARTIFACT = "docs/test-cases/wireless-adb-target-report.json";
const WIRELESS_ADB_TARGET_COMMAND = "npm run test:wireless-adb-target";
const NATIVE_TARGET_WAIT_COMMAND =
  "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait";
const DEFAULT_SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const resolveSdkRoot = () => {
  if (process.env.ANDROID_SDK_ROOT) {
    return { root: process.env.ANDROID_SDK_ROOT, source: "ANDROID_SDK_ROOT" as const };
  }
  if (process.env.ANDROID_HOME) {
    return { root: process.env.ANDROID_HOME, source: "ANDROID_HOME" as const };
  }
  return { root: DEFAULT_SDK_ROOT, source: "default" as const };
};
const resolvedSdk = resolveSdkRoot();
const SDK_ROOT = resolvedSdk.root;
const ADB = path.join(SDK_ROOT, "platform-tools", "adb");
const EMULATOR = path.join(SDK_ROOT, "emulator", "emulator");
const AVDMANAGER = path.join(SDK_ROOT, "cmdline-tools", "latest", "bin", "avdmanager");
const NATIVE_LAUNCH_REPORT = path.join(ARTIFACT_DIR, "native-launch-attempt-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-native-unblocker.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "docs/test-cases/native-launch-attempt-report.json",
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

const readJsonIfExists = <T>(filePath: string): T | undefined =>
  existsSync(filePath) ? (JSON.parse(readFileSync(filePath, "utf8")) as T) : undefined;
const commandPath = (name: string) =>
  (process.env.PATH ?? "")
    .split(path.delimiter)
    .filter(Boolean)
    .map((directory: string) => path.join(directory, name))
    .find((candidatePath: string) => existsSync(candidatePath));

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
  stdoutTail
    .map((line) => line.match(/^\s*Name:\s*(.+)$/)?.[1]?.trim())
    .filter((name): name is string => Boolean(name));
const formatMarkdownList = (items: readonly string[], empty = "None") =>
  items.length ? items.map((item) => `- ${item}`).join("\n") : `- ${empty}`;
const formatMarkdownCommands = (commands: readonly string[], empty = "None") =>
  commands.length ? commands.map((command) => `- \`${command}\``).join("\n") : `- ${empty}`;

type NativeLaunchReport = {
  headlessPersistedUiProbeAttempt?: {
    packageEvidence: {
      packagePersistedBeforeInstall: boolean;
      skippedInstallBecausePackageAlreadyPresent: boolean;
    };
    launchEvidence: {
      exitCode: number;
      errorType: string;
      appPidFound: boolean;
    };
    uiEvidence: {
      fallbackHomeVisible: boolean;
      mainActivityVisible: boolean;
      result: string;
    };
  };
  headlessQuickUiCaptureAttempt?: {
    bootEvidence: {
      sysBootCompletedReached: boolean;
    };
    installEvidence: {
      pushedApk: boolean;
      installCompleted: boolean;
      exitCode: number;
    };
    launchEvidence: {
      exitCode: number;
      status: string;
      activity: string;
    };
    uiEvidence: {
      screenshotBytes: number;
      mostlyDark: boolean;
      result: string;
    };
  };
};

const adbDevicesResult = runCommand(ADB, ["devices", "-l"]);
const adbMdnsServicesResult = runCommand(ADB, ["mdns", "services"]);
const adbOnPath = Boolean(commandPath("adb"));
const avdListResult = runCommand(AVDMANAGER, ["list", "avd"], 30000);
const accelCheckResult = runCommand(EMULATOR, ["-accel-check"]);
const adbDevices = parseAdbDevices(adbDevicesResult.stdoutTail);
const adbMdnsServices = parseMdnsServices(adbMdnsServicesResult.stdoutTail);
const onlineAdbDevices = adbDevices.filter((device) => device.state === "device");
const avdNames = parseAvdNames(avdListResult.stdoutTail);
const nativeLaunchReport = readJsonIfExists<NativeLaunchReport>(NATIVE_LAUNCH_REPORT);

const packageReuseEvidence = nativeLaunchReport?.headlessPersistedUiProbeAttempt;
const quickCaptureEvidence = nativeLaunchReport?.headlessQuickUiCaptureAttempt;
const kvmUnavailable = !existsSync("/dev/kvm") || /KVM requires a CPU that supports vmx or svm/.test(
  [...accelCheckResult.stdoutTail, ...accelCheckResult.stderrTail].join("\n"),
);
const hardwareAcceleratedEmulatorAvailable = existsSync("/dev/kvm") && accelCheckResult.exitCode === 0;
const realOrStableDeviceAvailable = onlineAdbDevices.length > 0;
const reuseInstalledPackageAlreadyFailed = Boolean(
  packageReuseEvidence?.packageEvidence.packagePersistedBeforeInstall &&
    packageReuseEvidence.packageEvidence.skippedInstallBecausePackageAlreadyPresent &&
    packageReuseEvidence.launchEvidence.exitCode !== 0 &&
    packageReuseEvidence.uiEvidence.fallbackHomeVisible &&
    !packageReuseEvidence.uiEvidence.mainActivityVisible,
);
const quickCaptureStillNotUsable = Boolean(
  quickCaptureEvidence?.bootEvidence.sysBootCompletedReached &&
    quickCaptureEvidence.installEvidence.pushedApk &&
    !quickCaptureEvidence.installEvidence.installCompleted &&
    quickCaptureEvidence.launchEvidence.exitCode === 0 &&
    quickCaptureEvidence.launchEvidence.status === "ok" &&
    quickCaptureEvidence.uiEvidence.screenshotBytes > 1024 &&
    quickCaptureEvidence.uiEvidence.mostlyDark,
);
const localUnblockerAvailable = realOrStableDeviceAvailable || hardwareAcceleratedEmulatorAvailable;
const rerunGate = {
  status: localUnblockerAvailable ? "native_target_signal_available" : "blocked_until_new_native_target_signal",
  shouldRepeatBlockedNativeAttempts: localUnblockerAvailable,
  hasOnlineAdbDevice: onlineAdbDevices.length > 0,
  hasHardwareAcceleratedEmulator: hardwareAcceleratedEmulatorAvailable,
  acceptableNewSignals: [
    "An adb device reports state=device and can launch the app UI.",
    "The host exposes /dev/kvm and emulator -accel-check succeeds.",
    "A stable simulator session can launch the app UI and collect native picker, share-sheet, gesture, responsiveness, and visual artifacts.",
  ],
  reason: localUnblockerAvailable
    ? "A native target signal is currently available, so the native/manual capture sequence can be attempted."
    : "Do not repeat prior blocked emulator, package-reuse, quick-capture, picker, share-sheet, gesture, responsiveness, or visual-review attempts before a new native target signal exists.",
};
const verificationCommandsAfterNewSignal = [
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
];
const afterTargetSignalActions = [
  {
    id: "refresh-target-signal",
    command: "npm run test:native-target-signal",
    evidence: "docs/test-cases/native-target-signal-report.json",
    executableNow: localUnblockerAvailable,
  },
  {
    id: "refresh-native-unblocker",
    command: "npm run test:native-unblocker",
    evidence: NATIVE_UNBLOCKER_REPORT_ARTIFACT,
    executableNow: localUnblockerAvailable,
  },
  {
    id: "confirm-target-signal",
    command: "npm run test:native-target-signal",
    evidence: "docs/test-cases/native-target-signal-report.json",
    executableNow: localUnblockerAvailable,
  },
  {
    id: "refresh-native-manual-session-script",
    command: "npm run test:native-manual-session-script",
    evidence: "docs/test-cases/native-manual-device-session.sh",
    executableNow: localUnblockerAvailable,
  },
  {
    id: "run-native-manual-post-signal-check",
    command: "npm run native-manual-post-signal-check",
    evidence: "docs/test-cases/native-manual-session-preflight-report.json",
    executableNow: localUnblockerAvailable,
  },
];
const completionBoundary = {
  isCompletionEvidence: false,
  diagnosticOnly: true,
  launchesApp: false,
  runsPicker: false,
  runsShareSheet: false,
  testsGestures: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  recordsManualCaseEvidence: false,
  appliesManualResults: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "A real device or stable simulator target signal is available, native/manual picker, share-sheet, gesture, responsiveness, and visual-review cases are executed, results are applied from a readiness-accepted completed candidate, and completion audit has zero blockers.",
};

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  currentEnvironment: {
    androidSdkRoot: SDK_ROOT,
    androidSdkRootSource: resolvedSdk.source,
    defaultAndroidSdkRoot: DEFAULT_SDK_ROOT,
    adbExists: existsSync(ADB),
    adbOnPath,
    recommendedAdbCommand: ADB,
    emulatorExists: existsSync(EMULATOR),
    avdmanagerExists: existsSync(AVDMANAGER),
    devKvmExists: existsSync("/dev/kvm"),
  },
  adb: {
    command: adbDevicesResult.command,
    exitCode: adbDevicesResult.exitCode,
    devices: adbDevices,
    onlineDeviceCount: onlineAdbDevices.length,
    realOrStableDeviceAvailable,
    stdoutTail: adbDevicesResult.stdoutTail,
    stderrTail: adbDevicesResult.stderrTail,
  },
  adbMdns: {
    command: adbMdnsServicesResult.command,
    exitCode: adbMdnsServicesResult.exitCode,
    signal: adbMdnsServicesResult.signal,
    discoveredServiceCount: adbMdnsServices.length,
    services: adbMdnsServices,
    stdoutTail: adbMdnsServicesResult.stdoutTail,
    stderrTail: adbMdnsServicesResult.stderrTail,
    completionEvidence: false,
  },
  avd: {
    command: avdListResult.command,
    exitCode: avdListResult.exitCode,
    names: avdNames,
    configuredAvdCount: avdNames.length,
    stdoutTail: avdListResult.stdoutTail,
    stderrTail: avdListResult.stderrTail,
  },
  acceleration: {
    command: accelCheckResult.command,
    exitCode: accelCheckResult.exitCode,
    kvmUnavailable,
    hardwareAcceleratedEmulatorAvailable,
    stdoutTail: accelCheckResult.stdoutTail,
    stderrTail: accelCheckResult.stderrTail,
  },
  priorRuntimeEvidence: {
    packageReuseAlreadyTriedAndBlocked: reuseInstalledPackageAlreadyFailed,
    packageReuseResult: packageReuseEvidence?.uiEvidence.result ?? "missing",
    quickCaptureAlreadyTriedAndBlocked: quickCaptureStillNotUsable,
    quickCaptureResult: quickCaptureEvidence?.uiEvidence.result ?? "missing",
  },
  rerunGate,
  assessment: {
    localUnblockerAvailable,
    result: localUnblockerAvailable
      ? "native_target_available_manual_validation_can_start"
      : "no_current_local_native_unblocker_available",
    reason: localUnblockerAvailable
      ? "At least one adb device is online or the emulator reports hardware acceleration."
      : "No adb device is online, /dev/kvm is unavailable, emulator acceleration check fails, and prior persisted-package plus quick-capture probes did not produce usable app UI.",
  },
  afterTargetSignalActions,
  verificationCommandsAfterNewSignal,
  completionBoundary,
  nextActions: localUnblockerAvailable
    ? [
        "Run the optimized Android APK or Expo app on the available native target.",
        `For host adb/KVM/emulator diagnostics, run ${NATIVE_HOST_CAPABILITY_COMMAND}; it writes ${NATIVE_HOST_CAPABILITY_ARTIFACT} and is not completion evidence.`,
        `Refresh npm run test:native-readiness and use ${NATIVE_READINESS_REPORT_ARTIFACT} nativeManualCaseNextSteps for the per-case CASE_ID/CAPTURE_LABEL commands.`,
        `Refresh npm run test:native-manual-handoff and use ${NATIVE_MANUAL_HANDOFF_ARTIFACT} Case Next Steps for the connected-device handoff table.`,
        "Execute docs/test-cases/manual-native-plan.json.",
        `Record native picker, share-sheet, gesture, responsiveness, and visual evidence in ${nativeManualResultArtifacts.completedCandidate}, then run readiness and apply so the helper writes ${nativeManualResultArtifacts.liveResults}.`,
      ]
    : [
        `Use ${ADB} directly if adb is not on PATH.`,
        "Use a host with hardware virtualization/KVM or connect a real Android device.",
        `For host adb/KVM/emulator diagnostics, run ${NATIVE_HOST_CAPABILITY_COMMAND}; it writes ${NATIVE_HOST_CAPABILITY_ARTIFACT} and is not completion evidence.`,
        `For wireless adb discovery and guarded pair/connect/historical retry commands, run ${WIRELESS_ADB_TARGET_COMMAND}; it writes ${WIRELESS_ADB_TARGET_ARTIFACT} and is not completion evidence.`,
        `While waiting for the target, run ${NATIVE_TARGET_WAIT_COMMAND}; it writes docs/test-cases/native-target-signal-wait-report.json and is not completion evidence.`,
        "After a new native target signal, run npm run test:native-target-signal, npm run test:native-unblocker, npm run test:native-target-signal, npm run test:native-manual-session-script, and npm run native-manual-post-signal-check before preparing device fixtures.",
        `Then refresh npm run test:native-readiness and use ${NATIVE_READINESS_REPORT_ARTIFACT} nativeManualCaseNextSteps for the per-case CASE_ID/CAPTURE_LABEL commands.`,
        `Then refresh npm run test:native-manual-handoff and use ${NATIVE_MANUAL_HANDOFF_ARTIFACT} Case Next Steps for the connected-device handoff table.`,
        "Then run the native/manual cases in docs/test-cases/manual-native-plan.json.",
        `Then record native picker, share-sheet, gesture, responsiveness, and visual evidence in ${nativeManualResultArtifacts.completedCandidate}, then run readiness and apply so the helper writes ${nativeManualResultArtifacts.liveResults}.`,
        "Re-run npm run test:native-unblocker, npm run test:manual-plan, and npm run test:completion-audit after applying the completed candidate.",
      ],
  limitation:
    "This is a lightweight native unblocker assessment. It does not launch the app, run OS pickers, run share sheets, test gestures, or replace manual/native validation.",
};
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);

assert.equal(report.currentEnvironment.adbExists, true, "adb must exist for native unblocker assessment");
assert(
  ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.currentEnvironment.androidSdkRootSource),
  "native unblocker assessment must record the Android SDK root source",
);
assert.equal(
  report.currentEnvironment.defaultAndroidSdkRoot,
  DEFAULT_SDK_ROOT,
  "native unblocker assessment must record the default Android SDK root",
);
assert(
  report.currentEnvironment.recommendedAdbCommand.endsWith("/platform-tools/adb"),
  "native unblocker assessment must expose the configured adb command",
);
assert.equal(report.currentEnvironment.emulatorExists, true, "emulator must exist for native unblocker assessment");
assert.equal(report.currentEnvironment.avdmanagerExists, true, "avdmanager must exist for native unblocker assessment");
assert.equal(report.adbMdns.completionEvidence, false, "adb mDNS discovery must not be completion evidence");
assert(Array.isArray(report.adbMdns.services), "adb mDNS discovery must expose parsed services");
assert.equal(
  report.adbMdns.discoveredServiceCount,
  report.adbMdns.services.length,
  "adb mDNS discovery count must match parsed service rows",
);
assert(report.avd.configuredAvdCount >= 1, "native unblocker assessment must see at least one configured AVD");
assert.equal(
  report.priorRuntimeEvidence.packageReuseAlreadyTriedAndBlocked,
  true,
  "native unblocker assessment expects persisted package reuse blocker evidence",
);
assert.equal(
  report.priorRuntimeEvidence.quickCaptureAlreadyTriedAndBlocked,
  true,
  "native unblocker assessment expects quick UI capture blocker evidence",
);
assert(
  /does not launch the app/.test(report.limitation),
  "native unblocker limitation must keep runtime gap explicit",
);
assert.equal(report.completionBoundary.isCompletionEvidence, false, "native unblocker must not be completion evidence");
assert.equal(report.completionBoundary.diagnosticOnly, true, "native unblocker must remain diagnostic only");
assert.equal(report.completionBoundary.launchesApp, false, "native unblocker must not claim app launch");
assert.equal(report.completionBoundary.executesNativeManualCases, false, "native unblocker must not execute native/manual cases");
assert.equal(report.completionBoundary.collectsNativeEvidence, false, "native unblocker must not collect native evidence");
assert.equal(
  report.completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "native unblocker must not create or apply completed candidates",
);
assert.equal(report.completionBoundary.editsLiveManualResults, false, "native unblocker must not edit live manual results");
assert.equal(report.completionBoundary.recordsManualCaseEvidence, false, "native unblocker must not record manual case evidence");
assert.equal(
  report.completionBoundary.requiresRealNativeManualEvidence,
  true,
  "native unblocker must require real native/manual evidence before completion",
);
assert.equal(
  report.completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "native unblocker must require final zero-blocker completion audit",
);
assert(
  /completion audit has zero blockers/.test(report.completionBoundary.blockedUntil),
  "native unblocker completion boundary must point to the zero-blocker audit",
);
assert.equal(
  report.rerunGate.shouldRepeatBlockedNativeAttempts,
  report.assessment.localUnblockerAvailable,
  "native unblocker rerun gate must follow current target availability",
);
assert.equal(
  report.rerunGate.status,
  report.assessment.localUnblockerAvailable ? "native_target_signal_available" : "blocked_until_new_native_target_signal",
  "native unblocker rerun gate status must follow current target availability",
);
assert(
  report.assessment.localUnblockerAvailable
    ? /native\/manual capture sequence can be attempted/.test(report.rerunGate.reason)
    : /Do not repeat prior blocked/.test(report.rerunGate.reason),
  "native unblocker rerun gate must explain the current rerun boundary",
);
assert(
  report.nextActions.some((action) => action.includes(NATIVE_READINESS_REPORT_ARTIFACT) && action.includes("nativeManualCaseNextSteps")) &&
    report.nextActions.some((action) => action.includes(NATIVE_MANUAL_HANDOFF_ARTIFACT) && action.includes("Case Next Steps")) &&
    (report.rerunGate.shouldRepeatBlockedNativeAttempts ||
      report.nextActions.some(
        (action) => action.includes(WIRELESS_ADB_TARGET_COMMAND) && action.includes(WIRELESS_ADB_TARGET_ARTIFACT),
      )),
  "native unblocker next actions must point to the per-case native/manual command sources",
);
assert(
  report.nextActions.every(
    (action) => action !== `Record native picker, share-sheet, gesture, responsiveness, and visual evidence in ${nativeManualResultArtifacts.liveResults}.`,
  ) &&
    report.nextActions.some(
      (action) =>
        action.includes(nativeManualResultArtifacts.completedCandidate) &&
        action.includes("readiness and apply") &&
        action.includes(`helper writes ${nativeManualResultArtifacts.liveResults}`),
    ),
  "native unblocker next actions must route result entry through the completed candidate and apply helper",
);
assert.deepEqual(
  report.verificationCommandsAfterNewSignal.slice(0, 5),
  [
    "npm run test:native-target-signal",
    "npm run test:native-unblocker",
    "npm run test:native-target-signal",
    "npm run test:native-manual-session-script",
    "npm run native-manual-post-signal-check",
  ],
  "native unblocker report must expose the machine-readable post-signal verification entry sequence",
);
assert(
  report.afterTargetSignalActions.every((action) => action.executableNow === report.assessment.localUnblockerAvailable),
  "native unblocker post-signal action executable flags must mirror local target availability",
);
assert(
  report.afterTargetSignalActions.every((action) => report.verificationCommandsAfterNewSignal.includes(action.command)),
  "native unblocker structured post-signal actions must be present in the full verification command sequence",
);
const nativeTargetGateMarkdown = [
  "# Native Target Gate",
  "",
  `Generated: ${report.generatedAt}`,
  "",
  `This file is generated by \`npm run test:native-unblocker\` from the same data written to \`${NATIVE_UNBLOCKER_REPORT_ARTIFACT}\`. It decides whether native/manual execution may continue; it is not completion evidence.`,
  "",
  "## Current Gate",
  "",
  `- Assessment: ${report.assessment.result}`,
  `- Local unblocker available: ${report.assessment.localUnblockerAvailable}`,
  `- Native rerun gate: ${report.rerunGate.status}`,
  `- Repeat blocked native attempts: ${report.rerunGate.shouldRepeatBlockedNativeAttempts}`,
  `- Reason: ${report.rerunGate.reason}`,
  "",
  "## Environment Signals",
  "",
  `- Android SDK root: \`${report.currentEnvironment.androidSdkRoot}\``,
  `- Recommended adb command: \`${report.currentEnvironment.recommendedAdbCommand}\``,
  `- adb on PATH: ${report.currentEnvironment.adbOnPath}`,
  `- Online adb devices: ${report.adb.onlineDeviceCount}`,
  `- Wireless adb mDNS services: ${report.adbMdns.discoveredServiceCount}`,
  `- /dev/kvm exists: ${report.currentEnvironment.devKvmExists}`,
  `- Hardware-accelerated emulator available: ${report.acceleration.hardwareAcceleratedEmulatorAvailable}`,
  `- KVM unavailable: ${report.acceleration.kvmUnavailable}`,
  `- Configured AVDs: ${report.avd.configuredAvdCount}`,
  formatMarkdownList(report.avd.names),
  "",
  "Wireless adb mDNS services:",
  "",
  formatMarkdownList(report.adbMdns.services.map((service) => service.raw)),
  "",
  "## Prior Blocked Native Attempts",
  "",
  `- Persisted package reuse already blocked: ${report.priorRuntimeEvidence.packageReuseAlreadyTriedAndBlocked}`,
  `- Persisted package reuse result: ${report.priorRuntimeEvidence.packageReuseResult}`,
  `- Quick UI capture already blocked: ${report.priorRuntimeEvidence.quickCaptureAlreadyTriedAndBlocked}`,
  `- Quick UI capture result: ${report.priorRuntimeEvidence.quickCaptureResult}`,
  "",
  "## Acceptable New Native Target Signals",
  "",
  "Acceptable new native target signals:",
  "",
  formatMarkdownList(report.rerunGate.acceptableNewSignals),
  "",
  "## Next Actions",
  "",
  formatMarkdownList(report.nextActions),
  "",
  "## Per-Case Command Sources",
  "",
  `- Refresh \`npm run test:native-readiness\`, then use \`${NATIVE_READINESS_REPORT_ARTIFACT}\` field \`nativeManualCaseNextSteps.rows[*].nextCaptureCommand\`.`,
  `- For stale App source fingerprint recapture, refresh \`npm run test:native-readiness\`, then use \`${NATIVE_READINESS_REPORT_ARTIFACT}\` field \`staleAppSourceRecapture.shortcut\` for \`STALE_SOURCE_ONLY=1\` dry-run, preflight, and capture helper commands.`,
  `- Refresh \`npm run test:native-manual-handoff\`, then use \`${NATIVE_MANUAL_HANDOFF_ARTIFACT}\` section \`Case Next Steps\`.`,
  "- These command sources are execution aids only; they do not collect evidence until run against a real device or stable simulator.",
  "",
  "## Stale Source Shortcut Source",
  "",
  `- Refresh \`npm run test:native-readiness\` after a new native target signal.`,
  `- Read \`${NATIVE_READINESS_REPORT_ARTIFACT}\` field \`staleAppSourceRecapture.shortcut.gate\` for the active gate.`,
  `- Read \`${NATIVE_READINESS_REPORT_ARTIFACT}\` fields \`staleAppSourceRecapture.shortcut.dryRunCommand\`, \`executionPreflightCommand\`, and \`interactiveExecutionCommand\` before adb-backed capture.`,
  "- Stale-source shortcut commands are still capture aids only; completion requires current native/manual evidence, canonical notes, readiness, apply, and a zero-blocker completion audit.",
  "",
  "## Verification Commands After A New Signal",
  "",
  formatMarkdownCommands(report.verificationCommandsAfterNewSignal),
  "",
  "## Optional Continuous Capture",
  "",
  `- Command: \`${nativeManualResultArtifactCommands.sessionCaptureContinuous}\``,
  "- Use this only after the matching filtered dry run and preflight command set is known to be safe to run without per-capture prompts.",
  "- The post-signal verification sequence keeps interactive capture as the default path.",
  "",
  "## Completion Boundary",
  "",
  "- This gate summary, the JSON report, and any blocked adb/emulator diagnostics are not native/manual completion evidence.",
  "- Completion still requires real device or stable simulator capture artifacts for every required native/manual case, completed canonical notes, a readiness-accepted completed candidate, applied live results, and a zero-blocker completion audit.",
  `- Blocked until: ${report.completionBoundary.blockedUntil}`,
  `- Canonical JSON report: \`${NATIVE_UNBLOCKER_REPORT_ARTIFACT}\``,
  `- Generated Markdown gate: \`${NATIVE_TARGET_GATE_ARTIFACT}\``,
  `- Limitation: ${report.limitation}`,
  "",
].join("\n");
assert(
  nativeTargetGateMarkdown.includes("# Native Target Gate") &&
    nativeTargetGateMarkdown.includes("## Current Gate") &&
    nativeTargetGateMarkdown.includes("## Per-Case Command Sources") &&
    nativeTargetGateMarkdown.includes("## Stale Source Shortcut Source") &&
    nativeTargetGateMarkdown.includes("## Optional Continuous Capture") &&
    nativeTargetGateMarkdown.includes("## Completion Boundary"),
  "native target gate markdown must expose current gate, command sources, stale-source shortcut source, and completion boundary sections",
);
assert(
  nativeTargetGateMarkdown.includes(`Native rerun gate: ${report.rerunGate.status}`) &&
    nativeTargetGateMarkdown.includes(`Repeat blocked native attempts: ${report.rerunGate.shouldRepeatBlockedNativeAttempts}`) &&
    nativeTargetGateMarkdown.includes("not completion evidence"),
  "native target gate markdown must preserve rerun and completion boundaries",
);
assert(
  report.rerunGate.acceptableNewSignals.every((signal) => nativeTargetGateMarkdown.includes(signal)),
  "native target gate markdown must include every acceptable new native target signal",
);
assert(
  nativeTargetGateMarkdown.includes(NATIVE_READINESS_REPORT_ARTIFACT) &&
    nativeTargetGateMarkdown.includes(NATIVE_HOST_CAPABILITY_COMMAND) &&
    nativeTargetGateMarkdown.includes(NATIVE_HOST_CAPABILITY_ARTIFACT) &&
    nativeTargetGateMarkdown.includes("npm run test:native-target-signal") &&
    nativeTargetGateMarkdown.includes("nativeManualCaseNextSteps.rows[*].nextCaptureCommand") &&
    nativeTargetGateMarkdown.includes("staleAppSourceRecapture.shortcut") &&
    nativeTargetGateMarkdown.includes("STALE_SOURCE_ONLY=1") &&
    nativeTargetGateMarkdown.includes(NATIVE_MANUAL_HANDOFF_ARTIFACT) &&
    nativeTargetGateMarkdown.includes("Case Next Steps"),
  "native target gate markdown must include per-case and stale-source command source references",
);
assert(
  nativeTargetGateMarkdown.includes(nativeManualResultArtifactCommands.completedCandidateInit) &&
    nativeTargetGateMarkdown.includes(nativeManualResultArtifactCommands.completedCandidateReadiness) &&
    nativeTargetGateMarkdown.includes(nativeManualResultArtifactCommands.completedCandidateApply),
  "native target gate markdown must include completed-candidate init, readiness, and apply commands before completion audit",
);
assert(
  report.verificationCommandsAfterNewSignal.every((command) => nativeTargetGateMarkdown.includes(`- \`${command}\``)),
  "native target gate markdown must mirror every machine-readable post-signal verification command",
);
assert(
  nativeTargetGateMarkdown.includes(nativeManualResultArtifactCommands.sessionCaptureContinuous) &&
    nativeTargetGateMarkdown.includes("The post-signal verification sequence keeps interactive capture as the default path.") &&
    report.verificationCommandsAfterNewSignal.includes(nativeManualResultArtifactCommands.sessionCaptureInteractive) &&
    !report.verificationCommandsAfterNewSignal.includes(nativeManualResultArtifactCommands.sessionCaptureContinuous),
  "native target gate markdown must expose optional continuous capture without making it the default post-signal sequence",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(MARKDOWN_OUTPUT_PATH, `${nativeTargetGateMarkdown}\n`);
console.log(`Native unblocker assessment generated: ${report.assessment.result}.`);
