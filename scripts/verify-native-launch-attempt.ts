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
const RELEASE_APK_PATH = "/tmp/bead_count_prebuild_1785160650/android/app/build/outputs/apk/release/app-release.apk";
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
const RELEASE_RUNTIME_DIR = path.join(ARTIFACT_DIR, "native-runtime-release");
const releaseRuntimeFile = (name: string) => path.join(RELEASE_RUNTIME_DIR, name);
const RELEASE_RUNTIME_FILES = {
  launchAfter45sScreenshot: releaseRuntimeFile("android-api35-release-launch-after-45s.png"),
  afterWaitScreenshot: releaseRuntimeFile("android-api35-release-after-wait.png"),
  window: releaseRuntimeFile("android-api35-release-dumpsys-window.txt"),
  activity: releaseRuntimeFile("android-api35-release-dumpsys-activity.txt"),
  processes: releaseRuntimeFile("android-api35-release-dumpsys-processes.txt"),
  gfxinfo: releaseRuntimeFile("android-api35-release-gfxinfo.txt"),
  package: releaseRuntimeFile("android-api35-release-package.txt"),
  pmPath: releaseRuntimeFile("android-api35-release-pm-path.txt"),
  appStartupLogcat: releaseRuntimeFile("android-api35-release-logcat-app-startup.txt"),
  logcat: releaseRuntimeFile("android-api35-release-logcat-tail.txt"),
};
const API30_RELEASE_RUNTIME_DIR = path.join(ARTIFACT_DIR, "native-runtime-api30-release");
const api30ReleaseRuntimeFile = (name: string) => path.join(API30_RELEASE_RUNTIME_DIR, name);
const API30_RELEASE_RUNTIME_FILES = {
  observedAt: api30ReleaseRuntimeFile("android-api30-release-attempt-observed-at.txt"),
  installAttempt: api30ReleaseRuntimeFile("android-api30-release-install-attempt.txt"),
  versionAfterInstall: api30ReleaseRuntimeFile("android-api30-release-version.txt"),
  bootanimAfterInstall: api30ReleaseRuntimeFile("android-api30-release-bootanim.txt"),
  sysBootCompletedAfterInstall: api30ReleaseRuntimeFile("android-api30-release-sys-boot-completed.txt"),
  pmSettingsAfterInstall: api30ReleaseRuntimeFile("android-api30-release-pm-settings-after-install.txt"),
  pmAppAfterInstall: api30ReleaseRuntimeFile("android-api30-release-pm-app-after-install.txt"),
  systemServerPidAfterInstall: api30ReleaseRuntimeFile("android-api30-release-system-server-pid.txt"),
  logcatTailAfterInstall: api30ReleaseRuntimeFile("android-api30-release-logcat-tail.txt"),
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
const processBlock = (processes: string, packageName: string) => {
  const header = new RegExp(`\\n  \\*(?:APP|PERS)\\* UID \\d+ ProcessRecord\\{[^\\n]+:${packageName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\/[^\\n]+\\}`);
  const match = processes.match(header);
  if (!match?.index) return "";
  const start = match.index + 1;
  if (start < 0) return "";
  const next = processes.slice(start + 1).search(/\n  \*(?:APP|PERS)\* UID /);
  return next < 0 ? processes.slice(start) : processes.slice(start, start + 1 + next);
};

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
const releaseWindow = readIfExists(RELEASE_RUNTIME_FILES.window);
const releaseActivity = readIfExists(RELEASE_RUNTIME_FILES.activity);
const releaseProcesses = readIfExists(RELEASE_RUNTIME_FILES.processes);
const releaseGfxinfo = readIfExists(RELEASE_RUNTIME_FILES.gfxinfo);
const releasePackage = readIfExists(RELEASE_RUNTIME_FILES.package);
const releasePmPath = readIfExists(RELEASE_RUNTIME_FILES.pmPath);
const releaseAppStartupLogcat = readIfExists(RELEASE_RUNTIME_FILES.appStartupLogcat);
const releaseLogcat = readIfExists(RELEASE_RUNTIME_FILES.logcat);
const releaseAppProcessBlock = processBlock(releaseProcesses, "com.anonymous.bead_count");
const releaseSystemUiProcessBlock = processBlock(releaseProcesses, "com.android.systemui");
const api30ReleaseInstallAttempt = readIfExists(API30_RELEASE_RUNTIME_FILES.installAttempt);
const api30ReleaseVersionAfterInstall = readIfExists(API30_RELEASE_RUNTIME_FILES.versionAfterInstall);
const api30ReleaseBootanimAfterInstall = readIfExists(API30_RELEASE_RUNTIME_FILES.bootanimAfterInstall);
const api30ReleaseSysBootCompletedAfterInstall = readIfExists(API30_RELEASE_RUNTIME_FILES.sysBootCompletedAfterInstall);
const api30ReleasePmSettingsAfterInstall = readIfExists(API30_RELEASE_RUNTIME_FILES.pmSettingsAfterInstall);
const api30ReleasePmAppAfterInstall = readIfExists(API30_RELEASE_RUNTIME_FILES.pmAppAfterInstall);
const api30ReleaseSystemServerPidAfterInstall = readIfExists(API30_RELEASE_RUNTIME_FILES.systemServerPidAfterInstall);
const api30ReleaseLogcatTailAfterInstall = readIfExists(API30_RELEASE_RUNTIME_FILES.logcatTailAfterInstall);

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

const releaseApkAttempt = {
  observedAt: "2026-07-28",
  avdName: "bead_count_api35_light",
  serial: "emulator-5584",
  packageName: "com.anonymous.bead_count",
  apk: {
    path: RELEASE_APK_PATH,
    presentAtGeneration: existsSync(RELEASE_APK_PATH),
    bytes: fileSizeIfExists(RELEASE_APK_PATH),
  },
  deviceEvidence: {
    androidRelease: "15",
    abi: "x86_64",
    wmSize: "720x1280",
    wmDensity: "320",
    sysBootCompleted: "1",
  },
  installEvidence: {
    firstStreamedInstall: {
      command: `adb -s emulator-5584 install -r -t ${RELEASE_APK_PATH}`,
      result: "cmd: Failure calling service package: Broken pipe (32)",
      conclusion: "The APK parsed and signature-verified, but the no-KVM emulator package service became unstable.",
    },
    successfulInstall: {
      command: `adb -s emulator-5584 install --no-streaming -r -t ${RELEASE_APK_PATH}`,
      result: "Success",
    },
    packagePath: releasePmPath.trim() || "unknown",
    packagePathPresent: /package:\/data\/app\/.+\/com\.anonymous\.bead_count-.+\/base\.apk/.test(releasePmPath),
    packageDumpPresent: /pkg=Package\{[^}]+ com\.anonymous\.bead_count\}/.test(releasePackage),
    versionCodeTargetSdk: releasePackage.match(/versionCode=1 minSdk=24 targetSdk=36/)?.[0] ?? "unknown",
    firstInstallTime: releasePackage.match(/firstInstallTime=([^\n]+)/)?.[1]?.trim() ?? "unknown",
  },
  launchEvidence: {
    command: "adb -s emulator-5584 shell monkey -p com.anonymous.bead_count -c android.intent.category.LAUNCHER 1",
    monkeyEventsInjected: 1,
    pid: releaseActivity.match(/app=ProcessRecord\{[^}]+ (\d+):com\.anonymous\.bead_count\/u0a209\}/)?.[1] ?? "unknown",
    focusedApp: releaseWindow.match(/mFocusedApp=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    currentFocus: releaseWindow.match(/mCurrentFocus=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    obscuringWindow: releaseWindow.match(/mObscuringWindow=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    mainActivityVisible: /com\.anonymous\.bead_count\/\.MainActivity/.test(releaseActivity),
    mainActivityWindowPresent:
      /Window\{[^}]+ u0 com\.anonymous\.bead_count\/com\.anonymous\.bead_count\.MainActivity\}/.test(releaseWindow),
    displayedMainActivity: /Displayed com\.anonymous\.bead_count\/\.MainActivity/.test(releaseAppStartupLogcat),
    reactNativeMainStarted: /ReactNativeJS: Running "main"/.test(releaseAppStartupLogcat),
  },
  responsivenessEvidence: {
    appProcessMarkedNotResponding: /mCrashing=false null mNotResponding=true/.test(releaseAppProcessBlock),
    appHasShownUi: /hasShownUi=true/.test(releaseAppProcessBlock),
    appForegroundActivities: /foregroundActivities=true/.test(releaseAppProcessBlock),
    systemUiMarkedNotResponding: /mCrashing=false null mNotResponding=true/.test(releaseSystemUiProcessBlock),
    systemAnrDialogFocused: /Application Not Responding: com\.android\.systemui/.test(releaseWindow),
    appAnrDialogFocused: /Application Not Responding: com\.anonymous\.bead_count/.test(releaseWindow),
    totalFramesRendered: Number(releaseGfxinfo.match(/Total frames rendered: (\d+)/)?.[1] ?? 0),
    jankyFramesLine: releaseGfxinfo.match(/Janky frames: [^\n]+/)?.[0] ?? "unknown",
    p50FrameTime: releaseGfxinfo.match(/50th percentile: [^\n]+/)?.[0] ?? "unknown",
    uiAutomatorBlockedBySystemAnr: /UiAutomationShellWrapper\.connect/.test(releaseLogcat),
    result: "release_started_main_but_native_interaction_blocked_by_emulator_system_anr",
  },
  artifacts: Object.fromEntries(
    Object.entries(RELEASE_RUNTIME_FILES).map(([key, filePath]) => [
      key,
      {
        path: path.relative(process.cwd(), filePath),
        presentAtGeneration: existsSync(filePath),
        bytes: fileSizeIfExists(filePath),
      },
    ]),
  ),
  checks: [
    "Release APK installed successfully with adb install --no-streaming -r -t after a streamed install failed on package-service Broken pipe",
    "Launcher intent started com.anonymous.bead_count/.MainActivity and logcat recorded ReactNativeJS: Running \"main\"",
    "dumpsys activity/process evidence recorded hasShownUi=true and foreground activities for com.anonymous.bead_count",
    "The bead_count process was not marked mNotResponding=true in the captured release process dump",
    "The no-KVM emulator still blocked interaction with a systemui ANR dialog and 100% janky frames, so picker/share/gesture/native visual validation did not pass",
  ],
};

const api30DirectReleaseAttempt = {
  observedAt: "2026-07-28",
  avdName: "bead_count_api30_light",
  serial: "emulator-5584",
  packageName: "com.anonymous.bead_count",
  apk: {
    path: RELEASE_APK_PATH,
    presentAtGeneration: existsSync(RELEASE_APK_PATH),
    bytes: fileSizeIfExists(RELEASE_APK_PATH),
  },
  deviceEvidenceBeforeInstall: {
    androidRelease: "11",
    abi: "x86_64",
    wmSize: "720x1280",
    wmDensity: "320",
    bootAnimationState: "stopped",
    packageManagerPreflight: "package:/system_ext/priv-app/Settings/Settings.apk",
    sysBootCompleted: "empty_after_repeated_polling",
  },
  installEvidence: {
    command: `adb -s emulator-5584 install --no-streaming -r -t ${RELEASE_APK_PATH}`,
    pushedApk: /1 file pushed/.test(api30ReleaseInstallAttempt),
    result: api30ReleaseInstallAttempt.match(/cmd: Failure calling service package: Broken pipe \(32\)/)?.[0] ?? "unknown",
    packageServiceAfterInstall: /cmd: Can't find service: package/.test(
      [api30ReleaseInstallAttempt, api30ReleasePmSettingsAfterInstall, api30ReleasePmAppAfterInstall].join("\n"),
    )
      ? "missing"
      : "unknown",
    appPackagePathAfterInstall: api30ReleasePmAppAfterInstall.trim() || "unknown",
    settingsPackagePathAfterInstall: api30ReleasePmSettingsAfterInstall.trim() || "unknown",
    deviceStateAfterInstall: /offline|closed|- waiting for device -/.test(
      [
        api30ReleaseVersionAfterInstall,
        api30ReleaseBootanimAfterInstall,
        api30ReleaseSysBootCompletedAfterInstall,
        api30ReleaseSystemServerPidAfterInstall,
        api30ReleaseLogcatTailAfterInstall,
      ].join("\n"),
    )
      ? "offline_or_closed_after_system_service_failure"
      : "unknown",
  },
  artifacts: Object.fromEntries(
    Object.entries(API30_RELEASE_RUNTIME_FILES).map(([key, filePath]) => [
      key,
      {
        path: path.relative(process.cwd(), filePath),
        presentAtGeneration: existsSync(filePath),
        bytes: fileSizeIfExists(filePath),
      },
    ]),
  ),
  result: "api30_release_install_broke_package_service_before_launch",
  checks: [
    "API 30 lightweight emulator reached adb device state with package manager available before install",
    "Release APK push completed through adb install --no-streaming",
    "Package install failed with cmd: Failure calling service package: Broken pipe (32)",
    "After the install failure, pm/cmd package calls returned cmd: Can't find service: package or the device went offline",
    "No API 30 release APK launch, picker, share-sheet, gesture, native visual review, or responsiveness validation could be executed",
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
  releaseApkAttempt,
  api30DirectReleaseAttempt,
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
    "A direct release APK built with embedded JS installed and launched on bead_count_api35_light",
    "The release APK reached ReactNativeJS main and showed app UI, but emulator system UI ANR prevented reliable native interaction validation",
    "A direct release APK install attempt on bead_count_api30_light pushed the APK, then failed in package service with Broken pipe before app launch",
  ],
  limitation:
    "This records native launch attempts only. API 30 Expo Go launch crashed before app installation. API 30 direct release APK install pushed the APK but broke the package service with Broken pipe before launch. API 35 direct debug APK launch installed and displayed MainActivity, but the app/runtime became non-responsive with an ANR dialog and 100% janky recorded frames. API 35 direct release APK reached ReactNativeJS main and hasShownUi=true, but the software-emulated no-KVM environment focused a systemui ANR dialog and still recorded 100% janky frames, so picker, share-sheet, gesture, responsiveness, and native visual review remain blocked.",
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
assert.equal(report.releaseApkAttempt.apk.presentAtGeneration, true, "release APK is missing");
assert(report.releaseApkAttempt.apk.bytes > 50 * 1024 * 1024, "release APK is unexpectedly small");
assert.equal(
  report.releaseApkAttempt.installEvidence.firstStreamedInstall.result,
  "cmd: Failure calling service package: Broken pipe (32)",
  "release streamed install blocker evidence changed unexpectedly",
);
assert.equal(report.releaseApkAttempt.installEvidence.successfulInstall.result, "Success", "release APK install did not succeed");
assert.equal(
  report.releaseApkAttempt.installEvidence.packagePathPresent,
  true,
  "release APK package path was not recorded",
);
assert.equal(
  report.releaseApkAttempt.installEvidence.packageDumpPresent,
  true,
  "release APK package dump was not recorded",
);
assert.equal(report.releaseApkAttempt.launchEvidence.mainActivityVisible, true, "release MainActivity was not visible");
assert.equal(
  report.releaseApkAttempt.launchEvidence.mainActivityWindowPresent,
  true,
  "release MainActivity window was not recorded",
);
assert.equal(
  report.releaseApkAttempt.launchEvidence.reactNativeMainStarted,
  true,
  "release ReactNativeJS main startup was not recorded",
);
assert.equal(
  report.releaseApkAttempt.responsivenessEvidence.appProcessMarkedNotResponding,
  false,
  "release app process unexpectedly has mNotResponding=true in captured evidence",
);
assert.equal(
  report.releaseApkAttempt.responsivenessEvidence.appHasShownUi,
  true,
  "release app process hasShownUi evidence is missing",
);
assert.equal(
  report.releaseApkAttempt.responsivenessEvidence.appForegroundActivities,
  true,
  "release app foreground activity evidence is missing",
);
assert.equal(
  report.releaseApkAttempt.responsivenessEvidence.systemUiMarkedNotResponding,
  true,
  "release systemui ANR process evidence is missing",
);
assert.equal(
  report.releaseApkAttempt.responsivenessEvidence.systemAnrDialogFocused,
  true,
  "release systemui ANR dialog evidence is missing",
);
assert.equal(
  report.releaseApkAttempt.responsivenessEvidence.appAnrDialogFocused,
  false,
  "release evidence should not claim a bead_count ANR dialog",
);
assert.equal(
  report.releaseApkAttempt.responsivenessEvidence.jankyFramesLine,
  "Janky frames: 7 (100.00%)",
  "release jank evidence changed unexpectedly",
);
assert.equal(
  report.releaseApkAttempt.responsivenessEvidence.result,
  "release_started_main_but_native_interaction_blocked_by_emulator_system_anr",
  "unexpected release APK launch result",
);
for (const artifact of Object.values(report.releaseApkAttempt.artifacts)) {
  assert.equal(artifact.presentAtGeneration, true, `${artifact.path} is missing`);
  assert(artifact.bytes > 0, `${artifact.path} is empty`);
}
assert.equal(report.api30DirectReleaseAttempt.apk.presentAtGeneration, true, "API 30 release APK is missing");
assert(report.api30DirectReleaseAttempt.apk.bytes > 50 * 1024 * 1024, "API 30 release APK is unexpectedly small");
assert.equal(
  report.api30DirectReleaseAttempt.installEvidence.pushedApk,
  true,
  "API 30 release APK push evidence is missing",
);
assert.equal(
  report.api30DirectReleaseAttempt.installEvidence.result,
  "cmd: Failure calling service package: Broken pipe (32)",
  "API 30 release install failure evidence changed unexpectedly",
);
assert.equal(
  report.api30DirectReleaseAttempt.installEvidence.packageServiceAfterInstall,
  "missing",
  "API 30 package service disappearance was not recorded",
);
assert.equal(
  report.api30DirectReleaseAttempt.installEvidence.deviceStateAfterInstall,
  "offline_or_closed_after_system_service_failure",
  "API 30 post-install device failure state was not recorded",
);
assert.equal(
  report.api30DirectReleaseAttempt.result,
  "api30_release_install_broke_package_service_before_launch",
  "unexpected API 30 direct release result",
);
for (const artifact of Object.values(report.api30DirectReleaseAttempt.artifacts)) {
  assert.equal(artifact.presentAtGeneration, true, `${artifact.path} is missing`);
  assert(artifact.bytes > 0, `${artifact.path} is empty`);
}

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log("Native launch attempts recorded: API 30 Expo Go crash, API 35 debug APK ANR, and API 35 release APK system-ANR blocker.");
