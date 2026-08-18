import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type TcpProbe = {
  endpoint: string;
  host: string;
  port: number;
  status: "tcp_connect_ok" | "tcp_timeout" | "tcp_error";
  detail: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "wireless-adb-endpoint-reachability-report.json");
const MARKDOWN_OUTPUT_PATH = path.join(ARTIFACT_DIR, "wireless-adb-endpoint-reachability.md");
const TCP_TIMEOUT_MS = 1500;
const HISTORICAL_ENDPOINT_SOURCE_PATHS = [
  nativeManualResultArtifacts.liveResults,
  "docs/test-cases/native-manual-evidence-gaps-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/wireless-adb-target-report.json",
  "docs/test-cases/wireless-adb-historical-retry-report.json",
] as const;
const sourceSnapshotPaths = [
  "scripts/verify-wireless-adb-endpoint-reachability.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "scripts/stableGeneratedReport.ts",
] as const;

const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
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
const parseEndpoint = (endpoint: string) => {
  const [host, portText] = endpoint.split(":");
  const port = Number(portText);
  assert(host && Number.isInteger(port) && port > 0 && port <= 65535, `invalid historical endpoint: ${endpoint}`);
  return { host, port };
};
const commandTail = (value: string, lines = 12) => value.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const runCommand = (command: string, args: string[], timeout = 5000) => {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout,
  });

  return {
    command: [command, ...args].join(" "),
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: commandTail(result.stdout),
    stderrTail: commandTail(result.stderr),
  };
};
const stablePingResult = (result: ReturnType<typeof runCommand>) => ({
  command: result.command,
  exitCode: result.exitCode,
  signal: result.signal,
  reachable: result.exitCode === 0,
});
const tcpProbe = (endpoint: string): Promise<TcpProbe> => {
  const { host, port } = parseEndpoint(endpoint);
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (status: TcpProbe["status"], detail: string) => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      resolve({
        endpoint,
        host,
        port,
        status,
        detail,
      });
    };

    socket.setTimeout(TCP_TIMEOUT_MS);
    socket.once("connect", () => done("tcp_connect_ok", "connected"));
    socket.once("timeout", () => done("tcp_timeout", `timeout_${TCP_TIMEOUT_MS}ms`));
    socket.once("error", (error: NodeJS.ErrnoException) => done("tcp_error", error.code ?? error.message));
    socket.connect(port, host);
  });
};
const formatMarkdownList = (items: readonly string[], empty = "None") =>
  items.length ? items.map((item) => `- ${item}`).join("\n") : `- ${empty}`;

const run = async () => {
  const historicalEndpoints = extractHistoricalEndpoints();
  const hosts = unique(historicalEndpoints.map((endpoint) => parseEndpoint(endpoint).host)).sort();
  const pingResults = hosts.map((host) => ({
    host,
    route: runCommand("ip", ["route", "get", host]),
    ping: stablePingResult(runCommand("ping", ["-c", "2", "-W", "1", host], 5000)),
  }));
  const tcpResults = (await Promise.all(
    unique([...historicalEndpoints, ...hosts.map((host) => `${host}:5555`)]).sort().map(tcpProbe),
  )).sort((left, right) => left.endpoint.localeCompare(right.endpoint));
  const reachableHosts = pingResults.filter((result) => result.ping.exitCode === 0).map((result) => result.host);
  const connectableEndpoints = tcpResults.filter((result) => result.status === "tcp_connect_ok").map((result) => result.endpoint);
  const localNativeTargetSignalAvailable = false;

  let report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    passed: true,
    status: connectableEndpoints.length > 0 ? "adb_tcp_endpoint_reachable" : "no_reachable_adb_tcp_endpoint",
    historicalEndpoints: {
      sourcePaths: HISTORICAL_ENDPOINT_SOURCE_PATHS,
      endpoints: historicalEndpoints,
      hostCount: hosts.length,
      hosts,
    },
    probes: {
      tcpTimeoutMs: TCP_TIMEOUT_MS,
      pingResults,
      tcpResults,
    },
    summary: {
      reachableHosts,
      connectableEndpoints,
      historicalEndpointCount: historicalEndpoints.length,
      reachableHostCount: reachableHosts.length,
      connectableEndpointCount: connectableEndpoints.length,
      localNativeTargetSignalAvailable,
    },
    recommendedCommands:
      connectableEndpoints.length > 0
        ? connectableEndpoints.map(
            (endpoint) => `WIRELESS_ADB_CONNECT_TARGET=${endpoint} RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target`,
          )
        : [
            "Enable wireless debugging on the Android device or connect USB adb, then run npm run test:wireless-adb-target.",
            "After a target appears, run npm run test:native-target-signal, npm run test:native-unblocker, npm run test:native-target-signal, npm run test:native-manual-session-script, and npm run native-manual-post-signal-check.",
          ],
    completionBoundary: {
      isCompletionEvidence: false,
      networkReachabilityOnly: true,
      runsAdbConnect: false,
      launchesApp: false,
      installsApp: false,
      executesNativeManualCases: false,
      collectsNativeEvidence: false,
      createsOrAppliesCompletedCandidate: false,
      editsLiveManualResults: false,
      recordsManualCaseEvidence: false,
      requiresRealNativeManualEvidence: true,
      requiresZeroBlockerCompletionAudit: true,
      blockedUntil:
        "A wireless or USB adb target is connected, post-signal native target gates refresh, native/manual cases run on a real device or stable simulator, results are applied from a readiness-accepted completed candidate, and completion audit has zero blockers.",
    },
    limitation:
      "This verifier only checks network reachability for historical wireless adb endpoints. It does not run adb connect, install or launch the app, run native/manual workflows, record case evidence, apply manual results, or replace the zero-blocker completion audit.",
  };

  report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
  assert.equal(report.completionBoundary.isCompletionEvidence, false, "reachability report must not be completion evidence");
  assert.equal(report.completionBoundary.runsAdbConnect, false, "reachability report must not run adb connect");
  assert.equal(report.completionBoundary.executesNativeManualCases, false, "reachability report must not execute native/manual cases");
  assert.equal(report.completionBoundary.collectsNativeEvidence, false, "reachability report must not collect native evidence");
  assert.equal(report.completionBoundary.editsLiveManualResults, false, "reachability report must not edit manual results");
  assert.equal(report.summary.localNativeTargetSignalAvailable, false, "TCP reachability alone must not be a native target signal");
  assert.equal(report.probes.tcpResults.length, unique([...historicalEndpoints, ...hosts.map((host) => `${host}:5555`)]).length);

  mkdirSync(ARTIFACT_DIR, { recursive: true });
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  const markdown = [
    "# Wireless ADB Endpoint Reachability",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    "This file is generated by `npm run test:wireless-adb-endpoint-reachability`. It is diagnostic evidence only.",
    "",
    "## Summary",
    "",
    `- Status: ${report.status}`,
    `- Historical endpoints: ${report.summary.historicalEndpointCount}`,
    `- Reachable hosts: ${report.summary.reachableHostCount}`,
    `- Connectable ADB TCP endpoints: ${report.summary.connectableEndpointCount}`,
    `- Local native target signal available: ${report.summary.localNativeTargetSignalAvailable}`,
    "",
    "## Hosts",
    "",
    formatMarkdownList(
      report.probes.pingResults.map(
        (result) =>
          `${result.host}: pingExit=${result.ping.exitCode}; route=${result.route.stdoutTail.join(" | ") || result.route.stderrTail.join(" | ") || "None"}`,
      ),
    ),
    "",
    "## TCP Endpoints",
    "",
    formatMarkdownList(
      report.probes.tcpResults.map(
        (result) => `${result.endpoint}: status=${result.status}; detail=${result.detail}`,
      ),
    ),
    "",
    "## Commands",
    "",
    formatMarkdownList(report.recommendedCommands.map((command) => `\`${command}\``)),
    "",
    "## Boundary",
    "",
    "- This verifier does not run adb connect.",
    "- This verifier does not install or launch the app.",
    "- This verifier does not run native/manual picker, share-sheet, gesture, responsiveness, or visual-review workflows.",
    "- Completion still requires real native/manual capture artifacts, completed notes, result readiness/apply, and a zero-blocker completion audit.",
    "",
  ].join("\n");
  writeFileSync(MARKDOWN_OUTPUT_PATH, markdown);

  console.log(
    `Wireless adb endpoint reachability generated: status=${report.status}, hosts=${hosts.length}, connectable=${connectableEndpoints.length}.`,
  );
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
