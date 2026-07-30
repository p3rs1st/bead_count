import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type QueueReport = {
  allCaptureCommands: string[];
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

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-case-evidence-queue-preflight-report.json");
const QUEUE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-execution-queue-report.json");
const CAPTURE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-case-evidence-capture-report.json");

const sha256Path = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const sha256File = (relativePath: string) => sha256Path(path.join(process.cwd(), relativePath));
const commandTail = (value: string) => value.trim().split(/\r?\n/).filter(Boolean).slice(-12);
const captureVideoErrorPattern = /CAPTURE_VIDEO=1 is required for [^\n]+/;
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const buildSourceSnapshots = () =>
  [
    "scripts/verify-native-case-evidence-queue-preflight.ts",
    "scripts/capture-native-case-evidence.ts",
    "package.json",
    "docs/test-cases/manual-native-plan.json",
    "docs/test-cases/native-manual-execution-queue-report.json",
    "docs/test-cases/native-case-evidence-capture-report.json",
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

assert(existsSync(QUEUE_REPORT_PATH), "native-manual-execution-queue-report.json is missing");
assert(existsSync(CAPTURE_REPORT_PATH), "native-case-evidence-capture-report.json is missing");
const queueReport = readJson<QueueReport>(QUEUE_REPORT_PATH);
const captureReportBefore = readFileSync(CAPTURE_REPORT_PATH, "utf8");
const captureReportBeforeSha256 = sha256Path(CAPTURE_REPORT_PATH);

assert(queueReport.allCaptureCommands.length > 0, "native case queue preflight requires capture commands");
assert.equal(
  queueReport.allCaptureCommands.length,
  queueReport.captureEvidenceManifestSummary.commandCount,
  "native case queue preflight command count must match the capture manifest summary",
);

const runCaptureCommand = (command: string) =>
  spawnSync("bash", ["-lc", `CAPTURE_VALIDATE_ONLY=1 ${command}`], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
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
assert.equal(videoCommands.length, 2, "native case queue preflight must cover the two required screenrecord commands");
const missingVideoResults = videoCommands.map((command) => {
  const commandWithoutVideo = command.replace(" CAPTURE_VIDEO=1", "");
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

const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  commandCount: positiveResults.length,
  videoCommandCount: videoCommands.length,
  positiveResults,
  missingVideoResults,
  preservedReport: {
    file: path.relative(process.cwd(), CAPTURE_REPORT_PATH),
    sha256: captureReportBeforeSha256,
  },
  limitation:
    "This preflight only validates native case capture command parameters with CAPTURE_VALIDATE_ONLY=1. It does not execute adb capture, native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Native case evidence queue preflight passed: ${positiveResults.length} commands, ${missingVideoResults.length} required-video negative checks.`,
);
