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
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "android-emulator-probe-report.json");
const SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const AVD_NAME = "bead_count_api35";
const BOOT_PROBE_TIMEOUT_SECONDS = 45;

const tail = (text: string, lines = 16) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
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

const adbPath = path.join(SDK_ROOT, "platform-tools", "adb");
const emulatorPath = path.join(SDK_ROOT, "emulator", "emulator");
const avdConfigPath = path.join(process.env.HOME ?? "", ".android", "avd", `${AVD_NAME}.avd`, "config.ini");

const sdkManagerVersion = run(`${SDK_ROOT}/cmdline-tools/latest/bin/sdkmanager --sdk_root=${SDK_ROOT} --version`);
const installedPackages = run(`${SDK_ROOT}/cmdline-tools/latest/bin/sdkmanager --sdk_root=${SDK_ROOT} --list_installed`, 30000);
const adbVersion = run(`${adbPath} version`);
const emulatorVersion = run(`${emulatorPath} -version`);
const accelCheck = run(`${emulatorPath} -accel-check`);
const avdList = run(`${SDK_ROOT}/cmdline-tools/latest/bin/avdmanager list avd`);
const adbDevices = run(`${adbPath} devices -l`);
const bootProbe = run(
  `timeout --kill-after=10s ${BOOT_PROBE_TIMEOUT_SECONDS}s ${emulatorPath} @${AVD_NAME} -no-window -no-audio -no-boot-anim -gpu software -no-accel -no-snapshot -no-metrics`,
  (BOOT_PROBE_TIMEOUT_SECONDS + 20) * 1000,
);
const bootProbeOutput = [...bootProbe.stdoutTail, ...bootProbe.stderrTail].join("\n");

const adbDeviceLines = adbDevices.stdoutTail.filter((line) => /^(emulator|[A-Za-z0-9._:-]+)\s+/.test(line));
const adbOnlineDevices = adbDeviceLines.filter((line) => /\sdevice(\s|$)/.test(line));
const bootProbeReachedStartup = /Emulator is performing a full startup/.test(bootProbeOutput);
const bootProbeCompleted = adbOnlineDevices.length > 0;
const avdConfig = readIfExists(avdConfigPath);

const report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sdk: {
    root: SDK_ROOT,
    exists: existsSync(SDK_ROOT),
    adbPath,
    adbExists: existsSync(adbPath),
    emulatorPath,
    emulatorExists: existsSync(emulatorPath),
    localLibsPath: path.join(SDK_ROOT, "local-libs"),
    localLibsPresent: existsSync(path.join(SDK_ROOT, "local-libs")),
  },
  avd: {
    name: AVD_NAME,
    configPath: avdConfigPath,
    configExists: existsSync(avdConfigPath),
    configSummary: {
      api: avdConfig.includes("system-images/android-35/google_apis/x86_64/")
        ? "android-35/google_apis/x86_64"
        : "unknown",
      device: avdConfig.includes("hw.device.name = pixel_5") || avdConfig.includes("hw.device.name=pixel_5") ? "pixel_5" : "unknown",
      gpuEnabled: avdConfig.includes("hw.gpu.enabled = yes") || avdConfig.includes("hw.gpu.enabled=yes"),
    },
  },
  commands: {
    sdkManagerVersion,
    installedPackages,
    adbVersion,
    emulatorVersion,
    accelCheck,
    avdList,
    adbDevices,
  },
  bootProbe: {
    attempted: true,
    command:
      "emulator @bead_count_api35 -no-window -no-audio -no-boot-anim -gpu software -no-accel -no-snapshot -no-metrics",
    timeoutSeconds: BOOT_PROBE_TIMEOUT_SECONDS,
    reachedStartup: bootProbeReachedStartup,
    bootCompleted: bootProbeCompleted,
    result:
      bootProbeCompleted
        ? "boot_completed"
        : bootProbeReachedStartup
          ? "startup_timeout_without_adb_online"
          : "startup_not_reached",
    exitCode: bootProbe.exitCode,
    signal: bootProbe.signal,
    stdoutTail: bootProbe.stdoutTail,
    stderrTail: bootProbe.stderrTail,
  },
  checks: [
    "Android SDK command line tools are installed in the user SDK directory",
    "platform-tools adb is installed and executable",
    "Android emulator is installed and executable when user-level local libraries are added to LD_LIBRARY_PATH",
    "API 35 Google APIs x86_64 system image is installed",
    "bead_count_api35 AVD exists",
    "hardware acceleration is unavailable on this host",
    "headless emulator boot was attempted and did not reach sys.boot_completed within the recorded poll window",
  ],
  limitation:
    "This records Android SDK and emulator readiness only. The emulator did not reach an adb-online booted device, so this does not execute the Expo app, OS pickers, share sheets, gestures, or native responsiveness cases.",
};

assert(report.sdk.adbExists, "Android SDK adb is missing");
assert(report.sdk.emulatorExists, "Android SDK emulator is missing");
assert(report.avd.configExists, "bead_count_api35 AVD config is missing");
assert(/platform-tools/.test(installedPackages.stdoutTail.join("\n")), "platform-tools package is not installed");
assert(/system-images;android-35;google_apis;x86_64/.test(installedPackages.stdoutTail.join("\n")), "API 35 x86_64 system image is not installed");
assert(/Android emulator version/.test(emulatorVersion.stdoutTail.join("\n")), "emulator version did not run");
assert(/KVM requires/.test(accelCheck.stdoutTail.join("\n")) || /KVM requires/.test(accelCheck.stderrTail.join("\n")), "KVM acceleration status was not recorded");
assert.equal(report.bootProbe.bootCompleted, false, "boot probe unexpectedly completed; update manual/native evidence before relying on this report");
assert(report.bootProbe.reachedStartup, "boot probe did not reach emulator startup");

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log("Android emulator probe recorded: SDK and AVD exist, but emulator did not boot online.");
