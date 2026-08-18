import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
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
const HISTORICAL_RETRY_OUTPUT_PATH = path.join(ARTIFACT_DIR, "wireless-adb-historical-retry-report.json");
const HISTORICAL_RETRY_MARKDOWN_OUTPUT_PATH = path.join(ARTIFACT_DIR, "wireless-adb-historical-retry.md");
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
const NATIVE_TARGET_SIGNAL_REPORT = "docs/test-cases/native-target-signal-report.json";
const HISTORICAL_ENDPOINT_SOURCE_PATHS = [
  nativeManualResultArtifacts.liveResults,
  "docs/test-cases/native-manual-evidence-gaps-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
] as const;
const sourceSnapshotPaths = [
  "scripts/verify-wireless-adb-target.ts",
  "scripts/stableGeneratedReport.ts",
] as const;

const isVolatileAdbDaemonLine = (line: string) =>
  /^\* daemon (?:not running; starting now at tcp:\d+|started successfully)$/.test(line.trim());
const tail = (text: string, lines = 24) =>
  text.trim().split(/\r?\n/).filter((line) => line && !isVolatileAdbDaemonLine(line)).slice(-lines);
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
const unique = <T>(values: readonly T[]) => Array.from(new Set(values));
const extractHistoricalEndpoints = () =>
  unique(
    HISTORICAL_ENDPOINT_SOURCE_PATHS.flatMap((relativePath) => {
      const absolutePath = path.join(process.cwd(), relativePath);
      if (!existsSync(absolutePath)) {
        return [];
      }

      return Array.from(readFileSync(absolutePath, "utf8").matchAll(/\b(?:\d{1,3}\.){3}\d{1,3}:\d{2,5}\b/g), (match) => match[0]);
    }),
  ).sort();

const runWirelessAdb = process.env.RUN_WIRELESS_ADB === "1";
const retryHistoricalEndpoints = process.env.WIRELESS_ADB_RETRY_HISTORICAL === "1";
const runPrimaryWirelessAdb = runWirelessAdb && !retryHistoricalEndpoints;
const pairTarget = process.env.WIRELESS_ADB_PAIR_TARGET ?? process.env.WIRELESS_ADB_PAIR_HOSTPORT ?? "";
const pairCode = process.env.WIRELESS_ADB_PAIR_CODE ?? "";
const connectTarget = process.env.WIRELESS_ADB_CONNECT_TARGET ?? process.env.WIRELESS_ADB_CONNECT_HOSTPORT ?? "";
const shouldAttemptPair = runPrimaryWirelessAdb && Boolean(pairTarget && pairCode);
const shouldAttemptConnect = runPrimaryWirelessAdb && Boolean(connectTarget);
const historicalEndpoints = extractHistoricalEndpoints();
const shouldAttemptHistoricalEndpoints = runWirelessAdb && retryHistoricalEndpoints && historicalEndpoints.length > 0;
const missingExecutionInputs = [
  ...(runPrimaryWirelessAdb && pairTarget && !pairCode ? ["WIRELESS_ADB_PAIR_CODE"] : []),
  ...(runPrimaryWirelessAdb && pairCode && !pairTarget ? ["WIRELESS_ADB_PAIR_TARGET"] : []),
  ...(runPrimaryWirelessAdb && !pairTarget && !pairCode && !connectTarget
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
const historicalConnectResults = historicalEndpoints.map((endpoint) => ({
  endpoint,
  ...runCommand(ADB, ["connect", endpoint], {
    attempted: shouldAttemptHistoricalEndpoints,
    timeout: 10000,
  }),
}));
const primaryHistoricalConnectPlaceholders = historicalEndpoints.map((endpoint) => ({
  endpoint,
  ...runCommand(ADB, ["connect", endpoint], {
    attempted: false,
    timeout: 10000,
  }),
}));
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
  : runPrimaryWirelessAdb
    ? "wireless_adb_execution_did_not_create_target_signal"
    : "wireless_adb_guidance_only";

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status,
  androidSdk: {
    root: SDK_ROOT,
    rootSource: resolvedSdk.source,
    defaultRoot: DEFAULT_SDK_ROOT,
    adbPath: ADB,
    adbExists: existsSync(ADB),
  },
  executionGate: {
    enabled: runPrimaryWirelessAdb,
    variable: "RUN_WIRELESS_ADB=1",
    defaultMode: "guidance_only_no_pair_or_connect",
    missingInputs: missingExecutionInputs,
  },
  inputs: {
    pairTargetProvided: Boolean(pairTarget),
    pairCodeProvided: Boolean(pairCode),
    connectTargetProvided: Boolean(connectTarget),
    retryHistoricalEndpoints: false,
    historicalEndpointCount: historicalEndpoints.length,
    pairTargetLooksValid: pairTarget ? targetLooksLikeHostPort(pairTarget) : false,
    connectTargetLooksValid: connectTarget ? targetLooksLikeHostPort(connectTarget) : false,
  },
  historicalEndpoints: {
    sourcePaths: HISTORICAL_ENDPOINT_SOURCE_PATHS,
    endpoints: historicalEndpoints,
    retryGate: {
      enabled: false,
      variable: "WIRELESS_ADB_RETRY_HISTORICAL=1",
      requiresRunWirelessAdb: true,
      attempted: false,
      sidecarReport: "docs/test-cases/wireless-adb-historical-retry-report.json",
    },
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
    historicalConnects: primaryHistoricalConnectPlaceholders,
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
    retryHistorical:
      "WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target",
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
    targetDiscoveryOnly: true,
    pairOrConnectOnly: true,
    launchesApp: false,
    installsApp: false,
    runsPicker: false,
    runsShareSheet: false,
    testsGestures: false,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    recordsManualCaseEvidence: false,
    appliesManualResults: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil:
      "A wireless or USB adb target is connected, post-signal native target gates refresh, native/manual picker, share-sheet, gesture, responsiveness, and visual-review cases run on a real device or stable simulator, results are applied from a readiness-accepted completed candidate, and completion audit has zero blockers.",
  },
  limitation:
    "This helper only discovers wireless adb services and optionally runs adb pair/connect when RUN_WIRELESS_ADB=1 is set. It does not install or launch the app, run native/manual workflows, record case evidence, apply manual results, or replace the zero-blocker completion audit.",
};

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);

assert.equal(existsSync(ADB), true, "wireless adb helper requires the configured adb binary");
assert.equal(report.androidSdk.adbExists, true, "wireless adb report must confirm the configured adb binary exists");
assert(
  ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.androidSdk.rootSource),
  "wireless adb report must record the Android SDK root source",
);
assert.equal(report.androidSdk.defaultRoot, DEFAULT_SDK_ROOT, "wireless adb report must record the default Android SDK root");
assert.equal(report.completionBoundary.isCompletionEvidence, false, "wireless adb helper must not be completion evidence");
assert.equal(report.completionBoundary.targetDiscoveryOnly, true, "wireless adb helper must identify itself as target discovery only");
assert.equal(report.completionBoundary.pairOrConnectOnly, true, "wireless adb helper must identify pair/connect scope only");
assert.equal(report.completionBoundary.launchesApp, false, "wireless adb helper must not claim app launch");
assert.equal(report.completionBoundary.installsApp, false, "wireless adb helper must not claim app install");
assert.equal(report.completionBoundary.runsPicker, false, "wireless adb helper must not claim native picker execution");
assert.equal(report.completionBoundary.runsShareSheet, false, "wireless adb helper must not claim native share-sheet execution");
assert.equal(report.completionBoundary.testsGestures, false, "wireless adb helper must not claim native gesture testing");
assert.equal(report.completionBoundary.executesNativeManualCases, false, "wireless adb helper must not execute native/manual cases");
assert.equal(report.completionBoundary.collectsNativeEvidence, false, "wireless adb helper must not collect native evidence");
assert.equal(
  report.completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "wireless adb helper must not create or apply completed candidates",
);
assert.equal(report.completionBoundary.editsLiveManualResults, false, "wireless adb helper must not edit live manual results");
assert.equal(
  report.completionBoundary.recordsManualCaseEvidence,
  false,
  "wireless adb helper must not record native/manual case evidence",
);
assert.equal(report.completionBoundary.appliesManualResults, false, "wireless adb helper must not apply manual results");
assert.equal(report.completionBoundary.requiresRealNativeManualEvidence, true, "wireless adb helper must keep native/manual evidence required");
assert.equal(
  report.completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "wireless adb helper must require final zero-blocker audit",
);
assert(
  /real device or stable simulator/.test(report.completionBoundary.blockedUntil) &&
    /completion audit has zero blockers/.test(report.completionBoundary.blockedUntil),
  "wireless adb completion boundary must name native/manual execution and final audit gates",
);
assert.equal(report.after.adbDevices.onlineDeviceCount, report.after.adbDevices.devices.filter((device) => device.state === "device").length);
assert.equal(report.after.adbMdns.discoveredServiceCount, report.after.adbMdns.services.length);
assert.equal(report.after.adbMdns.connectServiceCount, connectServices.length);
assert.equal(report.after.adbMdns.pairingServiceCount, pairingServices.length);
assert.equal(report.localNativeTargetSignalAvailable, report.after.adbDevices.onlineDeviceCount > 0);
assert.equal(report.actions.pair.attempted, shouldAttemptPair, "pair attempt must require RUN_WIRELESS_ADB, pair target, and pair code");
assert.equal(report.actions.connect.attempted, shouldAttemptConnect, "connect attempt must require RUN_WIRELESS_ADB and connect target");
assert.equal(
  report.actions.historicalConnects.every((result) => result.attempted === false),
  true,
  "primary wireless adb report must never mark historical endpoint retry attempts as executed",
);
assert.equal(report.historicalEndpoints.endpoints.length, historicalEndpoints.length);
assert.equal(
  report.historicalEndpoints.retryGate.attempted,
  false,
  "historical endpoint retry execution must stay in the sidecar report",
);
assert(report.recommendedCommands.discover.includes("test:wireless-adb-target"), "helper must expose its npm entrypoint");
assert(report.recommendedCommands.refreshAfterSignal.includes("npm run test:native-target-signal"), "helper must preserve post-signal refresh sequence");
assert(
  report.recommendedCommands.retryHistorical.includes("WIRELESS_ADB_RETRY_HISTORICAL=1"),
  "helper must expose guarded historical endpoint retry command",
);
if (pairCode) {
  assert(!JSON.stringify(report).includes(pairCode), "wireless adb report must not persist WIRELESS_ADB_PAIR_CODE");
}
assert(
  /does not install or launch the app/.test(report.limitation) && /zero-blocker completion audit/.test(report.limitation),
  "wireless adb limitation must keep completion boundary explicit",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
const preserveExistingHistoricalRetryResult = !retryHistoricalEndpoints && existsSync(HISTORICAL_RETRY_OUTPUT_PATH);
let historicalRetryReport = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status: shouldAttemptHistoricalEndpoints
    ? onlineDevices.length > 0
      ? "historical_retry_created_target_signal"
      : "historical_retry_did_not_create_target_signal"
    : retryHistoricalEndpoints
      ? "historical_retry_not_attempted_missing_endpoint_evidence"
      : "historical_retry_not_requested",
  executionGate: {
    enabled: shouldAttemptHistoricalEndpoints,
    variables: ["RUN_WIRELESS_ADB=1", "WIRELESS_ADB_RETRY_HISTORICAL=1"],
    missingInputs:
      runWirelessAdb && retryHistoricalEndpoints && historicalEndpoints.length === 0
        ? [`historical adb endpoint evidence in ${nativeManualResultArtifacts.liveResults} or native/manual reports`]
        : [],
  },
  historicalEndpoints: {
    sourcePaths: HISTORICAL_ENDPOINT_SOURCE_PATHS,
    endpoints: historicalEndpoints,
  },
  actions: {
    historicalConnects: historicalConnectResults,
  },
  after: report.after,
  localNativeTargetSignalAvailable,
  recommendedCommands: {
    retryHistorical: report.recommendedCommands.retryHistorical,
    refreshAfterSignal: report.recommendedCommands.refreshAfterSignal,
  },
  completionBoundary: report.completionBoundary,
  limitation:
    "This sidecar only retries adb connect against endpoints found in prior saved native/manual reports. It does not install or launch the app, run native/manual workflows, record case evidence, apply results, or replace the zero-blocker completion audit.",
};
if (preserveExistingHistoricalRetryResult) {
  historicalRetryReport = {
    ...JSON.parse(readFileSync(HISTORICAL_RETRY_OUTPUT_PATH, "utf8")),
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
  };
}
historicalRetryReport = reuseGeneratedAtWhenUnchanged(HISTORICAL_RETRY_OUTPUT_PATH, historicalRetryReport);
assert.equal(historicalRetryReport.completionBoundary.isCompletionEvidence, false);
if (preserveExistingHistoricalRetryResult) {
  assert.equal(
    historicalRetryReport.actions.historicalConnects.some((result) => result.attempted),
    true,
    "ordinary wireless discovery must preserve existing historical retry attempts instead of replacing them with not-requested placeholders",
  );
} else {
  assert.equal(
    historicalRetryReport.actions.historicalConnects.every((result) => result.attempted === shouldAttemptHistoricalEndpoints),
    true,
    "historical retry sidecar must reflect the guarded retry execution state",
  );
}
writeFileSync(HISTORICAL_RETRY_OUTPUT_PATH, `${JSON.stringify(historicalRetryReport, null, 2)}\n`);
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
  `- Historical endpoints discovered: ${report.historicalEndpoints.endpoints.length}`,
  `- Historical endpoint retry attempted: ${report.historicalEndpoints.retryGate.attempted}`,
  `- Local native target signal available: ${report.localNativeTargetSignalAvailable}`,
  `- Android SDK root: ${report.androidSdk.root}`,
  `- Android SDK root source: ${report.androidSdk.rootSource}`,
  `- ADB path: ${report.androidSdk.adbPath}`,
  "",
  "## Discovered Services",
  "",
  formatMarkdownList(report.after.adbMdns.services.map((service) => service.raw)),
  "",
  "## Historical Endpoints",
  "",
  "These endpoints are extracted from prior saved native/manual reports. They are useful for reconnecting a previously used real device, but they are not completion evidence.",
  "",
  formatMarkdownList(report.historicalEndpoints.endpoints),
  "",
  `- Retry command: \`${report.recommendedCommands.retryHistorical}\``,
  `- Retry attempted: ${report.historicalEndpoints.retryGate.attempted}`,
  "",
  "Historical retry results:",
  "",
  `- Sidecar report: \`docs/test-cases/wireless-adb-historical-retry-report.json\``,
  `- Sidecar Markdown: \`docs/test-cases/wireless-adb-historical-retry.md\``,
  "",
  "## Commands",
  "",
  `- Discover: \`${report.recommendedCommands.discover}\``,
  `- Connect: \`${report.recommendedCommands.connect}\``,
  `- Retry historical endpoints: \`${report.recommendedCommands.retryHistorical}\``,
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
const historicalRetryMarkdown = [
  "# Wireless ADB Historical Retry",
  "",
  `Generated: ${historicalRetryReport.generatedAt}`,
  "",
  "This file is generated by `WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target`. It is diagnostic evidence only.",
  "",
  "## Summary",
  "",
  `- Status: ${historicalRetryReport.status}`,
  `- Execution gate enabled: ${historicalRetryReport.executionGate.enabled}`,
  `- Historical endpoints discovered: ${historicalRetryReport.historicalEndpoints.endpoints.length}`,
  `- Online adb devices after retry: ${historicalRetryReport.after.adbDevices.onlineDeviceCount}`,
  `- Local native target signal available: ${historicalRetryReport.localNativeTargetSignalAvailable}`,
  "",
  "## Endpoints",
  "",
  formatMarkdownList(historicalRetryReport.historicalEndpoints.endpoints),
  "",
  "## Retry Results",
  "",
  formatMarkdownList(
    historicalRetryReport.actions.historicalConnects.map(
      (result) =>
        `${result.endpoint}: attempted=${result.attempted}; exit=${result.exitCode}; stdout=${result.stdoutTail.join(" | ") || "None"}; stderr=${result.stderrTail.join(" | ") || "None"}`,
    ),
  ),
  "",
  "## Boundary",
  "",
  "- This sidecar does not install or launch the app.",
  "- This sidecar does not run native/manual picker, share-sheet, gesture, responsiveness, or visual-review workflows.",
  "- Completion still requires real native/manual capture artifacts, completed notes, result readiness/apply, and a zero-blocker completion audit.",
  "",
].join("\n");
if (retryHistoricalEndpoints || !existsSync(HISTORICAL_RETRY_MARKDOWN_OUTPUT_PATH)) {
  writeFileSync(HISTORICAL_RETRY_MARKDOWN_OUTPUT_PATH, historicalRetryMarkdown);
}

console.log(
  `Wireless adb target helper generated: status=${report.status}, runGate=${report.executionGate.enabled}, onlineAdb=${report.after.adbDevices.onlineDeviceCount}, mdns=${report.after.adbMdns.discoveredServiceCount}, historicalEndpoints=${report.historicalEndpoints.endpoints.length}, historicalRetry=${shouldAttemptHistoricalEndpoints}, preservedHistoricalRetry=${preserveExistingHistoricalRetryResult}.`,
);
