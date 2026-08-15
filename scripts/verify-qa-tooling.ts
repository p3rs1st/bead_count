import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type CommandProbe = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  stdoutTail: string[];
  stderrTail: string[];
};

type AitestUnavailableReason = "bytedcli_missing" | "help_returned_generic_bytedcli" | "skill_list_rejected_aitest";

type CompletionBoundary = {
  isCompletionEvidence: boolean;
  toolingDiscoveryOnly: boolean;
  executesProductTestCases: boolean;
  executesWebWorkflows: boolean;
  connectsToDevice: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  substitutesForManualNativeEvidence: boolean;
  replacesVisualReview: boolean;
  replacesResponsivenessEvidence: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "qa-tooling-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-qa-tooling.ts",
  "scripts/stableGeneratedReport.ts",
  "package.json",
  "docs/verification.md",
] as const;
const bytedcliCandidatePaths = [
  path.join(process.env.HOME ?? "", ".npm-global", "bin", "bytedcli"),
  "/home/liucaiyu/.npm-global/bin/bytedcli",
] as const;

const tail = (value: string, lines = 16) => value.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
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
const commandPath = (name: string) =>
  (process.env.PATH ?? "")
    .split(path.delimiter)
    .filter(Boolean)
    .map((directory: string) => path.join(directory, name))
    .find((candidatePath: string) => existsSync(candidatePath));

const run = (command: string, args: string[]): CommandProbe => {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 20000,
  });

  return {
    command: commandString(command, args),
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
  };
};

const commandText = (probe: CommandProbe) => `${probe.stdout}\n${probe.stderr}`;
const bytedcliPathFromPath = commandPath("bytedcli");
const bytedcliPathProbe = {
  command: "command -v bytedcli",
  exitCode: bytedcliPathFromPath ? 0 : 1,
  signal: null,
  stdout: bytedcliPathFromPath ? `${bytedcliPathFromPath}\n` : "",
  stderr: bytedcliPathFromPath ? "" : "bytedcli is not available in PATH.\n",
  stdoutTail: bytedcliPathFromPath ? [bytedcliPathFromPath] : [],
  stderrTail: bytedcliPathFromPath ? [] : ["bytedcli is not available in PATH."],
} satisfies CommandProbe;
const bytedcliCandidatePath = bytedcliCandidatePaths.find((candidatePath) => candidatePath && existsSync(candidatePath));
const bytedcliPath = bytedcliPathFromPath ?? bytedcliCandidatePath;
const bytedcliAvailable = Boolean(bytedcliPath);
const bytedcliCommand = bytedcliPath ?? "bytedcli";
const bytedcliHelpProbe = bytedcliAvailable
  ? run(bytedcliCommand, ["aitest", "--help"])
  : {
      command: "bytedcli aitest --help",
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: "bytedcli is not available in PATH or known candidate paths.\n",
      stdoutTail: [],
      stderrTail: ["bytedcli is not available in PATH or known candidate paths."],
    };
const aitestSkillListProbe = bytedcliAvailable
  ? run(bytedcliCommand, ["aitest", "skill", "list"])
  : {
      command: "bytedcli aitest skill list",
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: "bytedcli is not available in PATH or known candidate paths.\n",
      stdoutTail: [],
      stderrTail: ["bytedcli is not available in PATH or known candidate paths."],
    };
const helpText = commandText(bytedcliHelpProbe);
const skillListText = commandText(aitestSkillListProbe);
const helpReturnedGenericBytedcli =
  bytedcliHelpProbe.exitCode === 0 &&
  (/Usage: bytedcli/.test(helpText) || /help \[command\]\s+display help for command/.test(helpText)) &&
  !/\baitest\b[\s\S]*skill list/.test(helpText);
const skillListRejectedAitest = aitestSkillListProbe.exitCode !== 0 && /Unknown command 'aitest'/.test(skillListText);
const aitestCommandAvailable =
  bytedcliAvailable && bytedcliHelpProbe.exitCode === 0 && !helpReturnedGenericBytedcli && aitestSkillListProbe.exitCode === 0;
const status = aitestCommandAvailable ? "aitest_available" : "aitest_unavailable";
const unavailableReasons: AitestUnavailableReason[] = [
  ...(bytedcliAvailable ? [] : (["bytedcli_missing"] satisfies AitestUnavailableReason[])),
  ...(helpReturnedGenericBytedcli ? (["help_returned_generic_bytedcli"] satisfies AitestUnavailableReason[]) : []),
  ...(skillListRejectedAitest ? (["skill_list_rejected_aitest"] satisfies AitestUnavailableReason[]) : []),
];
const completionBoundary: CompletionBoundary = {
  isCompletionEvidence: false,
  toolingDiscoveryOnly: true,
  executesProductTestCases: false,
  executesWebWorkflows: false,
  connectsToDevice: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  substitutesForManualNativeEvidence: false,
  replacesVisualReview: false,
  replacesResponsivenessEvidence: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "Product workflows, Web UI checks, native/manual picker, share-sheet, gesture, responsiveness, and visual-review cases run with saved evidence, completed candidate readiness/apply succeeds, and completion audit has zero blockers.",
};

assert(
  !bytedcliAvailable || aitestCommandAvailable || helpReturnedGenericBytedcli || skillListRejectedAitest,
  "QA tooling probe must classify aitest availability from command output",
);
assert(
  (aitestCommandAvailable && unavailableReasons.length === 0) || (!aitestCommandAvailable && unavailableReasons.length > 0),
  "QA tooling report must expose structured aitest unavailable reasons whenever aitest cannot be used",
);
assert.equal(completionBoundary.isCompletionEvidence, false, "QA tooling report must not be completion evidence");
assert.equal(completionBoundary.toolingDiscoveryOnly, true, "QA tooling report must identify tooling-discovery-only scope");
assert.equal(completionBoundary.executesProductTestCases, false, "QA tooling report must not claim product test execution");
assert.equal(completionBoundary.executesWebWorkflows, false, "QA tooling report must not claim Web workflow execution");
assert.equal(completionBoundary.connectsToDevice, false, "QA tooling report must not claim device connection");
assert.equal(completionBoundary.executesNativeManualCases, false, "QA tooling report must not claim native/manual execution");
assert.equal(completionBoundary.collectsNativeEvidence, false, "QA tooling report must not claim native evidence collection");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "QA tooling report must not claim candidate creation or apply",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "QA tooling report must not edit live manual results");
assert.equal(
  completionBoundary.substitutesForManualNativeEvidence,
  false,
  "QA tooling report must not substitute for manual/native evidence",
);
assert.equal(completionBoundary.replacesVisualReview, false, "QA tooling report must not replace visual review");
assert.equal(
  completionBoundary.replacesResponsivenessEvidence,
  false,
  "QA tooling report must not replace responsiveness evidence",
);
assert.equal(completionBoundary.requiresRealNativeManualEvidence, true, "QA tooling report must require real native/manual evidence");
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "QA tooling report must require final zero-blocker completion audit",
);

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status,
  bytedcli: {
    available: bytedcliAvailable,
    path: bytedcliPath,
    pathSource: bytedcliPathFromPath ? "PATH" : bytedcliCandidatePath ? "candidate" : "missing",
    pathProbe: bytedcliPathProbe,
  },
  aitest: {
    available: aitestCommandAvailable,
    unavailableReasons,
    helpReturnedGenericBytedcli,
    skillListRejectedAitest,
    expectedWorkflow: ["bytedcli aitest --help", "bytedcli aitest skill list"],
    probes: {
      help: {
        command: bytedcliHelpProbe.command,
        exitCode: bytedcliHelpProbe.exitCode,
        signal: bytedcliHelpProbe.signal,
        stdoutTail: bytedcliHelpProbe.stdoutTail,
        stderrTail: bytedcliHelpProbe.stderrTail,
      },
      skillList: {
        command: aitestSkillListProbe.command,
        exitCode: aitestSkillListProbe.exitCode,
        signal: aitestSkillListProbe.signal,
        stdoutTail: aitestSkillListProbe.stdoutTail,
        stderrTail: aitestSkillListProbe.stderrTail,
      },
    },
  },
  completionBoundary,
  limitation:
    "This report only records local QA tooling availability. It does not execute product test cases, native picker, share-sheet, gesture, responsiveness, or visual-review workflows, and it must not be treated as completion evidence.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`QA tooling verification recorded: ${status}.`);
