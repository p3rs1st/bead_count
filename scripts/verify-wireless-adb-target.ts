import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type CommandResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdoutTail: string[];
  stderrTail: string[];
  attempted: boolean;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "wireless-adb-target-report.json");
const MARKDOWN_OUTPUT_PATH = path.join(ARTIFACT_DIR, "wireless-adb-target.md");
const SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const ADB = path.join(SDK_ROOT, "platform-tools", "adb");
const NATIVE_TARGET_SIGNAL_REPORT = "docs/test-cases/native-target-signal-report.json";
const sourceSnapshotPaths = [
  "scripts/verify-wireless-adb-target.ts",
  "scripts/stableGeneratedReport.ts",
] as const;

const tail = (text: string, lines = 24) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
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
const redactedCommandString = (command: string, args: string[], redactedIndexes: readonly number[]) =>
  commandString(
    command,
    args.map((arg, index) => (redactedIndexes.includes(index) ? "<redacted>" : arg)),
  );
const runCommand = (
  command: string,
  args: string[],
  options: { timeout?: number; attempted?: boolean; redactedArgIndexes?: readonly number[] } = {},
): CommandResult => {
  const attempted = options.attempted ?? true;
  if (!attempted) {
    return {
      command: redactedCommandString(command, args, options.redactedArgIndexes ?? []),
      exitCode: null,
      signal: null,
      stdoutTail: [],
      stderrTail: [],
      attempted: false,
    };
  }

  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: options.timeout ?? 15000,
    env: {
      ...process.env,
      ANDROID_HOME: SDK_ROOT,
      ANDROID_SDK_ROOT: SDK_ROOT,
    },
  });

  return {
    command: redactedCommandString(command, args, options.redactedArgIndexes ?? []),
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
    attempted: true,
  };
};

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
const formatMarkdownList = (items: readonly string[], empty = "None") =>
  items.length ? items.map((item) => `- ${item}`).join("\n") : `- ${empty}`;
const targetLooksLikeHostPort = (value: string) => /^[^\s:]+:\d+$/.test(value) || /^\[[^\]]+\]:\d+$/.test(value);

const runWirelessAdb = process.env.RUN_WIRELESS_ADB === "1";
const pairTarget = process.env.WIRELESS_ADB_PAIR_TARGET ?? process.env.WIRELESS_ADB_PAIR_HOSTPORT ?? "";
const pairCode = process.env.WIRELESS_ADB_PAIR_CODE ?? "";
const connectTarget = process.env.WIRELESS_ADB_CONNECT_TARGET ?? process.env.WIRELESS_ADB_CONNECT_HOSTPORT ?? "";
const shouldAttemptPair = runWirelessAdb && Boolean(pairTarget && pairCode);
const shouldAttemptConnect = runWirelessAdb && Boolean(connectTarget);
const missingExecutionInputs = [
  ...(runWirelessAdb && pairTarget && !pairCode ? ["WIRELESS_ADB_PAIR_CODE"] : []),
  ...(runWirelessAdb && pairCode && !pairTarget ? ["WIRELESS_ADB_PAIR_TARGET"] : []),
  ...(runWirelessAdb && !pairTarget && !pairCode && !connectTarget
    ? ["WIRELESS_ADB_CONNECT_TARGET or WIRELESS_ADB_PAIR_TARGET/WIRELESS_ADB_PAIR_CODE"]
    : []),
];

const beforeDevicesResult = runCommand(ADB, ["devices", "-l"]);
const beforeMdnsResult = runCommand(ADB, ["mdns", "services"]);
const beforeDevices = parseAdbDevices(beforeDevicesResult.stdoutTail);
const beforeMdnsServices = parseMdnsServices(beforeMdnsResult.stdoutTail);
const pairResult = runCommand(ADB, ["pair", pairTarget || "<host:port>", pairCode || "<pair-code>"], {
  attempted: shouldAttemptPair,
  timeout: 30000,
  redactedArgIndexes: [2],
});
const connectResult = runCommand(ADB, ["connect", connectTarget || "<host:port>"], {
  attempted: shouldAttemptConnect,
  timeout: 30000,
});
const afterDevicesResult = runCommand(ADB, ["devices", "-l"]);
const afterMdnsResult = runCommand(ADB, ["mdns", "services"]);
const afterDevices = parseAdbDevices(afterDevicesResult.stdoutTail);
const afterMdnsServices = parseMdnsServices(afterMdnsResult.stdoutTail);
const onlineDevices = afterDevices.filter((device) => device.state === "device");
const connectServices = afterMdnsServices.filter((service) => /adb-tls-connect/.test(service.service));
const pairingServices = afterMdnsServices.filter((service) => /adb-tls-pairing/.test(service.service));
const localNativeTargetSignalAvailable = onlineDevices.length > 0;
const status = localNativeTargetSignalAvailable
  ? "wireless_or_usb_adb_target_available"
  : runWirelessAdb
    ? "wireless_adb_execution_did_not_create_target_signal"
    : "wireless_adb_guidance_only";

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status,
  executionGate: {
    enabled: runWirelessAdb,
    variable: "RUN_WIRELESS_ADB=1",
    defaultMode: "guidance_only_no_pair_or_connect",
    missingInputs: missingExecutionInputs,
  },
  inputs: {
    pairTargetProvided: Boolean(pairTarget),
    pairCodeProvided: Boolean(pairCode),
    connectTargetProvided: Boolean(connectTarget),
    pairTargetLooksValid: pairTarget ? targetLooksLikeHostPort(pairTarget) : false,
    connectTargetLooksValid: connectTarget ? targetLooksLikeHostPort(connectTarget) : false,
  },
  before: {
    adbDevices: {
      command: beforeDevicesResult.command,
      exitCode: beforeDevicesResult.exitCode,
      devices: beforeDevices,
      onlineDeviceCount: beforeDevices.filter((device) => device.state === "device").length,
      stdoutTail: beforeDevicesResult.stdoutTail,
      stderrTail: beforeDevicesResult.stderrTail,
    },
    adbMdns: {
      command: beforeMdnsResult.command,
      exitCode: beforeMdnsResult.exitCode,
      discoveredServiceCount: beforeMdnsServices.length,
      connectServiceCount: beforeMdnsServices.filter((service) => /adb-tls-connect/.test(service.service)).length,
      pairingServiceCount: beforeMdnsServices.filter((service) => /adb-tls-pairing/.test(service.service)).length,
      services: beforeMdnsServices,
      stdoutTail: beforeMdnsResult.stdoutTail,
      stderrTail: beforeMdnsResult.stderrTail,
    },
  },
  actions: {
    pair: pairResult,
    connect: connectResult,
  },
  after: {
    adbDevices: {
      command: afterDevicesResult.command,
      exitCode: afterDevicesResult.exitCode,
      devices: afterDevices,
      onlineDeviceCount: onlineDevices.length,
      stdoutTail: afterDevicesResult.stdoutTail,
      stderrTail: afterDevicesResult.stderrTail,
    },
    adbMdns: {
      command: afterMdnsResult.command,
      exitCode: afterMdnsResult.exitCode,
      discoveredServiceCount: afterMdnsServices.length,
      connectServiceCount: connectServices.length,
      pairingServiceCount: pairingServices.length,
      services: afterMdnsServices,
      stdoutTail: afterMdnsResult.stdoutTail,
      stderrTail: afterMdnsResult.stderrTail,
    },
  },
  localNativeTargetSignalAvailable,
  recommendedCommands: {
    discover: "npm run test:wireless-adb-target",
    wait: "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait",
    connect:
      "WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
    pair:
      "WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
    refreshAfterSignal: [
      "npm run test:native-target-signal",
      "npm run test:native-unblocker",
      "npm run test:native-target-signal",
      "npm run test:native-manual-session-script",
      "npm run native-manual-post-signal-check",
    ],
  },
  completionBoundary: {
    isCompletionEvidence: false,
    launchesApp: false,
    runsPicker: false,
    runsShareSheet: false,
    recordsManualCaseEvidence: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
  },
  limitation:
    "This helper only discovers wireless adb services and optionally runs adb pair/connect when RUN_WIRELESS_ADB=1 is set. It does not install or launch the app, run native/manual workflows, record case evidence, apply manual results, or replace the zero-blocker completion audit.",
};

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);

assert.equal(existsSync(ADB), true, "wireless adb helper requires the configured adb binary");
assert.equal(report.completionBoundary.isCompletionEvidence, false, "wireless adb helper must not be completion evidence");
assert.equal(report.completionBoundary.requiresRealNativeManualEvidence, true, "wireless adb helper must keep native/manual evidence required");
assert.equal(report.after.adbDevices.onlineDeviceCount, report.after.adbDevices.devices.filter((device) => device.state === "device").length);
assert.equal(report.after.adbMdns.discoveredServiceCount, report.after.adbMdns.services.length);
assert.equal(report.after.adbMdns.connectServiceCount, connectServices.length);
assert.equal(report.after.adbMdns.pairingServiceCount, pairingServices.length);
assert.equal(report.localNativeTargetSignalAvailable, report.after.adbDevices.onlineDeviceCount > 0);
assert.equal(report.actions.pair.attempted, shouldAttemptPair, "pair attempt must require RUN_WIRELESS_ADB, pair target, and pair code");
assert.equal(report.actions.connect.attempted, shouldAttemptConnect, "connect attempt must require RUN_WIRELESS_ADB and connect target");
assert(report.recommendedCommands.discover.includes("test:wireless-adb-target"), "helper must expose its npm entrypoint");
assert(report.recommendedCommands.refreshAfterSignal.includes("npm run test:native-target-signal"), "helper must preserve post-signal refresh sequence");
if (pairCode) {
  assert(!JSON.stringify(report).includes(pairCode), "wireless adb report must not persist WIRELESS_ADB_PAIR_CODE");
}
assert(
  /does not install or launch the app/.test(report.limitation) && /zero-blocker completion audit/.test(report.limitation),
  "wireless adb limitation must keep completion boundary explicit",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
const markdown = [
  "# Wireless ADB Target",
  "",
  `Generated: ${report.generatedAt}`,
  "",
  "This file is generated by `npm run test:wireless-adb-target`. It helps connect a real Android target over wireless adb and is not completion evidence.",
  "When the diagnostic payload is unchanged, the generated timestamp is intentionally reused to keep reports stable.",
  "",
  "## Summary",
  "",
  `- Status: ${report.status}`,
  `- Execution gate enabled: ${report.executionGate.enabled}`,
  `- Online adb devices after helper: ${report.after.adbDevices.onlineDeviceCount}`,
  `- Wireless adb mDNS services after helper: ${report.after.adbMdns.discoveredServiceCount}`,
  `- Connect services: ${report.after.adbMdns.connectServiceCount}`,
  `- Pairing services: ${report.after.adbMdns.pairingServiceCount}`,
  `- Local native target signal available: ${report.localNativeTargetSignalAvailable}`,
  "",
  "## Discovered Services",
  "",
  formatMarkdownList(report.after.adbMdns.services.map((service) => service.raw)),
  "",
  "## Commands",
  "",
  `- Discover: \`${report.recommendedCommands.discover}\``,
  `- Connect: \`${report.recommendedCommands.connect}\``,
  `- Pair: \`${report.recommendedCommands.pair}\``,
  `- Wait: \`${report.recommendedCommands.wait}\``,
  "",
  "After a target appears:",
  "",
  formatMarkdownList(report.recommendedCommands.refreshAfterSignal.map((command) => `\`${command}\``)),
  "",
  "## Attempts",
  "",
  `- Pair attempted: ${report.actions.pair.attempted}`,
  `- Pair command: \`${report.actions.pair.command}\``,
  `- Pair exit code: ${report.actions.pair.exitCode}`,
  `- Connect attempted: ${report.actions.connect.attempted}`,
  `- Connect command: \`${report.actions.connect.command}\``,
  `- Connect exit code: ${report.actions.connect.exitCode}`,
  "",
  "## Boundary",
  "",
  "- Pair codes are not written to this report or Markdown.",
  "- This helper does not install or launch the app, run OS pickers, run share sheets, test gestures, record manual case evidence, apply results, or replace native/manual validation.",
  "- Completion still requires real native/manual capture artifacts, completed notes, result readiness/apply, and a zero-blocker completion audit.",
  "",
].join("\n");
if (pairCode) {
  assert(!markdown.includes(pairCode), "wireless adb markdown must not persist WIRELESS_ADB_PAIR_CODE");
}
writeFileSync(MARKDOWN_OUTPUT_PATH, markdown);

console.log(
  `Wireless adb target helper generated: status=${report.status}, runGate=${report.executionGate.enabled}, onlineAdb=${report.after.adbDevices.onlineDeviceCount}, mdns=${report.after.adbMdns.discoveredServiceCount}.`,
);
