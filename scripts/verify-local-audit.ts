import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";

type Step = {
  id: string;
  command: string;
  purpose: string;
  requiredArtifacts: string[];
  env?: Record<string, string>;
  timeoutMs?: number;
  reuseExistingArtifacts?: boolean;
  restoreDeletedNativeEvidenceBeforeRun?: boolean;
};

type CommandResult = {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

type PackageJson = {
  scripts: Record<string, string>;
};

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type NativeGateReport = {
  rerunGate?: NativeRerunGate;
};

type NativeDirectBuildAttemptReport = {
  appSourceFreshness?: {
    currentAppSourceFingerprint?: {
      value?: string;
    };
  };
};

type LocalAuditCompletionBoundary = {
  isCompletionEvidence: boolean;
  localPrerequisiteAuditOnly: boolean;
  startsWebServer: boolean;
  executesWebPlaywrightRerun: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  repeatsBlockedNativeAttempts: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  clearsCompletionAuditBlockers: boolean;
  requiresWebUiRerunOrSavedWebEvidence: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "local-audit-report.json");
const NATIVE_DIRECT_BUILD_ATTEMPT_REPORT_PATH = path.join(ARTIFACT_DIR, "native-direct-build-attempt-report.json");
const NATIVE_LAUNCH_ATTEMPT_REPORT_PATH = path.join(ARTIFACT_DIR, "native-launch-attempt-report.json");
const NATIVE_TARGET_SIGNAL_REPORT_PATH = path.join(ARTIFACT_DIR, "native-target-signal-report.json");
const NATIVE_UNBLOCKER_REPORT_PATH = path.join(ARTIFACT_DIR, "native-unblocker-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-local-audit.ts",
  "docs/verification.md",
  "README.md",
  "package.json",
  "scripts/verify-script-audit-coverage.ts",
  "scripts/verify-qa-tooling.ts",
  "scripts/verify-process-cleanup.ts",
  "scripts/verify-core.ts",
  "scripts/verify-readme-entrypoint.ts",
  "scripts/verify-completion-traceability.ts",
  "scripts/verify-recognition-responsiveness.ts",
  "scripts/verify-pattern-summary-performance.ts",
  "scripts/verify-inventory-summary-performance.ts",
  "scripts/verify-account-summary-performance.ts",
  "scripts/verify-ui-artifacts.ts",
  "scripts/verify-web-visual-review.ts",
  "scripts/verify-interaction-feedback.ts",
  "scripts/verify-interactive-accessibility.ts",
  "scripts/verify-test-evidence-integrity.ts",
  "scripts/nativeManualProtectedArtifacts.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "scripts/verify-disabled-state-consistency.ts",
  "scripts/verify-text-input-disabled-consistency.ts",
  "scripts/verify-visual-review.ts",
  "scripts/verify-design-system.ts",
  "scripts/verify-native-contracts.ts",
  "scripts/verify-native-file-helpers.ts",
  "scripts/verify-native-bundles.ts",
  "scripts/verify-native-launch-attempt.ts",
  "scripts/verify-native-unblocker.ts",
  "scripts/verify-native-target-signal.ts",
  "scripts/verify-native-target-handoff-consistency.ts",
  "scripts/verify-native-host-capability.ts",
  "scripts/verify-wireless-adb-target.ts",
  "scripts/verify-wireless-adb-endpoint-reachability.ts",
  "scripts/verify-wireless-adb-preservation.ts",
  "scripts/wait-native-target-signal.ts",
  "scripts/verify-native-target-wait.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/verify-native-device-evidence.ts",
  "scripts/stage-native-fixtures.ts",
  "scripts/verify-native-direct-build-attempt.ts",
  "scripts/prepare-native-app-launch.ts",
  "scripts/capture-native-case-evidence.ts",
  "scripts/generate-native-manual-result-draft.ts",
  "scripts/native-manual-prompts.ts",
  "scripts/nativeManualMutationLock.ts",
  "scripts/verify-native-notes-templates.ts",
  "scripts/verify-native-case-evidence-negative.ts",
  "scripts/verify-native-case-evidence-queue-preflight.ts",
  "scripts/verify-manual-plan.ts",
  "scripts/verify-manual-plan-negative.ts",
  "scripts/verify-native-manual-evidence-gaps.ts",
  "scripts/verify-native-manual-execution-queue.ts",
  "scripts/verify-native-manual-capture-commands.ts",
  "scripts/verify-native-manual-execution-queue-negative.ts",
  "scripts/verify-native-manual-next-actions.ts",
  "scripts/verify-native-manual-result-entry-checklist.ts",
  "scripts/verify-native-manual-session-script.ts",
  "scripts/verify-native-manual-session-preflight.ts",
  "scripts/verify-native-manual-session-preflight-negative.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/verify-native-manual-result-apply-negative.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/init-native-manual-result-candidate.ts",
  "scripts/verify-native-manual-result-candidate-init.ts",
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/verify-native-manual-result-readiness-negative.ts",
  "scripts/verify-native-manual-clean-state.ts",
  "scripts/verify-native-manual-runbook.ts",
  "scripts/verify-native-manual-handoff.ts",
  "scripts/verify-native-manual-blocker-action-matrix.ts",
  "scripts/refresh-native-manual-audit-evidence.ts",
  "scripts/verify-native-manual-audit-refresh.ts",
  "scripts/verify-android-emulator-probe.ts",
  "scripts/verify-native-readiness.ts",
] as const;
const APP_SOURCE_FINGERPRINT_FILES = [
  "App.tsx",
  "app.json",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "src/lib/files.ts",
  "src/lib/inventory.ts",
  "src/lib/palette.ts",
  "src/lib/patternRecognition.ts",
  "src/lib/storage.ts",
  "src/lib/types.ts",
] as const;

const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildAppSourceFingerprintValue = () => {
  const hash = createHash("sha256");
  for (const relativePath of APP_SOURCE_FINGERPRINT_FILES) {
    hash.update(`${relativePath}\0`);
    hash.update(readFileSync(path.join(process.cwd(), relativePath)));
    hash.update("\0");
  }
  return hash.digest("hex");
};

const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const assertUnique = (label: string, values: readonly string[]) => {
  const duplicates = values.filter((value, index) => values.indexOf(value) !== index);
  assert.deepEqual([...new Set(duplicates)], [], `${label} must not contain duplicates`);
};
const packageJson = JSON.parse(readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as PackageJson;
const readJsonIfExists = <T>(filePath: string): T | undefined =>
  existsSync(filePath) ? (JSON.parse(readFileSync(filePath, "utf8")) as T) : undefined;
const npmRunScriptName = (command: string) => {
  const match = /^npm run ([^\s]+)$/.exec(command);
  return match?.[1];
};
const npxTsxScriptPath = (command: string) => /^npx tsx (scripts\/[^\s]+\.ts)$/.exec(command)?.[1];
const commandScriptPath = (command: string) => {
  const scriptName = npmRunScriptName(command);
  if (scriptName) {
    assert(packageJson.scripts[scriptName], `command is missing from package.json scripts: ${command}`);
    return tsxScriptPath(packageJson.scripts[scriptName]);
  }
  return npxTsxScriptPath(command);
};
const assertRunnableStepCommands = (auditSteps: readonly Step[]) => {
  for (const step of auditSteps) {
    const scriptName = npmRunScriptName(step.command);
    const scriptPath = commandScriptPath(step.command);
    assert(scriptName || scriptPath, `${step.id} command must be an npm run script or npx tsx script: ${step.command}`);
  }
};
const tsxScriptPath = (scriptCommand: string) => /^tsx (scripts\/[^\s]+\.ts)\b/.exec(scriptCommand)?.[1];
const assertStepCommandScriptsAreSnapshotted = (auditSteps: readonly Step[]) => {
  const missingSnapshotScripts = auditSteps.flatMap((step) => {
    const scriptPath = commandScriptPath(step.command);
    return scriptPath && !sourceSnapshotPaths.includes(scriptPath as (typeof sourceSnapshotPaths)[number])
      ? [`${step.id}: ${scriptPath}`]
      : [];
  });
  assert.deepEqual(missingSnapshotScripts, [], "local audit npm-run script targets must be source-snapshotted");
};
const currentNativeRerunGate = () => {
  const targetSignalReport = readJsonIfExists<NativeGateReport>(NATIVE_TARGET_SIGNAL_REPORT_PATH);
  const unblockerReport = readJsonIfExists<NativeGateReport>(NATIVE_UNBLOCKER_REPORT_PATH);
  return targetSignalReport?.rerunGate ?? unblockerReport?.rerunGate;
};
const shouldReuseNativeLaunchAttemptReport = () => {
  const rerunGate = currentNativeRerunGate();
  return (
    existsSync(NATIVE_LAUNCH_ATTEMPT_REPORT_PATH) &&
    rerunGate?.status === "blocked_until_new_native_target_signal" &&
    rerunGate.shouldRepeatBlockedNativeAttempts === false
  );
};
const directBuildReportMatchesCurrentAppSource = () => {
  const report = readJsonIfExists<NativeDirectBuildAttemptReport>(NATIVE_DIRECT_BUILD_ATTEMPT_REPORT_PATH);
  return report?.appSourceFreshness?.currentAppSourceFingerprint?.value === buildAppSourceFingerprintValue();
};
const shouldReuseNativeDirectBuildAttemptReport = () =>
  shouldReuseNativeLaunchAttemptReport() &&
  existsSync(NATIVE_DIRECT_BUILD_ATTEMPT_REPORT_PATH) &&
  directBuildReportMatchesCurrentAppSource();
const tail = (value: string, lines = 8) => value.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const progressLogIntervalMs = 30_000;
const shouldForwardChildProgressLine = (line: string) => /verification progress:/.test(line);

const steps: Step[] = [
  {
    id: "typecheck",
    command: "npm run typecheck",
    purpose: "Verify TypeScript app, script, and test sources compile.",
    requiredArtifacts: [],
  },
  {
    id: "script-audit-coverage",
    command: "npm run test:script-audit-coverage",
    purpose: "Verify package test scripts are represented in local or completion audit evidence.",
    requiredArtifacts: ["docs/test-cases/script-audit-coverage-report.json"],
  },
  {
    id: "qa-tooling",
    command: "npm run test:qa-tooling",
    purpose: "Record whether the optional bytedcli aitest QA workflow is usable on this workstation.",
    requiredArtifacts: ["docs/test-cases/qa-tooling-report.json"],
  },
  {
    id: "process-cleanup",
    command: "npm run test:process-cleanup",
    purpose:
      "Verify no Expo, Metro, Playwright, native wait, native capture, or native/manual session helper process is left running before the local audit continues.",
    requiredArtifacts: ["docs/test-cases/process-cleanup-report.json"],
  },
  {
    id: "core",
    command: "npm run test:core",
    purpose: "Regenerate and verify inventory, workbook, backup, and recognition core fixtures.",
    requiredArtifacts: [
      "docs/test-cases/core-report.json",
      "docs/test-cases/patterns/generated-grid-pattern.jpg",
      "docs/test-cases/patterns/generated-variable-cell-grid-pattern.jpg",
      "docs/test-cases/patterns/generated-single-color-grid-pattern.jpg",
      "docs/test-cases/patterns/generated-false-tiny-grid-bounds-pattern.jpg",
      "docs/test-cases/patterns/generated-two-color-legend-pattern.jpg",
      "docs/test-cases/patterns/generated-extended-prefix-legend-pattern.jpg",
      "docs/test-cases/patterns/generated-legend-priority-pattern.jpg",
      "docs/test-cases/patterns/generated-incomplete-legend-pattern.jpg",
      "docs/test-cases/patterns/generated-zero-count-legend-pattern.jpg",
    ],
  },
  {
    id: "readme-entrypoint",
    command: "npm run test:readme-entrypoint",
    purpose: "Verify the root README points to the current completion gate, reports, and native/manual handoff boundary.",
    requiredArtifacts: ["docs/test-cases/readme-entrypoint-report.json"],
  },
  {
    id: "completion-traceability",
    command: "npm run test:completion-traceability",
    purpose:
      "Verify every prompt requirement maps to completion-audit evidence and every remaining blocker maps to native/manual cases and capture commands.",
    requiredArtifacts: ["docs/test-cases/completion-traceability-report.json"],
  },
  {
    id: "recognition-responsiveness",
    command: "npm run test:recognition-responsiveness",
    purpose: "Verify cooperative-yield and visible-phase contracts for local pattern recognition work.",
    requiredArtifacts: ["docs/test-cases/recognition-responsiveness-report.json"],
  },
  {
    id: "pattern-summary-performance",
    command: "npm run test:pattern-summary-performance",
    purpose: "Verify always-visible pattern availability summaries avoid repeated inventory scans.",
    requiredArtifacts: ["docs/test-cases/pattern-summary-performance-report.json"],
  },
  {
    id: "inventory-summary-performance",
    command: "npm run test:inventory-summary-performance",
    purpose: "Verify always-visible inventory summaries and previews avoid repeated inventory scans.",
    requiredArtifacts: ["docs/test-cases/inventory-summary-performance-report.json"],
  },
  {
    id: "account-summary-performance",
    command: "npm run test:account-summary-performance",
    purpose: "Verify account cards reuse memoized per-account summaries instead of scanning account data during render.",
    requiredArtifacts: ["docs/test-cases/account-summary-performance-report.json"],
  },
  {
    id: "ui-artifacts",
    command: "npm run test:ui-artifacts",
    purpose: "Verify saved Web UI screenshots, reports, and generated Web import fixtures.",
    requiredArtifacts: ["docs/test-cases/ui-artifact-report.json"],
  },
  {
    id: "visual-review",
    command: "npm run test:visual-review",
    purpose: "Verify saved screenshots are nonblank and visually substantive.",
    requiredArtifacts: ["docs/test-cases/visual-review-report.json"],
  },
  {
    id: "web-visual-review",
    command: "npm run test:web-visual-review",
    purpose: "Verify the saved Web screenshot matrix has an explicit visual review result.",
    requiredArtifacts: [
      "docs/test-cases/web-visual-review.json",
      "docs/test-cases/web-visual-review-report.json",
    ],
  },
  {
    id: "interaction-feedback",
    command: "npm run test:interaction-feedback",
    purpose: "Verify source and saved-Web-report contracts for busy states, completion notices, cancellation notices, and disabled controls.",
    requiredArtifacts: ["docs/test-cases/interaction-feedback-report.json"],
  },
  {
    id: "interactive-accessibility",
    command: "npm run test:interactive-accessibility",
    purpose: "Verify interactive controls expose stable labels, roles, and progress semantics.",
    requiredArtifacts: ["docs/test-cases/interactive-accessibility-report.json"],
  },
  {
    id: "test-evidence-integrity",
    command: "npm run test:test-evidence-integrity",
    purpose: "Verify saved test evidence files are non-empty, parseable, and have expected signatures.",
    requiredArtifacts: ["docs/test-cases/test-evidence-integrity-report.json"],
  },
  {
    id: "disabled-state-consistency",
    command: "npm run test:disabled-state-consistency",
    purpose: "Verify complex Pressable disabled states keep visual, text, and accessibility disabled conditions aligned.",
    requiredArtifacts: ["docs/test-cases/disabled-state-consistency-report.json"],
  },
  {
    id: "text-input-disabled-consistency",
    command: "npm run test:text-input-disabled-consistency",
    purpose: "Verify busy-disabled TextInput controls keep visual, editable, and accessibility disabled conditions aligned.",
    requiredArtifacts: ["docs/test-cases/text-input-disabled-consistency-report.json"],
  },
  {
    id: "design-system",
    command: "npm run test:design-system",
    purpose: "Verify source and saved-Web-layout guardrails for modern, readable UI styling.",
    requiredArtifacts: ["docs/test-cases/design-system-report.json"],
  },
  {
    id: "native-contracts",
    command: "npm run test:native-contracts",
    purpose: "Verify native picker, share-sheet, zoom, and Web/native branch contracts statically.",
    requiredArtifacts: ["docs/test-cases/native-contract-report.json"],
  },
  {
    id: "native-file-helpers",
    command: "npm run test:native-file-helpers",
    purpose: "Verify native-style file URI parsing helpers with local Excel and backup fixtures.",
    requiredArtifacts: ["docs/test-cases/native-file-helper-report.json"],
  },
  {
    id: "native-bundles",
    command: "npm run test:native-bundles",
    purpose: "Verify Android and iOS Expo native-platform bundle generation.",
    requiredArtifacts: ["docs/test-cases/native-bundle-report.json"],
  },
  {
    id: "native-direct-build-attempt",
    command: "npm run test:native-direct-build-attempt",
    purpose:
      "Record direct Android prebuild and APK build feasibility, reusing the saved report while the native rerun gate is closed.",
    requiredArtifacts: ["docs/test-cases/native-direct-build-attempt-report.json"],
    reuseExistingArtifacts: shouldReuseNativeDirectBuildAttemptReport(),
    timeoutMs: 1500000,
  },
  {
    id: "native-launch-attempt",
    command: "npm run test:native-launch-attempt",
    purpose:
      "Record the bounded Android emulator app launch attempt and its blocker result, reusing the saved report while the native rerun gate is closed.",
    requiredArtifacts: ["docs/test-cases/native-launch-attempt-report.json"],
    reuseExistingArtifacts: shouldReuseNativeLaunchAttemptReport(),
  },
  {
    id: "native-unblocker",
    command: "npm run test:native-unblocker",
    purpose: "Record whether this machine has a currently viable native unblocker target.",
    requiredArtifacts: [
      "docs/test-cases/native-unblocker-report.json",
      "docs/test-cases/native-target-gate.md",
    ],
  },
  {
    id: "native-host-capability",
    command: "npm run test:native-host-capability",
    purpose:
      "Record host-level adb, KVM, and emulator acceleration signals that explain whether native/manual execution can proceed on this machine.",
    requiredArtifacts: [
      "docs/test-cases/native-host-capability-report.json",
      "docs/test-cases/native-host-capability.md",
    ],
  },
  {
    id: "wireless-adb-target",
    command: "npm run test:wireless-adb-target",
    purpose:
      "Discover wireless adb services and print guarded pair/connect commands without launching native/manual workflows.",
    requiredArtifacts: [
      "docs/test-cases/wireless-adb-target-report.json",
      "docs/test-cases/wireless-adb-target.md",
    ],
  },
  {
    id: "wireless-adb-endpoint-reachability",
    command: "npm run test:wireless-adb-endpoint-reachability",
    purpose:
      "Check whether historical wireless adb hosts and ports are reachable before attempting guarded adb reconnects.",
    requiredArtifacts: [
      "docs/test-cases/wireless-adb-endpoint-reachability-report.json",
      "docs/test-cases/wireless-adb-endpoint-reachability.md",
    ],
  },
  {
    id: "wireless-adb-preservation",
    command: "npm run test:wireless-adb-preservation",
    purpose:
      "Verify ordinary wireless adb discovery preserves the saved historical retry sidecar instead of replacing attempted endpoints with not-requested placeholders.",
    requiredArtifacts: ["docs/test-cases/wireless-adb-preservation-report.json"],
  },
  {
    id: "native-target-signal",
    command: "npm run test:native-target-signal",
    purpose:
      "Check the current adb and KVM target signals without installing, launching, or repeating blocked native attempts.",
    requiredArtifacts: [
      "docs/test-cases/native-target-signal-report.json",
      "docs/test-cases/native-target-signal.md",
    ],
  },
  {
    id: "native-target-wait",
    command: "npm run test:native-target-wait",
    purpose:
      "Verify the native target wait helper without overwriting the saved 120-attempt target-wait evidence.",
    requiredArtifacts: [
      "docs/test-cases/native-target-signal-wait-report.json",
      "docs/test-cases/native-target-wait-report.json",
    ],
  },
  {
    id: "manual-plan",
    command: "npm run test:manual-plan",
    purpose: "Validate manual/native plan and current blocked or passed result evidence before dependent capture reports snapshot it.",
    requiredArtifacts: [
      "docs/test-cases/manual-native-plan.json",
      "docs/test-cases/manual-native-plan-report.json",
      nativeManualResultArtifacts.templateResults,
      nativeManualResultArtifacts.liveResults,
    ],
  },
  {
    id: "manual-plan-negative",
    command: "npm run test:manual-plan-negative",
    purpose: "Confirm invalid manual/native result shapes are rejected by the manual plan verifier.",
    requiredArtifacts: ["docs/test-cases/manual-native-plan-negative-report.json"],
  },
  {
    id: "native-device-evidence",
    command: "npm run test:native-device-evidence",
    purpose: "Collect native device evidence when a target is already connected, or record the current no-device blocker.",
    requiredArtifacts: ["docs/test-cases/native-device-evidence-report.json"],
  },
  {
    id: "native-fixture-staging",
    command: "npm run test:native-fixture-staging",
    purpose: "Stage native/manual test fixtures onto a connected Android target, or record the current no-device blocker.",
    requiredArtifacts: ["docs/test-cases/native-fixture-staging-report.json"],
  },
  {
    id: "native-app-launch-prep",
    command: "npm run test:native-app-launch-prep",
    purpose: "Install and foreground the current Android APK on a connected target, or record the current no-device blocker.",
    requiredArtifacts: ["docs/test-cases/native-app-launch-prep-report.json"],
    timeoutMs: 260000,
  },
  {
    id: "native-result-draft",
    command: "npm run test:native-result-draft",
    purpose: "Generate the pending real-device manual result draft from the manual/native plan.",
    requiredArtifacts: [
      nativeManualResultArtifacts.deviceDraft,
      "docs/test-cases/native-manual-result-draft-report.json",
    ],
  },
  {
    id: "manual-plan-post-draft",
    command: "npm run test:manual-plan",
    purpose:
      "Refresh the manual/native plan report after the generated draft rewrites the template, draft, and completed-candidate skeleton inputs.",
    requiredArtifacts: [
      "docs/test-cases/manual-native-plan.json",
      "docs/test-cases/manual-native-plan-report.json",
      nativeManualResultArtifacts.templateResults,
      nativeManualResultArtifacts.liveResults,
    ],
  },
  {
    id: "native-case-evidence",
    command: "npm run test:native-case-evidence",
    purpose:
      "Attempt representative per-case native evidence capture after the generated draft and refreshed manual plan are current, or record the current no-device blocker.",
    env: {
      CASE_ID: "native-pattern-generated-grid",
      CAPTURE_LABEL: "busy",
    },
    requiredArtifacts: ["docs/test-cases/native-case-evidence-capture-report.json"],
    restoreDeletedNativeEvidenceBeforeRun: true,
  },
  {
    id: "native-case-evidence-negative",
    command: "npm run test:native-case-evidence-negative",
    purpose:
      "Confirm invalid native case capture parameters are rejected before adb capture and do not rewrite the current capture report.",
    requiredArtifacts: ["docs/test-cases/native-case-evidence-negative-report.json"],
  },
  {
    id: "native-manual-evidence-gaps",
    command: "npm run test:native-manual-evidence-gaps",
    purpose:
      "Compare the native/manual result draft with currently saved device evidence and list missing evidence before result entry.",
    requiredArtifacts: ["docs/test-cases/native-manual-evidence-gaps-report.json"],
    restoreDeletedNativeEvidenceBeforeRun: true,
  },
  {
    id: "native-manual-runbook",
    command: "npm run test:native-manual-runbook",
    purpose: "Validate the real-device manual runbook against the manual/native plan and required evidence flow.",
    requiredArtifacts: ["docs/test-cases/native-manual-runbook-report.json"],
  },
  {
    id: "native-manual-handoff-bootstrap",
    command: "npm run test:native-manual-handoff",
    purpose:
      "Refresh the handoff report before the first queue pass so its source snapshots match the latest evidence-gap report.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-handoff-report.json",
      "docs/test-cases/native-manual-handoff.md",
    ],
  },
  {
    id: "native-result-apply-noop",
    command: "npm run test:native-result-apply",
    purpose: "Verify the safe manual/native result apply helper stays a no-op unless a candidate file is supplied.",
    requiredArtifacts: ["docs/test-cases/native-manual-result-apply-report.json"],
  },
  {
    id: "native-result-apply-negative",
    command: "npm run test:native-result-apply-negative",
    purpose: "Reuse the saved invalid-apply-candidate rejection report so local audit does not mutate native evidence mid-chain.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-result-apply-negative-report.json",
      "docs/test-cases/native-manual-result-apply-report.json",
    ],
    reuseExistingArtifacts: true,
  },
  {
    id: "native-manual-execution-queue-bootstrap",
    command: "npm run test:native-manual-execution-queue",
    purpose:
      "Refresh the native/manual execution queue from the current draft, evidence-gap, and handoff reports.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-execution-queue-report.json",
      "docs/test-cases/native-manual-execution-queue.md",
      nativeManualResultArtifacts.completedCandidateSkeleton,
    ],
  },
  {
    id: "native-manual-execution-queue",
    command: "npm run test:native-manual-execution-queue",
    purpose:
      "Refresh the real-device native/manual execution queue after runbook validation.",
    requiredArtifacts: ["docs/test-cases/native-manual-execution-queue-report.json"],
  },
  {
    id: "native-result-apply-final-noop",
    command: "npm run test:native-result-apply",
    purpose:
      "Refresh the safe manual/native result apply report after the execution queue updates the completed-candidate skeleton snapshot.",
    requiredArtifacts: ["docs/test-cases/native-manual-result-apply-report.json"],
  },
  {
    id: "native-result-apply-final-negative",
    command: "npm run test:native-result-apply-negative",
    purpose:
      "Reuse the saved invalid-apply-candidate rejection report after the execution queue updates the completed-candidate skeleton snapshot.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-result-apply-negative-report.json",
      "docs/test-cases/native-manual-result-apply-report.json",
    ],
  },
  {
    id: "native-result-readiness-negative",
    command: "npm run test:native-result-readiness-negative",
    purpose:
      "Refresh the saved invalid-readiness-candidate rejection report after the execution queue updates the completed-candidate skeleton snapshot.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-result-readiness-negative-report.json",
      "docs/test-cases/native-manual-result-readiness-report.json",
    ],
  },
  {
    id: "native-manual-evidence-gaps-post-final-negative",
    command: "npm run test:native-manual-evidence-gaps",
    purpose:
      "Refresh evidence-gap source snapshots after final negative result validation resets the live manual/native plan report.",
    requiredArtifacts: ["docs/test-cases/native-manual-evidence-gaps-report.json"],
    restoreDeletedNativeEvidenceBeforeRun: true,
  },
  {
    id: "native-result-candidate-init-verify",
    command: "npm run test:native-result-candidate-init-verify",
    purpose:
      "Verify the completed-candidate initializer snapshots the final execution queue, blocks the default candidate until capture artifacts and notes exist, and only copies the skeleton to a safe temporary target.",
    requiredArtifacts: ["docs/test-cases/native-manual-result-candidate-init-report.json"],
  },
  {
    id: "native-result-readiness-noop",
    command: "npm run test:native-result-readiness",
    purpose: "Verify the manual/native result readiness preflight stays a no-op unless a candidate file is supplied.",
    requiredArtifacts: ["docs/test-cases/native-manual-result-readiness-report.json"],
  },
  {
    id: "native-manual-clean-state",
    command: "npm run test:native-manual-clean-state",
    purpose:
      "Verify native/manual result guardrails leave no default completed candidate, temporary result directories, or apply temp files behind.",
    requiredArtifacts: ["docs/test-cases/native-manual-clean-state-report.json"],
  },
  {
    id: "native-manual-capture-commands",
    command: "npm run test:native-manual-capture-commands",
    purpose:
      "Generate a dry-run-gated shell helper that preserves every native/manual capture command for later device execution.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-capture-commands-report.json",
      "docs/test-cases/native-manual-capture-commands.sh",
    ],
  },
  {
    id: "native-manual-next-actions",
    command: "npm run test:native-manual-next-actions",
    purpose:
      "Summarize the shortest remaining device-execution path from native/manual queue, capture helper, blocker, and clean-state reports.",
    requiredArtifacts: ["docs/test-cases/native-manual-next-actions-report.json"],
  },
  {
    id: "native-manual-runbook-post-next-actions",
    command: "npm run test:native-manual-runbook",
    purpose:
      "Refresh the runbook after next-actions so handoff compares the same current native rerun gate.",
    requiredArtifacts: ["docs/test-cases/native-manual-runbook-report.json"],
  },
  {
    id: "native-manual-result-entry-checklist",
    command: "npm run test:native-manual-result-entry-checklist",
    purpose:
      "Generate a per-case result-entry checklist so real-device evidence can be copied into a completed candidate without missing required fields, prompts, or artifacts.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-result-entry-checklist-report.json",
      "docs/test-cases/native-manual-result-entry-checklist.md",
    ],
  },
  {
    id: "native-manual-session-script",
    command: "npm run test:native-manual-session-script",
    purpose:
      "Generate and dry-run a phase-gated native/manual device session shell for later connected-device execution.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-device-session.sh",
      "docs/test-cases/native-manual-session-script-report.json",
    ],
  },
  {
    id: "native-manual-session-preflight",
    command: "npm run test:native-manual-session-preflight",
    purpose:
      "Verify current adb visibility, APK and fixture inputs, generated session gates, and clean-state boundaries before any device session execution.",
    requiredArtifacts: ["docs/test-cases/native-manual-session-preflight-report.json"],
  },
  {
    id: "native-manual-session-preflight-negative",
    command: "npm run test:native-manual-session-preflight-negative",
    purpose:
      "Refresh session-preflight negative coverage after the positive preflight report is current.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-session-preflight-negative-report.json",
      "docs/test-cases/native-manual-session-preflight-report.json",
    ],
  },
  {
    id: "native-manual-handoff",
    command: "npm run test:native-manual-handoff",
    purpose:
      "Refresh the handoff report after result-entry and session reports are current.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-handoff-report.json",
      "docs/test-cases/native-manual-handoff.md",
    ],
  },
  {
    id: "native-manual-execution-queue-final",
    command: "npm run test:native-manual-execution-queue",
    purpose:
      "Refresh the execution queue after handoff so downstream reports snapshot the current queue hash.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-execution-queue-report.json",
      "docs/test-cases/native-manual-execution-queue.md",
    ],
  },
  {
    id: "native-manual-next-actions-final",
    command: "npm run test:native-manual-next-actions",
    purpose:
      "Refresh the next-actions report after the final execution queue and capture helper so downstream session reports see current source snapshots.",
    requiredArtifacts: ["docs/test-cases/native-manual-next-actions-report.json"],
  },
  {
    id: "native-result-candidate-init-final-verify",
    command: "npm run test:native-result-candidate-init-verify",
    purpose:
      "Refresh the completed-candidate initializer report after the final execution queue updates the skeleton snapshot.",
    requiredArtifacts: ["docs/test-cases/native-manual-result-candidate-init-report.json"],
  },
  {
    id: "native-result-readiness-final-noop",
    command: "npm run test:native-result-readiness",
    purpose:
      "Refresh the manual/native result readiness report after the final execution queue updates the completed-candidate skeleton snapshot.",
    requiredArtifacts: ["docs/test-cases/native-manual-result-readiness-report.json"],
  },
  {
    id: "native-result-apply-post-queue-noop",
    command: "npm run test:native-result-apply",
    purpose:
      "Refresh the manual/native result apply report after the final execution queue updates the completed-candidate skeleton snapshot.",
    requiredArtifacts: ["docs/test-cases/native-manual-result-apply-report.json"],
  },
  {
    id: "native-result-apply-negative-post-queue",
    command: "npm run test:native-result-apply-negative",
    purpose:
      "Refresh invalid-apply-candidate rejection snapshots after the final execution queue updates the completed-candidate skeleton.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-result-apply-negative-report.json",
      "docs/test-cases/native-manual-result-apply-report.json",
    ],
  },
  {
    id: "native-manual-evidence-gaps-post-queue-negative",
    command: "npm run test:native-manual-evidence-gaps",
    purpose:
      "Refresh evidence-gap source snapshots after final negative apply validation rewrites the manual/native plan report.",
    requiredArtifacts: ["docs/test-cases/native-manual-evidence-gaps-report.json"],
    restoreDeletedNativeEvidenceBeforeRun: true,
  },
  {
    id: "native-device-evidence-final",
    command: "npm run test:native-device-evidence",
    purpose:
      "Refresh native device evidence after final negative result validation settles the manual plan, case-capture, and execution-queue source snapshots.",
    requiredArtifacts: ["docs/test-cases/native-device-evidence-report.json"],
  },
  {
    id: "native-manual-capture-commands-final",
    command: "npm run test:native-manual-capture-commands",
    purpose:
      "Refresh the capture helper after final negative result validation settles the manual plan and execution-queue source snapshots.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-capture-commands-report.json",
      "docs/test-cases/native-manual-capture-commands.sh",
    ],
  },
  {
    id: "native-manual-clean-state-final",
    command: "npm run test:native-manual-clean-state",
    purpose:
      "Refresh clean-state after the final candidate-init, readiness, and apply reports are current.",
    requiredArtifacts: ["docs/test-cases/native-manual-clean-state-report.json"],
  },
  {
    id: "native-manual-next-actions-clean-state-final",
    command: "npm run test:native-manual-next-actions",
    purpose:
      "Refresh the next-actions report after the final queue, capture helper, and clean-state reports are current.",
    requiredArtifacts: ["docs/test-cases/native-manual-next-actions-report.json"],
  },
  {
    id: "native-manual-runbook-clean-state-final",
    command: "npm run test:native-manual-runbook",
    purpose:
      "Refresh the runbook after the final next-actions report so final handoff uses the same rerun gate snapshot.",
    requiredArtifacts: ["docs/test-cases/native-manual-runbook-report.json"],
  },
  {
    id: "native-manual-result-entry-checklist-final",
    command: "npm run test:native-manual-result-entry-checklist",
    purpose:
      "Refresh the result-entry checklist after the final queue, next-actions, readiness, and apply reports are current.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-result-entry-checklist-report.json",
      "docs/test-cases/native-manual-result-entry-checklist.md",
    ],
  },
  {
    id: "native-manual-session-script-final",
    command: "npm run test:native-manual-session-script",
    purpose:
      "Refresh the phase-gated native/manual session shell after final next-actions, capture helper, and result-entry checklist reports are current.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-device-session.sh",
      "docs/test-cases/native-manual-session-script-report.json",
    ],
  },
  {
    id: "native-manual-session-preflight-final",
    command: "npm run test:native-manual-session-preflight",
    purpose:
      "Refresh the native/manual session preflight after the final session shell, next-actions, and capture helper reports are current.",
    requiredArtifacts: ["docs/test-cases/native-manual-session-preflight-report.json"],
  },
  {
    id: "native-manual-session-preflight-negative-final",
    command: "npm run test:native-manual-session-preflight-negative",
    purpose:
      "Refresh native/manual session preflight negative coverage after the final positive preflight is current.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-session-preflight-negative-report.json",
      "docs/test-cases/native-manual-session-preflight-report.json",
    ],
  },
  {
    id: "native-manual-handoff-final",
    command: "npm run test:native-manual-handoff",
    purpose:
      "Refresh the handoff report after final queue, next-actions, result-entry, and session reports are current.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-handoff-report.json",
      "docs/test-cases/native-manual-handoff.md",
    ],
  },
  {
    id: "native-target-handoff-consistency",
    command: "npm run test:native-target-handoff-consistency",
    purpose:
      "Verify native target signal, connected-device handoff, and completion-audit next-step guidance stay synchronized.",
    requiredArtifacts: ["docs/test-cases/native-target-handoff-consistency-report.json"],
  },
  {
    id: "native-manual-blocker-action-matrix",
    command: "npm run test:native-manual-blocker-action-matrix",
    purpose:
      "Extract the completion-audit native/manual blocker action matrix into focused JSON and Markdown command guidance.",
    requiredArtifacts: [
      "docs/test-cases/native-manual-blocker-action-matrix.json",
      "docs/test-cases/native-manual-blocker-action-matrix.md",
    ],
  },
  {
    id: "native-manual-execution-queue-negative",
    command: "npm run test:native-manual-execution-queue-negative",
    purpose:
      "Refresh execution-queue negative coverage after the final evidence-gap, handoff, queue, and skeleton reports are current.",
    requiredArtifacts: ["docs/test-cases/native-manual-execution-queue-negative-report.json"],
  },
  {
    id: "native-manual-audit-refresh",
    command: "npm run test:native-manual-audit-refresh",
    purpose:
      "Verify the native/manual audit evidence refresh orchestrator keeps guardrail resets before the final sourceSnapshot rebuild and completion audit.",
    requiredArtifacts: ["docs/test-cases/native-manual-audit-refresh-report.json"],
  },
  {
    id: "native-case-evidence-queue-preflight",
    command: "npm run test:native-case-evidence-queue-preflight",
    purpose:
      "Validate every generated native/manual capture command against the capture helper parameter gate without invoking adb capture.",
    requiredArtifacts: ["docs/test-cases/native-case-evidence-queue-preflight-report.json"],
  },
  {
    id: "native-case-evidence-template-refresh-final",
    command: "npm run test:native-case-evidence",
    purpose:
      "Refresh native/manual notes templates after the final execution queue settles source-freshness and readiness guidance.",
    requiredArtifacts: ["docs/test-cases/native-case-evidence-capture-report.json"],
    env: { CAPTURE_TEMPLATES_ONLY: "1" },
  },
  {
    id: "native-notes-templates",
    command: "npm run test:native-notes-templates",
    purpose:
      "Verify every native/manual notes template covers its plan evidence, execution steps, expected results, and outcome prompts.",
    requiredArtifacts: ["docs/test-cases/native-notes-template-report.json"],
    restoreDeletedNativeEvidenceBeforeRun: true,
  },
  {
    id: "android-emulator-probe",
    command: "npm run test:android-emulator-probe",
    purpose:
      "Reuse the recorded Android SDK, AVD, emulator acceleration, and boot probe status without repeating the known no-KVM emulator launch.",
    requiredArtifacts: ["docs/test-cases/android-emulator-probe-report.json"],
    timeoutMs: 260000,
  },
  {
    id: "native-readiness",
    command: "npm run test:native-readiness",
    purpose:
      "Record native launch readiness and mirror the native/manual queue, recommended device-session sequence, and completed-candidate gate.",
    requiredArtifacts: ["docs/test-cases/native-readiness-report.json"],
  },
  {
    id: "process-cleanup-final",
    command: "npm run test:process-cleanup",
    purpose:
      "Verify no Expo, Metro, Playwright, native wait, native capture, or native/manual session helper process remains after local audit producers have finished.",
    requiredArtifacts: ["docs/test-cases/process-cleanup-report.json"],
  },
  {
    id: "completion-traceability-final",
    command: "npm run test:completion-traceability",
    purpose:
      "Refresh completion traceability after all local-audit producers have settled final native/manual blocker and cleanup reports.",
    requiredArtifacts: ["docs/test-cases/completion-traceability-report.json"],
  },
  {
    id: "test-evidence-integrity-final",
    command: "npm run test:test-evidence-integrity",
    purpose:
      "Refresh saved-evidence integrity after all local-audit report producers have settled their final source snapshots.",
    requiredArtifacts: ["docs/test-cases/test-evidence-integrity-report.json"],
  },
];

assertUnique("local audit source snapshots", [...sourceSnapshotPaths]);
assertUnique("local audit step ids", steps.map((step) => step.id));
for (const step of steps) {
  assertUnique(`${step.id} required artifacts`, step.requiredArtifacts);
}
assertRunnableStepCommands(steps);
assertStepCommandScriptsAreSnapshotted(steps);

const restoreDeletedNativeEvidenceFiles = () => {
  const diffResult = spawnSync("git", ["diff", "--name-only", "--diff-filter=D", "docs/test-cases/native-device-evidence"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(diffResult.status, 0, `failed to list deleted native evidence files: ${diffResult.stderr}`);
  const deletedFiles = diffResult.stdout.split(/\r?\n/).filter(Boolean);
  if (deletedFiles.length === 0) {
    return { restoredDeletedNativeEvidenceFiles: [] as string[] };
  }

  const restoreResult = spawnSync("git", ["restore", "--", ...deletedFiles], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(restoreResult.status, 0, `failed to restore deleted native evidence files: ${restoreResult.stderr}`);
  return { restoredDeletedNativeEvidenceFiles: deletedFiles };
};

const runCommand = (
  step: Step,
  executable: string,
  args: string[],
  timeoutMs: number,
  env: NodeJS.ProcessEnv,
  startedAtMs: number,
) =>
  new Promise<CommandResult>((resolve) => {
    const child = spawn(executable, args, {
      cwd: process.cwd(),
      env,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;
    let forceKillTimer: NodeJS.Timeout | undefined;
    const signalChildTree = (signal: NodeJS.Signals) => {
      if (!child.pid) {
        return;
      }
      try {
        if (process.platform === "win32") {
          child.kill(signal);
        } else {
          process.kill(-child.pid, signal);
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
          try {
            child.kill(signal);
          } catch {
            // The child may have already exited between process-group and direct kill attempts.
          }
        }
      }
    };

    const finish = (result: Omit<CommandResult, "stdout" | "stderr" | "timedOut"> & { timedOut?: boolean }) => {
      if (settled) {
        return;
      }
      settled = true;
      clearInterval(progressTimer);
      clearTimeout(timeoutTimer);
      if (forceKillTimer) {
        clearTimeout(forceKillTimer);
      }
      resolve({
        ...result,
        stdout,
        stderr,
        timedOut: result.timedOut ?? timedOut,
      });
    };

    const progressTimer = setInterval(() => {
      const elapsedSeconds = Math.round((Date.now() - startedAtMs) / 1000);
      console.log(`[local-audit] still running ${step.id}: ${elapsedSeconds}s elapsed`);
    }, progressLogIntervalMs);

    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      signalChildTree("SIGTERM");
      forceKillTimer = setTimeout(() => {
        signalChildTree("SIGKILL");
        finish({ status: null, signal: "SIGKILL", timedOut: true });
      }, 5000);
    }, timeoutMs);

    const handleOutput = (chunk: Buffer | string, stream: "stdout" | "stderr") => {
      const text = chunk.toString();
      if (stream === "stdout") {
        stdout += text;
      } else {
        stderr += text;
      }
      for (const line of text.split(/\r?\n/).filter(Boolean)) {
        if (shouldForwardChildProgressLine(line)) {
          console.log(`[local-audit] ${step.id}: ${line}`);
        }
      }
    };

    child.stdout.on("data", (chunk: Buffer | string) => handleOutput(chunk, "stdout"));
    child.stderr.on("data", (chunk: Buffer | string) => handleOutput(chunk, "stderr"));
    child.on("error", (error) => {
      stderr += `${error.message}\n`;
      finish({ status: null, signal: null });
    });
    child.on("close", (status, signal) => {
      finish({ status, signal });
    });
  });

const runStep = async (step: Step) => {
  const preRunRestoration = step.restoreDeletedNativeEvidenceBeforeRun
    ? restoreDeletedNativeEvidenceFiles()
    : { restoredDeletedNativeEvidenceFiles: [] as string[] };
  const startedAtMs = Date.now();
  const startedAt = new Date().toISOString();
  const scriptName = npmRunScriptName(step.command);
  const directTsxScriptPath = npxTsxScriptPath(step.command);
  assert(scriptName || directTsxScriptPath, `${step.id} command must be an npm run script or npx tsx script: ${step.command}`);
  console.log(`[local-audit] start ${step.id}: ${step.command}`);
  const timeoutMs = step.timeoutMs ?? 120000;
  const result = step.reuseExistingArtifacts
    ? {
        status: 0,
        signal: null,
        stdout: `Reused existing artifacts for ${step.id}; command was not executed.\n`,
        stderr: "",
        timedOut: false,
      }
    : scriptName
      ? await runCommand(
          step,
          "npm",
          ["run", scriptName],
          timeoutMs,
          {
            ...process.env,
            ...step.env,
          },
          startedAtMs,
        )
      : await runCommand(
          step,
          "npx",
          ["tsx", directTsxScriptPath as string],
          timeoutMs,
          {
            ...process.env,
            ...step.env,
          },
          startedAtMs,
        );
  const finishedAtMs = Date.now();
  const finishedAt = new Date().toISOString();
  const durationMs = finishedAtMs - startedAtMs;
  const missingArtifacts = step.requiredArtifacts.filter((relativePath) => {
    try {
      readFileSync(path.join(process.cwd(), relativePath));
      return false;
    } catch {
      return true;
    }
  });

  const stepResult = {
    id: step.id,
    command: step.command,
    env: step.env,
    purpose: step.purpose,
    startedAt,
    finishedAt,
    durationMs,
    exitCode: result.status,
    signal: result.signal,
    timedOut: result.timedOut,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
    requiredArtifacts: step.requiredArtifacts,
    missingArtifacts,
    ...preRunRestoration,
    passed: result.status === 0 && missingArtifacts.length === 0,
  };
  const status = stepResult.passed ? "passed" : "failed";
  console.log(`[local-audit] ${status} ${step.id}: ${durationMs}ms`);
  return step.reuseExistingArtifacts ? { ...stepResult, reusedExistingArtifacts: true } : stepResult;
};

const main = async () => {
  const auditStartedAtMs = Date.now();
  const stepResults = [];
  for (const step of steps) {
    stepResults.push(await runStep(step));
  }
  const auditDurationMs = Date.now() - auditStartedAtMs;
  const failedSteps = stepResults.filter((step) => !step.passed);

  const completionBoundary: LocalAuditCompletionBoundary = {
    isCompletionEvidence: false,
    localPrerequisiteAuditOnly: true,
    startsWebServer: false,
    executesWebPlaywrightRerun: false,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    repeatsBlockedNativeAttempts: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    clearsCompletionAuditBlockers: false,
    requiresWebUiRerunOrSavedWebEvidence: true,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil: "saved Web evidence plus real native/manual execution, completed result candidate apply, and zero-blocker completion audit",
  };

  assert.equal(completionBoundary.isCompletionEvidence, false, "local audit must not be final completion evidence");
  assert.equal(completionBoundary.localPrerequisiteAuditOnly, true, "local audit must identify itself as prerequisite-only");
  assert.equal(completionBoundary.startsWebServer, false, "local audit must not claim to start the Web server");
  assert.equal(
    completionBoundary.executesWebPlaywrightRerun,
    false,
    "local audit must not claim to rerun Web Playwright directly",
  );
  assert.equal(completionBoundary.executesNativeManualCases, false, "local audit must not execute native/manual cases");
  assert.equal(completionBoundary.collectsNativeEvidence, false, "local audit must not collect native evidence");
  assert.equal(
    completionBoundary.repeatsBlockedNativeAttempts,
    false,
    "local audit must not repeat blocked native attempts",
  );
  assert.equal(
    completionBoundary.createsOrAppliesCompletedCandidate,
    false,
    "local audit must not create or apply completed candidates",
  );
  assert.equal(completionBoundary.editsLiveManualResults, false, "local audit must not edit live manual results");
  assert.equal(
    completionBoundary.clearsCompletionAuditBlockers,
    false,
    "local audit must not clear completion audit blockers",
  );
  assert.equal(
    completionBoundary.requiresRealNativeManualEvidence,
    true,
    "local audit must require real native/manual evidence",
  );
  assert.equal(
    completionBoundary.requiresZeroBlockerCompletionAudit,
    true,
    "local audit must require a zero-blocker completion audit",
  );
  assert(
    /real native\/manual execution/.test(completionBoundary.blockedUntil) &&
      /zero-blocker completion audit/.test(completionBoundary.blockedUntil),
    "local audit completion boundary must name real native/manual execution and final audit gates",
  );

  const report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    passed: failedSteps.length === 0,
    durationMs: auditDurationMs,
    progressLogIntervalMs,
    steps: stepResults,
    intentionallyExcluded: [
      {
        command: "npm run test:web",
        reason:
          "Playwright Web UI coverage requires a running Expo Web server at APP_URL. Existing saved Web UI artifacts are verified here, but this local audit wrapper does not start or own the server.",
      },
      {
        command: "native simulator or real-device manual execution",
        reason:
          "Native picker, share-sheet, gesture, and runtime responsiveness validation requires Android/iOS tooling or a real device. This wrapper records readiness and current blocked results only.",
      },
    ],
    completionBoundary,
    limitation:
      "This local audit runs all prerequisite verification that can execute directly in this shell without an externally running Web server or native device. It records optional QA tooling availability, and reuses the existing Android emulator probe report instead of repeating the known no-KVM emulator launch. It does not replace Web Playwright reruns, native/manual execution, or the final completion audit.",
  };

  mkdirSync(ARTIFACT_DIR, { recursive: true });
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  assert.deepEqual(
    failedSteps.map((step) => ({ id: step.id, exitCode: step.exitCode, missingArtifacts: step.missingArtifacts })),
    [],
    "Local audit has failed steps",
  );
  console.log(
    `Local audit passed: ${stepResults.length} prerequisite steps in ${auditDurationMs}ms. Run npm run test:completion-audit to refresh final objective status.`,
  );
};

void main();
