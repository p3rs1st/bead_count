import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { acquireNativeManualMutationLock } from "./nativeManualMutationLock";
import { nativeManualCompletionBlockedUntil } from "./nativeManualCompletionBoundary";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type NegativeCase = {
  id: string;
  env: Record<string, string>;
  expectedError: RegExp;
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
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-case-evidence-negative-report.json");
const CAPTURE_REPORT_PATH = path.join(ARTIFACT_DIR, "native-case-evidence-capture-report.json");
const MANUAL_PLAN_REPORT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-report.json");
const releaseMutationLock = acquireNativeManualMutationLock("verify-native-case-evidence-negative");

const sha256Path = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const sha256File = (relativePath: string) => sha256Path(path.join(process.cwd(), relativePath));
const commandTail = (value: string) => value.trim().split(/\r?\n/).filter(Boolean).slice(-30);
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const buildSourceSnapshots = () =>
  [
    "scripts/verify-native-case-evidence-negative.ts",
    "scripts/nativeManualMutationLock.ts",
    "scripts/stableGeneratedReport.ts",
    "scripts/capture-native-case-evidence.ts",
    "scripts/native-manual-prompts.ts",
    "scripts/nativeManualCaptureProvenance.ts",
    "scripts/nativeManualMediaEvidence.ts",
    "docs/test-cases/manual-native-plan.json",
    "docs/test-cases/native-case-evidence-capture-report.json",
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

assert(existsSync(CAPTURE_REPORT_PATH), "native-case-evidence-capture-report.json is missing");
assert(existsSync(MANUAL_PLAN_REPORT_PATH), "manual-native-plan-report.json is missing");
const captureReportBefore = readFileSync(CAPTURE_REPORT_PATH, "utf8");
const captureReportBeforeSha256 = sha256Path(CAPTURE_REPORT_PATH);
const captureReport = readJson<CaptureReport>(CAPTURE_REPORT_PATH);
const manualPlanReport = readJson<ManualPlanReport>(MANUAL_PLAN_REPORT_PATH);
assert.deepEqual(
  captureReport.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "preserved native case capture report app source fingerprint must match manual plan report",
);

const negativeCases: NegativeCase[] = [
  {
    id: "reject-unknown-case-id",
    env: {
      CASE_ID: "unknown-native-case",
      CAPTURE_LABEL: "busy",
    },
    expectedError: /unknown CASE_ID: unknown-native-case/,
  },
  {
    id: "reject-malformed-case-id",
    env: {
      CASE_ID: "not a native case",
      CAPTURE_LABEL: "busy",
    },
    expectedError: /CASE_ID must be a simple queue id: CASE_ID=not a native case/,
  },
  {
    id: "reject-malformed-case-id-that-would-normalize-to-known-case",
    env: {
      CASE_ID: "native-pattern-generated-grid!",
      CAPTURE_LABEL: "busy",
    },
    expectedError: /CASE_ID must be a simple queue id: CASE_ID=native-pattern-generated-grid!/,
  },
  {
    id: "reject-unknown-label-for-known-case",
    env: {
      CASE_ID: "native-pattern-generated-grid",
      CAPTURE_LABEL: "snapshot",
    },
    expectedError: /unknown CAPTURE_LABEL for native-pattern-generated-grid: snapshot\. Valid labels: busy, detail/,
  },
  {
    id: "reject-malformed-label-for-known-case",
    env: {
      CASE_ID: "native-pattern-generated-grid",
      CAPTURE_LABEL: "not a real label",
    },
    expectedError: /CAPTURE_LABEL must be a simple queue label: CAPTURE_LABEL=not a real label/,
  },
  {
    id: "reject-malformed-label-that-would-normalize-to-known-case",
    env: {
      CASE_ID: "native-pattern-generated-grid",
      CAPTURE_LABEL: "busy!",
    },
    expectedError: /CAPTURE_LABEL must be a simple queue label: CAPTURE_LABEL=busy!/,
  },
  {
    id: "reject-missing-video-flag-for-runtime-screenrecord",
    env: {
      CASE_ID: "native-runtime-responsiveness",
      CAPTURE_LABEL: "backup-export",
    },
    expectedError: /CAPTURE_VIDEO=1 is required for native-runtime-responsiveness\/backup-export/,
  },
  {
    id: "reject-invalid-capture-video-gate",
    env: {
      CASE_ID: "native-runtime-responsiveness",
      CAPTURE_LABEL: "backup-export",
      CAPTURE_VIDEO: "true",
    },
    expectedError: /CAPTURE_VIDEO must be unset, 0, or 1: CAPTURE_VIDEO=true/,
  },
  {
    id: "reject-invalid-validate-only-gate",
    env: {
      CASE_ID: "native-pattern-generated-grid",
      CAPTURE_LABEL: "busy",
      CAPTURE_VALIDATE_ONLY: "yes",
    },
    expectedError: /CAPTURE_VALIDATE_ONLY must be unset, 0, or 1: CAPTURE_VALIDATE_ONLY=yes/,
  },
  {
    id: "reject-non-integer-video-seconds",
    env: {
      CASE_ID: "native-runtime-responsiveness",
      CAPTURE_LABEL: "backup-export",
      CAPTURE_VIDEO: "1",
      CAPTURE_VIDEO_SECONDS: "fast",
    },
    expectedError: /CAPTURE_VIDEO_SECONDS must be an integer between 1 and 30: CAPTURE_VIDEO_SECONDS=fast/,
  },
  {
    id: "reject-out-of-range-video-seconds",
    env: {
      CASE_ID: "native-runtime-responsiveness",
      CAPTURE_LABEL: "backup-export",
      CAPTURE_VIDEO: "1",
      CAPTURE_VIDEO_SECONDS: "31",
    },
    expectedError: /CAPTURE_VIDEO_SECONDS must be an integer between 1 and 30: CAPTURE_VIDEO_SECONDS=31/,
  },
];

const results = negativeCases.map((testCase) => {
  const result = spawnSync("npm", ["run", "test:native-case-evidence"], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      ...process.env,
      ...testCase.env,
    },
    timeout: 30000,
  });
  const combinedOutput = `${result.stdout}\n${result.stderr}`;
  assert.notEqual(result.status, 0, `${testCase.id} must reject invalid native capture parameters`);
  assert(
    testCase.expectedError.test(combinedOutput),
    `${testCase.id} did not expose the expected error. stderr tail: ${commandTail(result.stderr).join("\n")}`,
  );

  return {
    id: testCase.id,
    env: testCase.env,
    exitCode: result.status,
    signal: result.signal,
    expectedError: String(testCase.expectedError),
    stdoutTail: commandTail(result.stdout),
    stderrTail: commandTail(result.stderr),
  };
});

assert.equal(
  readFileSync(CAPTURE_REPORT_PATH, "utf8"),
  captureReportBefore,
  "invalid native case capture parameters must not rewrite the existing capture report",
);
assert.equal(
  sha256Path(CAPTURE_REPORT_PATH),
  captureReportBeforeSha256,
  "invalid native case capture parameters must not change the capture report bytes",
);

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  caseCount: results.length,
  results,
  preservedReport: {
    file: path.relative(process.cwd(), CAPTURE_REPORT_PATH),
    sha256: captureReportBeforeSha256,
    appSourceFingerprint: captureReport.appSourceFingerprint,
  },
  completionBoundary: {
    isCompletionEvidence: false,
    resultEntryAidOnly: false,
    connectsToDevice: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil: nativeManualCompletionBlockedUntil,
  },
  limitation:
    "This negative verifier only checks native case evidence capture parameter validation. It does not execute native picker, document-picker, share-sheet, gesture, responsiveness, visual-review, or adb capture workflows.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native case evidence negative verification passed: ${results.length} rejected parameter cases.`);
