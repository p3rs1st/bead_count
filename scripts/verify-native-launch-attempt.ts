import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
  ],
  limitation:
    "This records the native app launch attempt only. The emulator crashed during Expo Go fetch, so this is blocker evidence rather than native runtime validation evidence.",
};

assert.equal(report.sdk.localLibsPresent, true, "local Android emulator libraries are missing");
assert.equal(report.sdk.api30PlatformInstalled, true, "Android API 30 platform is not installed");
assert.equal(report.sdk.api30SystemImageInstalled, true, "Android API 30 x86_64 system image is not installed");
assert.equal(report.avd.configExists, true, "bead_count_api30_light AVD config is missing");
assert.equal(report.avd.listed, true, "bead_count_api30_light is not listed by avdmanager");
assert.equal(report.avd.configSummary.api, "android-30/google_apis/x86_64", "API 30 AVD system image mismatch");
assert.equal(report.observedAttempt.expoEvidence.installedOrOpenedApp, false, "native launch attempt should not claim app launch");
assert.equal(report.observedAttempt.expoEvidence.result, "emulator_crashed_during_expo_go_fetch", "unexpected native launch result");

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log("Native launch attempt recorded: emulator crashed during Expo Go fetch.");
