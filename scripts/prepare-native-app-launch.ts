import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type RunResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  stdoutTail: string[];
  stderrTail: string[];
};

type AdbDevice = {
  serial: string;
  state: string;
  raw: string;
};

type PngArtifact = {
  path: string;
  present: boolean;
  bytes: number;
  validPng: boolean;
  width?: number;
  height?: number;
};

type AppSourceFingerprint = {
  algorithm: "sha256";
  value: string;
  files: string[];
};

type DirectBuildApk = {
  path: string;
  presentAtGeneration: boolean;
  bytes: number;
  appSourceFingerprint: AppSourceFingerprint;
  applicationId: string;
  variantName: string;
};

type DirectBuildReport = {
  passed: boolean;
  appSourceFreshness?: {
    currentAppSourceFingerprint: AppSourceFingerprint;
    builtAppSourceFingerprint: AppSourceFingerprint;
    debugApkMatchesCurrentSource: boolean;
    releaseApkMatchesCurrentSource: boolean;
    rebuildRequired: boolean;
    rule: string;
  };
  observedAttempt?: {
    gradleBuild?: {
      apk?: DirectBuildApk;
    };
    releaseGradleBuild?: {
      apk?: DirectBuildApk;
    };
  };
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
  passed: boolean;
  rerunGate: NativeRerunGate;
};

type NativeAppLaunchPrepCompletionBoundary = {
  isCompletionEvidence: boolean;
  launchPrepOnly: boolean;
  connectsToDevice: boolean;
  installsOrLaunchesApp: boolean;
  collectsNativeEvidence: boolean;
  executesNativeManualCases: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

type NativeAppLaunchPrepReport = {
  generatedAt: string;
  sourceSnapshots: Array<{ file: string; sha256: string }>;
  passed: boolean;
  status: "blocked" | "launched";
  rerunGate: NativeRerunGate;
  androidSdk: {
    root: string;
    rootSource: "ANDROID_SDK_ROOT" | "ANDROID_HOME" | "default";
    defaultRoot: string;
    adbPath: string;
    adbExists: boolean;
  };
  apk: {
    path: string;
    source: "APK_PATH" | "native-direct-build-attempt-report";
    present: boolean;
    bytes: number;
    appSourceFingerprint: AppSourceFingerprint;
    currentAppSourceFingerprint: AppSourceFingerprint;
    matchesCurrentSource: boolean | null;
    rebuildRequired: boolean | null;
  };
  adb: {
    adbExists: boolean;
    devices: AdbDevice[];
    onlineDeviceCount: number;
    selectedSerial: string;
    commandArtifact: string;
  };
  app: {
    packageName: string;
    mainActivity: string;
    packageInstalled: boolean;
    mainActivityForeground: boolean;
    runtimeLoadErrorVisible?: boolean;
    currentFocus?: string[];
    pidof?: string;
  };
  evidenceArtifacts: Record<string, string>;
  screenshot?: PngArtifact;
  assessment: {
    launchReady: boolean;
    result:
      | "apk_missing_for_native_app_launch"
      | "apk_stale_for_native_app_launch"
      | "no_adb_device_online_for_native_app_launch"
      | "adb_device_online_but_install_failed"
      | "adb_device_online_but_app_not_foreground_after_launch"
      | "adb_device_online_but_runtime_load_error"
      | "adb_device_online_but_launch_screenshot_invalid"
      | "native_app_installed_and_foregrounded_manual_cases_still_required";
    reason: string;
  };
  manualCasesStillRequired: boolean;
  completionBoundary: NativeAppLaunchPrepCompletionBoundary;
  limitation: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-app-launch-prep-report.json");
const DEVICE_EVIDENCE_DIR = path.join(ARTIFACT_DIR, "native-device-evidence");
const DIRECT_BUILD_REPORT_PATH = path.join(ARTIFACT_DIR, "native-direct-build-attempt-report.json");
const NATIVE_UNBLOCKER_REPORT_PATH = path.join(ARTIFACT_DIR, "native-unblocker-report.json");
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
const PACKAGE_NAME = "com.anonymous.bead_count";
const MAIN_ACTIVITY = `${PACKAGE_NAME}/.MainActivity`;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const sourceSnapshotPaths = [
  "scripts/prepare-native-app-launch.ts",
  "scripts/stableGeneratedReport.ts",
  "docs/test-cases/native-direct-build-attempt-report.json",
  "docs/test-cases/native-unblocker-report.json",
] as const;
const nativeAppLaunchPrepCompletionBoundary: NativeAppLaunchPrepCompletionBoundary = {
  isCompletionEvidence: false,
  launchPrepOnly: true,
  connectsToDevice: true,
  installsOrLaunchesApp: true,
  collectsNativeEvidence: false,
  executesNativeManualCases: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "A real device or stable simulator has completed every native/manual case capture, canonical notes, result candidate readiness, result apply, and a zero-blocker completion audit.",
};

const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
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
const LOGCAT_FILTER = /bead_count|ReactNativeJS|AndroidRuntime|ANR|FATAL/i;
const FOCUS_FILTER = /mCurrentFocus|mFocusedApp/;
const INSTALL_CONFIRM_FILTER = /bead_count|安装|Install|电脑端未知来源|packageinstaller/i;
const RUNTIME_LOAD_ERROR_FILTER = /Unable to load script|index\.android\.bundle|Metro|loadJSBundleFromAssets/i;

const runCommand = (command: string, args: string[], timeout = 15000): RunResult => {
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
    stdout: result.stdout,
    stderr: result.stderr,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
  };
};

const filteredLogcatResult = (args: string[], timeout = 15000): RunResult => {
  const result = runCommand(ADB, args, timeout);
  const stdout = result.stdout
    .split(/\r?\n/)
    .filter((line) => LOGCAT_FILTER.test(line))
    .join("\n");
  return {
    ...result,
    command: `${result.command} # filtered by verifier: ${LOGCAT_FILTER}`,
    stdout,
    stdoutTail: tail(stdout),
  };
};

const filteredOutputResult = (result: RunResult, filter: RegExp): RunResult => {
  const stdout = result.stdout
    .split(/\r?\n/)
    .filter((line) => filter.test(line))
    .join("\n");
  return {
    ...result,
    command: `${result.command} # filtered by verifier: ${filter}`,
    stdout,
    stdoutTail: tail(stdout),
  };
};

const headOutputResult = (result: RunResult, lines: number): RunResult => {
  const stdout = result.stdout.split(/\r?\n/).slice(0, lines).join("\n");
  return {
    ...result,
    command: `${result.command} # first ${lines} lines selected by verifier`,
    stdout,
    stdoutTail: tail(stdout),
  };
};

const allowNonzeroResult = (result: RunResult, reason: string): RunResult => ({
  ...result,
  command: `${result.command} # nonzero exit accepted by verifier: ${reason}`,
  exitCode: 0,
});

const mergeRunResult = (first: RunResult, second: RunResult, label: string): RunResult => ({
  command: `${first.command} && ${second.command} # ${label}`,
  exitCode: second.exitCode,
  signal: second.signal,
  stdout: [first.stdout, second.stdout].filter(Boolean).join("\n"),
  stderr: [first.stderr, second.stderr].filter(Boolean).join("\n"),
  stdoutTail: tail([first.stdout, second.stdout].filter(Boolean).join("\n")),
  stderrTail: tail([first.stderr, second.stderr].filter(Boolean).join("\n")),
});

const runToFile = (command: string, args: string[], outputPath: string, timeout = 15000): RunResult => {
  const printableCommand = `${commandString(command, args)} > ${outputPath}`;
  try {
    const stdout = execFileSync(command, args, {
      cwd: process.cwd(),
      encoding: "buffer",
      timeout,
      env: {
        ...process.env,
        ANDROID_HOME: SDK_ROOT,
        ANDROID_SDK_ROOT: SDK_ROOT,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    writeFileSync(outputPath, stdout);
    return {
      command: printableCommand,
      exitCode: 0,
      signal: null,
      stdout: "",
      stderr: "",
      stdoutTail: [],
      stderrTail: [],
    };
  } catch (error) {
    const result = error as {
      status?: number | null;
      signal?: NodeJS.Signals | null;
      stdout?: Buffer | string;
      stderr?: Buffer | string;
    };
    const stdout = Buffer.isBuffer(result.stdout) ? result.stdout.toString("utf8") : (result.stdout ?? "");
    const stderr = Buffer.isBuffer(result.stderr) ? result.stderr.toString("utf8") : (result.stderr ?? "");
    return {
      command: printableCommand,
      exitCode: result.status ?? null,
      signal: result.signal ?? null,
      stdout,
      stderr,
      stdoutTail: tail(stdout),
      stderrTail: tail(stderr),
    };
  }
};

const formatCommandArtifact = (lines: string[]) => `${lines.join("\n").replace(/\n+$/u, "")}\n`;

const writeCommand = (fileName: string, result: RunResult) => {
  const filePath = path.join(DEVICE_EVIDENCE_DIR, fileName);
  writeFileSync(
    filePath,
    formatCommandArtifact([
      `$ ${result.command}`,
      `exitCode=${result.exitCode ?? "null"}`,
      `signal=${result.signal ?? "null"}`,
      "",
      "stdout:",
      result.stdout.trim(),
      "",
      "stderr:",
      result.stderr.trim(),
    ]),
  );
  return path.relative(process.cwd(), filePath);
};

const parseAdbDevices = (output: string) =>
  output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("List of devices"))
    .map((line) => {
      const [serial = "unknown", state = "unknown"] = line.split(/\s+/);
      return { serial, state, raw: line };
    });

const pngArtifact = (relativePath: string): PngArtifact => {
  const absolutePath = path.join(process.cwd(), relativePath);
  if (!existsSync(absolutePath)) {
    return { path: relativePath, present: false, bytes: 0, validPng: false };
  }

  const bytes = readFileSync(absolutePath);
  const validPng =
    bytes.length >= 24 &&
    bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE) &&
    bytes.subarray(12, 16).toString("ascii") === "IHDR";
  if (!validPng) {
    return {
      path: relativePath,
      present: true,
      bytes: statSync(absolutePath).size,
      validPng: false,
    };
  }

  return {
    path: relativePath,
    present: true,
    bytes: statSync(absolutePath).size,
    validPng: true,
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
};

const pngIsSubstantive = (artifact?: PngArtifact) =>
  Boolean(artifact?.present && artifact.validPng && artifact.bytes > 1024 && (artifact.width ?? 0) > 0 && (artifact.height ?? 0) > 0);
const installSucceeded = (result: RunResult) => result.exitCode === 0 && !/\bFailure\s*\[/.test(result.stdout);
const installFailureText = (result: RunResult) => result.stdout.match(/Failure \[[^\]]+\]/)?.[0] ?? "";

const dumpUiXml = (serial: string, name: string) => {
  const remotePath = `/sdcard/${name}.xml`;
  const dump = runCommand(ADB, ["-s", serial, "shell", "uiautomator", "dump", remotePath], 20000);
  const cat = runCommand(ADB, ["-s", serial, "shell", "cat", remotePath], 10000);
  return mergeRunResult(dump, cat, `uiautomator dump ${name}`);
};

const installerConfirmVisible = (ui: RunResult) =>
  ui.stdout.includes("com.android.packageinstaller") &&
  ui.stdout.includes("bead_count") &&
  (ui.stdout.includes("安装") || ui.stdout.includes("Install"));

const runtimeLoadErrorVisible = (ui: RunResult, screenshot?: PngArtifact) =>
  RUNTIME_LOAD_ERROR_FILTER.test(ui.stdout) ||
  Boolean(screenshot?.present && screenshot.bytes > 1024 && ui.stdout.includes(PACKAGE_NAME) && ui.stdout.includes("Reload"));

assert(existsSync(DIRECT_BUILD_REPORT_PATH), "native-direct-build-attempt-report.json is missing");
assert(existsSync(NATIVE_UNBLOCKER_REPORT_PATH), "native-unblocker-report.json is missing");
const directBuildReport = readJson<DirectBuildReport>(DIRECT_BUILD_REPORT_PATH);
const nativeUnblockerReport = readJson<NativeUnblockerReport>(NATIVE_UNBLOCKER_REPORT_PATH);
const nativeRerunGate = nativeUnblockerReport.rerunGate;
assert.equal(directBuildReport.passed, true, "native direct build report must pass before app launch prep");
assert.equal(nativeUnblockerReport.passed, true, "native app launch prep requires a passing native unblocker report");
assert.equal(
  nativeRerunGate.shouldRepeatBlockedNativeAttempts,
  nativeRerunGate.status === "native_target_signal_available",
  "native app launch prep rerun gate repeat flag must follow current target availability",
);
assert(
  nativeRerunGate.status === "native_target_signal_available"
    ? /native\/manual capture sequence can be attempted/.test(nativeRerunGate.reason)
    : /Do not repeat prior blocked/.test(nativeRerunGate.reason),
  "native app launch prep requires a rerun gate reason that matches current target availability",
);
const reportedDebugApk = directBuildReport.observedAttempt?.gradleBuild?.apk;
const reportedReleaseApk = directBuildReport.observedAttempt?.releaseGradleBuild?.apk;
const reportedApk = reportedReleaseApk ?? reportedDebugApk;
const apkFreshness = directBuildReport.appSourceFreshness;
assert(reportedApk?.path, "native direct build report must expose a debug or release APK path");
assert.equal(reportedApk.applicationId, PACKAGE_NAME, "native direct build report application id changed unexpectedly");
assert(
  reportedApk.variantName === "release" || reportedApk.variantName === "debug",
  "native app launch prep requires a known APK variant",
);
assert.match(
  reportedApk.appSourceFingerprint.value,
  /^[a-f0-9]{64}$/,
  "native app launch prep requires a concrete APK app source fingerprint",
);
assert(
  apkFreshness?.currentAppSourceFingerprint?.value && apkFreshness.builtAppSourceFingerprint?.value,
  "native app launch prep requires direct build report to expose APK source freshness",
);
assert.equal(
  apkFreshness.rebuildRequired,
  !apkFreshness.debugApkMatchesCurrentSource || !apkFreshness.releaseApkMatchesCurrentSource,
  "native app launch prep APK rebuild flag must follow debug/release source freshness",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });

const apkPath = process.env.APK_PATH || reportedReleaseApk?.path || reportedApk.path;
const apkSource = process.env.APK_PATH ? "APK_PATH" : "native-direct-build-attempt-report";
const apkPresent = existsSync(apkPath);
const apkBytes = apkPresent ? statSync(apkPath).size : 0;
const adbExists = existsSync(ADB);
const adbDevicesResult = runCommand(ADB, ["devices", "-l"]);
const adbDevices = parseAdbDevices(adbDevicesResult.stdout);
const onlineDevices = adbDevices.filter((device) => device.state === "device");
const selectedSerial = process.env.ANDROID_SERIAL || onlineDevices[0]?.serial || "";
const commandArtifacts = {
  adbDevices: writeCommand("adb-devices.txt", adbDevicesResult),
};

const baseReport = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  rerunGate: nativeRerunGate,
  androidSdk: {
    root: SDK_ROOT,
    rootSource: resolvedSdk.source,
    defaultRoot: DEFAULT_SDK_ROOT,
    adbPath: ADB,
    adbExists,
  },
  apk: {
    path: apkPath,
    source: apkSource,
    present: apkPresent,
    bytes: apkBytes,
    appSourceFingerprint: reportedApk.appSourceFingerprint,
    currentAppSourceFingerprint: apkFreshness.currentAppSourceFingerprint,
    matchesCurrentSource: apkSource === "APK_PATH" ? null : !apkFreshness.rebuildRequired,
    rebuildRequired: apkSource === "APK_PATH" ? null : apkFreshness.rebuildRequired,
  },
  adb: {
    adbExists,
    devices: adbDevices,
    onlineDeviceCount: onlineDevices.length,
    selectedSerial,
    commandArtifact: commandArtifacts.adbDevices,
  },
  app: {
    packageName: PACKAGE_NAME,
    mainActivity: MAIN_ACTIVITY,
    packageInstalled: false,
    mainActivityForeground: false,
  },
  evidenceArtifacts: commandArtifacts,
  manualCasesStillRequired: true,
  completionBoundary: nativeAppLaunchPrepCompletionBoundary,
  limitation:
    "This helper only installs and foregrounds the current Android APK on an already connected adb target. It does not execute native picker, document picker, share-sheet, gesture, responsiveness, or visual-review cases, and it must not be treated as completion evidence.",
} satisfies Omit<NativeAppLaunchPrepReport, "status" | "assessment">;

let report: NativeAppLaunchPrepReport;

if (!apkPresent) {
  report = {
    ...baseReport,
    status: "blocked",
    assessment: {
      launchReady: false,
      result: "apk_missing_for_native_app_launch",
      reason: `APK is missing at ${apkPath}. Re-run npm run test:native-direct-build-attempt or provide APK_PATH.`,
    },
  };
} else if (apkSource === "native-direct-build-attempt-report" && apkFreshness.rebuildRequired) {
  report = {
    ...baseReport,
    status: "blocked",
    assessment: {
      launchReady: false,
      result: "apk_stale_for_native_app_launch",
      reason:
        `APK at ${apkPath} was built from app source fingerprint ${reportedApk.appSourceFingerprint.value}, ` +
        `but the current workspace fingerprint is ${apkFreshness.currentAppSourceFingerprint.value}. ` +
        "Rebuild the native APK from current sources before adb install or provide a separately verified APK_PATH.",
    },
  };
} else if (!selectedSerial) {
  report = {
    ...baseReport,
    status: "blocked",
    assessment: {
      launchReady: false,
      result: "no_adb_device_online_for_native_app_launch",
      reason: "No adb device is currently online, so the APK cannot be installed or foregrounded from this workstation.",
    },
  };
} else {
  const uninstallExisting = allowNonzeroResult(
    runCommand(ADB, ["-s", selectedSerial, "uninstall", PACKAGE_NAME], 60000),
    "uninstall returns nonzero when the app package is not present before launch prep",
  );
  const install = runCommand(ADB, ["-s", selectedSerial, "install", "--no-streaming", "-r", "-d", apkPath], 180000);
  const installConfirmUi = installSucceeded(install) ? undefined : dumpUiXml(selectedSerial, "native-app-launch-prep-install-confirm");
  const installConfirmVisible = Boolean(installConfirmUi && installerConfirmVisible(installConfirmUi));
  const installConfirmTap = installConfirmVisible
    ? runCommand(ADB, ["-s", selectedSerial, "shell", "input", "tap", "620", "2628"], 10000)
    : undefined;
  if (installConfirmTap) {
    runCommand("sleep", ["10"], 15000);
  }
  const installConfirmAfterUi = installConfirmTap ? dumpUiXml(selectedSerial, "native-app-launch-prep-install-confirm-after-tap") : undefined;
  const packagePath = runCommand(ADB, ["-s", selectedSerial, "shell", "pm", "path", PACKAGE_NAME], 15000);
  const launch = runCommand(ADB, ["-s", selectedSerial, "shell", "am", "start", "-W", "-n", MAIN_ACTIVITY], 30000);
  runCommand("sleep", ["5"], 10000);
  const currentFocus = filteredOutputResult(runCommand(ADB, ["-s", selectedSerial, "shell", "dumpsys", "window"], 15000), FOCUS_FILTER);
  const topActivity = headOutputResult(runCommand(ADB, ["-s", selectedSerial, "shell", "dumpsys", "activity", "top"], 15000), 120);
  const pidofApp = allowNonzeroResult(
    runCommand(ADB, ["-s", selectedSerial, "shell", "pidof", PACKAGE_NAME], 10000),
    "pidof returns nonzero when the app process is absent",
  );
  const logcat = filteredLogcatResult(["-s", selectedSerial, "logcat", "-d", "-t", "250"], 15000);
  const screenshotPath = path.join(DEVICE_EVIDENCE_DIR, "native-app-launch-prep.png");
  const screenshotResult = runToFile(ADB, ["-s", selectedSerial, "exec-out", "screencap", "-p"], screenshotPath, 20000);
  const screenshotRelativePath = path.relative(process.cwd(), screenshotPath);
  const screenshot = pngArtifact(screenshotRelativePath);
  const launchUi = dumpUiXml(selectedSerial, "native-app-launch-prep-launch-ui");
  const packageInstalled = /^package:/m.test(packagePath.stdout);
  const mainActivityForeground = currentFocus.stdout.includes(PACKAGE_NAME) || topActivity.stdout.includes(PACKAGE_NAME);
  const installCompleted = installSucceeded(install) || (installConfirmVisible && packageInstalled);
  const runtimeLoadError = runtimeLoadErrorVisible(launchUi, screenshot);
  const launchReady = installCompleted && packageInstalled && mainActivityForeground && pngIsSubstantive(screenshot) && !runtimeLoadError;
  const richArtifacts = {
    ...commandArtifacts,
    uninstallExisting: writeCommand("native-app-launch-prep-uninstall-existing.txt", uninstallExisting),
    install: writeCommand("native-app-launch-prep-install.txt", install),
    ...(installConfirmUi
      ? { installConfirmUi: writeCommand("native-app-launch-prep-install-confirm-ui.txt", installConfirmUi) }
      : {}),
    ...(installConfirmTap
      ? { installConfirmTap: writeCommand("native-app-launch-prep-install-confirm-tap.txt", installConfirmTap) }
      : {}),
    ...(installConfirmAfterUi
      ? { installConfirmAfterUi: writeCommand("native-app-launch-prep-install-confirm-after-ui.txt", installConfirmAfterUi) }
      : {}),
    launch: writeCommand("native-app-launch-prep-am-start.txt", launch),
    packagePath: writeCommand("native-app-launch-prep-pm-path.txt", packagePath),
    currentFocus: writeCommand("native-app-launch-prep-focus.txt", currentFocus),
    topActivity: writeCommand("native-app-launch-prep-activity-top.txt", topActivity),
    pidofApp: writeCommand("native-app-launch-prep-pidof.txt", pidofApp),
    logcat: writeCommand("native-app-launch-prep-logcat.txt", logcat),
    launchUi: writeCommand("native-app-launch-prep-launch-ui.txt", launchUi),
    screenshotStatus: writeCommand("native-app-launch-prep-screenshot-status.txt", screenshotResult),
    screenshot: screenshotRelativePath,
  };

  report = {
    ...baseReport,
    status: launchReady ? "launched" : "blocked",
    app: {
      packageName: PACKAGE_NAME,
      mainActivity: MAIN_ACTIVITY,
      packageInstalled,
      mainActivityForeground,
      runtimeLoadErrorVisible: runtimeLoadError,
      currentFocus: currentFocus.stdoutTail,
      pidof: pidofApp.stdout.trim(),
    },
    evidenceArtifacts: richArtifacts,
    screenshot,
    assessment: {
      launchReady,
      result: launchReady
        ? "native_app_installed_and_foregrounded_manual_cases_still_required"
        : !installCompleted
          ? "adb_device_online_but_install_failed"
          : runtimeLoadError
            ? "adb_device_online_but_runtime_load_error"
          : !mainActivityForeground
            ? "adb_device_online_but_app_not_foreground_after_launch"
            : "adb_device_online_but_launch_screenshot_invalid",
      reason: launchReady
        ? "The APK installed, MainActivity reached foreground, and a valid screenshot was captured without a React Native bundle load error. Manual picker, share-sheet, gesture, responsiveness, and visual cases still need execution."
        : !installCompleted
          ? `A native target is online (${selectedSerial}), but adb install did not succeed.${installFailureText(install) ? ` ${installFailureText(install)}.` : ""}`
          : runtimeLoadError
            ? `A native target is online (${selectedSerial}) and ${PACKAGE_NAME} reached foreground, but the runtime showed a React Native bundle load error.`
          : !mainActivityForeground
            ? `A native target is online (${selectedSerial}) and the package is installed, but ${PACKAGE_NAME} is not foregrounded after launch.`
            : `A native target is online (${selectedSerial}) and ${PACKAGE_NAME} launched, but the screenshot was not a valid substantive PNG.`,
    },
  };
}

assert.equal(report.passed, true, "native app launch prep report must be generated");
assert.equal(report.androidSdk.adbExists, true, "native app launch prep must find the configured adb binary");
assert(
  ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.androidSdk.rootSource),
  "native app launch prep must record the Android SDK root source",
);
assert.equal(report.androidSdk.defaultRoot, DEFAULT_SDK_ROOT, "native app launch prep must record the default Android SDK root");
assert.equal(report.adb.adbExists, true, "native app launch prep must find adb");
assert.equal(report.app.packageName, PACKAGE_NAME, "native app launch prep package changed unexpectedly");
assert.equal(report.app.mainActivity, MAIN_ACTIVITY, "native app launch prep activity changed unexpectedly");
assert(report.evidenceArtifacts.adbDevices, "native app launch prep must save adb devices output");
assert.deepEqual(report.rerunGate, nativeUnblockerReport.rerunGate, "native app launch prep rerun gate must match native unblocker report");
assert.equal(
  report.rerunGate.shouldRepeatBlockedNativeAttempts,
  report.rerunGate.status === "native_target_signal_available",
  "native app launch prep report rerun flag must follow current target availability",
);
assert.equal(report.manualCasesStillRequired, true, "native app launch prep must not replace manual native cases");
assert.deepEqual(
  report.completionBoundary,
  nativeAppLaunchPrepCompletionBoundary,
  "native app launch prep completion boundary must remain explicit",
);
assert.equal(report.completionBoundary.isCompletionEvidence, false, "native app launch prep must not be completion evidence");
assert.equal(report.completionBoundary.launchPrepOnly, true, "native app launch prep must identify itself as launch prep only");
assert.equal(report.completionBoundary.collectsNativeEvidence, false, "native app launch prep must not claim native/manual case evidence");
assert.equal(report.completionBoundary.executesNativeManualCases, false, "native app launch prep must not claim native/manual case execution");
assert.equal(report.completionBoundary.createsOrAppliesCompletedCandidate, false, "native app launch prep must not create or apply result candidates");
assert.equal(report.completionBoundary.editsLiveManualResults, false, "native app launch prep must not edit live manual results");
assert.equal(
  report.completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "native app launch prep must require the final zero-blocker completion audit",
);
assert.equal(
  report.apk.source === "native-direct-build-attempt-report" && report.apk.rebuildRequired === true,
  report.assessment.result === "apk_stale_for_native_app_launch",
  "native app launch prep stale APK result must mirror direct-build source freshness",
);
assert(
  /does not execute native picker/.test(report.limitation) && /must not be treated as completion evidence/.test(report.limitation),
  "native app launch prep limitation must keep manual execution gap explicit",
);
if (report.status === "launched") {
  assert(report.adb.selectedSerial, "launched native app prep must record selected serial");
  assert.equal(report.app.packageInstalled, true, "launched native app prep must record installed package");
  assert.equal(report.app.mainActivityForeground, true, "launched native app prep must record foreground app");
  assert(pngIsSubstantive(report.screenshot), "launched native app prep must save a substantive screenshot");
} else {
  assert.equal(report.assessment.launchReady, false, "blocked native app launch prep must not be ready");
}

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native rerun gate: ${report.rerunGate.status}`);
console.log(`Repeat blocked native attempts: ${String(report.rerunGate.shouldRepeatBlockedNativeAttempts)}`);
console.log(`Native rerun gate reason: ${report.rerunGate.reason}`);
console.log("Acceptable new native target signals:");
for (const signal of report.rerunGate.acceptableNewSignals) {
  console.log(`- ${signal}`);
}
console.log(`Native app launch prep generated: ${report.assessment.result}.`);
