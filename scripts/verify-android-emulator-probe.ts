import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type RunResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdoutTail: string[];
  stderrTail: string[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "android-emulator-probe-report.json");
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
const AVD_NAME = "bead_count_api35_light";
const BOOT_PROBE_TIMEOUT_SECONDS = 180;
const BOOT_PROBE_POLL_SECONDS = 5;
const BOOT_PROBE_PORT = 5584;
const BOOT_PROBE_SERIAL = `emulator-${BOOT_PROBE_PORT}`;
const BOOT_PROBE_EXECUTION_GATE = "ANDROID_EMULATOR_PROBE_RUN_BOOT";
const sourceSnapshotPaths = [
  "scripts/verify-android-emulator-probe.ts",
  "package.json",
] as const;

const tail = (text: string, lines = 16) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
const commandString = (command: string, args: string[]) =>
  [command, ...args.map((arg) => (/\s|;|\||&|>|<|\(|\)|'|"/.test(arg) ? shellQuote(arg) : arg))].join(" ");
const findLocalLibDirectories = (root: string): string[] => {
  if (!existsSync(root)) {
    return [];
  }

  const matches: string[] = [];
  const visit = (dir: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const child = path.join(dir, entry.name);
      if (child.includes(`${path.sep}usr${path.sep}lib${path.sep}x86_64-linux-gnu`)) {
        matches.push(child);
      }
      visit(child);
    }
  };

  visit(root);
  return matches;
};
const localLibPath = () => {
  return findLocalLibDirectories(path.join(SDK_ROOT, "local-libs")).join(":");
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

const runCommand = (command: string, args: string[], timeout = 15000): RunResult => {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout,
    env: sdkEnv(),
  });
  return {
    command: commandString(command, args),
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
  };
};

const readIfExists = (filePath: string) => (existsSync(filePath) ? readFileSync(filePath, "utf8") : "");
const readConfigValue = (config: string, key: string) =>
  config.match(new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=\\s*(.+)$`, "m"))?.[1]?.trim() ?? "unknown";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const runAdb = (args: string[], timeout = 15000) =>
  spawnSync(adbPath, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout,
    env: sdkEnv(),
  });

const commandOutputTail = (result: ReturnType<typeof spawnSync>) => ({
  stdoutTail: tail(String(result.stdout ?? "")),
  stderrTail: tail(String(result.stderr ?? "")),
});

const stopProbeEmulator = () => {
  const killResult = runAdb(["-s", BOOT_PROBE_SERIAL, "emu", "kill"], 5000);
  return {
    exitCode: killResult.status,
    signal: killResult.signal,
    ...commandOutputTail(killResult),
  };
};

const runBootProbe = async () => {
  const stdoutLines: string[] = [];
  const stderrLines: string[] = [];
  const commandArgs = [
    `@${AVD_NAME}`,
    "-port",
    String(BOOT_PROBE_PORT),
    "-no-window",
    "-no-audio",
    "-no-boot-anim",
    "-gpu",
    "software",
    "-no-accel",
    "-no-snapshot",
    "-no-metrics",
  ];
  const command = `${emulatorPath} ${commandArgs.join(" ")}`;
  const emulator = spawn(emulatorPath, commandArgs, {
    cwd: process.cwd(),
    env: sdkEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  });

  const captureLines = (chunk: Buffer, target: string[]) => {
    target.push(...chunk.toString("utf8").split(/\r?\n/).filter(Boolean));
    if (target.length > 80) {
      target.splice(0, target.length - 80);
    }
  };
  emulator.stdout.on("data", (chunk: Buffer) => captureLines(chunk, stdoutLines));
  emulator.stderr.on("data", (chunk: Buffer) => captureLines(chunk, stderrLines));

  let exitCode: number | null = null;
  let signal: NodeJS.Signals | null = null;
  emulator.on("exit", (code, exitSignal) => {
    exitCode = code;
    signal = exitSignal;
  });

  const polls: Array<{
    elapsedSeconds: number;
    adbState: string;
    systemBootCompleted: string;
    bootAnimationState: string;
  }> = [];
  let reachedStartup = false;
  let adbOnline = false;
  let systemBootCompleted = false;
  let bootAnimationStopped = false;

  for (let elapsedSeconds = 0; elapsedSeconds < BOOT_PROBE_TIMEOUT_SECONDS; elapsedSeconds += BOOT_PROBE_POLL_SECONDS) {
    await sleep(BOOT_PROBE_POLL_SECONDS * 1000);
    const combinedOutput = [...stdoutLines, ...stderrLines].join("\n");
    reachedStartup ||= /Emulator is performing a full startup/.test(combinedOutput);

    const adbStateResult = runAdb(["-s", BOOT_PROBE_SERIAL, "get-state"], 5000);
    const adbState = String(adbStateResult.stdout ?? "").trim() || String(adbStateResult.stderr ?? "").trim();
    adbOnline ||= adbState === "device";

    const bootCompletedResult = adbOnline ? runAdb(["-s", BOOT_PROBE_SERIAL, "shell", "getprop", "sys.boot_completed"], 5000) : undefined;
    const bootAnimationResult = adbOnline ? runAdb(["-s", BOOT_PROBE_SERIAL, "shell", "getprop", "init.svc.bootanim"], 5000) : undefined;
    const systemBootCompletedValue = String(bootCompletedResult?.stdout ?? "").trim();
    const bootAnimationState = String(bootAnimationResult?.stdout ?? "").trim();
    systemBootCompleted ||= systemBootCompletedValue === "1";
    bootAnimationStopped ||= bootAnimationState === "stopped";

    polls.push({
      elapsedSeconds: elapsedSeconds + BOOT_PROBE_POLL_SECONDS,
      adbState,
      systemBootCompleted: systemBootCompletedValue,
      bootAnimationState,
    });

    if (systemBootCompleted && bootAnimationStopped) {
      break;
    }
  }

  const stopResult = stopProbeEmulator();
  if (!emulator.killed) {
    emulator.kill("SIGTERM");
  }
  await sleep(1000);
  if (exitCode === null && !emulator.killed) {
    emulator.kill("SIGKILL");
  }

  const result = systemBootCompleted
    ? "system_boot_completed"
    : adbOnline
      ? "adb_online_without_system_boot"
      : reachedStartup
        ? "startup_timeout_without_adb_online"
        : "startup_not_reached";

  return {
    attempted: true,
    command: `emulator @${AVD_NAME} -port ${BOOT_PROBE_PORT} -no-window -no-audio -no-boot-anim -gpu software -no-accel -no-snapshot -no-metrics`,
    timeoutSeconds: BOOT_PROBE_TIMEOUT_SECONDS,
    pollSeconds: BOOT_PROBE_POLL_SECONDS,
    port: BOOT_PROBE_PORT,
    serial: BOOT_PROBE_SERIAL,
    reachedStartup,
    adbOnline,
    systemBootCompleted,
    bootAnimationStopped,
    bootCompleted: systemBootCompleted,
    result,
    exitCode,
    signal,
    polls: polls.slice(-20),
    stopResult,
    stdoutTail: stdoutLines.slice(-24),
    stderrTail: stderrLines.slice(-24),
  };
};

const adbPath = path.join(SDK_ROOT, "platform-tools", "adb");
const emulatorPath = path.join(SDK_ROOT, "emulator", "emulator");
const avdConfigPath = path.join(process.env.HOME ?? "", ".android", "avd", `${AVD_NAME}.avd`, "config.ini");

const writeReport = (report: Record<string, unknown>) => {
  const existingSdk = (report.sdk ?? {}) as Record<string, unknown>;
  mkdirSync(ARTIFACT_DIR, { recursive: true });
  writeFileSync(
    OUTPUT_PATH,
    `${JSON.stringify(
      {
        ...report,
        sdk: {
          ...existingSdk,
          root: SDK_ROOT,
          rootSource: resolvedSdk.source,
          defaultRoot: DEFAULT_SDK_ROOT,
          adbPath,
          adbExists: existsSync(adbPath),
          emulatorPath,
          emulatorExists: existsSync(emulatorPath),
          localLibsPath: path.join(SDK_ROOT, "local-libs"),
          localLibsPresent: existsSync(path.join(SDK_ROOT, "local-libs")),
        },
        sourceSnapshots: buildSourceSnapshots(),
      },
      null,
      2,
    )}\n`,
  );
};

const main = async () => {
  if (process.env[BOOT_PROBE_EXECUTION_GATE] !== "1") {
    assert(existsSync(OUTPUT_PATH), "android emulator probe reuse requires an existing report");
    const existingReport = JSON.parse(readFileSync(OUTPUT_PATH, "utf8")) as Record<string, unknown>;
    assert.equal(existingReport.passed, true, "android emulator probe reuse requires a passing existing report");
    assert(
      (existingReport.bootProbe as { attempted?: boolean } | undefined)?.attempted,
      "android emulator probe reuse requires prior boot probe evidence",
    );
    writeReport({
      ...existingReport,
      reusedExistingBootProbe: true,
      bootProbeExecutionGate: BOOT_PROBE_EXECUTION_GATE,
      bootProbeExecutionGateSatisfied: false,
      refreshedAt: new Date().toISOString(),
    });
    console.log(`Android emulator probe report reused with refreshed source snapshots. Set ${BOOT_PROBE_EXECUTION_GATE}=1 to repeat the boot probe.`);
    return;
  }

  const sdkmanagerPath = path.join(SDK_ROOT, "cmdline-tools", "latest", "bin", "sdkmanager");
  const avdmanagerPath = path.join(SDK_ROOT, "cmdline-tools", "latest", "bin", "avdmanager");
  const sdkManagerVersion = runCommand(sdkmanagerPath, [`--sdk_root=${SDK_ROOT}`, "--version"]);
  const installedPackages = runCommand(sdkmanagerPath, [`--sdk_root=${SDK_ROOT}`, "--list_installed"], 30000);
  const adbVersion = runCommand(adbPath, ["version"]);
  const emulatorVersion = runCommand(emulatorPath, ["-version"]);
  const accelCheck = runCommand(emulatorPath, ["-accel-check"]);
  const avdList = runCommand(avdmanagerPath, ["list", "avd"]);
  const adbDevices = runCommand(adbPath, ["devices", "-l"]);
  const avdConfig = readIfExists(avdConfigPath);
  const bootProbe = await runBootProbe();

  const report = {
    generatedAt: new Date().toISOString(),
    passed: true,
    sdk: {
      root: SDK_ROOT,
      rootSource: resolvedSdk.source,
      defaultRoot: DEFAULT_SDK_ROOT,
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
        device: avdConfig.includes("hw.device.name = Nexus 5") || avdConfig.includes("hw.device.name=Nexus 5") ? "Nexus 5" : "unknown",
        cpuCores: readConfigValue(avdConfig, "hw.cpu.ncore"),
        ramSize: readConfigValue(avdConfig, "hw.ramSize"),
        lcd: {
          width: readConfigValue(avdConfig, "hw.lcd.width"),
          height: readConfigValue(avdConfig, "hw.lcd.height"),
          density: readConfigValue(avdConfig, "hw.lcd.density"),
        },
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
    bootProbe,
    bootProbeExecutionGate: BOOT_PROBE_EXECUTION_GATE,
    bootProbeExecutionGateSatisfied: true,
    checks: [
      "Android SDK command line tools are installed in the user SDK directory",
      "platform-tools adb is installed and executable",
      "Android emulator is installed and executable when user-level local libraries are added to LD_LIBRARY_PATH",
      "API 35 Google APIs x86_64 system image is installed",
      "bead_count_api35_light AVD exists with a reduced display, RAM, and CPU profile",
      "hardware acceleration is unavailable on this host",
      "headless emulator boot was attempted and adb/system boot state was polled from the launched emulator serial",
    ],
    limitation:
      "This records Android SDK and emulator boot readiness only. It does not install or launch the Expo app, and it does not execute OS pickers, share sheets, gestures, native screen review, or native responsiveness cases.",
  };

  assert(
    ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.sdk.rootSource),
    "Android emulator probe report must record the Android SDK root source",
  );
  assert.equal(report.sdk.defaultRoot, DEFAULT_SDK_ROOT, "Android emulator probe report must record the default Android SDK root");
  assert(report.sdk.adbExists, "Android SDK adb is missing");
  assert(report.sdk.emulatorExists, "Android SDK emulator is missing");
  assert(report.avd.configExists, "bead_count_api35_light AVD config is missing");
  assert(/platform-tools/.test(installedPackages.stdoutTail.join("\n")), "platform-tools package is not installed");
  assert(/system-images;android-35;google_apis;x86_64/.test(installedPackages.stdoutTail.join("\n")), "API 35 x86_64 system image is not installed");
  assert(/Android emulator version/.test(emulatorVersion.stdoutTail.join("\n")), "emulator version did not run");
  assert(/KVM requires/.test(accelCheck.stdoutTail.join("\n")) || /KVM requires/.test(accelCheck.stderrTail.join("\n")), "KVM acceleration status was not recorded");
  assert(report.bootProbe.reachedStartup, "boot probe did not reach emulator startup");
  assert(report.bootProbe.adbOnline, "boot probe did not reach adb-online state");

  writeReport(report);
  console.log(`Android emulator probe recorded: ${report.bootProbe.result}.`);
};

main().catch((error) => {
  stopProbeEmulator();
  throw error;
});
