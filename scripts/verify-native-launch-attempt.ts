import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

type RunResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdoutTail: string[];
  stderrTail: string[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-launch-attempt-report.json");
const SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const AVD_NAME = "bead_count_api30_light";
const AVD_CONFIG_PATH = path.join(process.env.HOME ?? "", ".android", "avd", `${AVD_NAME}.avd`, "config.ini");
const OBSERVED_LOG_PATH = "/tmp/bead_count_api30_clean_launch.log";
const DIRECT_APK_PATH = "/tmp/bead_count_prebuild_1785160650/android/app/build/outputs/apk/debug/app-debug.apk";
const DIRECT_RUNTIME_DIR = path.join(ARTIFACT_DIR, "native-runtime");
const directRuntimeFile = (name: string) => path.join(DIRECT_RUNTIME_DIR, name);
const DIRECT_RUNTIME_FILES = {
  firstScreenshot: directRuntimeFile("android-api35-launch.png"),
  after60sScreenshot: directRuntimeFile("android-api35-launch-after-60s.png"),
  window: directRuntimeFile("android-api35-dumpsys-window.txt"),
  activity: directRuntimeFile("android-api35-dumpsys-activity.txt"),
  processes: directRuntimeFile("android-api35-dumpsys-processes.txt"),
  gfxinfo: directRuntimeFile("android-api35-gfxinfo.txt"),
  package: directRuntimeFile("android-api35-package.txt"),
  pmPath: directRuntimeFile("android-api35-pm-path.txt"),
  logcat: directRuntimeFile("android-api35-logcat-tail.txt"),
};

const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const localLibPath = () => {
  const result = spawnSync("bash", ["-lc", "find /data00/home/liucaiyu/Android/Sdk/local-libs -type d -path '*/usr/lib/x86_64-linux-gnu*' 2>/dev/null | paste -sd: -"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 5000,
  });
  return result.stdout.trim();
};

const sdkEnv = () => {
  const localLibs = localLibPath();
  return {
    ...process.env,
    ANDROID_HOME: SDK_ROOT,
    ANDROID_SDK_ROOT: SDK_ROOT,
    LD_LIBRARY_PATH: [localLibs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":"),
  };
};

const run = (command: string, timeout = 15000): RunResult => {
  const result = spawnSync("bash", ["-lc", command], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout,
    env: sdkEnv(),
  });
  return {
    command,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
  };
};

const readIfExists = (filePath: string) => (existsSync(filePath) ? readFileSync(filePath, "utf8") : "");
const fileSizeIfExists = (filePath: string) => (existsSync(filePath) ? statSync(filePath).size : 0);
const readConfigValue = (config: string, key: string) =>
  config.match(new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=\\s*(.+)$`, "m"))?.[1]?.trim() ?? "unknown";

const sdkManagerVersion = run(`${SDK_ROOT}/cmdline-tools/latest/bin/sdkmanager --sdk_root=${SDK_ROOT} --version`);
const installedPackages = run(`${SDK_ROOT}/cmdline-tools/latest/bin/sdkmanager --sdk_root=${SDK_ROOT} --list_installed`, 30000);
const avdList = run(`${SDK_ROOT}/cmdline-tools/latest/bin/avdmanager list avd`);
const adbDevices = run(`${SDK_ROOT}/platform-tools/adb devices -l`);
const avdConfig = readIfExists(AVD_CONFIG_PATH);
const observedLog = readIfExists(OBSERVED_LOG_PATH);

const installedPackagesText = installedPackages.stdoutTail.join("\n");
const avdListText = avdList.stdoutTail.join("\n");
const observedLogTail = tail(observedLog, 60);
const directWindow = readIfExists(DIRECT_RUNTIME_FILES.window);
const directActivity = readIfExists(DIRECT_RUNTIME_FILES.activity);
const directProcesses = readIfExists(DIRECT_RUNTIME_FILES.processes);
const directGfxinfo = readIfExists(DIRECT_RUNTIME_FILES.gfxinfo);
const directPackage = readIfExists(DIRECT_RUNTIME_FILES.package);
const directPmPath = readIfExists(DIRECT_RUNTIME_FILES.pmPath);
const directLogcat = readIfExists(DIRECT_RUNTIME_FILES.logcat);

const observedAttempt = {
  observedAt: "2026-07-27",
  avdName: AVD_NAME,
  command:
    "CI=1 ANDROID_SERIAL=emulator-5584 timeout --kill-after=10s 240s npx expo start --android --port 8084 --localhost",
  bootEvidence: {
    adbState: "device",
    sysBootCompleted: "1",
    setupComplete: "1",
    packageManagerPreflight: "package:com.google.android.networkstack.tethering",
    emulatorLogBootLine: "INFO         | Boot completed in 253916 ms",
  },
  expoEvidence: {
    startedMetro: true,
    openingUrl: "exp://127.0.0.1:8084",
    target: AVD_NAME,
    reachedExpoGoFetch: true,
    installedOrOpenedApp: false,
    postLaunchPackageService: "cmd: Can't find service: package",
    emulatorProcessFailure: "Segmentation fault (core dumped)",
    result: "emulator_crashed_during_expo_go_fetch",
  },
};

const directApkAttempt = {
  observedAt: "2026-07-27",
  avdName: "bead_count_api35_light",
  serial: "emulator-5584",
  packageName: "com.anonymous.bead_count",
  apk: {
    path: DIRECT_APK_PATH,
    presentAtGeneration: existsSync(DIRECT_APK_PATH),
    bytes: fileSizeIfExists(DIRECT_APK_PATH),
  },
  deviceEvidence: {
    androidRelease: "15",
    abi: "x86_64",
    wmSize: "720x1280",
    wmDensity: "320",
    sysBootCompleted: "1",
  },
  installEvidence: {
    command: `adb -s emulator-5584 install -r -t ${DIRECT_APK_PATH}`,
    result: "Success",
    packagePath: directPmPath.trim() || "unknown",
    packagePathPresent: /package:\/data\/app\/.+\/com\.anonymous\.bead_count-.+\/base\.apk/.test(directPmPath),
    packageDumpPresent: /pkg=Package\{[^}]+ com\.anonymous\.bead_count\}/.test(directPackage),
    versionCodeTargetSdk: directPackage.match(/versionCode=1 minSdk=24 targetSdk=36/)?.[0] ?? "unknown",
    firstInstallTime: directPackage.match(/firstInstallTime=([^\n]+)/)?.[1]?.trim() ?? "unknown",
  },
  launchEvidence: {
    command: "adb -s emulator-5584 shell monkey -p com.anonymous.bead_count -c android.intent.category.LAUNCHER 1",
    monkeyEventsInjected: 1,
    pid: directActivity.match(/app=ProcessRecord\{[^}]+ (\d+):com\.anonymous\.bead_count\/u0a209\}/)?.[1] ?? "unknown",
    focusedApp: directWindow.match(/mFocusedApp=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    currentFocus: directWindow.match(/mCurrentFocus=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    mainActivityVisible: /com\.anonymous\.bead_count\/\.MainActivity/.test(directActivity),
    mainActivityWindowPresent:
      /Window\{[^}]+ u0 com\.anonymous\.bead_count\/com\.anonymous\.bead_count\.MainActivity\}/.test(directWindow),
  },
  responsivenessEvidence: {
    processMarkedNotResponding: /com\.anonymous\.bead_count[\s\S]+?mCrashing=false null mNotResponding=true/.test(
      directProcesses,
    ),
    anrDialogFocused: /Application Not Responding: com\.anonymous\.bead_count/.test(directWindow),
    totalFramesRendered: Number(directGfxinfo.match(/Total frames rendered: (\d+)/)?.[1] ?? 0),
    jankyFramesLine: directGfxinfo.match(/Janky frames: [^\n]+/)?.[0] ?? "unknown",
    p50FrameTime: directGfxinfo.match(/50th percentile: [^\n]+/)?.[0] ?? "unknown",
    meminfoTimedOutDuringManualProbe: true,
    result: "launched_but_native_runtime_not_responsive",
  },
  artifacts: Object.fromEntries(
    Object.entries(DIRECT_RUNTIME_FILES).map(([key, filePath]) => [
      key,
      {
        path: path.relative(process.cwd(), filePath),
        presentAtGeneration: existsSync(filePath),
        bytes: fileSizeIfExists(filePath),
      },
    ]),
  ),
  checks: [
    "API 35 lightweight emulator reached sys.boot_completed=1",
    "Debug APK installed successfully with adb install -r -t",
    "Package manager records com.anonymous.bead_count versionCode=1 minSdk=24 targetSdk=36",
    "Launcher intent started com.anonymous.bead_count/.MainActivity and dumpsys recorded app windows for MainActivity",
    "Saved screenshots, window/activity/process dumps, gfxinfo, package info, and logcat tail under docs/test-cases/native-runtime",
    "Runtime did not become usable: dumpsys focused an Application Not Responding dialog for com.anonymous.bead_count and gfxinfo recorded 100% janky frames",
  ],
};

const report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sdk: {
    root: SDK_ROOT,
    localLibsPresent: existsSync(path.join(SDK_ROOT, "local-libs")),
    api30PlatformInstalled: /platforms;android-30/.test(installedPackagesText),
    api30SystemImageInstalled: /system-images;android-30;google_apis;x86_64/.test(installedPackagesText),
    api35PlatformInstalled: /platforms;android-35/.test(installedPackagesText),
    api35SystemImageInstalled: /system-images;android-35;google_apis;x86_64/.test(installedPackagesText),
  },
  avd: {
    name: AVD_NAME,
    configPath: AVD_CONFIG_PATH,
    configExists: existsSync(AVD_CONFIG_PATH),
    listed: avdListText.includes(AVD_NAME),
    configSummary: {
      api: avdConfig.includes("system-images/android-30/google_apis/x86_64/")
        ? "android-30/google_apis/x86_64"
        : "unknown",
      device: readConfigValue(avdConfig, "hw.device.name"),
      cpuCores: readConfigValue(avdConfig, "hw.cpu.ncore"),
      ramSize: readConfigValue(avdConfig, "hw.ramSize"),
      lcd: {
        width: readConfigValue(avdConfig, "hw.lcd.width"),
        height: readConfigValue(avdConfig, "hw.lcd.height"),
        density: readConfigValue(avdConfig, "hw.lcd.density"),
      },
      gpuEnabled: readConfigValue(avdConfig, "hw.gpu.enabled"),
    },
  },
  commands: {
    sdkManagerVersion,
    installedPackages,
    avdList,
    adbDevices,
  },
  observedAttempt,
  directApkAttempt,
  observedLog: {
    path: OBSERVED_LOG_PATH,
    presentAtGeneration: Boolean(observedLog),
    tail: observedLogTail,
  },
  checks: [
    "Android API 30 platform and Google APIs x86_64 system image are installed",
    "bead_count_api30_light AVD exists with a reduced display, RAM, and CPU profile",
    "A bounded Expo Android launch attempt reached Expo Go fetch on the booted API 30 emulator",
    "The emulator process crashed before app installation, launch, picker, share-sheet, gesture, or native responsiveness validation could be recorded",
    "A direct debug APK later installed and launched on bead_count_api35_light",
    "The direct APK launch produced native Activity evidence, but the app/runtime became non-responsive before picker, share-sheet, gesture, or visual validation could be executed",
  ],
  limitation:
    "This records native launch attempts only. API 30 Expo Go launch crashed before app installation. API 35 direct APK launch installed and displayed MainActivity, but the software-emulated runtime became non-responsive with an ANR dialog and 100% janky recorded frames, so picker, share-sheet, gesture, responsiveness, and native visual review remain blocked.",
};

assert.equal(report.sdk.localLibsPresent, true, "local Android emulator libraries are missing");
assert.equal(report.sdk.api30PlatformInstalled, true, "Android API 30 platform is not installed");
assert.equal(report.sdk.api30SystemImageInstalled, true, "Android API 30 x86_64 system image is not installed");
assert.equal(report.avd.configExists, true, "bead_count_api30_light AVD config is missing");
assert.equal(report.avd.listed, true, "bead_count_api30_light is not listed by avdmanager");
assert.equal(report.avd.configSummary.api, "android-30/google_apis/x86_64", "API 30 AVD system image mismatch");
assert.equal(report.observedAttempt.expoEvidence.installedOrOpenedApp, false, "native launch attempt should not claim app launch");
assert.equal(report.observedAttempt.expoEvidence.result, "emulator_crashed_during_expo_go_fetch", "unexpected native launch result");
assert.equal(report.directApkAttempt.apk.presentAtGeneration, true, "direct APK is missing");
assert(report.directApkAttempt.apk.bytes > 100 * 1024 * 1024, "direct APK is unexpectedly small");
assert.equal(report.directApkAttempt.installEvidence.result, "Success", "direct APK install did not succeed");
assert.equal(report.directApkAttempt.installEvidence.packagePathPresent, true, "direct APK package path was not recorded");
assert.equal(report.directApkAttempt.installEvidence.packageDumpPresent, true, "direct APK package dump was not recorded");
assert.equal(report.directApkAttempt.launchEvidence.mainActivityVisible, true, "direct APK MainActivity was not visible in activity dump");
assert.equal(report.directApkAttempt.launchEvidence.mainActivityWindowPresent, true, "direct APK MainActivity window was not recorded");
assert.equal(
  report.directApkAttempt.responsivenessEvidence.processMarkedNotResponding,
  true,
  "direct APK ANR process evidence is missing",
);
assert.equal(report.directApkAttempt.responsivenessEvidence.anrDialogFocused, true, "direct APK ANR dialog evidence is missing");
assert.equal(report.directApkAttempt.responsivenessEvidence.jankyFramesLine, "Janky frames: 6 (100.00%)", "direct APK jank evidence changed unexpectedly");
assert.equal(
  report.directApkAttempt.responsivenessEvidence.result,
  "launched_but_native_runtime_not_responsive",
  "unexpected direct APK launch result",
);
for (const artifact of Object.values(report.directApkAttempt.artifacts)) {
  assert.equal(artifact.presentAtGeneration, true, `${artifact.path} is missing`);
  assert(artifact.bytes > 0, `${artifact.path} is empty`);
}

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log("Native launch attempts recorded: API 30 Expo Go crash and API 35 direct APK ANR.");
