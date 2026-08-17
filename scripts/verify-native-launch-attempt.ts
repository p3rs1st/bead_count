import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import zlib from "node:zlib";

type RunResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdoutTail: string[];
  stderrTail: string[];
};

type SourceSnapshot = {
  file: string;
  sha256: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-launch-attempt-report.json");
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
const AVD_NAME = "bead_count_api30_light";
const AVD_CONFIG_PATH = path.join(process.env.HOME ?? "", ".android", "avd", `${AVD_NAME}.avd`, "config.ini");
const OBSERVED_LOG_PATH = "/tmp/bead_count_api30_clean_launch.log";
const DIRECT_APK_PATH = "/tmp/bead_count_prebuild_1785160650/android/app/build/outputs/apk/debug/app-debug.apk";
const RELEASE_APK_PATH = "/tmp/bead_count_prebuild_1785160650/android/app/build/outputs/apk/release/app-release.apk";
const RECORDED_UNIVERSAL_RELEASE_APK_BYTES = 70643370;
const X86_RELEASE_APK_PATH = "/tmp/bead_count_apks/app-release-x86_64.apk";
const OPTIMIZED_X86_RELEASE_APK_PATH = "/tmp/bead_count_apks_optimized/app-release-optimized-x86_64.apk";
const OPTIMIZED_X86_RELEASE_METADATA_PATH = "/tmp/bead_count_apks_optimized/output-metadata-optimized-x86_64.json";
const OPTIMIZED_X86_RELEASE_BUILD_LOG_PATH = "/tmp/bead_count_assemble_release_optimized_1785175504.log";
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
const X86_RELEASE_RUNTIME_DIR = path.join(ARTIFACT_DIR, "native-runtime-x86-release");
const x86ReleaseRuntimeFile = (name: string) => path.join(X86_RELEASE_RUNTIME_DIR, name);
const X86_RELEASE_RUNTIME_FILES = {
  buildObservedAt: x86ReleaseRuntimeFile("android-x86-release-attempt-observed-at.txt"),
  apkPath: x86ReleaseRuntimeFile("android-x86-release-apk-path.txt"),
  apkSize: x86ReleaseRuntimeFile("android-x86-release-apk-size.txt"),
  outputMetadata: x86ReleaseRuntimeFile("android-x86-release-output-metadata.json"),
  buildLogPath: x86ReleaseRuntimeFile("android-x86-release-build-log-path.txt"),
  buildLogEvidence: x86ReleaseRuntimeFile("android-x86-release-build-log-evidence.txt"),
  api35ObservedAt: x86ReleaseRuntimeFile("android-api35-x86-release-attempt-observed-at.txt"),
  api35InstallAttempt: x86ReleaseRuntimeFile("android-api35-x86-release-install-attempt.txt"),
  api35AdbStateAfterInstall: x86ReleaseRuntimeFile("android-api35-x86-release-adb-state-after-install.txt"),
  api35PmAppAfterInstall: x86ReleaseRuntimeFile("android-api35-x86-release-pm-app-after-install.txt"),
  api35PmSettingsAfterInstall: x86ReleaseRuntimeFile("android-api35-x86-release-pm-settings-after-install.txt"),
  api35SysBootCompletedAfterInstall: x86ReleaseRuntimeFile("android-api35-x86-release-sys-boot-completed-after-install.txt"),
  api35DataDfAfterInstall: x86ReleaseRuntimeFile("android-api35-x86-release-data-df-after-install.txt"),
  api35LogcatAfterInstall: x86ReleaseRuntimeFile("android-api35-x86-release-logcat-tail-after-install.txt"),
  api35MonkeyLaunch: x86ReleaseRuntimeFile("android-api35-x86-release-monkey-launch.txt"),
  api35LaunchAfter45sScreenshot: x86ReleaseRuntimeFile("android-api35-x86-release-launch-after-45s.png"),
  api35ScreencapStatus: x86ReleaseRuntimeFile("android-api35-x86-release-screencap-after-45s-status.txt"),
  api35Window: x86ReleaseRuntimeFile("android-api35-x86-release-dumpsys-window.txt"),
  api35Activity: x86ReleaseRuntimeFile("android-api35-x86-release-dumpsys-activity.txt"),
  api35Processes: x86ReleaseRuntimeFile("android-api35-x86-release-dumpsys-processes.txt"),
  api35Gfxinfo: x86ReleaseRuntimeFile("android-api35-x86-release-gfxinfo.txt"),
  api35Package: x86ReleaseRuntimeFile("android-api35-x86-release-package.txt"),
  api35Logcat: x86ReleaseRuntimeFile("android-api35-x86-release-logcat-tail.txt"),
  api35AppRelatedLogcat: x86ReleaseRuntimeFile("android-api35-x86-release-logcat-app-related.txt"),
};
const DIRECT_START_RUNTIME_DIR = path.join(ARTIFACT_DIR, "native-runtime-direct-start");
const directStartRuntimeFile = (name: string) => path.join(DIRECT_START_RUNTIME_DIR, name);
const DIRECT_START_RUNTIME_FILES = {
  observedAt: directStartRuntimeFile("android-api35-direct-start-observed-at.txt"),
  preflight: directStartRuntimeFile("android-api35-direct-start-preflight.txt"),
  installAttempt: directStartRuntimeFile("android-api35-direct-start-install-attempt.txt"),
  pmAppAfterInstall: directStartRuntimeFile("android-api35-direct-start-pm-app-after-install.txt"),
  resolveActivity: directStartRuntimeFile("android-api35-direct-start-resolve-activity.txt"),
  sysBootCompletedAfterInstall: directStartRuntimeFile("android-api35-direct-start-sys-boot-completed-after-install.txt"),
  amStart: directStartRuntimeFile("android-api35-direct-start-am-start.txt"),
  after45sScreenshot: directStartRuntimeFile("android-api35-direct-start-after-45s.png"),
  screencapStatus: directStartRuntimeFile("android-api35-direct-start-screencap-after-45s-status.txt"),
  window: directStartRuntimeFile("android-api35-direct-start-dumpsys-window.txt"),
  activity: directStartRuntimeFile("android-api35-direct-start-dumpsys-activity.txt"),
  activityTop: directStartRuntimeFile("android-api35-direct-start-dumpsys-activity-top.txt"),
  processes: directStartRuntimeFile("android-api35-direct-start-dumpsys-processes.txt"),
  gfxinfo: directStartRuntimeFile("android-api35-direct-start-gfxinfo.txt"),
  package: directStartRuntimeFile("android-api35-direct-start-package.txt"),
  pidofApp: directStartRuntimeFile("android-api35-direct-start-pidof-app.txt"),
  logcat: directStartRuntimeFile("android-api35-direct-start-logcat-tail.txt"),
  appRelatedLogcat: directStartRuntimeFile("android-api35-direct-start-logcat-app-related.txt"),
};
const OPTIMIZED_DIRECT_START_RUNTIME_DIR = path.join(ARTIFACT_DIR, "native-runtime-optimized-direct-start");
const optimizedDirectStartRuntimeFile = (name: string) => path.join(OPTIMIZED_DIRECT_START_RUNTIME_DIR, name);
const OPTIMIZED_DIRECT_START_RUNTIME_FILES = {
  observedAt: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-observed-at.txt"),
  preflight: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-preflight.txt"),
  firstAdbWait: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-adb-wait.txt"),
  firstEmulatorExitStatus: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-emulator-exit-status.txt"),
  firstEmulatorLogTail: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-emulator-log-tail.txt"),
  wipeAdbWait: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-adb-wait-wipe.txt"),
  wipeStatus: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-emulator-wipe-status.txt"),
  wipeLogTail: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-emulator-wipe-log-tail.txt"),
  localLibsPath: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-local-libs-path.txt"),
  localLibsAdbWait: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-adb-wait-local-libs.txt"),
  localLibsBootWait: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-boot-wait-local-libs.txt"),
  localLibsFinalLogTail: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-emulator-local-libs-final-log-tail.txt"),
  localLibsFinalErrTail: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-emulator-local-libs-final-err-tail.txt"),
  servicePreinstall: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-service-preinstall.txt"),
  installAttempt: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-install.txt"),
  postinstall: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-postinstall.txt"),
  finalStatus: optimizedDirectStartRuntimeFile("android-api35-optimized-direct-start-final-status.txt"),
};
const HEADLESS_DIRECT_START_RUNTIME_DIR = path.join(ARTIFACT_DIR, "native-runtime-headless-direct-start");
const headlessDirectStartRuntimeFile = (name: string) => path.join(HEADLESS_DIRECT_START_RUNTIME_DIR, name);
const HEADLESS_DIRECT_START_RUNTIME_FILES = {
  observedAt: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-observed-at.txt"),
  preflight: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-preflight.txt"),
  localLibsPath: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-local-libs-path.txt"),
  adbWait: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-adb-wait.txt"),
  bootWait: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-boot-wait.txt"),
  install: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-install.txt"),
  postinstall: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-postinstall.txt"),
  servicePreinstall: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-service-preinstall.txt"),
  amStart: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-am-start.txt"),
  activity: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-dumpsys-activity.txt"),
  window: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-dumpsys-window.txt"),
  pidofApp: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-pidof-app.txt"),
  gfxinfo: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-gfxinfo.txt"),
  logcat: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-logcat-tail.txt"),
  finalStatus: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-final-status.txt"),
  cleanup: headlessDirectStartRuntimeFile("android-api35-headless-direct-start-cleanup.txt"),
};
const HEADLESS_UI_SMOKE_RUNTIME_DIR = path.join(ARTIFACT_DIR, "native-runtime-headless-ui-smoke");
const headlessUiSmokeRuntimeFile = (name: string) => path.join(HEADLESS_UI_SMOKE_RUNTIME_DIR, name);
const HEADLESS_UI_SMOKE_RUNTIME_FILES = {
  observedAt: headlessUiSmokeRuntimeFile("android-api35-headless-ui-smoke-observed-at.txt"),
  preflight: headlessUiSmokeRuntimeFile("android-api35-headless-ui-smoke-preflight.txt"),
  localLibsPath: headlessUiSmokeRuntimeFile("android-api35-headless-ui-smoke-local-libs-path.txt"),
  adbWait: headlessUiSmokeRuntimeFile("android-api35-headless-ui-smoke-adb-wait.txt"),
  bootWait: headlessUiSmokeRuntimeFile("android-api35-headless-ui-smoke-boot-wait.txt"),
  install: headlessUiSmokeRuntimeFile("android-api35-headless-ui-smoke-install.txt"),
  emulatorLog: headlessUiSmokeRuntimeFile("android-api35-headless-ui-smoke-emulator.log"),
  finalStatus: headlessUiSmokeRuntimeFile("android-api35-headless-ui-smoke-final-status.txt"),
  cleanup: headlessUiSmokeRuntimeFile("android-api35-headless-ui-smoke-cleanup.txt"),
};
const HEADLESS_PERSISTED_UI_PROBE_RUNTIME_DIR = path.join(ARTIFACT_DIR, "native-runtime-headless-persisted-ui-probe");
const headlessPersistedUiProbeRuntimeFile = (name: string) =>
  path.join(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_DIR, name);
const HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES = {
  observedAt: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-observed-at.txt"),
  preflight: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-preflight.txt"),
  localLibsPath: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-local-libs-path.txt"),
  adbWait: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-adb-wait.txt"),
  bootWait: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-boot-wait.txt"),
  pmPathBeforeInstall: headlessPersistedUiProbeRuntimeFile(
    "android-api35-headless-persisted-ui-probe-pm-path-before-install.txt",
  ),
  install: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-install.txt"),
  pmPathAfterInstall: headlessPersistedUiProbeRuntimeFile(
    "android-api35-headless-persisted-ui-probe-pm-path-after-install.txt",
  ),
  amStart: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-am-start.txt"),
  pidofApp: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-pidof-app.txt"),
  activity: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-dumpsys-activity.txt"),
  window: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-dumpsys-window.txt"),
  gfxinfo: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-gfxinfo.txt"),
  uiautomatorStatus: headlessPersistedUiProbeRuntimeFile(
    "android-api35-headless-persisted-ui-probe-uiautomator-initial-status.txt",
  ),
  uiautomatorPull: headlessPersistedUiProbeRuntimeFile(
    "android-api35-headless-persisted-ui-probe-uiautomator-initial-pull.txt",
  ),
  screenshot: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-initial.png"),
  screencapStatus: headlessPersistedUiProbeRuntimeFile(
    "android-api35-headless-persisted-ui-probe-screencap-initial-status.txt",
  ),
  logcat: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-logcat-tail.txt"),
  finalStatus: headlessPersistedUiProbeRuntimeFile("android-api35-headless-persisted-ui-probe-final-status.txt"),
};
const HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_DIR = path.join(
  ARTIFACT_DIR,
  "native-runtime-headless-recommended-ui-probe",
);
const headlessRecommendedUiProbeRuntimeFile = (name: string) =>
  path.join(HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_DIR, name);
const HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_FILES = {
  observedAt: headlessRecommendedUiProbeRuntimeFile("android-api35-headless-recommended-ui-probe-observed-at.txt"),
  preflight: headlessRecommendedUiProbeRuntimeFile("android-api35-headless-recommended-ui-probe-preflight.txt"),
  localLibsPath: headlessRecommendedUiProbeRuntimeFile("android-api35-headless-recommended-ui-probe-local-libs-path.txt"),
  adbStartServer: headlessRecommendedUiProbeRuntimeFile("android-api35-headless-recommended-ui-probe-adb-start-server.txt"),
  adbWait: headlessRecommendedUiProbeRuntimeFile("android-api35-headless-recommended-ui-probe-adb-wait.txt"),
  bootWait: headlessRecommendedUiProbeRuntimeFile("android-api35-headless-recommended-ui-probe-boot-wait.txt"),
  emulatorLog: headlessRecommendedUiProbeRuntimeFile("android-api35-headless-recommended-ui-probe-emulator.log"),
  emulatorErr: headlessRecommendedUiProbeRuntimeFile("android-api35-headless-recommended-ui-probe-emulator.err"),
  emulatorPid: headlessRecommendedUiProbeRuntimeFile("android-api35-headless-recommended-ui-probe-emulator.pid"),
  prekill: headlessRecommendedUiProbeRuntimeFile("android-api35-headless-recommended-ui-probe-prekill.txt"),
  finalStatus: headlessRecommendedUiProbeRuntimeFile("android-api35-headless-recommended-ui-probe-final-status.txt"),
};
const HEADLESS_QUICK_UI_CAPTURE_RUNTIME_DIR = path.join(ARTIFACT_DIR, "native-runtime-headless-quick-ui-capture");
const headlessQuickUiCaptureRuntimeFile = (name: string) => path.join(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_DIR, name);
const HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES = {
  observedAt: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-observed-at.txt"),
  preflight: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-preflight.txt"),
  localLibsPath: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-local-libs-path.txt"),
  adbWait: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-adb-wait.txt"),
  bootWait: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-boot-wait.txt"),
  install: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-install.txt"),
  amStart: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-am-start.txt"),
  screenshot: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-initial.png"),
  screencapStatus: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-screencap-initial-status.txt"),
  uiautomatorStatus: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-uiautomator-status.txt"),
  emulatorLog: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-emulator.log"),
  emulatorErr: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-emulator.err"),
  finalStatus: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-final-status.txt"),
  cleanup: headlessQuickUiCaptureRuntimeFile("android-api35-headless-quick-ui-capture-cleanup.txt"),
};
const sourceSnapshotPaths = [
  "scripts/verify-native-launch-attempt.ts",
  "App.tsx",
  "index.ts",
  "app.json",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "src/lib/files.ts",
  "src/lib/inventory.ts",
  "src/lib/palette.ts",
  "src/lib/patternRecognition.ts",
  "src/lib/storage.ts",
  "src/lib/types.ts",
  "docs/test-cases/native-direct-build-attempt-report.json",
] as const;

const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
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
const fileSizeIfExists = (filePath: string) => (existsSync(filePath) ? statSync(filePath).size : 0);
const pngStats = (filePath: string) => {
  if (!existsSync(filePath)) {
    return { width: 0, height: 0, bytes: 0, darkRatio: 0, lightRatio: 0, quantizedColorBuckets: 0 };
  }
  const png = readFileSync(filePath);
  let offset = 8;
  let width = 0;
  let height = 0;
  const idatChunks: Buffer[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += length + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const bytesPerPixel = 4;
  const stride = width * bytesPerPixel;
  let position = 0;
  let previous = Buffer.alloc(stride);
  let dark = 0;
  let light = 0;
  let total = 0;
  const colors = new Set<string>();
  for (let y = 0; y < height; y += 1) {
    const filter = raw[position];
    position += 1;
    const row = Buffer.from(raw.subarray(position, position + stride));
    position += stride;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= bytesPerPixel ? row[x - bytesPerPixel] : 0;
      const up = previous[x];
      const upperLeft = x >= bytesPerPixel ? previous[x - bytesPerPixel] : 0;
      let value = row[x];
      if (filter === 1) value = (value + left) & 255;
      else if (filter === 2) value = (value + up) & 255;
      else if (filter === 3) value = (value + Math.floor((left + up) / 2)) & 255;
      else if (filter === 4) {
        const prediction = left + up - upperLeft;
        const leftDistance = Math.abs(prediction - left);
        const upDistance = Math.abs(prediction - up);
        const upperLeftDistance = Math.abs(prediction - upperLeft);
        const paeth =
          leftDistance <= upDistance && leftDistance <= upperLeftDistance
            ? left
            : upDistance <= upperLeftDistance
              ? up
              : upperLeft;
        value = (value + paeth) & 255;
      }
      row[x] = value;
    }
    for (let x = 0; x < stride; x += bytesPerPixel) {
      const red = row[x];
      const green = row[x + 1];
      const blue = row[x + 2];
      const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      total += 1;
      if (luminance < 80) dark += 1;
      if (luminance > 230) light += 1;
      colors.add(`${red >> 4},${green >> 4},${blue >> 4}`);
    }
    previous = row;
  }
  return {
    width,
    height,
    bytes: png.length,
    darkRatio: Number((dark / total).toFixed(4)),
    lightRatio: Number((light / total).toFixed(4)),
    quantizedColorBuckets: colors.size,
  };
};
const artifactEntries = (files: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(files).map(([key, filePath]) => [
      key,
      {
        path: path.relative(process.cwd(), filePath),
        presentAtGeneration: existsSync(filePath),
        bytes: fileSizeIfExists(filePath),
      },
    ]),
  );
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

const sdkmanagerPath = path.join(SDK_ROOT, "cmdline-tools", "latest", "bin", "sdkmanager");
const avdmanagerPath = path.join(SDK_ROOT, "cmdline-tools", "latest", "bin", "avdmanager");
const adbPath = path.join(SDK_ROOT, "platform-tools", "adb");
const sdkManagerVersion = runCommand(sdkmanagerPath, [`--sdk_root=${SDK_ROOT}`, "--version"]);
const installedPackages = runCommand(sdkmanagerPath, [`--sdk_root=${SDK_ROOT}`, "--list_installed"], 30000);
const avdList = runCommand(avdmanagerPath, ["list", "avd"]);
const adbDevices = runCommand(adbPath, ["devices", "-l"]);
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
const x86ReleaseBuildLogEvidence = readIfExists(X86_RELEASE_RUNTIME_FILES.buildLogEvidence);
const x86ReleaseApkSize = readIfExists(X86_RELEASE_RUNTIME_FILES.apkSize);
const x86ReleaseApi35InstallAttempt = readIfExists(X86_RELEASE_RUNTIME_FILES.api35InstallAttempt);
const x86ReleaseApi35AdbStateAfterInstall = readIfExists(X86_RELEASE_RUNTIME_FILES.api35AdbStateAfterInstall);
const x86ReleaseApi35PmAppAfterInstall = readIfExists(X86_RELEASE_RUNTIME_FILES.api35PmAppAfterInstall);
const x86ReleaseApi35PmSettingsAfterInstall = readIfExists(X86_RELEASE_RUNTIME_FILES.api35PmSettingsAfterInstall);
const x86ReleaseApi35SysBootCompletedAfterInstall = readIfExists(X86_RELEASE_RUNTIME_FILES.api35SysBootCompletedAfterInstall);
const x86ReleaseApi35DataDfAfterInstall = readIfExists(X86_RELEASE_RUNTIME_FILES.api35DataDfAfterInstall);
const x86ReleaseApi35LogcatAfterInstall = readIfExists(X86_RELEASE_RUNTIME_FILES.api35LogcatAfterInstall);
const x86ReleaseApi35MonkeyLaunch = readIfExists(X86_RELEASE_RUNTIME_FILES.api35MonkeyLaunch);
const x86ReleaseApi35ScreencapStatus = readIfExists(X86_RELEASE_RUNTIME_FILES.api35ScreencapStatus);
const x86ReleaseApi35Window = readIfExists(X86_RELEASE_RUNTIME_FILES.api35Window);
const x86ReleaseApi35Activity = readIfExists(X86_RELEASE_RUNTIME_FILES.api35Activity);
const x86ReleaseApi35Processes = readIfExists(X86_RELEASE_RUNTIME_FILES.api35Processes);
const x86ReleaseApi35Gfxinfo = readIfExists(X86_RELEASE_RUNTIME_FILES.api35Gfxinfo);
const x86ReleaseApi35Package = readIfExists(X86_RELEASE_RUNTIME_FILES.api35Package);
const x86ReleaseApi35Logcat = readIfExists(X86_RELEASE_RUNTIME_FILES.api35Logcat);
const x86ReleaseApi35AppRelatedLogcat = readIfExists(X86_RELEASE_RUNTIME_FILES.api35AppRelatedLogcat);
const x86ReleaseApi35SystemUiProcessBlock = processBlock(x86ReleaseApi35Processes, "com.android.systemui");
const x86ReleaseApi35LauncherProcessBlock = processBlock(x86ReleaseApi35Processes, "com.google.android.apps.nexuslauncher");
const directStartPreflight = readIfExists(DIRECT_START_RUNTIME_FILES.preflight);
const directStartInstallAttempt = readIfExists(DIRECT_START_RUNTIME_FILES.installAttempt);
const directStartPmAppAfterInstall = readIfExists(DIRECT_START_RUNTIME_FILES.pmAppAfterInstall);
const directStartResolveActivity = readIfExists(DIRECT_START_RUNTIME_FILES.resolveActivity);
const directStartSysBootCompletedAfterInstall = readIfExists(DIRECT_START_RUNTIME_FILES.sysBootCompletedAfterInstall);
const directStartAmStart = readIfExists(DIRECT_START_RUNTIME_FILES.amStart);
const directStartScreencapStatus = readIfExists(DIRECT_START_RUNTIME_FILES.screencapStatus);
const directStartWindow = readIfExists(DIRECT_START_RUNTIME_FILES.window);
const directStartActivity = readIfExists(DIRECT_START_RUNTIME_FILES.activity);
const directStartActivityTop = readIfExists(DIRECT_START_RUNTIME_FILES.activityTop);
const directStartProcesses = readIfExists(DIRECT_START_RUNTIME_FILES.processes);
const directStartGfxinfo = readIfExists(DIRECT_START_RUNTIME_FILES.gfxinfo);
const directStartPackage = readIfExists(DIRECT_START_RUNTIME_FILES.package);
const directStartPidofApp = readIfExists(DIRECT_START_RUNTIME_FILES.pidofApp);
const directStartLogcat = readIfExists(DIRECT_START_RUNTIME_FILES.logcat);
const directStartAppRelatedLogcat = readIfExists(DIRECT_START_RUNTIME_FILES.appRelatedLogcat);
const optimizedMetadataText = readIfExists(OPTIMIZED_X86_RELEASE_METADATA_PATH);
const optimizedMetadata = optimizedMetadataText ? JSON.parse(optimizedMetadataText) : {};
const optimizedBuildLog = readIfExists(OPTIMIZED_X86_RELEASE_BUILD_LOG_PATH);
const optimizedPreflight = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.preflight);
const optimizedFirstAdbWait = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.firstAdbWait);
const optimizedFirstEmulatorExitStatus = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.firstEmulatorExitStatus);
const optimizedFirstEmulatorLogTail = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.firstEmulatorLogTail);
const optimizedWipeAdbWait = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.wipeAdbWait);
const optimizedWipeStatus = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.wipeStatus);
const optimizedWipeLogTail = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.wipeLogTail);
const optimizedLocalLibsPath = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.localLibsPath);
const optimizedLocalLibsAdbWait = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.localLibsAdbWait);
const optimizedLocalLibsBootWait = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.localLibsBootWait);
const optimizedLocalLibsFinalLogTail = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.localLibsFinalLogTail);
const optimizedLocalLibsFinalErrTail = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.localLibsFinalErrTail);
const optimizedServicePreinstall = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.servicePreinstall);
const optimizedInstallAttempt = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.installAttempt);
const optimizedPostinstall = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.postinstall);
const optimizedFinalStatus = readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.finalStatus);
const headlessDirectStartObservedAt = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.observedAt);
const headlessDirectStartLocalLibsPath = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.localLibsPath);
const headlessDirectStartAdbWait = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.adbWait);
const headlessDirectStartBootWait = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.bootWait);
const headlessDirectStartInstall = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.install);
const headlessDirectStartPostinstall = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.postinstall);
const headlessDirectStartAmStart = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.amStart);
const headlessDirectStartActivity = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.activity);
const headlessDirectStartWindow = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.window);
const headlessDirectStartPidofApp = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.pidofApp);
const headlessDirectStartGfxinfo = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.gfxinfo);
const headlessDirectStartLogcat = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.logcat);
const headlessDirectStartFinalStatus = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.finalStatus);
const headlessDirectStartCleanup = readIfExists(HEADLESS_DIRECT_START_RUNTIME_FILES.cleanup);
const headlessUiSmokeBootWait = readIfExists(HEADLESS_UI_SMOKE_RUNTIME_FILES.bootWait);
const headlessUiSmokeInstall = readIfExists(HEADLESS_UI_SMOKE_RUNTIME_FILES.install);
const headlessUiSmokeEmulatorLog = readIfExists(HEADLESS_UI_SMOKE_RUNTIME_FILES.emulatorLog);
const headlessUiSmokeFinalStatus = readIfExists(HEADLESS_UI_SMOKE_RUNTIME_FILES.finalStatus);
const headlessUiSmokeCleanup = readIfExists(HEADLESS_UI_SMOKE_RUNTIME_FILES.cleanup);
const headlessPersistedUiProbeObservedAt = readIfExists(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.observedAt);
const headlessPersistedUiProbeAdbWait = readIfExists(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.adbWait);
const headlessPersistedUiProbeBootWait = readIfExists(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.bootWait);
const headlessPersistedUiProbePmPathBeforeInstall = readIfExists(
  HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.pmPathBeforeInstall,
);
const headlessPersistedUiProbeInstall = readIfExists(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.install);
const headlessPersistedUiProbePmPathAfterInstall = readIfExists(
  HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.pmPathAfterInstall,
);
const headlessPersistedUiProbeAmStart = readIfExists(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.amStart);
const headlessPersistedUiProbePidofApp = readIfExists(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.pidofApp);
const headlessPersistedUiProbeActivity = readIfExists(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.activity);
const headlessPersistedUiProbeWindow = readIfExists(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.window);
const headlessPersistedUiProbeGfxinfo = readIfExists(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.gfxinfo);
const headlessPersistedUiProbeUiautomatorStatus = readIfExists(
  HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.uiautomatorStatus,
);
const headlessPersistedUiProbeUiautomatorPull = readIfExists(
  HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.uiautomatorPull,
);
const headlessPersistedUiProbeScreencapStatus = readIfExists(
  HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.screencapStatus,
);
const headlessPersistedUiProbeFinalStatus = readIfExists(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.finalStatus);
const headlessRecommendedUiProbeObservedAt = readIfExists(HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_FILES.observedAt);
const headlessRecommendedUiProbePreflight = readIfExists(HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_FILES.preflight);
const headlessRecommendedUiProbeLocalLibsPath = readIfExists(HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_FILES.localLibsPath);
const headlessRecommendedUiProbeAdbWait = readIfExists(HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_FILES.adbWait);
const headlessRecommendedUiProbeBootWait = readIfExists(HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_FILES.bootWait);
const headlessRecommendedUiProbeEmulatorLog = readIfExists(HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_FILES.emulatorLog);
const headlessRecommendedUiProbeEmulatorErr = readIfExists(HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_FILES.emulatorErr);
const headlessRecommendedUiProbeFinalStatus = readIfExists(HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_FILES.finalStatus);
const headlessQuickUiCaptureObservedAt = readIfExists(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES.observedAt);
const headlessQuickUiCapturePreflight = readIfExists(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES.preflight);
const headlessQuickUiCaptureAdbWait = readIfExists(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES.adbWait);
const headlessQuickUiCaptureBootWait = readIfExists(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES.bootWait);
const headlessQuickUiCaptureInstall = readIfExists(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES.install);
const headlessQuickUiCaptureAmStart = readIfExists(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES.amStart);
const headlessQuickUiCaptureScreencapStatus = readIfExists(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES.screencapStatus);
const headlessQuickUiCaptureUiautomatorStatus = readIfExists(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES.uiautomatorStatus);
const headlessQuickUiCaptureEmulatorLog = readIfExists(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES.emulatorLog);
const headlessQuickUiCaptureFinalStatus = readIfExists(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES.finalStatus);
const headlessQuickUiCapturePngStats = pngStats(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES.screenshot);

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
  artifacts: artifactEntries(DIRECT_RUNTIME_FILES),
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
    note: "Recorded universal release APK attempt. The temporary app-release.apk path was later overwritten by the smaller x86_64-only rebuild.",
    presentAtGeneration: true,
    bytes: RECORDED_UNIVERSAL_RELEASE_APK_BYTES,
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
  artifacts: artifactEntries(RELEASE_RUNTIME_FILES),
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
    note: "Recorded universal release APK attempt. The temporary app-release.apk path was later overwritten by the smaller x86_64-only rebuild.",
    presentAtGeneration: true,
    bytes: RECORDED_UNIVERSAL_RELEASE_APK_BYTES,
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
  artifacts: artifactEntries(API30_RELEASE_RUNTIME_FILES),
  result: "api30_release_install_broke_package_service_before_launch",
  checks: [
    "API 30 lightweight emulator reached adb device state with package manager available before install",
    "Release APK push completed through adb install --no-streaming",
    "Package install failed with cmd: Failure calling service package: Broken pipe (32)",
    "After the install failure, pm/cmd package calls returned cmd: Can't find service: package or the device went offline",
    "No API 30 release APK launch, picker, share-sheet, gesture, native visual review, or responsiveness validation could be executed",
  ],
};

const x86OnlyReleaseAttempt = {
  observedAt: "2026-07-28",
  avdName: "bead_count_api35_light",
  serial: "emulator-5584",
  packageName: "com.anonymous.bead_count",
  apk: {
    path: X86_RELEASE_APK_PATH,
    presentAtGeneration: existsSync(X86_RELEASE_APK_PATH),
    bytes: fileSizeIfExists(X86_RELEASE_APK_PATH),
    recordedSizeLine: x86ReleaseApkSize.trim() || "unknown",
  },
  buildEvidence: {
    command:
      "./gradlew :app:assembleRelease -PreactNativeArchitectures=x86_64 --no-daemon --stacktrace --console=plain --info --max-workers=4",
    buildSuccessful: /BUILD SUCCESSFUL in 29s/.test(x86ReleaseBuildLogEvidence),
    abiFilterChanged: /Value of input property 'abiFilters' has changed/.test(x86ReleaseBuildLogEvidence),
    taskGraphIncludesX86OnlyNativeBuild:
      /configureCMakeRelWithDebInfo\[x86_64\]/.test(x86ReleaseBuildLogEvidence) &&
      /buildCMakeRelWithDebInfo\[x86_64\]/.test(x86ReleaseBuildLogEvidence),
  },
  deviceEvidenceAfterInstall: {
    androidRelease: "15",
    abi: "x86_64",
    adbState: x86ReleaseApi35AdbStateAfterInstall.match(/^device/m)?.[0] ?? "unknown",
    sysBootCompleted: x86ReleaseApi35SysBootCompletedAfterInstall.match(/^1$/m)?.[0] ?? "unknown",
    settingsPackagePath: x86ReleaseApi35PmSettingsAfterInstall.match(/^package:.+$/m)?.[0] ?? "unknown",
    dataAvailableLine: x86ReleaseApi35DataDfAfterInstall.match(/\/data\/user\/0$/m)?.[0] ?? "unknown",
  },
  installEvidence: {
    command: `adb -s emulator-5584 install --no-streaming -r -t ${X86_RELEASE_APK_PATH}`,
    pushedApk: /1 file pushed/.test(x86ReleaseApi35InstallAttempt),
    pushedBytes: Number(x86ReleaseApi35InstallAttempt.match(/\((\d+) bytes in/)?.[1] ?? 0),
    exitCode: Number(x86ReleaseApi35InstallAttempt.match(/exit_code: (\d+)/)?.[1] ?? -1),
    result: /exit_code: 124/.test(x86ReleaseApi35InstallAttempt) ? "timed_out_after_push" : "unknown",
    packagePath: x86ReleaseApi35PmAppAfterInstall.match(/^package:.+$/m)?.[0] ?? "unknown",
    packagePathPresent: /package:\/data\/app\/.+\/com\.anonymous\.bead_count-.+\/base\.apk/.test(
      x86ReleaseApi35PmAppAfterInstall,
    ),
    packageDumpPresent: /pkg=Package\{[^}]+ com\.anonymous\.bead_count\}/.test(x86ReleaseApi35Package),
    versionCodeTargetSdk: x86ReleaseApi35Package.match(/versionCode=1 minSdk=24 targetSdk=36/)?.[0] ?? "unknown",
    firstInstallTime: x86ReleaseApi35Package.match(/firstInstallTime=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    postInstallSystemAnrSeen: /ANR in com\.google\.android\.googlequicksearchbox:interactor/.test(
      x86ReleaseApi35LogcatAfterInstall,
    ),
  },
  launchEvidence: {
    command: "adb -s emulator-5584 shell monkey -p com.anonymous.bead_count -c android.intent.category.LAUNCHER 1",
    monkeyExitCode: Number(x86ReleaseApi35MonkeyLaunch.match(/exit_code: (\d+)/)?.[1] ?? -1),
    monkeyEventsInjected: Number(x86ReleaseApi35MonkeyLaunch.match(/Events injected: (\d+)/)?.[1] ?? 0),
    focusedApp: x86ReleaseApi35Window.match(/mFocusedApp=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    currentFocus: x86ReleaseApi35Window.match(/mCurrentFocus=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    obscuringWindow: x86ReleaseApi35Window.match(/mObscuringWindow=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    mainActivityVisible: /com\.anonymous\.bead_count\/\.MainActivity/.test(x86ReleaseApi35Activity),
    appProcessPresent: /ProcessRecord\{[^}]+:com\.anonymous\.bead_count\//.test(x86ReleaseApi35Processes),
    appRelatedDexLoaded: /Successfully loaded .+com\.anonymous\.bead_count.+base\.odex/.test(
      x86ReleaseApi35AppRelatedLogcat,
    ),
  },
  responsivenessEvidence: {
    systemUiMarkedNotResponding: /mCrashing=false null mNotResponding=true/.test(x86ReleaseApi35SystemUiProcessBlock),
    launcherMarkedNotResponding: /mCrashing=false null mNotResponding=true/.test(x86ReleaseApi35LauncherProcessBlock),
    launcherAnrDialogFocused: /Application Not Responding: com\.google\.android\.apps\.nexuslauncher/.test(
      x86ReleaseApi35Window,
    ),
    systemUiAnrDialogPresent: /Application Not Responding: com\.android\.systemui/.test(x86ReleaseApi35Window),
    appGfxinfoResult: x86ReleaseApi35Gfxinfo.match(/^No process found for: com\.anonymous\.bead_count$/m)?.[0] ?? "unknown",
    screencapExitCode: Number(x86ReleaseApi35ScreencapStatus.match(/screencap_exit_code: (\d+)/)?.[1] ?? -1),
    platformAnrLogPresent: /ANR in com\.android\.phone/.test(x86ReleaseApi35AppRelatedLogcat) ||
      /ANR in com\.android\.gms/.test(x86ReleaseApi35Logcat),
    result: "x86_release_installed_but_launcher_system_anr_prevented_app_foreground_validation",
  },
  artifacts: artifactEntries(X86_RELEASE_RUNTIME_FILES),
  checks: [
    "x86_64-only release build succeeded and reduced the APK to about 28M",
    "API 35 adb install --no-streaming pushed the smaller APK but timed out before printing Success",
    "Package manager nevertheless recorded com.anonymous.bead_count under /data/app with versionCode=1 minSdk=24 targetSdk=36",
    "monkey injected one launcher event for com.anonymous.bead_count",
    "The foreground window remained an ANR dialog for Nexus Launcher, and systemui was also marked not responding",
    "No com.anonymous.bead_count process or gfxinfo frames were available, so picker/share/gesture/native visual validation still did not run",
  ],
};

const directStartAttempt = {
  observedAt: "2026-07-28",
  avdName: "bead_count_api35_light",
  serial: "emulator-5584",
  packageName: "com.anonymous.bead_count",
  installEvidence: {
    command: `adb -s emulator-5584 install --no-streaming -r -t ${X86_RELEASE_APK_PATH}`,
    pushedApk: /1 file pushed/.test(directStartInstallAttempt),
    exitCode: Number(directStartInstallAttempt.match(/exit_code: (\d+)/)?.[1] ?? -1),
    result: /exit_code: 124/.test(directStartInstallAttempt) ? "timed_out_after_push" : "unknown",
    packagePath: directStartPmAppAfterInstall.match(/^package:.+$/m)?.[0] ?? "unknown",
    packagePathPresent: /package:\/data\/app\/.+\/com\.anonymous\.bead_count-.+\/base\.apk/.test(
      directStartPmAppAfterInstall,
    ),
    packageDumpPresent: /pkg=Package\{[^}]+ com\.anonymous\.bead_count\}/.test(directStartPackage),
    resolveActivity: /com\.anonymous\.bead_count\/\.MainActivity/.test(directStartResolveActivity),
    preflightPackageManagerAvailable: /settings_pm_before=package:/.test(directStartPreflight),
    sysBootCompletedAfterInstall: directStartSysBootCompletedAfterInstall.match(/^1$/m)?.[0] ?? "unknown",
  },
  launchEvidence: {
    command: "adb -s emulator-5584 shell am start -W -n com.anonymous.bead_count/.MainActivity",
    exitCode: Number(directStartAmStart.match(/exit_code: (\d+)/)?.[1] ?? -1),
    status: directStartAmStart.match(/^Status: (.+)$/m)?.[1]?.trim() ?? "unknown",
    launchState: directStartAmStart.match(/^LaunchState: (.+)$/m)?.[1]?.trim() ?? "unknown",
    activity: directStartAmStart.match(/^Activity: (.+)$/m)?.[1]?.trim() ?? "unknown",
    totalTimeMs: Number(directStartAmStart.match(/^TotalTime: (\d+)/m)?.[1] ?? 0),
    waitTimeMs: Number(directStartAmStart.match(/^WaitTime: (\d+)/m)?.[1] ?? 0),
    displayedMainActivity: /Displayed com\.anonymous\.bead_count\/\.MainActivity/.test(directStartAppRelatedLogcat),
    reactNativeMainStarted: /ReactNativeJS: Running "main"/.test(directStartAppRelatedLogcat),
    safeAreaWarningAfterMain: /ReactNativeJS: SafeAreaView has been deprecated/.test(directStartAppRelatedLogcat),
  },
  postLaunchEvidence: {
    focusedApp: directStartWindow.match(/mFocusedApp=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    currentFocus: directStartWindow.match(/mCurrentFocus=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    mainActivityVisibleAfter45s: /com\.anonymous\.bead_count\/\.MainActivity/.test(directStartActivity),
    appPidAfter45s: directStartPidofApp.trim() || "unknown",
    pidofExitCode: Number(directStartPidofApp.match(/exit_code: (\d+)/)?.[1] ?? -1),
    activityDumpTimedOut: /SERVICE 'activity' DUMP TIMEOUT/.test(directStartProcesses),
    gfxinfoTimedOut: /SERVICE 'gfxinfo' DUMP TIMEOUT/.test(directStartGfxinfo),
    activityServiceMissingInTopDump: /Can't find service: activity/.test(directStartActivityTop),
    screencapExitCode: Number(directStartScreencapStatus.match(/screencap_exit_code: (\d+)/)?.[1] ?? -1),
    systemUiAnrDialogPresent: /Application Not Responding: com\.android\.systemui/.test(directStartWindow),
    launcherFocusedAfter45s: /com\.google\.android\.apps\.nexuslauncher/.test(directStartWindow),
    cpuPressureSaturated: /some avg10=100\.00/.test(directStartAppRelatedLogcat),
    appCpuObservedInAnr: /\d+% \d+\/com\.anonymous\.bead_count/.test(directStartAppRelatedLogcat),
    result: "direct_am_start_reached_rn_main_but_runtime_services_timed_out",
  },
  artifacts: artifactEntries(DIRECT_START_RUNTIME_FILES),
  checks: [
    "Direct am start resolved com.anonymous.bead_count/.MainActivity and returned Status: ok",
    "ActivityTaskManager logged Displayed com.anonymous.bead_count/.MainActivity and ReactNativeJS logged Running \"main\"",
    "The direct start took about 40 seconds in the no-KVM emulator",
    "After 45 seconds, focus had returned to Nexus Launcher while SystemUI ANR was still present",
    "activity and gfxinfo dumps timed out or became unavailable, and pidof did not find a live bead_count process",
    "Direct am start is closer than monkey launch but still does not provide usable picker/share/gesture/native visual validation",
  ],
};

const optimizedDirectStartAttempt = {
  observedAt: readIfExists(OPTIMIZED_DIRECT_START_RUNTIME_FILES.observedAt).trim() || "2026-07-28T02:09:17+08:00",
  avdName: "bead_count_api35_light",
  serial: "emulator-5584",
  packageName: "com.anonymous.bead_count",
  apk: {
    path: OPTIMIZED_X86_RELEASE_APK_PATH,
    presentAtGeneration: existsSync(OPTIMIZED_X86_RELEASE_APK_PATH),
    bytes: fileSizeIfExists(OPTIMIZED_X86_RELEASE_APK_PATH),
  },
  buildEvidence: {
    command:
      "./gradlew :app:assembleRelease -PreactNativeArchitectures=x86_64 --no-daemon --stacktrace --console=plain --info --max-workers=4",
    prebuildDir: "/tmp/bead_count_prebuild_1785175504",
    buildLogPath: OPTIMIZED_X86_RELEASE_BUILD_LOG_PATH,
    buildSuccessful: /BUILD SUCCESSFUL in 1m 1s/.test([optimizedPreflight, optimizedBuildLog].join("\n")),
    actionableTasksLine:
      [optimizedPreflight, optimizedBuildLog].join("\n").match(/277 actionable tasks: 249 executed, 28 up-to-date/)?.[0] ??
      "unknown",
    applicationId: optimizedMetadata.applicationId ?? "unknown",
    variantName: optimizedMetadata.variantName ?? "unknown",
    versionCode: optimizedMetadata.elements?.[0]?.versionCode ?? 0,
    versionName: optimizedMetadata.elements?.[0]?.versionName ?? "unknown",
    outputFile: optimizedMetadata.elements?.[0]?.outputFile ?? "unknown",
  },
  firstEmulatorAttempt: {
    reachedAdbDevice: /emulator-5584\s+device/.test(optimizedFirstAdbWait),
    exitedBeforeAdbDevice:
      !/emulator-5584\s+device/.test(optimizedFirstAdbWait) && /List of devices attached/.test(optimizedFirstEmulatorExitStatus),
    logStoppedAtGraphicsInit:
      /Initializing gfxstream backend/.test(optimizedFirstEmulatorLogTail) &&
      /Added library: .+libvulkan\.so/.test(optimizedFirstEmulatorLogTail),
  },
  wipeAttempt: {
    exitedBeforeAdbDevice:
      /emulator process exited before adb device/.test(optimizedWipeAdbWait) &&
      /List of devices attached/.test(optimizedWipeStatus),
    missingLibX11Xcb: /Could not open libX11-xcb\.so\.1, give up/.test(optimizedWipeLogTail),
  },
  localLibsAttempt: {
    ldLibraryPathIncludesX11Xcb: /libx11-xcb1\/usr\/lib\/x86_64-linux-gnu/.test(optimizedLocalLibsPath),
    libX11XcbOpened: /SharedLibrary::open for \[libX11-xcb\.so\.1\]/.test(optimizedLocalLibsFinalLogTail),
    reachedAdbDevice: /emulator-5584\s+device/.test(optimizedLocalLibsAdbWait),
    sysBootCompletedReached: /^.+sys\.boot_completed=1$/m.test(optimizedLocalLibsBootWait),
    sysBootCompletedStayedEmpty: /^.+sys\.boot_completed=$/m.test(optimizedLocalLibsBootWait),
    deviceMissingBeforeInstall: /device 'emulator-5584' not found/.test(optimizedServicePreinstall),
    finalAdbDevicesEmpty:
      /adb_devices:\nList of devices attached\s*$/m.test(optimizedFinalStatus) && !/emulator-5584\s+device/.test(optimizedFinalStatus),
    finalErrTail: tail(optimizedLocalLibsFinalErrTail, 4),
  },
  installEvidence: {
    command: `adb -s emulator-5584 install --no-streaming -r -t ${OPTIMIZED_X86_RELEASE_APK_PATH}`,
    exitCode: Number(optimizedInstallAttempt.match(/exit_code=(\d+)/)?.[1] ?? -1),
    result: /device 'emulator-5584' not found/.test(optimizedInstallAttempt) ? "device_not_found_before_install" : "unknown",
    pushedApk: /1 file pushed/.test(optimizedInstallAttempt),
    postinstallPackageMissing: /adb: device 'emulator-5584' not found/.test(optimizedPostinstall),
  },
  artifacts: artifactEntries(OPTIMIZED_DIRECT_START_RUNTIME_FILES),
  checks: [
    "After lazy-loading startup modules, a fresh optimized x86_64 release APK built successfully from the current source",
    "The first optimized emulator retry exited before adb reported a usable device",
    "A wipe-data retry failed at emulator startup with missing libX11-xcb.so.1",
    "Adding SDK local-libs to LD_LIBRARY_PATH allowed libX11-xcb.so.1 to load and reached emulator-5584 device once",
    "The local-libs retry never reached stable sys.boot_completed=1 and the emulator disappeared from adb before install",
    "adb install therefore failed with device_not_found_before_install, so no optimized APK native interaction evidence was produced",
  ],
  result: "optimized_x86_release_built_but_emulator_unstable_before_install",
};

const headlessDirectStartAttempt = {
  observedAt: headlessDirectStartObservedAt.trim() || "2026-07-28T02:27:03+08:00",
  avdName: "bead_count_api35_light",
  serial: "emulator-5586",
  packageName: "com.anonymous.bead_count",
  command:
    "emulator @bead_count_api35_light -port 5586 -no-window -no-audio -no-boot-anim -no-snapshot -no-accel -gpu swiftshader_indirect -verbose",
  apk: {
    path: OPTIMIZED_X86_RELEASE_APK_PATH,
    presentAtGeneration: existsSync(OPTIMIZED_X86_RELEASE_APK_PATH),
    bytes: fileSizeIfExists(OPTIMIZED_X86_RELEASE_APK_PATH),
  },
  bootEvidence: {
    reachedAdbDevice: /emulator-5586\s+device/.test(headlessDirectStartAdbWait),
    sysBootCompletedReached: /^.+sys\.boot_completed=1 bootanim=stopped$/m.test(headlessDirectStartBootWait),
    localLibsPathIncludesX11Xcb: /libx11-xcb1\/usr\/lib\/x86_64-linux-gnu/.test(
      headlessDirectStartLocalLibsPath,
    ),
  },
  installEvidence: {
    command: `adb -s emulator-5586 install --no-streaming -r -t ${OPTIMIZED_X86_RELEASE_APK_PATH}`,
    pushedApk: /1 file pushed/.test(headlessDirectStartInstall),
    pushedBytes: Number(headlessDirectStartInstall.match(/\((\d+) bytes in/)?.[1] ?? 0),
    exitCode: Number(headlessDirectStartInstall.match(/exit_code=(\d+)/)?.[1] ?? -1),
    result: /Success/.test(headlessDirectStartInstall) ? "Success" : "unknown",
    packagePathPresent: /package:\/data\/app\/.+\/com\.anonymous\.bead_count-.+\/base\.apk/.test(
      headlessDirectStartPostinstall,
    ),
    packageDumpPresent: /pkg=Package\{[^}]+ com\.anonymous\.bead_count\}/.test(headlessDirectStartPostinstall),
    resolveActivity: /com\.anonymous\.bead_count\/\.MainActivity/.test(headlessDirectStartPostinstall),
    primaryCpuAbi: headlessDirectStartPostinstall.match(/primaryCpuAbi=([^\n]+)/)?.[1]?.trim() ?? "unknown",
  },
  launchEvidence: {
    command: "adb -s emulator-5586 shell am start -W -n com.anonymous.bead_count/.MainActivity",
    exitCode: Number(headlessDirectStartAmStart.match(/exit_code=(\d+)/)?.[1] ?? -1),
    status: headlessDirectStartAmStart.match(/^Status: (.+)$/m)?.[1]?.trim() ?? "unknown",
    launchState: headlessDirectStartAmStart.match(/^LaunchState: (.+)$/m)?.[1]?.trim() ?? "unknown",
    activity: headlessDirectStartAmStart.match(/^Activity: (.+)$/m)?.[1]?.trim() ?? "unknown",
    totalTimeMs: Number(headlessDirectStartAmStart.match(/^TotalTime: (\d+)/m)?.[1] ?? 0),
    waitTimeMs: Number(headlessDirectStartAmStart.match(/^WaitTime: (\d+)/m)?.[1] ?? 0),
    mainActivityResumed: /ResumedActivity: ActivityRecord\{[^}]+ com\.anonymous\.bead_count\/\.MainActivity/.test(
      headlessDirectStartActivity,
    ),
    mainActivityVisible: /A=10209:com\.anonymous\.bead_count U=0 visible=true/.test(headlessDirectStartActivity),
    firstWindowDrawn: /firstWindowDrawn=true/.test(headlessDirectStartActivity),
    currentFocus: headlessDirectStartWindow.match(/mCurrentFocus=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    focusedApp: headlessDirectStartWindow.match(/mFocusedApp=([^\n]+)/)?.[1]?.trim() ?? "unknown",
    appPid: headlessDirectStartPidofApp.match(/^(\d+)$/m)?.[1] ?? "unknown",
    pidofExitCode: Number(headlessDirectStartPidofApp.match(/exit_code=(\d+)/)?.[1] ?? -1),
  },
  responsivenessEvidence: {
    totalFramesRendered: Number(headlessDirectStartGfxinfo.match(/Total frames rendered: (\d+)/)?.[1] ?? 0),
    jankyFramesLine: headlessDirectStartGfxinfo.match(/Janky frames: [^\n]+/)?.[0] ?? "unknown",
    p50FrameTime: headlessDirectStartGfxinfo.match(/50th percentile: [^\n]+/)?.[0] ?? "unknown",
    systemUiAnrWindowPresent: /Application Not Responding: com\.android\.systemui/.test(headlessDirectStartWindow),
    mediaProviderAnrLogPresent: /ANR in com\.google\.android\.providers\.media\.module/.test(
      headlessDirectStartLogcat,
    ),
    appCpuObservedInAnr: /\d+(\.\d+)?% \d+\/com\.anonymous\.bead_count/.test(headlessDirectStartLogcat),
    emulatorKilledCleanly: /OK: killing emulator/.test(headlessDirectStartCleanup),
    finalAdbDevicePresentBeforeCleanup: /emulator-5586\s+device/.test(headlessDirectStartFinalStatus),
    result: "headless_direct_start_reached_foreground_mainactivity_but_janky_under_system_anr_pressure",
  },
  artifacts: artifactEntries(HEADLESS_DIRECT_START_RUNTIME_FILES),
  checks: [
    "Headless API 35 emulator with SDK local-libs reached sys.boot_completed=1",
    "Optimized current-source x86_64 release APK installed successfully with adb install --no-streaming",
    "Direct am start returned Status: ok for com.anonymous.bead_count/.MainActivity",
    "dumpsys recorded MainActivity as resumed, visible, firstWindowDrawn=true, and current focus",
    "pidof found the bead_count app process after launch",
    "gfxinfo still recorded 100% janky frames and system ANR pressure remained, so native UI smoke did not pass",
  ],
};

const headlessUiSmokeAttempt = {
  observedAt: readIfExists(HEADLESS_UI_SMOKE_RUNTIME_FILES.observedAt).trim() || "2026-07-28T02:37:26+08:00",
  avdName: "bead_count_api35_light",
  serial: "emulator-5588",
  packageName: "com.anonymous.bead_count",
  bootEvidence: {
    reachedAdbDevice: /emulator-5588\s+device/.test(readIfExists(HEADLESS_UI_SMOKE_RUNTIME_FILES.adbWait)),
    sysBootCompletedReached: /^.+sys\.boot_completed=1 bootanim=stopped$/m.test(headlessUiSmokeBootWait),
  },
  installEvidence: {
    command: `adb -s emulator-5588 install --no-streaming -r -t ${OPTIMIZED_X86_RELEASE_APK_PATH}`,
    pushedApk: /1 file pushed/.test(headlessUiSmokeInstall),
    pushedBytes: Number(headlessUiSmokeInstall.match(/\((\d+) bytes in/)?.[1] ?? 0),
    result: /- waiting for device -/.test(headlessUiSmokeInstall) ? "hung_after_apk_push_waiting_for_device" : "unknown",
    installCompleted: /Success/.test(headlessUiSmokeInstall),
  },
  shellEvidence: {
    emulatorInternalSettingsTimedOut: /Timed out with running command \|.+settings put system accelerometer_rotation 1/.test(
      headlessUiSmokeEmulatorLog,
    ),
    emulatorInternalBroadcastTimedOut: /Timed out with running command \|.+multidisplay\.START/.test(
      headlessUiSmokeEmulatorLog,
    ),
    statusCheckGetpropHung: /adb shell getprop sys\.boot_completed hung/.test(headlessUiSmokeFinalStatus),
    cleanupSucceeded: /OK: killing emulator/.test(headlessUiSmokeCleanup),
    noDeviceAfterCleanup: /adb_devices_after_cleanup=List of devices attached/.test(headlessUiSmokeFinalStatus),
    result: "headless_ui_smoke_blocked_by_unstable_adb_shell_after_boot_and_apk_push",
  },
  artifacts: artifactEntries(HEADLESS_UI_SMOKE_RUNTIME_FILES),
  checks: [
    "Second headless API 35 smoke run reached sys.boot_completed=1",
    "The optimized APK push completed, but adb install did not reach Success",
    "The emulator's own post-boot adb shell settings/broadcast commands timed out",
    "Additional adb shell getprop status checks hung, so UIAutomator/screenshot/tap smoke could not proceed",
    "The emulator was killed and no adb/qemu process remained afterward",
  ],
};

const headlessPersistedUiProbeAttempt = {
  observedAt: headlessPersistedUiProbeObservedAt.trim() || "2026-07-28T02:51:12+08:00",
  avdName: "bead_count_api35_light",
  serial: "emulator-5590",
  packageName: "com.anonymous.bead_count",
  bootEvidence: {
    reachedAdbDevice: /emulator-5590\s+device/.test(headlessPersistedUiProbeAdbWait),
    sysBootCompletedReached: /^.+sys\.boot_completed=1 bootanim=stopped$/m.test(headlessPersistedUiProbeBootWait),
  },
  packageEvidence: {
    packagePersistedBeforeInstall: /package:\/data\/app\/.+\/com\.anonymous\.bead_count-.+\/base\.apk/.test(
      headlessPersistedUiProbePmPathBeforeInstall,
    ),
    skippedInstallBecausePackageAlreadyPresent: /skipped_install=package_already_present/.test(
      headlessPersistedUiProbeInstall,
    ),
    packageStillPresentAfterSkippedInstall: /package:\/data\/app\/.+\/com\.anonymous\.bead_count-.+\/base\.apk/.test(
      headlessPersistedUiProbePmPathAfterInstall,
    ),
  },
  launchEvidence: {
    command: "adb -s emulator-5590 shell am start -W -n com.anonymous.bead_count/.MainActivity",
    exitCode: Number(headlessPersistedUiProbeAmStart.match(/exit_code=(\d+)/)?.[1] ?? -1),
    errorType: headlessPersistedUiProbeAmStart.match(/^Error type (\d+)$/m)?.[1] ?? "unknown",
    errorMessage: headlessPersistedUiProbeAmStart.match(/^Error: (.+)$/m)?.[1]?.trim() ?? "unknown",
    appPidFound: /^(\d+)$/m.test(headlessPersistedUiProbePidofApp),
    pidofExitCode: Number(headlessPersistedUiProbePidofApp.match(/exit_code=(\d+)/)?.[1] ?? -1),
  },
  uiEvidence: {
    fallbackHomeVisible: /com\.android\.settings\/com\.android\.settings\.FallbackHome/.test(
      headlessPersistedUiProbeWindow,
    ),
    mainActivityVisible: /com\.anonymous\.bead_count\/\.MainActivity/.test(headlessPersistedUiProbeActivity),
    activityDumpTimedOut: /SERVICE 'activity' DUMP TIMEOUT/.test(headlessPersistedUiProbeActivity),
    gfxinfoTimedOut: /SERVICE 'gfxinfo' DUMP TIMEOUT/.test(headlessPersistedUiProbeGfxinfo),
    uiautomatorExitCode: Number(headlessPersistedUiProbeUiautomatorStatus.match(/exit_code=(\d+)/)?.[1] ?? -1),
    uiautomatorPullExitCode: Number(headlessPersistedUiProbeUiautomatorPull.match(/exit_code=(\d+)/)?.[1] ?? -1),
    screencapExitCode: Number(headlessPersistedUiProbeScreencapStatus.match(/exit_code=(\d+)/)?.[1] ?? -1),
    screenshotBytes: fileSizeIfExists(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES.screenshot),
    finalAdbDevicePresent: /emulator-5590\s+device/.test(headlessPersistedUiProbeFinalStatus),
    result: "persisted_package_probe_captured_system_screenshot_but_activity_start_failed",
  },
  artifacts: artifactEntries(HEADLESS_PERSISTED_UI_PROBE_RUNTIME_FILES),
  checks: [
    "A later no-snapshot headless boot found the optimized APK still present in emulator userdata before reinstall",
    "The probe skipped reinstall and confirmed the package path remained visible afterward",
    "Direct am start failed with Error type 3: Activity class does not exist despite pm path being present",
    "The foreground window remained Android FallbackHome, not bead_count MainActivity",
    "screencap produced a 720x1280 PNG, but UIAutomator and gfxinfo did not produce usable app UI evidence",
  ],
};

const headlessRecommendedUiProbeAttempt = {
  observedAt: headlessRecommendedUiProbeObservedAt.trim() || "2026-07-28T03:03:45+08:00",
  avdName: "bead_count_api35_light",
  serial: "emulator-5582",
  packageName: "com.anonymous.bead_count",
  command:
    "emulator @bead_count_api35_light -port 5582 -no-window -no-audio -no-boot-anim -no-snapshot -no-accel -gpu swiftshader_indirect -verbose",
  apk: {
    path: OPTIMIZED_X86_RELEASE_APK_PATH,
    presentAtGeneration: existsSync(OPTIMIZED_X86_RELEASE_APK_PATH),
    bytes: Number(headlessRecommendedUiProbePreflight.match(/^apk_bytes=(\d+)$/m)?.[1] ?? 0),
  },
  bootEvidence: {
    reachedAdbDevice: /wait_exit_code=0/.test(headlessRecommendedUiProbeAdbWait),
    sawDeviceStateDuringBootPoll: /^.+state=device sys\.boot_completed= bootanim=$/m.test(
      headlessRecommendedUiProbeBootWait,
    ),
    sysBootCompletedReached: /^.+sys\.boot_completed=1/m.test(headlessRecommendedUiProbeBootWait),
    localLibsPathIncludesX11Xcb: /libx11-xcb1\/usr\/lib\/x86_64-linux-gnu/.test(
      headlessRecommendedUiProbeLocalLibsPath,
    ),
    recommendedPortRangeUsed:
      /Requested console port 5582: Inferring adb port 5583/.test(headlessRecommendedUiProbeEmulatorLog) &&
      !/outside the recommended range/.test(headlessRecommendedUiProbeEmulatorLog),
  },
  runtimeEvidence: {
    emulatorStartedHeadless: /qemu-system-x86_64-headless/.test(headlessRecommendedUiProbeEmulatorLog),
    fullStartupAttempted: /Emulator is performing a full startup/.test(headlessRecommendedUiProbeEmulatorLog),
    emulatorErrWarnings: tail(headlessRecommendedUiProbeEmulatorErr, 5),
    finalStatusResult:
      headlessRecommendedUiProbeFinalStatus.match(/^result=(.+)$/m)?.[1]?.trim() ??
      "recommended_port_probe_boot_incomplete",
    installAttempted: /install_attempted=yes/.test(headlessRecommendedUiProbeFinalStatus),
    activityStartAttempted: /activity_start_attempted=yes/.test(headlessRecommendedUiProbeFinalStatus),
    uiEvidenceCaptured: /ui_evidence_captured=yes/.test(headlessRecommendedUiProbeFinalStatus),
    blocker: headlessRecommendedUiProbeFinalStatus.match(/^blocker=(.+)$/m)?.[1]?.trim() ?? "unknown",
    result: "recommended_port_probe_boot_incomplete_before_install_or_ui_capture",
  },
  artifacts: artifactEntries(HEADLESS_RECOMMENDED_UI_PROBE_RUNTIME_FILES),
  checks: [
    "A follow-up headless API 35 probe used recommended emulator port 5582 to avoid the earlier outside-range adb warning",
    "The emulator launched headlessly with SDK local-libs and reached an adb wait exit code of 0",
    "Boot polling observed device state, but sys.boot_completed stayed empty before the probe stopped progressing",
    "No install, am start, UIAutomator, screenshot, tap-flow, picker, share-sheet, gesture, or native visual evidence was captured",
  ],
};

const headlessQuickUiCaptureAttempt = {
  observedAt: headlessQuickUiCaptureObservedAt.trim() || "2026-07-28T03:12:17+08:00",
  avdName: "bead_count_api35_light",
  serial: "emulator-5586",
  packageName: "com.anonymous.bead_count",
  command:
    "emulator @bead_count_api35_light -port 5586 -no-window -no-audio -no-boot-anim -no-snapshot -no-accel -gpu swiftshader_indirect -verbose",
  apk: {
    path: OPTIMIZED_X86_RELEASE_APK_PATH,
    presentAtGeneration: existsSync(OPTIMIZED_X86_RELEASE_APK_PATH),
    bytes: Number(headlessQuickUiCapturePreflight.match(/^apk_bytes=(\d+)$/m)?.[1] ?? 0),
  },
  bootEvidence: {
    reachedAdbDevice: /emulator-5586\s+device/.test(headlessQuickUiCaptureAdbWait),
    sysBootCompletedReached: /^.+sys\.boot_completed=1 bootanim=stopped$/m.test(headlessQuickUiCaptureBootWait),
    emulatorBootCompletedLine: /Boot completed in 266860 ms/.test(headlessQuickUiCaptureEmulatorLog),
  },
  installEvidence: {
    command: `adb -s emulator-5586 install --no-streaming -r -t ${OPTIMIZED_X86_RELEASE_APK_PATH}`,
    pushedApk: /1 file pushed/.test(headlessQuickUiCaptureInstall),
    pushedBytes: Number(headlessQuickUiCaptureInstall.match(/\((\d+) bytes in/)?.[1] ?? 0),
    exitCode: Number(headlessQuickUiCaptureInstall.match(/exit_code=(\d+)/)?.[1] ?? -1),
    installCompleted: /Success/.test(headlessQuickUiCaptureInstall),
    result: "install_timed_out_after_apk_push",
  },
  launchEvidence: {
    command: "adb -s emulator-5586 shell am start -W -n com.anonymous.bead_count/.MainActivity",
    exitCode: Number(headlessQuickUiCaptureAmStart.match(/exit_code=(\d+)/)?.[1] ?? -1),
    status: headlessQuickUiCaptureAmStart.match(/^Status: (.+)$/m)?.[1]?.trim() ?? "unknown",
    launchState: headlessQuickUiCaptureAmStart.match(/^LaunchState: (.+)$/m)?.[1]?.trim() ?? "unknown",
    activity: headlessQuickUiCaptureAmStart.match(/^Activity: (.+)$/m)?.[1]?.trim() ?? "unknown",
    waitTimeMs: Number(headlessQuickUiCaptureAmStart.match(/^WaitTime: (\d+)/m)?.[1] ?? 0),
  },
  uiEvidence: {
    screencapExitCode: Number(headlessQuickUiCaptureScreencapStatus.match(/exit_code=(\d+)/)?.[1] ?? -1),
    screenshotBytes: Number(headlessQuickUiCaptureScreencapStatus.match(/bytes=(\d+)/)?.[1] ?? 0),
    png: headlessQuickUiCapturePngStats,
    mostlyDark: headlessQuickUiCapturePngStats.darkRatio > 0.85,
    uiautomatorExitCode: Number(headlessQuickUiCaptureUiautomatorStatus.match(/exit_code=(\d+)/)?.[1] ?? -1),
    finalStatusResult:
      headlessQuickUiCaptureFinalStatus.match(/^result=(.+)$/m)?.[1]?.trim() ??
      "headless_quick_ui_capture_start_ok_screenshot_captured_but_not_usable_app_ui",
    result: "start_ok_screenshot_captured_but_not_usable_app_ui",
  },
  artifacts: artifactEntries(HEADLESS_QUICK_UI_CAPTURE_RUNTIME_FILES),
  checks: [
    "A quick capture retry reached sys.boot_completed=1 on emulator-5586",
    "adb install pushed the optimized APK but timed out before Success",
    "Direct am start still returned Status: ok for MainActivity",
    "screencap captured a valid 720x1280 PNG, but pixel analysis shows a mostly dark transition/system screen rather than usable bead_count UI",
    "UIAutomator XML, tap-flow, picker, share-sheet, gesture, responsiveness, and native visual validation remain blocked",
  ],
};

const report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  sdk: {
    root: SDK_ROOT,
    rootSource: resolvedSdk.source,
    defaultRoot: DEFAULT_SDK_ROOT,
    adbPath,
    emulatorPath: path.join(SDK_ROOT, "emulator", "emulator"),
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
  x86OnlyReleaseAttempt,
  directStartAttempt,
  optimizedDirectStartAttempt,
  headlessDirectStartAttempt,
  headlessUiSmokeAttempt,
  headlessPersistedUiProbeAttempt,
  headlessRecommendedUiProbeAttempt,
  headlessQuickUiCaptureAttempt,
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
    "A smaller x86_64-only release APK built successfully and installed on API 35, but launcher/systemui ANRs still prevented app foreground validation",
    "A direct am start attempt reached MainActivity display and ReactNativeJS main, but activity/gfxinfo services timed out before usable native validation",
    "After startup lazy-loading, a fresh optimized x86_64 release APK built successfully, but the no-KVM emulator disappeared before install and direct start could not be retried",
    "A headless API 35 direct-start retry with SDK local-libs later installed the optimized APK and foregrounded MainActivity",
    "The headless direct-start evidence still showed 100% janky frames and system ANR pressure, and a follow-up UI smoke run hung in adb shell before UIAutomator/screenshot/tap validation",
    "A persisted-package headless probe showed the package can remain in userdata and system screenshots can be captured, but direct activity start failed and foreground stayed on FallbackHome",
    "A recommended-port headless probe on emulator-5582 removed the outside-range port variable, but boot did not complete and no install or UI evidence was captured",
    "A quick UI capture retry reached boot completion, returned Status: ok from am start, and captured a PNG, but the screenshot was not usable bead_count app UI",
  ],
  limitation:
    "This records native launch attempts only. API 30 Expo Go launch crashed before app installation. API 30 direct release APK install pushed the APK but broke the package service with Broken pipe before launch. API 35 direct debug APK launch installed and displayed MainActivity, but the app/runtime became non-responsive with an ANR dialog and 100% janky recorded frames. API 35 direct universal release APK reached ReactNativeJS main and hasShownUi=true, but the software-emulated no-KVM environment focused a systemui ANR dialog and still recorded 100% janky frames. A follow-up x86_64-only release APK reduced package size and registered with package manager, but launcher/systemui ANRs prevented app foreground validation and no bead_count process frames were available. A direct am start probe bypassed monkey and reached MainActivity display plus ReactNativeJS main, but activity/gfxinfo services timed out and the app process was not alive at the final pidof probe. After startup lazy-loading, a fresh optimized x86_64 release APK built successfully. The first optimized local-libs retry still lost the emulator before install, but a later headless API 35 direct-start retry installed the optimized APK, returned Status: ok from am start, and recorded MainActivity resumed/current focus plus a live app pid. That is a real native launch breakthrough, but it is still not native UI validation because gfxinfo recorded 100% janky frames, system ANR pressure remained, and the follow-up UI smoke run hung in adb shell after APK push before UIAutomator, screenshot, picker, share-sheet, gesture, responsiveness, or native visual review could run. A later persisted-package probe found the APK still visible through pm path and captured a system screenshot, but direct am start then returned Error type 3 and the foreground stayed on Android FallbackHome, so package persistence also does not establish usable native app UI. A final recommended-port probe on emulator-5582 avoided the prior outside-range adb port warning, but boot did not complete and no install, am start, picker, share-sheet, gesture, screenshot, or native visual validation ran. A quick UI capture retry reached sys.boot_completed=1, got Status: ok from direct am start, and captured a valid PNG, but the screenshot is a mostly dark transition/system screen rather than usable bead_count inventory UI, and UIAutomator/tap-flow/native picker/share/gesture/manual visual validation still did not run.",
};

assert(
  ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.sdk.rootSource),
  "native launch attempt SDK source must use a supported source label",
);
assert.equal(report.sdk.defaultRoot, DEFAULT_SDK_ROOT, "native launch attempt must report the canonical default SDK root");
assert.equal(
  report.sdk.adbPath,
  path.join(report.sdk.root, "platform-tools", "adb"),
  "native launch attempt adb path must derive from the resolved SDK root",
);
assert.equal(
  report.sdk.emulatorPath,
  path.join(report.sdk.root, "emulator", "emulator"),
  "native launch attempt emulator path must derive from the resolved SDK root",
);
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
assert.equal(report.x86OnlyReleaseAttempt.apk.presentAtGeneration, true, "x86_64 release APK is missing");
assert(report.x86OnlyReleaseAttempt.apk.bytes > 20 * 1024 * 1024, "x86_64 release APK is unexpectedly small");
assert(report.x86OnlyReleaseAttempt.apk.bytes < 40 * 1024 * 1024, "x86_64 release APK is unexpectedly large");
assert.equal(report.x86OnlyReleaseAttempt.buildEvidence.buildSuccessful, true, "x86_64 release build success is missing");
assert.equal(report.x86OnlyReleaseAttempt.buildEvidence.abiFilterChanged, true, "x86_64 release ABI filter evidence is missing");
assert.equal(
  report.x86OnlyReleaseAttempt.buildEvidence.taskGraphIncludesX86OnlyNativeBuild,
  true,
  "x86_64 release native task evidence is missing",
);
assert.equal(report.x86OnlyReleaseAttempt.deviceEvidenceAfterInstall.adbState, "device", "x86_64 API 35 adb state is missing");
assert.equal(report.x86OnlyReleaseAttempt.deviceEvidenceAfterInstall.sysBootCompleted, "1", "x86_64 API 35 boot evidence is missing");
assert.equal(report.x86OnlyReleaseAttempt.installEvidence.pushedApk, true, "x86_64 APK push evidence is missing");
assert.equal(report.x86OnlyReleaseAttempt.installEvidence.exitCode, 124, "x86_64 install timeout exit code changed unexpectedly");
assert.equal(
  report.x86OnlyReleaseAttempt.installEvidence.result,
  "timed_out_after_push",
  "unexpected x86_64 install result",
);
assert.equal(
  report.x86OnlyReleaseAttempt.installEvidence.packagePathPresent,
  true,
  "x86_64 package path was not recorded after install timeout",
);
assert.equal(
  report.x86OnlyReleaseAttempt.installEvidence.packageDumpPresent,
  true,
  "x86_64 package dump was not recorded after install timeout",
);
assert.equal(report.x86OnlyReleaseAttempt.launchEvidence.monkeyExitCode, 0, "x86_64 monkey launch command failed");
assert.equal(report.x86OnlyReleaseAttempt.launchEvidence.monkeyEventsInjected, 1, "x86_64 monkey launch did not inject an event");
assert.equal(
  report.x86OnlyReleaseAttempt.launchEvidence.mainActivityVisible,
  false,
  "x86_64 attempt should not claim MainActivity visibility",
);
assert.equal(
  report.x86OnlyReleaseAttempt.responsivenessEvidence.systemUiMarkedNotResponding,
  true,
  "x86_64 systemui ANR process evidence is missing",
);
assert.equal(
  report.x86OnlyReleaseAttempt.responsivenessEvidence.launcherMarkedNotResponding,
  true,
  "x86_64 launcher ANR process evidence is missing",
);
assert.equal(
  report.x86OnlyReleaseAttempt.responsivenessEvidence.launcherAnrDialogFocused,
  true,
  "x86_64 launcher ANR dialog evidence is missing",
);
assert.equal(
  report.x86OnlyReleaseAttempt.responsivenessEvidence.appGfxinfoResult,
  "No process found for: com.anonymous.bead_count",
  "x86_64 app gfxinfo result changed unexpectedly",
);
assert.equal(
  report.x86OnlyReleaseAttempt.responsivenessEvidence.result,
  "x86_release_installed_but_launcher_system_anr_prevented_app_foreground_validation",
  "unexpected x86_64 release result",
);
for (const artifact of Object.values(report.x86OnlyReleaseAttempt.artifacts)) {
  assert.equal(artifact.presentAtGeneration, true, `${artifact.path} is missing`);
  assert(artifact.bytes > 0, `${artifact.path} is empty`);
}
assert.equal(report.directStartAttempt.installEvidence.pushedApk, true, "direct-start APK push evidence is missing");
assert.equal(report.directStartAttempt.installEvidence.exitCode, 124, "direct-start install timeout exit code changed unexpectedly");
assert.equal(report.directStartAttempt.installEvidence.packagePathPresent, true, "direct-start package path was not recorded");
assert.equal(report.directStartAttempt.installEvidence.packageDumpPresent, true, "direct-start package dump was not recorded");
assert.equal(report.directStartAttempt.installEvidence.resolveActivity, true, "direct-start MainActivity resolve evidence is missing");
assert.equal(
  report.directStartAttempt.installEvidence.sysBootCompletedAfterInstall,
  "1",
  "direct-start boot-completed evidence is missing",
);
assert.equal(report.directStartAttempt.launchEvidence.exitCode, 0, "direct am start command failed");
assert.equal(report.directStartAttempt.launchEvidence.status, "ok", "direct am start status changed unexpectedly");
assert.equal(report.directStartAttempt.launchEvidence.launchState, "COLD", "direct am start launch state changed unexpectedly");
assert.equal(
  report.directStartAttempt.launchEvidence.activity,
  "com.anonymous.bead_count/.MainActivity",
  "direct am start activity changed unexpectedly",
);
assert(report.directStartAttempt.launchEvidence.totalTimeMs > 30000, "direct am start total time should record slow startup");
assert.equal(
  report.directStartAttempt.launchEvidence.displayedMainActivity,
  true,
  "direct-start displayed MainActivity log is missing",
);
assert.equal(
  report.directStartAttempt.launchEvidence.reactNativeMainStarted,
  true,
  "direct-start ReactNativeJS main log is missing",
);
assert.equal(
  report.directStartAttempt.postLaunchEvidence.mainActivityVisibleAfter45s,
  false,
  "direct-start should not claim MainActivity stayed visible after 45s",
);
assert.equal(report.directStartAttempt.postLaunchEvidence.pidofExitCode, 1, "direct-start pidof result changed unexpectedly");
assert.equal(
  report.directStartAttempt.postLaunchEvidence.activityDumpTimedOut,
  true,
  "direct-start activity dump timeout evidence is missing",
);
assert.equal(
  report.directStartAttempt.postLaunchEvidence.gfxinfoTimedOut,
  true,
  "direct-start gfxinfo timeout evidence is missing",
);
assert.equal(
  report.directStartAttempt.postLaunchEvidence.activityServiceMissingInTopDump,
  true,
  "direct-start activity service failure evidence is missing",
);
assert.equal(
  report.directStartAttempt.postLaunchEvidence.systemUiAnrDialogPresent,
  true,
  "direct-start systemui ANR evidence is missing",
);
assert.equal(
  report.directStartAttempt.postLaunchEvidence.launcherFocusedAfter45s,
  true,
  "direct-start launcher focus evidence is missing",
);
assert.equal(
  report.directStartAttempt.postLaunchEvidence.cpuPressureSaturated,
  true,
  "direct-start CPU pressure evidence is missing",
);
assert.equal(
  report.directStartAttempt.postLaunchEvidence.appCpuObservedInAnr,
  true,
  "direct-start app CPU observation is missing",
);
assert.equal(
  report.directStartAttempt.postLaunchEvidence.result,
  "direct_am_start_reached_rn_main_but_runtime_services_timed_out",
  "unexpected direct-start result",
);
for (const artifact of Object.values(report.directStartAttempt.artifacts)) {
  assert.equal(artifact.presentAtGeneration, true, `${artifact.path} is missing`);
  assert(artifact.bytes > 0, `${artifact.path} is empty`);
}
assert.equal(report.optimizedDirectStartAttempt.apk.presentAtGeneration, true, "optimized x86_64 release APK is missing");
assert(report.optimizedDirectStartAttempt.apk.bytes > 20 * 1024 * 1024, "optimized x86_64 release APK is unexpectedly small");
assert(report.optimizedDirectStartAttempt.apk.bytes < 40 * 1024 * 1024, "optimized x86_64 release APK is unexpectedly large");
assert.equal(
  report.optimizedDirectStartAttempt.buildEvidence.buildSuccessful,
  true,
  "optimized x86_64 release build success is missing",
);
assert.equal(
  report.optimizedDirectStartAttempt.buildEvidence.applicationId,
  "com.anonymous.bead_count",
  "optimized x86_64 release applicationId changed unexpectedly",
);
assert.equal(report.optimizedDirectStartAttempt.buildEvidence.variantName, "release", "optimized release variant is missing");
assert.equal(report.optimizedDirectStartAttempt.buildEvidence.versionCode, 1, "optimized release versionCode mismatch");
assert.equal(report.optimizedDirectStartAttempt.buildEvidence.outputFile, "app-release.apk", "optimized release output file mismatch");
assert.equal(
  report.optimizedDirectStartAttempt.firstEmulatorAttempt.exitedBeforeAdbDevice,
  true,
  "optimized first emulator attempt should record exit before adb device",
);
assert.equal(
  report.optimizedDirectStartAttempt.wipeAttempt.exitedBeforeAdbDevice,
  true,
  "optimized wipe retry should record exit before adb device",
);
assert.equal(
  report.optimizedDirectStartAttempt.wipeAttempt.missingLibX11Xcb,
  true,
  "optimized wipe retry should record missing libX11-xcb.so.1",
);
assert.equal(
  report.optimizedDirectStartAttempt.localLibsAttempt.ldLibraryPathIncludesX11Xcb,
  true,
  "optimized local-libs path must include libx11-xcb1",
);
assert.equal(
  report.optimizedDirectStartAttempt.localLibsAttempt.libX11XcbOpened,
  true,
  "optimized local-libs retry should record libX11-xcb.so.1 loading",
);
assert.equal(
  report.optimizedDirectStartAttempt.localLibsAttempt.reachedAdbDevice,
  true,
  "optimized local-libs retry should reach adb device once",
);
assert.equal(
  report.optimizedDirectStartAttempt.localLibsAttempt.sysBootCompletedReached,
  false,
  "optimized local-libs retry should not claim sys.boot_completed=1",
);
assert.equal(
  report.optimizedDirectStartAttempt.localLibsAttempt.sysBootCompletedStayedEmpty,
  true,
  "optimized local-libs retry should record empty sys.boot_completed polling",
);
assert.equal(
  report.optimizedDirectStartAttempt.localLibsAttempt.finalAdbDevicesEmpty,
  true,
  "optimized local-libs retry should record final adb device disappearance",
);
assert.equal(report.optimizedDirectStartAttempt.installEvidence.exitCode, 255, "optimized install exit code changed unexpectedly");
assert.equal(
  report.optimizedDirectStartAttempt.installEvidence.result,
  "device_not_found_before_install",
  "unexpected optimized install result",
);
assert.equal(
  report.optimizedDirectStartAttempt.result,
  "optimized_x86_release_built_but_emulator_unstable_before_install",
  "unexpected optimized direct-start result",
);
for (const artifact of Object.values(report.optimizedDirectStartAttempt.artifacts)) {
  assert.equal(artifact.presentAtGeneration, true, `${artifact.path} is missing`);
}
for (const artifact of [
  report.optimizedDirectStartAttempt.artifacts.preflight,
  report.optimizedDirectStartAttempt.artifacts.wipeLogTail,
  report.optimizedDirectStartAttempt.artifacts.localLibsPath,
  report.optimizedDirectStartAttempt.artifacts.localLibsAdbWait,
  report.optimizedDirectStartAttempt.artifacts.localLibsBootWait,
  report.optimizedDirectStartAttempt.artifacts.servicePreinstall,
  report.optimizedDirectStartAttempt.artifacts.installAttempt,
  report.optimizedDirectStartAttempt.artifacts.finalStatus,
]) {
  assert(artifact.bytes > 0, `${artifact.path} is empty`);
}
assert.equal(
  report.headlessDirectStartAttempt.apk.presentAtGeneration,
  true,
  "headless direct-start APK is missing",
);
assert.equal(
  report.headlessDirectStartAttempt.bootEvidence.reachedAdbDevice,
  true,
  "headless direct-start adb device evidence is missing",
);
assert.equal(
  report.headlessDirectStartAttempt.bootEvidence.sysBootCompletedReached,
  true,
  "headless direct-start boot-completed evidence is missing",
);
assert.equal(
  report.headlessDirectStartAttempt.installEvidence.result,
  "Success",
  "headless direct-start install did not succeed",
);
assert.equal(report.headlessDirectStartAttempt.installEvidence.exitCode, 0, "headless direct-start install exit code changed");
assert.equal(
  report.headlessDirectStartAttempt.installEvidence.packagePathPresent,
  true,
  "headless direct-start package path evidence is missing",
);
assert.equal(
  report.headlessDirectStartAttempt.installEvidence.resolveActivity,
  true,
  "headless direct-start MainActivity resolve evidence is missing",
);
assert.equal(report.headlessDirectStartAttempt.launchEvidence.exitCode, 0, "headless direct am start failed");
assert.equal(report.headlessDirectStartAttempt.launchEvidence.status, "ok", "headless direct am start status changed");
assert.equal(report.headlessDirectStartAttempt.launchEvidence.launchState, "COLD", "headless direct am start launch state changed");
assert.equal(
  report.headlessDirectStartAttempt.launchEvidence.activity,
  "com.anonymous.bead_count/.MainActivity",
  "headless direct am start activity changed",
);
assert.equal(
  report.headlessDirectStartAttempt.launchEvidence.mainActivityResumed,
  true,
  "headless direct-start resumed MainActivity evidence is missing",
);
assert.equal(
  report.headlessDirectStartAttempt.launchEvidence.firstWindowDrawn,
  true,
  "headless direct-start firstWindowDrawn evidence is missing",
);
assert.equal(report.headlessDirectStartAttempt.launchEvidence.pidofExitCode, 0, "headless direct-start pidof failed");
assert.equal(
  report.headlessDirectStartAttempt.responsivenessEvidence.jankyFramesLine,
  "Janky frames: 7 (100.00%)",
  "headless direct-start jank evidence changed",
);
assert.equal(
  report.headlessDirectStartAttempt.responsivenessEvidence.systemUiAnrWindowPresent,
  true,
  "headless direct-start systemui ANR evidence is missing",
);
assert.equal(
  report.headlessDirectStartAttempt.responsivenessEvidence.result,
  "headless_direct_start_reached_foreground_mainactivity_but_janky_under_system_anr_pressure",
  "unexpected headless direct-start result",
);
assert.equal(
  report.headlessUiSmokeAttempt.bootEvidence.sysBootCompletedReached,
  true,
  "headless UI smoke boot-completed evidence is missing",
);
assert.equal(report.headlessUiSmokeAttempt.installEvidence.pushedApk, true, "headless UI smoke APK push evidence is missing");
assert.equal(
  report.headlessUiSmokeAttempt.installEvidence.installCompleted,
  false,
  "headless UI smoke should not claim install Success",
);
assert.equal(
  report.headlessUiSmokeAttempt.shellEvidence.emulatorInternalSettingsTimedOut,
  true,
  "headless UI smoke adb shell timeout evidence is missing",
);
assert.equal(
  report.headlessUiSmokeAttempt.shellEvidence.statusCheckGetpropHung,
  true,
  "headless UI smoke getprop hang evidence is missing",
);
assert.equal(
  report.headlessUiSmokeAttempt.shellEvidence.cleanupSucceeded,
  true,
  "headless UI smoke cleanup evidence is missing",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.bootEvidence.sysBootCompletedReached,
  true,
  "headless persisted UI probe boot-completed evidence is missing",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.packageEvidence.packagePersistedBeforeInstall,
  true,
  "headless persisted UI probe must record package persistence before reinstall",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.packageEvidence.skippedInstallBecausePackageAlreadyPresent,
  true,
  "headless persisted UI probe must record skipped reinstall",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.packageEvidence.packageStillPresentAfterSkippedInstall,
  true,
  "headless persisted UI probe must record package path after skipped reinstall",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.launchEvidence.exitCode,
  1,
  "headless persisted UI probe am start exit code changed",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.launchEvidence.errorType,
  "3",
  "headless persisted UI probe am start error type changed",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.launchEvidence.appPidFound,
  false,
  "headless persisted UI probe must not claim a live app pid",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.uiEvidence.fallbackHomeVisible,
  true,
  "headless persisted UI probe must record FallbackHome foreground",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.uiEvidence.mainActivityVisible,
  false,
  "headless persisted UI probe must not claim MainActivity visibility",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.uiEvidence.gfxinfoTimedOut,
  true,
  "headless persisted UI probe must record gfxinfo timeout",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.uiEvidence.uiautomatorExitCode,
  137,
  "headless persisted UI probe UIAutomator exit code changed",
);
assert.equal(
  report.headlessPersistedUiProbeAttempt.uiEvidence.screencapExitCode,
  0,
  "headless persisted UI probe screencap should succeed",
);
assert(report.headlessPersistedUiProbeAttempt.uiEvidence.screenshotBytes > 1024, "headless persisted UI screenshot is empty");
assert.equal(
  report.headlessPersistedUiProbeAttempt.uiEvidence.result,
  "persisted_package_probe_captured_system_screenshot_but_activity_start_failed",
  "unexpected headless persisted UI probe result",
);
assert.equal(
  report.headlessRecommendedUiProbeAttempt.apk.presentAtGeneration,
  true,
  "headless recommended-port probe APK is missing",
);
assert.equal(
  report.headlessRecommendedUiProbeAttempt.apk.bytes,
  28519447,
  "headless recommended-port probe APK size evidence changed",
);
assert.equal(
  report.headlessRecommendedUiProbeAttempt.bootEvidence.reachedAdbDevice,
  true,
  "headless recommended-port probe adb wait evidence is missing",
);
assert.equal(
  report.headlessRecommendedUiProbeAttempt.bootEvidence.sawDeviceStateDuringBootPoll,
  true,
  "headless recommended-port probe should record early device state",
);
assert.equal(
  report.headlessRecommendedUiProbeAttempt.bootEvidence.sysBootCompletedReached,
  false,
  "headless recommended-port probe must not claim boot completion",
);
assert.equal(
  report.headlessRecommendedUiProbeAttempt.bootEvidence.recommendedPortRangeUsed,
  true,
  "headless recommended-port probe should record recommended emulator port usage",
);
assert.equal(
  report.headlessRecommendedUiProbeAttempt.runtimeEvidence.installAttempted,
  false,
  "headless recommended-port probe must not claim install attempt",
);
assert.equal(
  report.headlessRecommendedUiProbeAttempt.runtimeEvidence.activityStartAttempted,
  false,
  "headless recommended-port probe must not claim activity start attempt",
);
assert.equal(
  report.headlessRecommendedUiProbeAttempt.runtimeEvidence.uiEvidenceCaptured,
  false,
  "headless recommended-port probe must not claim UI evidence capture",
);
assert.equal(
  report.headlessRecommendedUiProbeAttempt.runtimeEvidence.result,
  "recommended_port_probe_boot_incomplete_before_install_or_ui_capture",
  "unexpected headless recommended-port probe result",
);
assert.equal(
  report.headlessQuickUiCaptureAttempt.apk.bytes,
  28519447,
  "headless quick UI capture APK size evidence changed",
);
assert.equal(
  report.headlessQuickUiCaptureAttempt.bootEvidence.sysBootCompletedReached,
  true,
  "headless quick UI capture boot-completed evidence is missing",
);
assert.equal(
  report.headlessQuickUiCaptureAttempt.installEvidence.pushedApk,
  true,
  "headless quick UI capture APK push evidence is missing",
);
assert.equal(
  report.headlessQuickUiCaptureAttempt.installEvidence.installCompleted,
  false,
  "headless quick UI capture must not claim install Success",
);
assert.equal(
  report.headlessQuickUiCaptureAttempt.installEvidence.exitCode,
  124,
  "headless quick UI capture install timeout evidence changed",
);
assert.equal(
  report.headlessQuickUiCaptureAttempt.launchEvidence.exitCode,
  0,
  "headless quick UI capture am start should return successfully",
);
assert.equal(
  report.headlessQuickUiCaptureAttempt.launchEvidence.status,
  "ok",
  "headless quick UI capture am start status changed",
);
assert.equal(
  report.headlessQuickUiCaptureAttempt.launchEvidence.activity,
  "com.anonymous.bead_count/.MainActivity",
  "headless quick UI capture activity changed",
);
assert.equal(
  report.headlessQuickUiCaptureAttempt.uiEvidence.screencapExitCode,
  0,
  "headless quick UI capture screencap should succeed",
);
assert.equal(report.headlessQuickUiCaptureAttempt.uiEvidence.png.width, 720, "quick UI screenshot width changed");
assert.equal(report.headlessQuickUiCaptureAttempt.uiEvidence.png.height, 1280, "quick UI screenshot height changed");
assert(report.headlessQuickUiCaptureAttempt.uiEvidence.screenshotBytes > 1024, "quick UI screenshot is empty");
assert.equal(
  report.headlessQuickUiCaptureAttempt.uiEvidence.mostlyDark,
  true,
  "quick UI screenshot classification changed; review whether app UI became usable",
);
assert.equal(
  report.headlessQuickUiCaptureAttempt.uiEvidence.result,
  "start_ok_screenshot_captured_but_not_usable_app_ui",
  "unexpected headless quick UI capture result",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  "Native launch attempts recorded: API 30 Expo Go crash, API 35 debug APK ANR, API 35 release APK system-ANR blocker, x86_64-only release launcher/system ANR blocker, direct am start runtime-service blocker, optimized x86_64 emulator-instability blocker, headless optimized direct-start foreground evidence, headless UI smoke adb-shell blocker, persisted package FallbackHome blocker, recommended-port boot-incomplete blocker, and quick screenshot non-usable-UI blocker.",
);
