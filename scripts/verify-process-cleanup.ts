import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type ProcessRow = {
  pid: number;
  ppid: number;
  stat: string;
  comm: string;
  args: string;
};

type MatchedProcess = ProcessRow & {
  reason: string;
};

type CompletionBoundary = {
  isCompletionEvidence: boolean;
  processHygieneOnly: boolean;
  launchesApp: boolean;
  startsWebServer: boolean;
  executesWebWorkflows: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  clearsCompletionAuditBlockers: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

type ProcessScanSummary = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  hadRows: boolean;
  matchedProcessCount: number;
  lingeringReasonCounts: Record<string, number>;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "process-cleanup-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-process-cleanup.ts",
  "scripts/stableGeneratedReport.ts",
  "package.json",
  "docs/verification.md",
] as const;
const repoRoot = process.cwd();
const currentPid = process.pid;
const parentPid = process.ppid;
const minScannedProcessCount = 1;
const expectedMatchedCommands = [
  "expo start",
  "@expo/cli start",
  "metro",
  "playwright test",
  "scripts/verify-web-ui-run.ts",
  "scripts/wait-native-target-signal.ts",
  "scripts/capture-native-case-evidence.ts",
  "docs/test-cases/native-manual-device-session.sh",
] as const;
const completionBoundary: CompletionBoundary = {
  isCompletionEvidence: false,
  processHygieneOnly: true,
  launchesApp: false,
  startsWebServer: false,
  executesWebWorkflows: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  clearsCompletionAuditBlockers: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "Fresh Web evidence, real native/manual execution, completed result candidate apply, and zero-blocker completion audit are all present.",
};

const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const parsePsLine = (line: string): ProcessRow | null => {
  const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(line);
  if (!match) {
    return null;
  }
  return {
    pid: Number(match[1]),
    ppid: Number(match[2]),
    stat: match[3],
    comm: match[4],
    args: match[5],
  };
};
const rowIsThisVerifier = (row: ProcessRow) =>
  row.pid === currentPid ||
  row.pid === parentPid ||
  row.args.includes("scripts/verify-process-cleanup.ts") ||
  row.args.includes("scripts/verify-local-audit.ts") ||
  /\bps\b/.test(row.comm);
const rowIsShellWrapper = (row: ProcessRow) =>
  /(?:^|\/)(?:bash|sh|node|npm|npx|tsx)$/.test(row.comm) &&
  (
    row.args.includes("verify-process-cleanup") ||
    row.args.includes("verify-local-audit") ||
    row.args.includes("test:process-cleanup") ||
    row.args.includes("test:local-audit")
  );
const containsRepoPath = (row: ProcessRow) => row.args.includes(repoRoot) || row.args.includes("bead_count");
const classifyLingeringProcess = (row: ProcessRow): string | null => {
  if (rowIsThisVerifier(row) || rowIsShellWrapper(row)) {
    return null;
  }
  if (row.args.includes("expo start") || row.args.includes("@expo/cli start")) {
    return "expo-web-server";
  }
  if (containsRepoPath(row) && /\bmetro\b/i.test(row.args)) {
    return "metro-bundler";
  }
  if (containsRepoPath(row) && /\bplaywright(?:\.sh)?\b/.test(row.args)) {
    return "playwright-runner";
  }
  if (row.args.includes("scripts/verify-web-ui-run.ts")) {
    return "web-ui-report-runner";
  }
  if (row.args.includes("scripts/wait-native-target-signal.ts")) {
    return "native-target-wait-helper";
  }
  if (row.args.includes("scripts/capture-native-case-evidence.ts")) {
    return "native-case-capture-helper";
  }
  if (row.args.includes("docs/test-cases/native-manual-device-session.sh")) {
    return "native-manual-session-helper";
  }
  return null;
};
const outputTail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);

const psResult = spawnSync("ps", ["-eo", "pid,ppid,stat,comm,args"], {
  cwd: process.cwd(),
  encoding: "utf8",
  timeout: 10000,
});
assert.equal(psResult.status, 0, `ps process scan must succeed: ${psResult.stderr}`);

const rows = psResult.stdout.split(/\r?\n/).slice(1).map(parsePsLine).filter((row): row is ProcessRow => Boolean(row));
const matchedProcesses: MatchedProcess[] = rows
  .map((row) => {
    const reason = classifyLingeringProcess(row);
    return reason ? { ...row, reason } : null;
  })
  .filter((row): row is MatchedProcess => Boolean(row))
  .sort((left, right) => left.pid - right.pid);
const lingeringReasonCounts = matchedProcesses.reduce<Record<string, number>>((counts, row) => {
  counts[row.reason] = (counts[row.reason] ?? 0) + 1;
  return counts;
}, {});
const processScanSummary: ProcessScanSummary = {
  command: "ps -eo pid,ppid,stat,comm,args",
  exitCode: psResult.status,
  signal: psResult.signal,
  hadRows: rows.length >= minScannedProcessCount,
  matchedProcessCount: matchedProcesses.length,
  lingeringReasonCounts,
};

assert.equal(completionBoundary.isCompletionEvidence, false, "process cleanup report must not be completion evidence");
assert.equal(completionBoundary.processHygieneOnly, true, "process cleanup report must identify process-hygiene-only scope");
assert.equal(completionBoundary.launchesApp, false, "process cleanup report must not launch app");
assert.equal(completionBoundary.startsWebServer, false, "process cleanup report must not start Web server");
assert.equal(completionBoundary.executesWebWorkflows, false, "process cleanup report must not execute Web workflows");
assert.equal(completionBoundary.executesNativeManualCases, false, "process cleanup report must not execute native/manual cases");
assert.equal(completionBoundary.collectsNativeEvidence, false, "process cleanup report must not collect native evidence");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "process cleanup report must not create or apply native/manual candidates",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "process cleanup report must not edit live manual results");
assert.equal(
  completionBoundary.clearsCompletionAuditBlockers,
  false,
  "process cleanup report must not clear completion blockers",
);
assert.equal(
  completionBoundary.requiresRealNativeManualEvidence,
  true,
  "process cleanup report must require real native/manual evidence",
);
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "process cleanup report must require final zero-blocker completion audit",
);
assert.deepEqual(
  matchedProcesses.map((row) => ({ pid: row.pid, reason: row.reason, args: row.args })),
  [],
  "Expo, Metro, Playwright, and native/manual helper processes must not be left running after verification commands",
);
assert.equal(rows.length >= minScannedProcessCount, true, "process cleanup scan must inspect at least one process row");

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  scannedProcessesAtLeast: minScannedProcessCount,
  processScanHadRows: rows.length >= minScannedProcessCount,
  excludedVerifierProcess: true,
  expectedMatchedCommands,
  processScanSummary,
  matchedProcesses,
  ps: {
    command: "ps -eo pid,ppid,stat,comm,args",
    exitCode: psResult.status,
    signal: psResult.signal,
    stdoutTail: matchedProcesses.length > 0 ? outputTail(psResult.stdout) : [],
    stderrTail: outputTail(psResult.stderr),
  },
  assertions: [
    "no lingering Expo Web server process is visible",
    "no lingering Metro bundler process is visible for this repo",
    "no lingering Playwright runner process is visible for this repo",
    "no lingering Web UI report runner process is visible",
    "no lingering native target wait or native case capture helper process is visible",
    "no phase-gated native/manual session shell is visible",
  ],
  completionBoundary,
  limitation:
    "This verifier performs a read-only process scan after local verification. It does not start or stop Expo, Metro, Playwright, adb, emulator, picker, share-sheet, gesture, responsiveness, or visual-review workflows; it does not edit manual-native-results.json; and it must not be treated as completion evidence.",
};
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Process cleanup verified: checked ${rows.length} processes, lingering=0.`);
