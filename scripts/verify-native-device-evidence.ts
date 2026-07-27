import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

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

type ArtifactInfo = {
  path: string;
  present: boolean;
  bytes: number;
};

type NativeDeviceEvidenceReport = {
  generatedAt: string;
  passed: boolean;
  status: "blocked" | "evidence_collected";
  selectedSerial: string;
  adb: {
    adbExists: boolean;
    devices: AdbDevice[];
    onlineDeviceCount: number;
    commandArtifact: string;
  };
  app: {
    packageName: string;
    mainActivity: string;
    packageInstalled: boolean;
    mainActivityForeground: boolean;
    currentFocus?: string[];
    pidof?: string;
  };
  device?: {
    props: string[];
    wmSize: string[];
    wmDensity: string[];
  };
  evidenceArtifacts: Record<string, string>;
  screenshot?: ArtifactInfo;
  assessment: {
    deviceEvidenceReady: boolean;
    result:
      | "no_adb_device_online_for_native_device_evidence"
      | "adb_device_online_but_app_package_not_installed"
      | "native_device_evidence_collected_manual_cases_still_required";
    reason: string;
  };
  manualCasesStillRequired: boolean;
  limitation: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-device-evidence-report.json");
const DEVICE_EVIDENCE_DIR = path.join(ARTIFACT_DIR, "native-device-evidence");
const SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const ADB = path.join(SDK_ROOT, "platform-tools", "adb");
const PACKAGE_NAME = "com.anonymous.bead_count";
const MAIN_ACTIVITY = `${PACKAGE_NAME}/.MainActivity`;

const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const run = (command: string, timeout = 15000): RunResult => {
  const result = spawnSync("bash", ["-lc", command], {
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
    command,
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
  };
};

const writeCommand = (fileName: string, result: RunResult) => {
  const filePath = path.join(DEVICE_EVIDENCE_DIR, fileName);
  writeFileSync(
    filePath,
    [
      `$ ${result.command}`,
      `exitCode=${result.exitCode ?? "null"}`,
      `signal=${result.signal ?? "null"}`,
      "",
      "stdout:",
      result.stdout.trim(),
      "",
      "stderr:",
      result.stderr.trim(),
      "",
    ].join("\n"),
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

const safeReadText = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  return existsSync(absolutePath) ? readFileSync(absolutePath, "utf8") : "";
};

const artifact = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  return {
    path: relativePath,
    present: existsSync(absolutePath),
    bytes: existsSync(absolutePath) ? statSync(absolutePath).size : 0,
  };
};

mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });

const adbExists = existsSync(ADB);
const adbDevicesResult = run(`${ADB} devices -l`);
const adbDevices = parseAdbDevices(adbDevicesResult.stdout);
const onlineDevices = adbDevices.filter((device) => device.state === "device");
const selectedSerial = process.env.ANDROID_SERIAL || onlineDevices[0]?.serial;
const commandArtifacts = {
  adbDevices: writeCommand("adb-devices.txt", adbDevicesResult),
};

const blockedReport: NativeDeviceEvidenceReport = {
  generatedAt: new Date().toISOString(),
  passed: true,
  status: "blocked",
  selectedSerial: selectedSerial ?? "",
  adb: {
    adbExists,
    devices: adbDevices,
    onlineDeviceCount: onlineDevices.length,
    commandArtifact: commandArtifacts.adbDevices,
  },
  app: {
    packageName: PACKAGE_NAME,
    mainActivity: MAIN_ACTIVITY,
    packageInstalled: false,
    mainActivityForeground: false,
  },
  evidenceArtifacts: commandArtifacts,
  assessment: {
    deviceEvidenceReady: false,
    result: "no_adb_device_online_for_native_device_evidence",
    reason: "No adb device is currently online, so native picker/share/gesture/manual evidence cannot be collected from this workstation.",
  },
  manualCasesStillRequired: true,
  limitation:
    "This collector only gathers device/runtime artifacts when a real device or stable emulator is already connected. It does not execute the manual native picker, share-sheet, gesture, responsiveness, or visual review cases by itself.",
};

let report: NativeDeviceEvidenceReport = blockedReport;

if (selectedSerial) {
  const adbPrefix = `${ADB} -s ${selectedSerial}`;
  const shell = (command: string, timeout = 15000) => run(`${adbPrefix} shell ${command}`, timeout);
  const deviceProps = shell("getprop ro.product.manufacturer; getprop ro.product.model; getprop ro.build.version.release; getprop ro.build.version.sdk; getprop ro.product.cpu.abi");
  const wmSize = shell("wm size");
  const wmDensity = shell("wm density");
  const packagePath = shell(`pm path ${PACKAGE_NAME}`);
  const resolveActivity = shell(`cmd package resolve-activity --brief ${PACKAGE_NAME}`, 15000);
  const currentFocus = shell("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' || true", 15000);
  const topActivity = shell("dumpsys activity top | head -120", 15000);
  const pidofApp = shell(`pidof ${PACKAGE_NAME} || true`, 10000);
  const logcat = run(`${adbPrefix} logcat -d -t 200 | grep -iE 'bead_count|ReactNativeJS|AndroidRuntime|ANR|FATAL' || true`, 15000);
  const screenshotPath = path.join(DEVICE_EVIDENCE_DIR, "current-screen.png");
  const screenshot = run(`${adbPrefix} exec-out screencap -p > ${screenshotPath}`, 20000);
  const packageInstalled = /^package:/m.test(packagePath.stdout);
  const mainActivityForeground = currentFocus.stdout.includes(PACKAGE_NAME) || topActivity.stdout.includes(PACKAGE_NAME);
  const screenshotRelativePath = path.relative(process.cwd(), screenshotPath);

  const richArtifacts = {
    ...commandArtifacts,
    deviceProps: writeCommand("device-props.txt", deviceProps),
    wmSize: writeCommand("wm-size.txt", wmSize),
    wmDensity: writeCommand("wm-density.txt", wmDensity),
    packagePath: writeCommand("pm-path.txt", packagePath),
    resolveActivity: writeCommand("resolve-activity.txt", resolveActivity),
    currentFocus: writeCommand("current-focus.txt", currentFocus),
    topActivity: writeCommand("activity-top.txt", topActivity),
    pidofApp: writeCommand("pidof-app.txt", pidofApp),
    logcat: writeCommand("logcat-app-tail.txt", logcat),
    screenshotStatus: writeCommand("screenshot-status.txt", screenshot),
    screenshot: screenshotRelativePath,
  };

  report = {
    generatedAt: new Date().toISOString(),
    passed: true,
    status: packageInstalled ? "evidence_collected" : "blocked",
    selectedSerial,
    adb: {
      adbExists,
      devices: adbDevices,
      onlineDeviceCount: onlineDevices.length,
      commandArtifact: commandArtifacts.adbDevices,
    },
    app: {
      packageName: PACKAGE_NAME,
      mainActivity: MAIN_ACTIVITY,
      packageInstalled,
      mainActivityForeground,
      currentFocus: currentFocus.stdoutTail,
      pidof: pidofApp.stdout.trim(),
    },
    device: {
      props: deviceProps.stdoutTail,
      wmSize: wmSize.stdoutTail,
      wmDensity: wmDensity.stdoutTail,
    },
    evidenceArtifacts: richArtifacts,
    screenshot: artifact(screenshotRelativePath),
    assessment: {
      deviceEvidenceReady: packageInstalled && artifact(screenshotRelativePath).bytes > 1024,
      result: packageInstalled
        ? "native_device_evidence_collected_manual_cases_still_required"
        : "adb_device_online_but_app_package_not_installed",
      reason: packageInstalled
        ? "A native target is online and base device/app artifacts were collected. Manual picker, share-sheet, gesture, responsiveness, and visual results still need to be executed and recorded."
        : `A native target is online (${selectedSerial}), but ${PACKAGE_NAME} is not installed, so app-specific manual evidence cannot start yet.`,
    },
    manualCasesStillRequired: true,
    limitation:
      "This collector captures environment, package, foreground, screenshot, and log artifacts only. It does not execute the manual native picker, share-sheet, gesture, responsiveness, or visual review cases by itself.",
  };
}

assert.equal(report.passed, true, "native device evidence report must be generated");
assert.equal(report.adb.adbExists, true, "native device evidence collector must find adb");
assert(report.evidenceArtifacts.adbDevices, "native device evidence collector must save adb device output");
assert.equal(report.manualCasesStillRequired, true, "device evidence collection must not replace manual native cases");
assert(
  /does not execute the manual native picker/.test(report.limitation),
  "native device evidence limitation must keep manual execution gap explicit",
);
if (report.status === "evidence_collected") {
  assert(report.selectedSerial, "collected device evidence must record selected serial");
  assert.equal(report.app.packageInstalled, true, "collected evidence must have app package installed");
  const collectedScreenshot = report.screenshot;
  assert(collectedScreenshot?.present, "collected device evidence must save a screenshot");
  assert(collectedScreenshot.bytes > 1024, "collected device screenshot must be non-empty");
} else {
  assert(
    report.assessment.result === "no_adb_device_online_for_native_device_evidence" ||
      report.assessment.result === "adb_device_online_but_app_package_not_installed",
    "blocked native device evidence result is unexpected",
  );
}

const completionAudit = safeReadText("docs/test-cases/completion-audit-report.json");
assert(
  /"completionAchieved": false/.test(completionAudit),
  "native device evidence collector should be run while completion remains blocked",
);

writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native device evidence generated: ${report.assessment.result}.`);
