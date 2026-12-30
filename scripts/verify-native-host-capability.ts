import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type CommandResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdoutTail: string[];
  stderrTail: string[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-host-capability-report.json");
const MARKDOWN_OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-host-capability.md");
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
const USB_SYSFS_ROOT = "/sys/bus/usb/devices";
const sourceSnapshotPaths = ["scripts/verify-native-host-capability.ts", "scripts/stableGeneratedReport.ts"] as const;
const androidUsbVendorIds = new Set([
  "04e8",
  "0bb4",
  "0fce",
  "1004",
  "12d1",
  "17ef",
  "18d1",
  "22b8",
  "22d9",
  "2717",
  "2a70",
  "2d95",
]);

const isVolatileAdbDaemonLine = (line: string) =>
  /^\* daemon (?:not running; starting now at tcp:\d+|started successfully)$/.test(line.trim());
const tail = (text: string, lines = 24) =>
  text
    .trim()
    .split(/\r?\n/)
    .filter((line) => line && !isVolatileAdbDaemonLine(line))
    .slice(-lines);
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
const runCommandStdout = (command: string, args: string[], timeout = 15000) => {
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
  return String(result.stdout ?? "");
};

const readIfExists = (filePath: string) => (existsSync(filePath) ? readFileSync(filePath, "utf8") : "");
const readTrimIfExists = (filePath: string) => readIfExists(filePath).trim();
const commandPath = (name: string) =>
  String(process.env.PATH ?? "")
    .split(path.delimiter)
    .filter(Boolean)
    .map((directory) => path.join(directory, name))
    .find((candidatePath) => existsSync(candidatePath));
const parseFirstCpuFlags = (cpuInfo: string) =>
  cpuInfo
    .split(/\r?\n/)
    .find((line) => /^flags\s*:/i.test(line))
    ?.replace(/^flags\s*:\s*/i, "")
    .split(/\s+/)
    .filter(Boolean) ?? [];
const parseLscpuField = (text: string, field: string) =>
  text.match(new RegExp(`^${field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:\\s*(.+)$`, "m"))?.[1]?.trim() ?? "";
const parseAdbDevices = (stdoutTail: string[]) =>
  stdoutTail
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("List of devices"))
    .map((line) => {
      const [serial = "unknown", state = "unknown"] = line.split(/\s+/);
      return { serial, state, raw: line };
    });
const parseAvdNames = (stdoutTail: string[]) =>
  stdoutTail.map((line) => line.trim()).filter((line) => line && !/^INFO\s+\|/.test(line));
const formatList = (items: readonly string[], empty = "None") =>
  items.length ? items.map((item) => `- ${item}`).join("\n") : `- ${empty}`;
const listUsbDevices = () => {
  if (!existsSync(USB_SYSFS_ROOT)) {
    return [];
  }

  return readdirSync(USB_SYSFS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => {
      const devicePath = path.join(USB_SYSFS_ROOT, entry.name);
      const idVendor = readTrimIfExists(path.join(devicePath, "idVendor")).toLowerCase();
      const idProduct = readTrimIfExists(path.join(devicePath, "idProduct")).toLowerCase();
      if (!idVendor || !idProduct) {
        return undefined;
      }

      return {
        name: entry.name,
        idVendor,
        idProduct,
        manufacturer: readTrimIfExists(path.join(devicePath, "manufacturer")),
        product: readTrimIfExists(path.join(devicePath, "product")),
        authorized: readTrimIfExists(path.join(devicePath, "authorized")),
        androidVendorId: androidUsbVendorIds.has(idVendor),
      };
    })
    .filter((device): device is NonNullable<typeof device> => Boolean(device))
    .sort((left, right) => left.name.localeCompare(right.name));
};

const unameResult = runCommand("uname", ["-a"]);
const lscpuText = runCommandStdout("lscpu", []);
const adbDevicesResult = runCommand(ADB, ["devices", "-l"]);
const avdListResult = runCommand(EMULATOR, ["-list-avds"]);
const accelCheckResult = runCommand(EMULATOR, ["-accel-check"]);
const cpuInfo = readIfExists("/proc/cpuinfo");
const flags = parseFirstCpuFlags(cpuInfo);
const hasVmx = flags.includes("vmx");
const hasSvm = flags.includes("svm");
const hasCpuVirtualizationFlag = hasVmx || hasSvm;
const devKvmExists = existsSync("/dev/kvm");
const kvmModuleExists = existsSync("/sys/module/kvm");
const kvmIntelModuleExists = existsSync("/sys/module/kvm_intel");
const kvmAmdModuleExists = existsSync("/sys/module/kvm_amd");
const hardwareAcceleratedEmulatorAvailable = devKvmExists && accelCheckResult.exitCode === 0;
const adbDevices = parseAdbDevices(adbDevicesResult.stdoutTail);
const avdNames = parseAvdNames(avdListResult.stdoutTail);
const usbDevices = listUsbDevices();
const androidLikeUsbDevices = usbDevices.filter((device) => device.androidVendorId);
const onlineAdbDevices = adbDevices.filter((device) => device.state === "device");
const hypervisorVendor = parseLscpuField(lscpuText, "Hypervisor vendor");
const virtualizationType = parseLscpuField(lscpuText, "Virtualization type");
const modelName = parseLscpuField(lscpuText, "Model name");
const architecture = parseLscpuField(lscpuText, "Architecture");
const nestedVirtualizationExposedToGuest = hasCpuVirtualizationFlag && devKvmExists && hardwareAcceleratedEmulatorAvailable;
const localNativeTargetSignalAvailable = onlineAdbDevices.length > 0 || hardwareAcceleratedEmulatorAvailable;
const recommendedRoute = localNativeTargetSignalAvailable
  ? "A local native target signal is available; run the native target gate sequence before native/manual evidence capture."
  : hasCpuVirtualizationFlag
    ? "CPU virtualization flags are visible, but the local emulator gate is still blocked; inspect /dev/kvm permissions or host module exposure before retrying."
    : "This guest does not expose vmx/svm CPU virtualization flags, so use a real Android device or move to a host with nested virtualization/KVM exposed.";

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  host: {
    uname: unameResult.stdoutTail.join("\n"),
    architecture,
    modelName,
    hypervisorVendor,
    virtualizationType,
  },
  cpuVirtualization: {
    hasVmx,
    hasSvm,
    hasCpuVirtualizationFlag,
    firstCpuFlagCount: flags.length,
  },
  kvm: {
    devKvmExists,
    kvmModuleExists,
    kvmIntelModuleExists,
    kvmAmdModuleExists,
    hardwareAcceleratedEmulatorAvailable,
    nestedVirtualizationExposedToGuest,
  },
  adb: {
    command: adbDevicesResult.command,
    exitCode: adbDevicesResult.exitCode,
    devices: adbDevices,
    onlineDeviceCount: onlineAdbDevices.length,
    stdoutTail: adbDevicesResult.stdoutTail,
    stderrTail: adbDevicesResult.stderrTail,
  },
  usb: {
    sysfsRoot: USB_SYSFS_ROOT,
    sysfsExists: existsSync(USB_SYSFS_ROOT),
    devBusUsbExists: existsSync("/dev/bus/usb"),
    lsusbPath: commandPath("lsusb") ?? "",
    deviceCount: usbDevices.length,
    androidLikeDeviceCount: androidLikeUsbDevices.length,
    devices: usbDevices,
  },
  androidSdk: {
    root: SDK_ROOT,
    rootSource: resolvedSdk.source,
    defaultRoot: DEFAULT_SDK_ROOT,
    adbPath: ADB,
    adbExists: existsSync(ADB),
    emulatorPath: EMULATOR,
    emulatorExists: existsSync(EMULATOR),
  },
  avdList: {
    command: avdListResult.command,
    exitCode: avdListResult.exitCode,
    signal: avdListResult.signal,
    names: avdNames,
    count: avdNames.length,
    stdoutTail: avdListResult.stdoutTail,
    stderrTail: avdListResult.stderrTail,
  },
  emulatorAcceleration: {
    command: accelCheckResult.command,
    exitCode: accelCheckResult.exitCode,
    signal: accelCheckResult.signal,
    stdoutTail: accelCheckResult.stdoutTail,
    stderrTail: accelCheckResult.stderrTail,
  },
  localNativeTargetSignalAvailable,
  recommendedRoute,
  completionBoundary: {
    isCompletionEvidence: false,
    hostDiagnosticOnly: true,
    launchesApp: false,
    installsApp: false,
    runsPicker: false,
    runsShareSheet: false,
    testsGestures: false,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    measuresRuntimeResponsiveness: false,
    recordsManualCaseEvidence: false,
    appliesManualResults: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil:
      "A real device or stable simulator target signal is available, post-signal native target gates refresh, native/manual picker, share-sheet, gesture, responsiveness, and visual-review cases run, results are applied from a readiness-accepted completed candidate, and completion audit has zero blockers.",
  },
  limitation:
    "This diagnostic only records host CPU, KVM, adb, and emulator acceleration capability. It does not install or launch the app, run native/manual workflows, or replace completion evidence.",
};

assert.equal(report.completionBoundary.isCompletionEvidence, false, "host capability report must not be completion evidence");
assert.equal(report.completionBoundary.hostDiagnosticOnly, true, "host capability report must identify itself as host diagnostics only");
assert.equal(report.completionBoundary.launchesApp, false, "host capability report must not claim app launch");
assert.equal(report.completionBoundary.installsApp, false, "host capability report must not claim app install");
assert.equal(report.completionBoundary.runsPicker, false, "host capability report must not claim native picker execution");
assert.equal(report.completionBoundary.runsShareSheet, false, "host capability report must not claim native share-sheet execution");
assert.equal(report.completionBoundary.testsGestures, false, "host capability report must not claim native gesture testing");
assert.equal(report.completionBoundary.executesNativeManualCases, false, "host capability report must not execute native/manual cases");
assert.equal(report.completionBoundary.collectsNativeEvidence, false, "host capability report must not collect native evidence");
assert.equal(
  report.completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "host capability report must not create or apply completed candidates",
);
assert.equal(report.completionBoundary.editsLiveManualResults, false, "host capability report must not edit live manual results");
assert.equal(
  report.completionBoundary.measuresRuntimeResponsiveness,
  false,
  "host capability report must not claim native runtime responsiveness measurement",
);
assert.equal(
  report.completionBoundary.recordsManualCaseEvidence,
  false,
  "host capability report must not record native/manual case evidence",
);
assert.equal(report.completionBoundary.appliesManualResults, false, "host capability report must not apply manual results");
assert.equal(
  report.completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "host capability report must require final zero-blocker audit",
);
assert(
  /real device or stable simulator/.test(report.completionBoundary.blockedUntil) &&
    /completion audit has zero blockers/.test(report.completionBoundary.blockedUntil),
  "host capability completion boundary must name native/manual execution and final audit gates",
);
assert.equal(
  report.localNativeTargetSignalAvailable,
  report.adb.onlineDeviceCount > 0 || report.kvm.hardwareAcceleratedEmulatorAvailable,
  "local native target availability must derive only from online adb devices or accelerated emulator capability",
);
assert.equal(
  report.usb.androidLikeDeviceCount,
  report.usb.devices.filter((device) => device.androidVendorId).length,
  "host capability USB Android-like device count must match listed devices",
);
assert.equal(report.androidSdk.adbExists, true, "host capability report must confirm the configured adb binary exists");
assert.equal(report.androidSdk.emulatorExists, true, "host capability report must confirm the configured emulator binary exists");
assert(
  ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.androidSdk.rootSource),
  "host capability report must record where the Android SDK root came from",
);
assert.equal(report.avdList.names.length, report.avdList.count, "host capability AVD count must match parsed names");
assert(
  report.avdList.count >= 0,
  "host capability report must include an AVD inventory even when no AVD can be used without acceleration",
);
assert(
  report.recommendedRoute.includes("real Android device") ||
    report.recommendedRoute.includes("native target gate") ||
    report.recommendedRoute.includes("/dev/kvm"),
  "host capability report must recommend an actionable native target route",
);

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(
  MARKDOWN_OUTPUT_PATH,
  [
    "# Native Host Capability",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    "This file is generated by `npm run test:native-host-capability`. It records host-level native target capability and is not completion evidence.",
    "When the diagnostic payload is unchanged, the generated timestamp is intentionally reused to keep reports stable.",
    "",
    "## Summary",
    "",
    `- Local native target signal available: ${report.localNativeTargetSignalAvailable}`,
    `- Online adb devices: ${report.adb.onlineDeviceCount}`,
    `- USB sysfs exists: ${report.usb.sysfsExists}`,
    `- /dev/bus/usb exists: ${report.usb.devBusUsbExists}`,
    `- USB device count: ${report.usb.deviceCount}`,
    `- Android-like USB device count: ${report.usb.androidLikeDeviceCount}`,
    `- CPU exposes vmx: ${report.cpuVirtualization.hasVmx}`,
    `- CPU exposes svm: ${report.cpuVirtualization.hasSvm}`,
    `- /dev/kvm exists: ${report.kvm.devKvmExists}`,
    `- KVM module exists: ${report.kvm.kvmModuleExists}`,
    `- Android SDK root: ${report.androidSdk.root}`,
    `- Android SDK root source: ${report.androidSdk.rootSource}`,
    `- ADB binary exists: ${report.androidSdk.adbExists}`,
    `- Emulator binary exists: ${report.androidSdk.emulatorExists}`,
    `- AVD count: ${report.avdList.count}`,
    `- Hardware-accelerated emulator available: ${report.kvm.hardwareAcceleratedEmulatorAvailable}`,
    `- Nested virtualization exposed to guest: ${report.kvm.nestedVirtualizationExposedToGuest}`,
    `- Hypervisor vendor: ${report.host.hypervisorVendor || "Unknown"}`,
    `- Virtualization type: ${report.host.virtualizationType || "Unknown"}`,
    "",
    "## Recommended Route",
    "",
    report.recommendedRoute,
    "",
    "## Emulator Acceleration",
    "",
    `- AVD command: \`${report.avdList.command}\``,
    `- AVD names: ${report.avdList.names.join(", ") || "None"}`,
    `- Command: \`${report.emulatorAcceleration.command}\``,
    `- Exit code: ${report.emulatorAcceleration.exitCode}`,
    `- Stdout tail: ${report.emulatorAcceleration.stdoutTail.join(" | ") || "None"}`,
    `- Stderr tail: ${report.emulatorAcceleration.stderrTail.join(" | ") || "None"}`,
    "",
    "## ADB Devices",
    "",
    `- Command: \`${report.adb.command}\``,
    `- Exit code: ${report.adb.exitCode}`,
    formatList(report.adb.devices.map((device) => device.raw)),
    "",
    "## USB Devices",
    "",
    `- sysfs root: \`${report.usb.sysfsRoot}\``,
    `- lsusb path: ${report.usb.lsusbPath || "None"}`,
    formatList(
      report.usb.devices.map(
        (device) =>
          `${device.name}: vendor=${device.idVendor}; product=${device.idProduct}; manufacturer=${device.manufacturer || "Unknown"}; productName=${device.product || "Unknown"}; authorized=${device.authorized || "Unknown"}; androidVendorId=${device.androidVendorId}`,
      ),
    ),
    "",
    "## Boundary",
    "",
    "- This diagnostic does not launch the app, run OS pickers, run share sheets, test gestures, record responsiveness, or replace native/manual validation.",
    "- Completion still requires real native/manual evidence, result readiness/apply, and a zero-blocker completion audit.",
    "",
  ].join("\n"),
);

console.log(
  `Native host capability generated: localSignal=${report.localNativeTargetSignalAvailable}, onlineAdb=${report.adb.onlineDeviceCount}, usbDevices=${report.usb.deviceCount}, androidUsb=${report.usb.androidLikeDeviceCount}, vmx=${report.cpuVirtualization.hasVmx}, svm=${report.cpuVirtualization.hasSvm}, devKvm=${report.kvm.devKvmExists}, accel=${report.kvm.hardwareAcceleratedEmulatorAvailable}.`,
);
