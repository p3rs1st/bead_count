import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { acquireNativeManualMutationLock } from "./nativeManualMutationLock";
import { nativeManualCompletionBlockedUntil } from "./nativeManualCompletionBoundary";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type QueueReport = {
  allCaptureCommands: string[];
  caseQueue: Array<{
    id: string;
    allCaptureCommands: string[];
  }>;
  captureEvidenceManifestSummary: {
    commandCount: number;
    readyCommandCount: number;
    notReadyCommandCount: number;
    expectedArtifactCount: number;
    presentArtifactCount: number;
    missingArtifactCount: number;
    allCommandsReady: boolean;
  };
};

type AppSourceFingerprint = {
  algorithm: "sha256";
  value: string;
  files: string[];
};

type CaptureReport = {
  appSourceFingerprint: AppSourceFingerprint;
};

type ManualPlanReport = {
  appSourceFingerprint: AppSourceFingerprint;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-case-evidence-queue-preflight-report.json");
const QUEUE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue-report.json");
const CAPTURE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-case-evidence-capture-report.json");
const MANUAL_PLAN_REPORT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-report.json");
const releaseMutationLock = acquireNativeManualMutationLock("verify-native-case-evidence-queue-preflight");

const sha256Path = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const sha256File = (relativePath: string) => sha256Path(path.join(process.cwd(), relativePath));
const commandTail = (value: string) => value.trim().split(/\r?\n/).filter(Boolean).slice(-12);
const captureVideoErrorPattern = /CAPTURE_VIDEO=1 is required for [^\n]+/;
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const allowedEnvNames = new Set(["CASE_ID", "CAPTURE_LABEL", "CAPTURE_VIDEO", "CAPTURE_VALIDATE_ONLY"]);
const buildSourceSnapshots = () =>
  [
    "scripts/verify-native-case-evidence-queue-preflight.ts",
    "scripts/nativeManualMutationLock.ts",
    "scripts/stableGeneratedReport.ts",
    "scripts/capture-native-case-evidence.ts",
    "scripts/native-manual-prompts.ts",
    "scripts/nativeManualCaptureProvenance.ts",
    "scripts/nativeManualMediaEvidence.ts",
    "package.json",
    "docs/test-cases/manual-native-plan.json",
    "docs/test-cases/native-manual-execution-queue-report.json",
    "docs/test-cases/native-case-evidence-capture-report.json",
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const parseCommandCaseId = (command: string) => {
  const match = /\bCASE_ID=([^\s]+)/.exec(command);
  assert(match, `capture command must include CASE_ID: ${command}`);
  return match[1];
};
const parseCaptureCommand = (command: string) => {
  const tokens = command.trim().split(/\s+/);
  const npmIndex = tokens.findIndex((token, index) => token === "npm" && tokens[index + 1] === "run");
  assert(npmIndex > 0, `capture command must use env assignments before npm run: ${command}`);
  assert.deepEqual(tokens.slice(npmIndex), ["npm", "run", "test:native-case-evidence"], `unexpected capture command body: ${command}`);
  const env: Record<string, string> = {};
  for (const token of tokens.slice(0, npmIndex)) {
    const match = /^([A-Z_][A-Z0-9_]*)=([A-Za-z0-9_-]+)$/.exec(token);
    assert(match, `capture command env assignment must be a simple KEY=value token: ${command}`);
    const [, name, value] = match;
    assert(allowedEnvNames.has(name), `capture command env assignment is not allowed: ${name}`);
    assert(!(name in env), `capture command env assignment is duplicated: ${name}`);
    env[name] = value;
  }
  assert(env.CASE_ID, `capture command must include CASE_ID: ${command}`);
  assert(env.CAPTURE_LABEL, `capture command must include CAPTURE_LABEL: ${command}`);
  assert(!("CAPTURE_VIDEO" in env) || env.CAPTURE_VIDEO === "1", `capture command CAPTURE_VIDEO must be 1: ${command}`);
  assert(!("CAPTURE_VALIDATE_ONLY" in env), `capture command must not include CAPTURE_VALIDATE_ONLY: ${command}`);
  return env;
};
const commandWithoutCaptureVideo = (command: string) =>
  command
    .trim()
    .split(/\s+/)
    .filter((token) => token !== "CAPTURE_VIDEO=1")
    .join(" ");

const runPreflight = () => {
assert(existsSync(QUEUE_REPORT_PATH), "native-manual-execution-queue-report.json is missing");
assert(existsSync(CAPTURE_REPORT_PATH), "native-case-evidence-capture-report.json is missing");
assert(existsSync(MANUAL_PLAN_REPORT_PATH), "manual-native-plan-report.json is missing");
const queueReport = readJson<QueueReport>(QUEUE_REPORT_PATH);
const captureReport = readJson<CaptureReport>(CAPTURE_REPORT_PATH);
const manualPlanReport = readJson<ManualPlanReport>(MANUAL_PLAN_REPORT_PATH);
const captureReportBefore = readFileSync(CAPTURE_REPORT_PATH, "utf8");
const captureReportBeforeSha256 = sha256Path(CAPTURE_REPORT_PATH);
assert.deepEqual(
  captureReport.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "preserved native case capture report app source fingerprint must match manual plan report",
);

assert(queueReport.allCaptureCommands.length > 0, "native case queue preflight requires capture commands");
assert.equal(
  queueReport.allCaptureCommands.length,
  queueReport.captureEvidenceManifestSummary.commandCount,
  "native case queue preflight command count must match the capture manifest summary",
);
assert.deepEqual(
  queueReport.caseQueue.flatMap((manualCase) => manualCase.allCaptureCommands),
  queueReport.allCaptureCommands,
  "native case queue preflight case queue commands must flatten to all capture commands",
);

const runCaptureCommand = (command: string) =>
  spawnSync("npm", ["run", "test:native-case-evidence"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      ...parseCaptureCommand(command),
      CAPTURE_VALIDATE_ONLY: "1",
    },
  });

const positiveResults = queueReport.allCaptureCommands.map((command) => {
  const result = runCaptureCommand(command);
  assert.equal(result.status, 0, `queue capture command failed parameter preflight: ${command}\n${result.stderr}`);
  return {
    command,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: commandTail(result.stdout),
    stderrTail: commandTail(result.stderr),
  };
});

const videoCommands = queueReport.allCaptureCommands.filter((command) => command.includes(" CAPTURE_VIDEO=1 "));
assert.equal(videoCommands.length, 1, "native case queue preflight must cover the required runtime screenrecord command");
const missingVideoResults = videoCommands.map((command) => {
  const commandWithoutVideo = commandWithoutCaptureVideo(command);
  const result = runCaptureCommand(commandWithoutVideo);
  assert.notEqual(result.status, 0, `screenrecord queue command without CAPTURE_VIDEO=1 must fail: ${commandWithoutVideo}`);
  const combinedOutput = `${result.stdout}\n${result.stderr}`;
  const matchedError = captureVideoErrorPattern.exec(combinedOutput)?.[0] ?? "";
  assert(matchedError, `screenrecord queue command without video flag did not expose the expected error: ${commandWithoutVideo}`);
  return {
    originalCommand: command,
    commandWithoutVideo,
    matchedError,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: commandTail(result.stdout),
    stderrTail: commandTail(result.stderr),
  };
});

const rejectedCommandInputs = [
  {
    name: "unknown-env-assignment",
    command: `UNEXPECTED_ENV=1 ${queueReport.allCaptureCommands[0]}`,
    expectedError: "capture command env assignment is not allowed: UNEXPECTED_ENV",
  },
  {
    name: "duplicate-env-assignment",
    command: queueReport.allCaptureCommands[0].replace("CASE_ID=", "CASE_ID=duplicate CASE_ID="),
    expectedError: "capture command env assignment is duplicated: CASE_ID",
  },
  {
    name: "unsupported-command-body",
    command: queueReport.allCaptureCommands[0].replace("test:native-case-evidence", "test:local-audit"),
    expectedError: "unexpected capture command body:",
  },
  {
    name: "malformed-env-assignment",
    command: queueReport.allCaptureCommands[0].replace(/\bCAPTURE_LABEL=[^\s]+/, "CAPTURE_LABEL=busy/snapshot"),
    expectedError: "capture command env assignment must be a simple KEY=value token:",
  },
  {
    name: "invalid-capture-video",
    command: videoCommands[0].replace("CAPTURE_VIDEO=1", "CAPTURE_VIDEO=0"),
    expectedError: "capture command CAPTURE_VIDEO must be 1:",
  },
  {
    name: "embedded-validate-only",
    command: `CAPTURE_VALIDATE_ONLY=1 ${queueReport.allCaptureCommands[0]}`,
    expectedError: "capture command must not include CAPTURE_VALIDATE_ONLY:",
  },
  {
    name: "missing-capture-label",
    command: queueReport.allCaptureCommands[0]
      .split(/\s+/)
      .filter((token) => !token.startsWith("CAPTURE_LABEL="))
      .join(" "),
    expectedError: "capture command must include CAPTURE_LABEL:",
  },
  {
    name: "missing-case-id",
    command: queueReport.allCaptureCommands[0]
      .split(/\s+/)
      .filter((token) => !token.startsWith("CASE_ID="))
      .join(" "),
    expectedError: "capture command must include CASE_ID:",
  },
] as const;
const rejectedCommandResults = rejectedCommandInputs.map((input) => {
  let matchedError = "";
  try {
    parseCaptureCommand(input.command);
  } catch (error) {
    matchedError = error instanceof Error ? error.message : String(error);
  }
  assert(matchedError.includes(input.expectedError), `${input.name} must reject invalid capture command: ${matchedError}`);
  return {
    name: input.name,
    command: input.command,
    matchedError,
  };
});

const positiveResultByCommand = new Map(positiveResults.map((result) => [result.command, result]));
const caseCoverage = queueReport.caseQueue.map((manualCase) => {
  const casePositiveResults = manualCase.allCaptureCommands.map((command) => {
    const result = positiveResultByCommand.get(command);
    assert(result, `${manualCase.id} is missing preflight result for ${command}`);
    assert.equal(parseCommandCaseId(command), manualCase.id, `${manualCase.id} command must include matching CASE_ID`);
    return result;
  });
  const caseVideoCommands = manualCase.allCaptureCommands.filter((command) => command.includes(" CAPTURE_VIDEO=1 "));
  return {
    id: manualCase.id,
    commandCount: manualCase.allCaptureCommands.length,
    passedCommandCount: casePositiveResults.filter((result) => result.exitCode === 0).length,
    videoCommandCount: caseVideoCommands.length,
    commands: manualCase.allCaptureCommands,
  };
});
assert.deepEqual(
  caseCoverage.map((coverage) => coverage.id),
  queueReport.caseQueue.map((manualCase) => manualCase.id),
  "native case queue preflight coverage must preserve case order",
);
assert.equal(
  caseCoverage.reduce((total, coverage) => total + coverage.commandCount, 0),
  queueReport.allCaptureCommands.length,
  "native case queue preflight per-case command counts must sum to all commands",
);
assert.equal(
  caseCoverage.reduce((total, coverage) => total + coverage.videoCommandCount, 0),
  videoCommands.length,
  "native case queue preflight per-case video command counts must sum to required video commands",
);
for (const coverage of caseCoverage) {
  assert(coverage.commandCount > 0, `${coverage.id} must have at least one preflighted capture command`);
  assert.equal(coverage.passedCommandCount, coverage.commandCount, `${coverage.id} must pass every preflighted capture command`);
}

assert.equal(
  readFileSync(CAPTURE_REPORT_PATH, "utf8"),
  captureReportBefore,
  "native case queue preflight must not rewrite the current capture report",
);
assert.equal(
  sha256Path(CAPTURE_REPORT_PATH),
  captureReportBeforeSha256,
  "native case queue preflight must not change the capture report bytes",
);

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  commandCount: positiveResults.length,
  videoCommandCount: videoCommands.length,
  caseCoverage,
  positiveResults,
  missingVideoResults,
  rejectedCommandResults,
  preservedReport: {
    file: path.relative(process.cwd(), CAPTURE_REPORT_PATH),
    sha256: captureReportBeforeSha256,
    appSourceFingerprint: captureReport.appSourceFingerprint,
  },
  completionBoundary: {
    isCompletionEvidence: false,
    resultEntryAidOnly: false,
    connectsToDevice: false,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil: nativeManualCompletionBlockedUntil,
  },
  limitation:
    "This preflight only validates native case capture command parameters with CAPTURE_VALIDATE_ONLY=1. It does not execute adb capture, native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows.",
};

assert.equal(report.completionBoundary.isCompletionEvidence, false, "native case queue preflight must not be completion evidence");
assert.equal(report.completionBoundary.executesNativeManualCases, false, "native case queue preflight must not execute native/manual cases");
assert.equal(report.completionBoundary.collectsNativeEvidence, false, "native case queue preflight must not collect native evidence");

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Native case evidence queue preflight passed: ${positiveResults.length} commands, ${missingVideoResults.length} required-video negative checks.`,
);
};

try {
  runPreflight();
} finally {
  releaseMutationLock();
}
