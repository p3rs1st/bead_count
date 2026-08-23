import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  nativeManualCompletionBlockedUntil,
  nativeManualResultEntryCompletionBoundary,
} from "./nativeManualCompletionBoundary";
import { nativeManualResultArtifactCommands } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type QueueReport = {
  passed: boolean;
  status: string;
  totals: {
    caseCount: number;
    captureCommandCount: number;
  };
  allCaptureCommands: string[];
  caseQueue: Array<{
    id: string;
    title: string;
    allCaptureCommands: string[];
    notesTemplate: string;
    readyForResultEntry: string;
    resultEntry: {
      suggestedCandidateFile: string;
      canonicalNotesFile: string;
      initializationCommand: string;
      readinessCommand: string;
      applyCommand: string;
      evidenceToList: string[];
      queueArtifactEvidence: string[];
    };
  }>;
  manualCasesStillRequired: boolean;
  limitation: string;
};

type ManualPlanReport = {
  appSourceFingerprint: {
    algorithm: "sha256";
    value: string;
    files: string[];
  };
  sourceSnapshots: SourceSnapshot[];
  manualCompletionAchieved: boolean;
};

type ManualPlanReportGate = {
  path: string;
  appSourceFingerprint: ManualPlanReport["appSourceFingerprint"];
  appSourceFingerprintCurrent: boolean;
  sourceSnapshotsCurrent: boolean;
  manualCompletionAchieved: boolean;
};

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type NativeUnblockerReport = {
  passed: boolean;
  rerunGate: NativeRerunGate;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-capture-commands-report.json");
const COMMAND_SCRIPT_PATH = path.join(ARTIFACT_DIR, "native-manual-capture-commands.sh");
const NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT = "docs/test-cases/native-target-signal-report.json";
const SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const PLATFORM_TOOLS_PATH = `${SDK_ROOT}/platform-tools`;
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
const sourceSnapshotPaths = [
  "scripts/verify-native-manual-capture-commands.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-unblocker-report.json",
] as const;

const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const sha256Text = (text: string) => createHash("sha256").update(text).digest("hex");
const buildAppSourceFingerprint = () => {
  const hash = createHash("sha256");
  for (const relativePath of APP_SOURCE_FINGERPRINT_FILES) {
    hash.update(`${relativePath}\0`);
    hash.update(readFileSync(path.join(process.cwd(), relativePath)));
    hash.update("\0");
  }
  return {
    algorithm: "sha256" as const,
    value: hash.digest("hex"),
    files: [...APP_SOURCE_FINGERPRINT_FILES],
  };
};
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const isRepoRelativePath = (value: string) =>
  value.length > 0 && !path.isAbsolute(value) && !value.split(/[\\/]/).includes("..");
const sourceSnapshotsCurrent = (snapshots: SourceSnapshot[]) =>
  snapshots.every(
    (snapshot) =>
      isRepoRelativePath(snapshot.file) &&
      existsSync(path.join(process.cwd(), snapshot.file)) &&
      sha256File(snapshot.file) === snapshot.sha256,
  );
const readJson = <T>(relativePath: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;
const outputTail = (value: string) => value.trim().split(/\r?\n/).filter(Boolean).slice(-12);

const shellSingleQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
const caseIdFromCommand = (command: string) => {
  const match = /\bCASE_ID=([^\s]+)/.exec(command);
  assert(match, `capture command must include CASE_ID: ${command}`);
  return match[1];
};
const captureLabelFromCommand = (command: string) => {
  const match = /\bCAPTURE_LABEL=([^\s]+)/.exec(command);
  assert(match, `capture command must include CAPTURE_LABEL: ${command}`);
  return match[1];
};
const commandRunsNativeCapture = (command: string) =>
  command.includes("npm run test:native-case-evidence") && command.includes("CAPTURE_LABEL=");
const scriptCommandVariable = (index: number) => `COMMAND_${index + 1}`;
const captureProvenanceChecklist = [
  "Confirm ANDROID_SERIAL or the selected adb serial matches the device used for every artifact.",
  "Confirm com.anonymous.bead_count is installed and foregrounded on the exact screen/action state for this capture.",
  "Confirm the capture label matches the current manual step and expected artifact list before pressing Enter.",
  "After capture, copy concrete observations into the canonical case notes file, not the notes template.",
  "Canonical notes must include App source fingerprint, App source fingerprint files, Evidence reviewed, and Reviewed evidence files for the captured artifacts.",
  "Run native result readiness before apply; capture output alone is not completion evidence.",
] as const;
const captureProvenanceChecklistLines = captureProvenanceChecklist.map((item, index) => `${index + 1}. ${item}`);
const buildNotesReplacementRule = (notesTemplate: string, canonicalNotesFile: string) =>
  `Copy ${notesTemplate} to ${canonicalNotesFile} after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.`;

const queueReport = readJson<QueueReport>("docs/test-cases/native-manual-execution-queue-report.json");
const manualPlanReport = readJson<ManualPlanReport>("docs/test-cases/manual-native-plan-report.json");
const nativeUnblockerReport = readJson<NativeUnblockerReport>("docs/test-cases/native-unblocker-report.json");
const nativeRerunGate = nativeUnblockerReport.rerunGate;
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const manualPlanReportGate: ManualPlanReportGate = {
  path: "docs/test-cases/manual-native-plan-report.json",
  appSourceFingerprint: manualPlanReport.appSourceFingerprint,
  appSourceFingerprintCurrent: JSON.stringify(manualPlanReport.appSourceFingerprint) === JSON.stringify(currentAppSourceFingerprint),
  sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
};
assert.equal(
  manualPlanReport.appSourceFingerprint.algorithm,
  "sha256",
  "native/manual capture command script requires a sha256 app source fingerprint",
);
assert.match(
  manualPlanReport.appSourceFingerprint.value,
  /^[a-f0-9]{64}$/,
  "native/manual capture command script requires a current 64-character app source fingerprint",
);
assert(
  manualPlanReportGate.appSourceFingerprintCurrent,
  "native/manual capture command script requires manual-native-plan-report.json app source fingerprint to match current app source before printing guidance",
);
assert(
  manualPlanReportGate.sourceSnapshotsCurrent,
  "native/manual capture command script requires current manual-native-plan-report.json source snapshots",
);
assert.equal(queueReport.passed, true, "native/manual capture command script requires a passing execution queue");
assert.equal(
  nativeUnblockerReport.passed,
  true,
  "native/manual capture command script requires a passing native unblocker report",
);
assert.equal(
  nativeRerunGate.shouldRepeatBlockedNativeAttempts,
  nativeRerunGate.status === "native_target_signal_available",
  "native/manual capture command script rerun flag must follow current target availability",
);
assert(
  nativeRerunGate.status === "native_target_signal_available"
    ? /native\/manual capture sequence can be attempted/.test(nativeRerunGate.reason)
    : /Do not repeat prior blocked/.test(nativeRerunGate.reason),
  "native/manual capture command script requires a rerun gate reason that matches current target availability",
);
assert.equal(
  queueReport.allCaptureCommands.length,
  queueReport.totals.captureCommandCount,
  "capture command script command count must match queue totals",
);
assert.deepEqual(
  queueReport.caseQueue.flatMap((manualCase) => manualCase.allCaptureCommands),
  queueReport.allCaptureCommands,
  "capture command script must preserve queue command order",
);
assert.equal(queueReport.manualCasesStillRequired, true, "capture command script must not complete native/manual cases");
assert(
  /must not be treated as completion evidence/.test(queueReport.limitation),
  "capture command script source queue must keep completion boundary explicit",
);
for (const command of queueReport.allCaptureCommands) {
  assert(commandRunsNativeCapture(command), `capture command script only supports native capture commands: ${command}`);
}

const caseCommandCounts = queueReport.caseQueue.map((manualCase) => ({
  id: manualCase.id,
  commandCount: manualCase.allCaptureCommands.length,
}));
const caseResultEntryGuidance = queueReport.caseQueue.map((manualCase) => ({
  id: manualCase.id,
  notesTemplate: manualCase.notesTemplate,
  canonicalNotesFile: manualCase.resultEntry.canonicalNotesFile,
  suggestedCandidateFile: manualCase.resultEntry.suggestedCandidateFile,
  initializationCommand: manualCase.resultEntry.initializationCommand,
  readinessCommand: manualCase.resultEntry.readinessCommand,
  applyCommand: manualCase.resultEntry.applyCommand,
  readyForResultEntry: manualCase.readyForResultEntry,
  candidateCheckStatus: "blocked_missing_evidence_files",
  candidateBlockedWhileCaseReports: manualCase.readyForResultEntry,
  candidateCheckBlockedReason: `Candidate init, readiness, and apply are blocked for ${manualCase.id} until every listed capture artifact exists and ${manualCase.resultEntry.canonicalNotesFile} is completed.`,
  evidenceToListCount: manualCase.resultEntry.evidenceToList.length,
  queueArtifactEvidenceCount: manualCase.resultEntry.queueArtifactEvidence.length,
}));
const resultEntryGuidanceByCaseId = new Map(caseResultEntryGuidance.map((guidance) => [guidance.id, guidance]));
const staleSourceRecaptureCaseIds = queueReport.caseQueue
  .filter((manualCase) => manualCase.readyForResultEntry === "stale_app_source_evidence_needs_recapture")
  .map((manualCase) => manualCase.id);
assert(
  staleSourceRecaptureCaseIds.length > 0,
  "capture command script should expose stale App source recapture filtering while stale cases remain",
);
const countMatchingCommands = (caseId?: string, label?: string) =>
  queueReport.allCaptureCommands.filter((command) => {
    const matchesCase = !caseId || command.includes(`CASE_ID=${caseId} `);
    const matchesLabel = !label || command.includes(`CAPTURE_LABEL=${label} `);
    return matchesCase && matchesLabel;
  }).length;
const countStaleSourceCommands = () =>
  queueReport.allCaptureCommands.filter((command) => staleSourceRecaptureCaseIds.includes(caseIdFromCommand(command))).length;
const scriptLines = [
  "#!/usr/bin/env bash",
  "set -euo pipefail",
  "",
  "# Generated by npm run test:native-manual-capture-commands.",
  "# Default mode is a dry run. Set RUN_NATIVE_CAPTURE_COMMANDS=1 to execute adb-backed captures.",
  "# This helper only runs native evidence capture commands. It does not edit manual-native-results.json",
  "# and it must not be treated as completion evidence.",
  "",
  'REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"',
  'cd "$REPO_ROOT"',
  "",
  `ANDROID_SDK_ROOT="\${ANDROID_SDK_ROOT:-${SDK_ROOT}}"`,
  'ANDROID_HOME="${ANDROID_HOME:-$ANDROID_SDK_ROOT}"',
  "export ANDROID_SDK_ROOT ANDROID_HOME",
  'if [[ -d "$ANDROID_SDK_ROOT/platform-tools" ]]; then',
  '  case ":${PATH:-}:" in',
  '    *:"$ANDROID_SDK_ROOT/platform-tools":*) ;;',
  '    *) export PATH="$ANDROID_SDK_ROOT/platform-tools:${PATH:-}" ;;',
  "  esac",
  "fi",
  "",
  "MATCHED_COMMAND_COUNT=0",
  "MATCHED_COMMANDS=()",
  "",
  "capture_case_id() {",
  "  local command=\"$1\"",
  "  if [[ \"$command\" =~ (^|[[:space:]])CASE_ID=([^[:space:]]+) ]]; then",
  "    printf '%s\\n' \"${BASH_REMATCH[2]}\"",
  "  fi",
  "}",
  "",
  "capture_label() {",
  "  local command=\"$1\"",
  "  if [[ \"$command\" =~ (^|[[:space:]])CAPTURE_LABEL=([^[:space:]]+) ]]; then",
  "    printf '%s\\n' \"${BASH_REMATCH[2]}\"",
  "  fi",
  "}",
  "",
  "matches_filter() {",
  "  local command=\"$1\"",
  "  if [[ -n \"${CAPTURE_CASE_ID:-}\" && \"$command\" != *\"CASE_ID=${CAPTURE_CASE_ID} \"* ]]; then",
  "    return 1",
  "  fi",
  "  if [[ -n \"${CAPTURE_LABEL_FILTER:-}\" && \"$command\" != *\"CAPTURE_LABEL=${CAPTURE_LABEL_FILTER} \"* ]]; then",
  "    return 1",
  "  fi",
  "  if [[ \"${STALE_SOURCE_ONLY:-0}\" == \"1\" ]]; then",
  "    case \" $(stale_source_case_ids) \" in",
  "      *\" $(capture_case_id \"$command\") \"*) ;;",
  "      *) return 1 ;;",
  "    esac",
  "  fi",
  "  return 0",
  "}",
  "",
  "stale_source_case_ids() {",
  `  printf '%s ' ${staleSourceRecaptureCaseIds.map(shellSingleQuote).join(" ")}`,
  "}",
  "",
  "validate_optional_filter() {",
  "  local name=\"$1\"",
  "  local value=\"$2\"",
  "  if [[ -n \"$value\" && ! \"$value\" =~ ^[A-Za-z0-9_-]+$ ]]; then",
  "    echo \"Native/manual capture filter must be a simple value: ${name}=${value}\" >&2",
  "    return 1",
  "  fi",
  "}",
  "",
  "validate_filters() {",
  "  validate_optional_filter CAPTURE_CASE_ID \"${CAPTURE_CASE_ID:-}\"",
  "  validate_optional_filter CAPTURE_LABEL_FILTER \"${CAPTURE_LABEL_FILTER:-}\"",
  "}",
  "",
  "validate_optional_gate() {",
  "  local name=\"$1\"",
  "  local value=\"$2\"",
  "  if [[ -n \"$value\" && \"$value\" != \"0\" && \"$value\" != \"1\" ]]; then",
  "    echo \"Native/manual capture gate must be unset, 0, or 1: ${name}=${value}\" >&2",
  "    return 1",
  "  fi",
  "}",
  "",
  "validate_gate_values() {",
  "  validate_optional_gate RUN_NATIVE_CAPTURE_COMMANDS \"${RUN_NATIVE_CAPTURE_COMMANDS:-}\"",
  "  validate_optional_gate RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY \"${RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY:-}\"",
  "  validate_optional_gate RUN_NATIVE_CAPTURE_CONFIRM_EACH \"${RUN_NATIVE_CAPTURE_CONFIRM_EACH:-}\"",
  "  validate_optional_gate STALE_SOURCE_ONLY \"${STALE_SOURCE_ONLY:-}\"",
  "  if [[ \"${RUN_NATIVE_CAPTURE_COMMANDS:-0}\" != \"1\" && \"${RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY:-0}\" == \"1\" ]]; then",
  "    echo \"RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 requires RUN_NATIVE_CAPTURE_COMMANDS=1\" >&2",
  "    return 1",
  "  fi",
  "  if [[ \"${RUN_NATIVE_CAPTURE_COMMANDS:-0}\" != \"1\" && \"${RUN_NATIVE_CAPTURE_CONFIRM_EACH:-0}\" == \"1\" ]]; then",
  "    echo \"RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 requires RUN_NATIVE_CAPTURE_COMMANDS=1\" >&2",
  "    return 1",
  "  fi",
  "}",
  "",
  "run_or_print() {",
  "  local command=\"$1\"",
  "  if ! matches_filter \"$command\"; then",
  "    return 0",
  "  fi",
  "  MATCHED_COMMAND_COUNT=$((MATCHED_COMMAND_COUNT + 1))",
  "  MATCHED_COMMANDS+=(\"$command\")",
  "  if [[ \"${RUN_NATIVE_CAPTURE_COMMANDS:-0}\" != \"1\" ]]; then",
  "    printf '%s\\n' \"$command\"",
  "  fi",
  "  return 0",
  "}",
  "",
  "allowed_capture_env_name() {",
  "  case \"$1\" in",
  "    CASE_ID|CAPTURE_LABEL|CAPTURE_VIDEO|CAPTURE_VALIDATE_ONLY)",
  "      return 0",
  "      ;;",
  "    *)",
  "      return 1",
  "      ;;",
  "  esac",
  "}",
  "",
  "run_capture_command() {",
  "  local command=\"$1\"",
  "  shift || true",
  "  local tokens=()",
  "  read -r -a tokens <<< \"$command\"",
  "  local npm_index=-1",
  "  local i",
  "  for i in \"${!tokens[@]}\"; do",
  "    if [[ \"${tokens[$i]}\" == \"npm\" && \"${tokens[$((i + 1))]:-}\" == \"run\" ]]; then",
  "      npm_index=$i",
  "      break",
  "    fi",
  "  done",
  "  if [[ \"$npm_index\" -le 0 ]]; then",
  "    echo \"Capture command must use env assignments before npm run: $command\" >&2",
  "    return 1",
  "  fi",
  "  if [[ \"${tokens[$npm_index]}\" != \"npm\" || \"${tokens[$((npm_index + 1))]:-}\" != \"run\" || \"${tokens[$((npm_index + 2))]:-}\" != \"test:native-case-evidence\" || \"$((npm_index + 3))\" -ne \"${#tokens[@]}\" ]]; then",
  "    echo \"Unexpected capture command body: $command\" >&2",
  "    return 1",
  "  fi",
  "  local env_args=(\"$@\")",
  "  local token",
  "  local name",
  "  local value",
  "  local saw_case_id=0",
  "  local saw_capture_label=0",
  "  local saw_capture_video=0",
  "  local capture_video_value=\"\"",
  "  declare -A seen_env=()",
  "  for token in \"${env_args[@]}\"; do",
  "    if [[ \"$token\" =~ ^([A-Z_][A-Z0-9_]*)=([A-Za-z0-9_-]+)$ ]]; then",
  "      seen_env[\"${BASH_REMATCH[1]}\"]=1",
  "    else",
  "      echo \"Capture command extra env assignment must be a simple KEY=value token: $token\" >&2",
  "      return 1",
  "    fi",
  "  done",
  "  for ((i = 0; i < npm_index; i++)); do",
  "    token=\"${tokens[$i]}\"",
  "    if [[ ! \"$token\" =~ ^([A-Z_][A-Z0-9_]*)=([A-Za-z0-9_-]+)$ ]]; then",
  "      echo \"Capture command env assignment must be a simple KEY=value token: $command\" >&2",
  "      return 1",
  "    fi",
  "    name=\"${BASH_REMATCH[1]}\"",
  "    value=\"${BASH_REMATCH[2]}\"",
  "    if ! allowed_capture_env_name \"$name\"; then",
  "      echo \"Capture command env assignment is not allowed: $name\" >&2",
  "      return 1",
  "    fi",
  "    if [[ \"$name\" == \"CAPTURE_VALIDATE_ONLY\" ]]; then",
  "      echo \"Capture command must not include CAPTURE_VALIDATE_ONLY: $command\" >&2",
  "      return 1",
  "    fi",
  "    if [[ -n \"${seen_env[$name]:-}\" ]]; then",
  "      echo \"Capture command env assignment is duplicated: $name\" >&2",
  "      return 1",
  "    fi",
  "    seen_env[\"$name\"]=1",
  "    env_args+=(\"$name=$value\")",
  "    if [[ \"$name\" == \"CASE_ID\" ]]; then",
  "      saw_case_id=1",
  "    fi",
  "    if [[ \"$name\" == \"CAPTURE_LABEL\" ]]; then",
  "      saw_capture_label=1",
  "    fi",
  "    if [[ \"$name\" == \"CAPTURE_VIDEO\" ]]; then",
  "      saw_capture_video=1",
  "      capture_video_value=\"$value\"",
  "    fi",
  "  done",
  "  if [[ \"$saw_case_id\" != \"1\" || \"$saw_capture_label\" != \"1\" ]]; then",
  "    echo \"Capture command must include CASE_ID and CAPTURE_LABEL: $command\" >&2",
  "    return 1",
  "  fi",
  "  if [[ \"$saw_capture_video\" == \"1\" && \"$capture_video_value\" != \"1\" ]]; then",
  "    echo \"Capture command CAPTURE_VIDEO must be 1: $command\" >&2",
  "    return 1",
  "  fi",
  "  env \"${env_args[@]}\" npm run test:native-case-evidence",
  "}",
  "",
  "preflight_matched_commands() {",
  "  echo \"Preflighting matched native/manual capture commands before adb-backed execution.\"",
  "  echo \"Capture provenance checklist:\"",
  ...captureProvenanceChecklistLines.map((item) => `  echo ${shellSingleQuote(item)}`),
  "  local command",
  "  for command in \"${MATCHED_COMMANDS[@]}\"; do",
  "    run_capture_command \"$command\" CAPTURE_VALIDATE_ONLY=1",
  "  done",
  "}",
  "",
  "ensure_device_evidence_ready() {",
  "  echo \"Refreshing base native device evidence before capture.\"",
  "  npm run test:native-device-evidence",
  "  node <<'NODE'",
  "const report = require('./docs/test-cases/native-device-evidence-report.json');",
  "if (!report?.assessment?.deviceEvidenceReady) {",
  "  const result = report?.assessment?.result || 'unknown_device_evidence_status';",
  "  const reason = report?.assessment?.reason || 'native device evidence report did not explain the blocked state';",
  "  console.error(`Native device evidence is not ready before capture: ${result}. ${reason}`);",
  "  console.error('Foreground com.anonymous.bead_count on a connected device, then rerun capture.');",
  "  process.exit(1);",
  "}",
  "console.log(`Native device evidence ready before capture on ${report.selectedSerial || 'unknown-serial'}.`);",
  "NODE",
  "}",
  "",
  "execute_matched_commands() {",
  "  local command",
  "  for command in \"${MATCHED_COMMANDS[@]}\"; do",
  "    if [[ \"${RUN_NATIVE_CAPTURE_CONFIRM_EACH:-0}\" == \"1\" ]]; then",
  "      local case_id",
  "      local label",
  "      case_id=\"$(capture_case_id \"$command\")\"",
  "      label=\"$(capture_label \"$command\")\"",
  "      echo",
  "      echo \"Ready to capture: ${case_id:-unknown-case} / ${label:-unknown-label}\"",
  "      echo \"Command: $command\"",
      "      echo \"Capture provenance checklist:\"",
      ...captureProvenanceChecklistLines.map((item) => `      echo ${shellSingleQuote(item)}`),
  "      read -r -p \"Put the native app on the matching screen, then press Enter to run this capture.\" _",
  "    fi",
  "    run_capture_command \"$command\"",
  "  done",
  "}",
  "",
  "validate_filters",
  "validate_gate_values",
  "",
  `echo "Native rerun gate: ${nativeRerunGate.status}"`,
  `echo "Repeat blocked native attempts: ${String(nativeRerunGate.shouldRepeatBlockedNativeAttempts)}"`,
  `echo "Native rerun gate reason: ${nativeRerunGate.reason}"`,
  `echo "Current app source fingerprint (${manualPlanReport.appSourceFingerprint.algorithm}): ${manualPlanReport.appSourceFingerprint.value}"`,
  `echo "App source fingerprint files: ${manualPlanReport.appSourceFingerprint.files.join(", ")}"`,
  'echo "Acceptable new native target signals:"',
  ...nativeRerunGate.acceptableNewSignals.map((signal) => `echo ${shellSingleQuote(`- ${signal}`)}`),
  "",
  'if [[ "${RUN_NATIVE_CAPTURE_COMMANDS:-0}" != "1" ]]; then',
  '  echo "Dry run: set RUN_NATIVE_CAPTURE_COMMANDS=1 to execute these native capture commands."',
  '  echo "Optional filters: CAPTURE_CASE_ID=<case-id> CAPTURE_LABEL_FILTER=<label>"',
  '  echo "Stale source recapture filter: STALE_SOURCE_ONLY=1"',
  '  echo "Execution preflight only: RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1"',
  '  echo "Interactive per-capture confirmation: RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1"',
  '  echo "Capture provenance checklist:"',
  ...captureProvenanceChecklistLines.map((item) => `  echo ${shellSingleQuote(item)}`),
  `  echo "Command count: ${queueReport.allCaptureCommands.length}"`,
  `  echo "Stale source recapture case count: ${staleSourceRecaptureCaseIds.length}"`,
  `  echo "Stale source recapture command count: ${countStaleSourceCommands()}"`,
  "fi",
  "",
  "require_native_rerun_gate_open() {",
  `  node - ${shellSingleQuote(NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT)} <<'NODE'`,
  "const fs = require('node:fs');",
  "const path = require('node:path');",
  "const { spawnSync } = require('node:child_process');",
  "const reportPath = process.argv[2];",
  "let report;",
  "try {",
  "  report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));",
  "} catch (error) {",
  "  console.error(`Native rerun gate report is unreadable: ${reportPath}`);",
  "  console.error(error instanceof Error ? error.message : String(error));",
  "  process.exit(1);",
  "}",
  "const gate = report.rerunGate || {};",
  "if (gate.shouldRepeatBlockedNativeAttempts === true) {",
  `  const sdkRoot = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME || ${JSON.stringify(SDK_ROOT)};`,
  "  const runProbe = (command, args) => spawnSync(command, args, { encoding: 'utf8', timeout: 15000 });",
  "  const adbResult = runProbe(path.join(sdkRoot, 'platform-tools', 'adb'), ['devices', '-l']);",
  "  const adbLines = String(adbResult.stdout || '').split(/\\r?\\n/).map((line) => line.trim()).filter(Boolean);",
  "  const onlineAdbDevices = adbLines.filter((line) => !line.startsWith('List of devices') && /\\sdevice(?:\\s|$)/.test(line));",
  "  const devKvmExists = fs.existsSync('/dev/kvm');",
  "  const accelResult = runProbe(path.join(sdkRoot, 'emulator', 'emulator'), ['-accel-check']);",
  "  const hardwareAcceleratedEmulatorAvailable = devKvmExists && accelResult.status === 0;",
  "  if (onlineAdbDevices.length > 0 || hardwareAcceleratedEmulatorAvailable) {",
  "    process.exit(0);",
  "  }",
  "  console.error('Native rerun gate report is open but no live native target signal is currently available.');",
  "  console.error(`Live adb online devices: ${onlineAdbDevices.length}`);",
  "  console.error(`Live /dev/kvm exists: ${devKvmExists}`);",
  "  console.error(`Live emulator acceleration available: ${hardwareAcceleratedEmulatorAvailable}`);",
  "  console.error('Acceptable new native target signals:');",
  "  const openGateSignals = Array.isArray(gate.acceptableNewSignals) ? gate.acceptableNewSignals : [];",
  "  for (const signal of openGateSignals) {",
  "    console.error(`- ${signal}`);",
  "  }",
  "  console.error('Refresh command: npm run test:native-target-signal');",
  "  process.exit(1);",
  "}",
  "console.error('Native rerun gate is closed; adb-backed native/manual capture is blocked until a new native target signal is available.');",
  "console.error(`Native rerun gate: ${gate.status || 'unknown'}`);",
  "console.error(`Native rerun gate reason: ${gate.reason || 'Refresh npm run test:native-target-signal before native/manual capture.'}`);",
  "console.error('Acceptable new native target signals:');",
  "const signals = Array.isArray(gate.acceptableNewSignals) ? gate.acceptableNewSignals : [];",
  "for (const signal of signals) {",
  "  console.error(`- ${signal}`);",
  "}",
  "console.error('Refresh command: npm run test:native-target-signal');",
  "process.exit(1);",
  "NODE",
  "}",
  "",
  `echo "Native/manual capture commands from the generated queue: ${queueReport.allCaptureCommands.length}"`,
  'echo "Active filters: CAPTURE_CASE_ID=${CAPTURE_CASE_ID:-all} CAPTURE_LABEL_FILTER=${CAPTURE_LABEL_FILTER:-all} STALE_SOURCE_ONLY=${STALE_SOURCE_ONLY:-0}"',
  ...queueReport.caseQueue.flatMap((manualCase) => {
    const guidance = resultEntryGuidanceByCaseId.get(manualCase.id);
    assert(guidance, `${manualCase.id} capture helper must have result-entry guidance`);
    const commandVariables = manualCase.allCaptureCommands.map((command) =>
      scriptCommandVariable(queueReport.allCaptureCommands.indexOf(command)),
    );
    return [
      "",
      ...manualCase.allCaptureCommands.map((command) => `${scriptCommandVariable(queueReport.allCaptureCommands.indexOf(command))}=${shellSingleQuote(command)}`),
      `if ${commandVariables.map((variableName) => `matches_filter "$${variableName}"`).join(" || ")}; then`,
      `echo "Case: ${manualCase.id} (${manualCase.allCaptureCommands.length} commands)"`,
      `echo "  Notes template: ${guidance.notesTemplate}"`,
      `echo "  Canonical notes: ${guidance.canonicalNotesFile}"`,
      `echo ${shellSingleQuote(`  Notes replacement rule: ${buildNotesReplacementRule(guidance.notesTemplate, guidance.canonicalNotesFile)}`)}`,
      `echo "  Candidate evidence uses canonical notes: yes"`,
      `echo "  Candidate evidence uses notes template: no"`,
      `echo "  Suggested completed candidate: ${guidance.suggestedCandidateFile}"`,
      `echo "  Result-entry status: ${guidance.readyForResultEntry}"`,
      `echo "  Candidate checks: ${guidance.candidateCheckStatus}"`,
      `echo "  Candidate checks blocked while case reports: ${guidance.candidateBlockedWhileCaseReports}"`,
      `echo "  Candidate blocked reason: ${guidance.candidateCheckBlockedReason}"`,
      `echo "  Candidate init: ${guidance.initializationCommand}"`,
      `echo "  Candidate readiness: ${guidance.readinessCommand}"`,
      `echo "  Candidate apply: ${guidance.applyCommand}"`,
      `echo "  Evidence paths to list after capture: ${guidance.evidenceToListCount}"`,
      `echo "  Queue artifact paths expected from capture: ${guidance.queueArtifactEvidenceCount}"`,
      ...manualCase.allCaptureCommands.flatMap((command) => [
        `if matches_filter "$${scriptCommandVariable(queueReport.allCaptureCommands.indexOf(command))}"; then`,
        `echo "Capture: ${caseIdFromCommand(command)} / ${captureLabelFromCommand(command)}"`,
        `run_or_print "$${scriptCommandVariable(queueReport.allCaptureCommands.indexOf(command))}"`,
        "fi",
      ]),
      "fi",
    ];
  }),
  "",
  'echo "Matched command count: $MATCHED_COMMAND_COUNT"',
  'if [[ "$MATCHED_COMMAND_COUNT" -eq 0 ]]; then',
  '  echo "No native/manual capture commands matched filters: CAPTURE_CASE_ID=${CAPTURE_CASE_ID:-all} CAPTURE_LABEL_FILTER=${CAPTURE_LABEL_FILTER:-all}" >&2',
  "  exit 1",
  "fi",
  'if [[ "${RUN_NATIVE_CAPTURE_COMMANDS:-0}" == "1" ]]; then',
  "  preflight_matched_commands",
  '  if [[ "${RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY:-0}" == "1" ]]; then',
  '    echo "Native/manual capture preflight finished without executing adb capture."',
  "    exit 0",
  "  fi",
  "  require_native_rerun_gate_open",
  "  ensure_device_evidence_ready",
  "  execute_matched_commands",
  "fi",
  "echo \"Native/manual capture command list finished. Refresh evidence gaps, canonical notes, and readiness before applying results.\"",
  "",
];
const scriptText = scriptLines.join("\n");

assert(scriptText.includes('RUN_NATIVE_CAPTURE_COMMANDS:-0'), "capture command script must default to dry-run mode");
assert(
  scriptText.includes("manual-native-results.json") && scriptText.includes("must not be treated as completion evidence"),
  "capture command script must keep completion boundary explicit",
);
assert(
  scriptText.includes("CAPTURE_CASE_ID") &&
    scriptText.includes("CAPTURE_LABEL_FILTER") &&
    scriptText.includes("STALE_SOURCE_ONLY") &&
    scriptText.includes("stale_source_case_ids") &&
    scriptText.includes("Stale source recapture command count:") &&
    scriptText.includes("matches_filter") &&
    scriptText.includes("run_or_print") &&
    scriptText.includes("allowed_capture_env_name") &&
    scriptText.includes("run_capture_command") &&
    scriptText.includes('env "${env_args[@]}" npm run test:native-case-evidence') &&
    scriptText.includes("MATCHED_COMMANDS") &&
    scriptText.includes("RUN_NATIVE_CAPTURE_CONFIRM_EACH") &&
    scriptText.includes("Ready to capture:") &&
    scriptText.includes("CAPTURE_VALIDATE_ONLY=1") &&
    scriptText.includes("RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY") &&
    scriptText.includes("ensure_device_evidence_ready") &&
    scriptText.includes("require_native_rerun_gate_open") &&
    scriptText.includes(NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT) &&
    scriptText.includes("gate.shouldRepeatBlockedNativeAttempts === true") &&
    scriptText.includes("Native rerun gate report is open but no live native target signal is currently available.") &&
    scriptText.includes("onlineAdbDevices.length > 0 || hardwareAcceleratedEmulatorAvailable") &&
    scriptText.includes("emulator', 'emulator'), ['-accel-check']") &&
    scriptText.includes("Refresh command: npm run test:native-target-signal") &&
    scriptText.includes("adb-backed native/manual capture is blocked until a new native target signal is available") &&
    scriptText.includes("npm run test:native-device-evidence") &&
    scriptText.includes("deviceEvidenceReady") &&
    scriptText.includes(`Native rerun gate: ${nativeRerunGate.status}`) &&
    scriptText.includes(`Repeat blocked native attempts: ${String(nativeRerunGate.shouldRepeatBlockedNativeAttempts)}`) &&
    scriptText.includes(`Native rerun gate reason: ${nativeRerunGate.reason}`) &&
    scriptText.includes("Acceptable new native target signals:") &&
    nativeRerunGate.acceptableNewSignals.every((signal) => scriptText.includes(`- ${signal}`)) &&
    scriptText.includes("Canonical notes: docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt") &&
    scriptText.includes(
      "Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt to docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.",
    ) &&
    scriptText.includes("Candidate evidence uses canonical notes: yes") &&
    scriptText.includes("Candidate evidence uses notes template: no") &&
    scriptText.includes("Candidate checks: blocked_missing_evidence_files") &&
    scriptText.includes("Candidate checks blocked while case reports: stale_app_source_evidence_needs_recapture") &&
    scriptText.includes("Candidate checks blocked while case reports: missing_evidence_files") &&
    scriptText.includes("Evidence paths to list after capture:") &&
    scriptText.includes(`ANDROID_SDK_ROOT="\${ANDROID_SDK_ROOT:-${SDK_ROOT}}"`) &&
    scriptText.includes('export PATH="$ANDROID_SDK_ROOT/platform-tools:${PATH:-}"') &&
    scriptText.includes("No native/manual capture commands matched filters"),
  "capture command script must expose case, label, and stale-source filters, preflight execution, case-specific result-entry guidance, a device-evidence gate, Android SDK PATH bootstrap, optional per-capture confirmation, and reject zero-match filters",
);
assert(
  !scriptText.includes('bash -lc "$command"'),
  "capture command script must execute parsed capture commands directly instead of via bash -lc",
);
for (const checklistItem of captureProvenanceChecklist) {
  assert(scriptText.includes(checklistItem), `capture command script must include provenance checklist item: ${checklistItem}`);
}
assert.equal(
  queueReport.allCaptureCommands.filter((command) => command.includes(" CAPTURE_VIDEO=1 ")).length,
  1,
  "capture command script must preserve the required runtime video capture command",
);
for (const command of queueReport.allCaptureCommands) {
  assert(scriptText.includes(command), `capture command script is missing queue command: ${command}`);
}

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(COMMAND_SCRIPT_PATH, scriptText);
chmodSync(COMMAND_SCRIPT_PATH, 0o755);
const commandScriptExecutable = Boolean(statSync(COMMAND_SCRIPT_PATH).mode & 0o111);
assert(commandScriptExecutable, "capture command script must be executable for direct native/manual use");
const commandScriptRelativePath = path.relative(process.cwd(), COMMAND_SCRIPT_PATH);

const runDryRun = (env: Record<string, string>) =>
  spawnSync("bash", [commandScriptRelativePath], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      ...env,
    },
    encoding: "utf8",
    timeout: 30000,
  });
const dryRunCheckInputs: Array<{
  name: string;
  env: Record<string, string>;
  expectedMatchedCommandCount: number;
}> = [
  {
    name: "all commands dry run",
    env: {},
    expectedMatchedCommandCount: queueReport.allCaptureCommands.length,
  },
  {
    name: "case filter dry run",
    env: { CAPTURE_CASE_ID: "native-backup-import" },
    expectedMatchedCommandCount: countMatchingCommands("native-backup-import"),
  },
  {
    name: "label filter dry run",
    env: { CAPTURE_LABEL_FILTER: "backup-export" },
    expectedMatchedCommandCount: countMatchingCommands(undefined, "backup-export"),
  },
  {
    name: "case and label filter dry run",
    env: { CAPTURE_CASE_ID: "native-runtime-responsiveness", CAPTURE_LABEL_FILTER: "backup-export" },
    expectedMatchedCommandCount: countMatchingCommands("native-runtime-responsiveness", "backup-export"),
  },
];
const dryRunChecks = dryRunCheckInputs.map((check) => {
  const result = runDryRun(check.env);
  assert.equal(result.status, 0, `${check.name} must pass without executing native capture`);
  assert(
    result.stdout.includes(`Matched command count: ${check.expectedMatchedCommandCount}`),
    `${check.name} must report matched command count ${check.expectedMatchedCommandCount}`,
  );
  assert.equal(result.stderr.trim(), "", `${check.name} must not write stderr`);
  if (check.env.CAPTURE_CASE_ID) {
    assert(
      result.stdout.includes(`Canonical notes: docs/test-cases/native-device-evidence/${check.env.CAPTURE_CASE_ID}-notes.txt`),
      `${check.name} must print result-entry guidance for the filtered case`,
    );
    assert(
      !result.stdout.includes("Canonical notes: docs/test-cases/native-device-evidence/human-visual-review-notes.txt"),
      `${check.name} must not print result-entry guidance for unmatched cases`,
    );
  }
  return {
    ...check,
    exitCode: result.status,
    signal: result.signal,
    rerunGatePrinted: result.stdout.includes(`Native rerun gate: ${nativeRerunGate.status}`),
    repeatBlockedNativeAttemptsPrinted: result.stdout.includes(
      `Repeat blocked native attempts: ${String(nativeRerunGate.shouldRepeatBlockedNativeAttempts)}`,
    ),
    rerunGateReasonPrinted: result.stdout.includes(`Native rerun gate reason: ${nativeRerunGate.reason}`),
    appSourceFingerprintPrinted:
      result.stdout.includes(`Current app source fingerprint (${manualPlanReport.appSourceFingerprint.algorithm}): ${manualPlanReport.appSourceFingerprint.value}`) &&
      result.stdout.includes(`App source fingerprint files: ${manualPlanReport.appSourceFingerprint.files.join(", ")}`),
    acceptableNewSignalsPrinted: nativeRerunGate.acceptableNewSignals.every((signal) => result.stdout.includes(`- ${signal}`)),
    provenanceChecklistPrinted: result.stdout.includes("Capture provenance checklist:"),
    resultEntryGuidancePrinted:
      result.stdout.includes("Canonical notes:") &&
      result.stdout.includes("Notes replacement rule:") &&
      result.stdout.includes("Candidate evidence uses canonical notes: yes") &&
      result.stdout.includes("Candidate evidence uses notes template: no") &&
      result.stdout.includes("Candidate checks: blocked_missing_evidence_files") &&
      result.stdout.includes("Candidate checks blocked while case reports:") &&
      result.stdout.includes(`Candidate init: ${nativeManualResultArtifactCommands.completedCandidateInit}`) &&
      result.stdout.includes(`Candidate readiness: ${nativeManualResultArtifactCommands.completedCandidateReadiness}`) &&
      result.stdout.includes(`Candidate apply: ${nativeManualResultArtifactCommands.completedCandidateApply}`),
    staleSourceFilterPrinted:
      result.stdout.includes(`Stale source recapture case count: ${staleSourceRecaptureCaseIds.length}`) &&
      result.stdout.includes(`Stale source recapture command count: ${countStaleSourceCommands()}`),
    stdoutTail: outputTail(result.stdout),
    stderrTail: outputTail(result.stderr),
  };
});
const directExecutableDryRun = spawnSync(commandScriptRelativePath, [], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    CAPTURE_CASE_ID: "native-pattern-generated-grid",
    CAPTURE_LABEL_FILTER: "busy",
  },
  encoding: "utf8",
  timeout: 30000,
});
assert.equal(directExecutableDryRun.status, 0, "direct executable dry run must pass without an explicit bash wrapper");
assert.equal(directExecutableDryRun.stderr.trim(), "", "direct executable dry run must not write stderr");
assert(
  directExecutableDryRun.stdout.includes("Matched command count: 1"),
  "direct executable dry run must report the filtered command count",
);
assert(
  directExecutableDryRun.stdout.includes("Native/manual capture command list finished"),
  "direct executable dry run must finish without adb capture",
);
const staleSourceDryRun = runDryRun({ STALE_SOURCE_ONLY: "1" });
assert.equal(staleSourceDryRun.status, 0, "stale source dry run must pass without executing native capture");
assert(
  staleSourceDryRun.stdout.includes(`Matched command count: ${countStaleSourceCommands()}`),
  "stale source dry run must report the stale-source command count",
);
assert(
  staleSourceDryRun.stdout.includes("STALE_SOURCE_ONLY=1") &&
    !staleSourceDryRun.stdout.includes("Case: native-zoom-gesture"),
  "stale source dry run must expose the active filter and exclude non-stale cases",
);
assert.equal(staleSourceDryRun.stderr.trim(), "", "stale source dry run must not write stderr");
const zeroMatchDryRun = runDryRun({ CAPTURE_CASE_ID: "not-a-native-manual-case" });
assert.notEqual(zeroMatchDryRun.status, 0, "zero-match dry run must fail before native capture");
assert(
  zeroMatchDryRun.stderr.includes("No native/manual capture commands matched filters"),
  "zero-match dry run must explain the filter mismatch",
);
const invalidFilterCheckInputs: Array<{
  name: string;
  env: Record<string, string>;
  expectedError: string;
}> = [
  {
    name: "invalid case filter dry run",
    env: { CAPTURE_CASE_ID: "native/backup-import" },
    expectedError: "Native/manual capture filter must be a simple value: CAPTURE_CASE_ID=native/backup-import",
  },
  {
    name: "invalid label filter dry run",
    env: { CAPTURE_LABEL_FILTER: "backup/export" },
    expectedError: "Native/manual capture filter must be a simple value: CAPTURE_LABEL_FILTER=backup/export",
  },
];
const invalidFilterChecks = invalidFilterCheckInputs.map((check) => {
  const result = runDryRun(check.env);
  assert.notEqual(result.status, 0, `${check.name} must fail before matching capture commands`);
  assert(result.stderr.includes(check.expectedError), `${check.name} must explain the invalid filter value`);
  assert(!result.stdout.includes("Matched command count:"), `${check.name} must fail before reporting matched commands`);
  return {
    ...check,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: outputTail(result.stdout),
    stderrTail: outputTail(result.stderr),
  };
});
const invalidGateCheckInputs: Array<{
  name: string;
  env: Record<string, string>;
  expectedError: string;
}> = [
  {
    name: "invalid execution gate dry run",
    env: { RUN_NATIVE_CAPTURE_COMMANDS: "true" },
    expectedError: "Native/manual capture gate must be unset, 0, or 1: RUN_NATIVE_CAPTURE_COMMANDS=true",
  },
  {
    name: "invalid preflight gate dry run",
    env: { RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY: "true" },
    expectedError: "Native/manual capture gate must be unset, 0, or 1: RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=true",
  },
  {
    name: "invalid confirmation gate dry run",
    env: { RUN_NATIVE_CAPTURE_CONFIRM_EACH: "true" },
    expectedError: "Native/manual capture gate must be unset, 0, or 1: RUN_NATIVE_CAPTURE_CONFIRM_EACH=true",
  },
];
const invalidGateChecks = invalidGateCheckInputs.map((check) => {
  const result = runDryRun(check.env);
  assert.notEqual(result.status, 0, `${check.name} must fail before matching capture commands`);
  assert(result.stderr.includes(check.expectedError), `${check.name} must explain the invalid gate value`);
  assert(!result.stdout.includes("Matched command count:"), `${check.name} must fail before reporting matched commands`);
  return {
    ...check,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: outputTail(result.stdout),
    stderrTail: outputTail(result.stderr),
  };
});
const invalidStaleSourceGate = runDryRun({ STALE_SOURCE_ONLY: "true" });
assert.notEqual(invalidStaleSourceGate.status, 0, "invalid stale source filter gate must fail before matching capture commands");
assert(
  invalidStaleSourceGate.stderr.includes("Native/manual capture gate must be unset, 0, or 1: STALE_SOURCE_ONLY=true"),
  "invalid stale source filter gate must explain the invalid gate value",
);
assert(
  !invalidStaleSourceGate.stdout.includes("Matched command count:"),
  "invalid stale source filter gate must fail before reporting matched commands",
);
const dependentGateCheckInputs: Array<{
  name: string;
  env: Record<string, string>;
  expectedError: string;
}> = [
  {
    name: "preflight gate without execution gate",
    env: { RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY: "1" },
    expectedError: "RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 requires RUN_NATIVE_CAPTURE_COMMANDS=1",
  },
  {
    name: "confirmation gate without execution gate",
    env: { RUN_NATIVE_CAPTURE_CONFIRM_EACH: "1" },
    expectedError: "RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 requires RUN_NATIVE_CAPTURE_COMMANDS=1",
  },
];
const dependentGateChecks = dependentGateCheckInputs.map((check) => {
  const result = runDryRun(check.env);
  assert.notEqual(result.status, 0, `${check.name} must fail before matching capture commands`);
  assert(result.stderr.includes(check.expectedError), `${check.name} must explain the missing execution gate`);
  assert(!result.stdout.includes("Matched command count:"), `${check.name} must fail before reporting matched commands`);
  return {
    ...check,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: outputTail(result.stdout),
    stderrTail: outputTail(result.stderr),
  };
});
const runExecutionPreflightOnly = (env: Record<string, string>) =>
  runDryRun({
    RUN_NATIVE_CAPTURE_COMMANDS: "1",
    RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY: "1",
    ...env,
  });
const executionPreflightOnlyCheckInputs: Array<{
  name: string;
  env: Record<string, string>;
  expectedMatchedCommandCount: number;
}> = [
  {
    name: "case filter execution preflight only",
    env: { CAPTURE_CASE_ID: "native-backup-import" },
    expectedMatchedCommandCount: countMatchingCommands("native-backup-import"),
  },
  {
    name: "case and label execution preflight only",
    env: { CAPTURE_CASE_ID: "native-runtime-responsiveness", CAPTURE_LABEL_FILTER: "backup-export" },
    expectedMatchedCommandCount: countMatchingCommands("native-runtime-responsiveness", "backup-export"),
  },
];
const executionPreflightOnlyChecks = executionPreflightOnlyCheckInputs.map((check) => {
  const result = runExecutionPreflightOnly(check.env);
  assert.equal(result.status, 0, `${check.name} must pass parameter preflight without executing adb capture`);
  assert(
    result.stdout.includes(`Matched command count: ${check.expectedMatchedCommandCount}`),
    `${check.name} must report matched command count ${check.expectedMatchedCommandCount}`,
  );
  assert(
    result.stdout.includes("Preflighting matched native/manual capture commands before adb-backed execution."),
    `${check.name} must run execution preflight`,
  );
  assert(
    result.stdout.includes("Native/manual capture preflight finished without executing adb capture."),
    `${check.name} must stop before adb capture`,
  );
  assert.equal(result.stderr.trim(), "", `${check.name} must not write stderr`);
  return {
    ...check,
    env: {
      RUN_NATIVE_CAPTURE_COMMANDS: "1",
      RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY: "1",
      ...check.env,
    },
    exitCode: result.status,
    signal: result.signal,
    matchedCommandCountReported: result.stdout.includes(`Matched command count: ${check.expectedMatchedCommandCount}`),
    rerunGatePrinted: result.stdout.includes(`Native rerun gate: ${nativeRerunGate.status}`),
    repeatBlockedNativeAttemptsPrinted: result.stdout.includes(
      `Repeat blocked native attempts: ${String(nativeRerunGate.shouldRepeatBlockedNativeAttempts)}`,
    ),
    rerunGateReasonPrinted: result.stdout.includes(`Native rerun gate reason: ${nativeRerunGate.reason}`),
    acceptableNewSignalsPrinted: nativeRerunGate.acceptableNewSignals.every((signal) => result.stdout.includes(`- ${signal}`)),
    preflightStarted: result.stdout.includes("Preflighting matched native/manual capture commands before adb-backed execution."),
    stoppedBeforeAdbCapture: result.stdout.includes("Native/manual capture preflight finished without executing adb capture."),
    provenanceChecklistPrinted: result.stdout.includes("Capture provenance checklist:"),
    stdoutTail: outputTail(result.stdout),
    stderrTail: outputTail(result.stderr),
  };
});
const staleSourceExecutionPreflightOnly = runExecutionPreflightOnly({ STALE_SOURCE_ONLY: "1" });
assert.equal(
  staleSourceExecutionPreflightOnly.status,
  0,
  "stale source execution preflight must pass parameter preflight without executing adb capture",
);
assert(
  staleSourceExecutionPreflightOnly.stdout.includes(`Matched command count: ${countStaleSourceCommands()}`) &&
    staleSourceExecutionPreflightOnly.stdout.includes("Native/manual capture preflight finished without executing adb capture."),
  "stale source execution preflight must validate matched commands and stop before adb capture",
);
assert.equal(staleSourceExecutionPreflightOnly.stderr.trim(), "", "stale source execution preflight must not write stderr");
const buildRerunGateExecutionBlockCheck = (name: string, env: Record<string, string>) => {
  if (nativeRerunGate.shouldRepeatBlockedNativeAttempts) {
    return null;
  }
  const fullEnv = {
    RUN_NATIVE_CAPTURE_COMMANDS: "1",
    CAPTURE_CASE_ID: "native-pattern-generated-grid",
    CAPTURE_LABEL_FILTER: "busy",
    ...env,
  };
  const result = runDryRun(fullEnv);
  return {
    name,
    env: fullEnv,
    exitCode: result.status,
    signal: result.signal,
    stderrIncludesClosedGateReason:
      result.stderr.includes(
        "Native rerun gate is closed; adb-backed native/manual capture is blocked until a new native target signal is available.",
      ) && result.stderr.includes("Refresh command: npm run test:native-target-signal"),
    stoppedBeforeDeviceEvidenceRefresh:
      !result.stdout.includes("Refreshing base native device evidence before capture.") &&
      !result.stdout.includes("Native device evidence ready before capture"),
    stoppedBeforeInteractiveConfirmation: !result.stdout.includes("Ready to capture:"),
    stoppedBeforeCompletionMessage: !result.stdout.includes("Native/manual capture command list finished"),
    stdoutTail: outputTail(result.stdout),
    stderrTail: outputTail(result.stderr),
  };
};
const rerunGateExecutionBlockChecks = [
  buildRerunGateExecutionBlockCheck("direct-execution-rerun-gate-closed", {}),
  buildRerunGateExecutionBlockCheck("confirm-each-rerun-gate-closed", {
    RUN_NATIVE_CAPTURE_CONFIRM_EACH: "1",
  }),
].filter((check): check is NonNullable<typeof check> => check !== null);
const rerunGateExecutionBlockCheck = rerunGateExecutionBlockChecks[0] ?? null;
for (const check of rerunGateExecutionBlockChecks) {
  assert.notEqual(check.exitCode, 0, `${check.name} must block adb-backed capture execution`);
  assert.equal(
    check.stderrIncludesClosedGateReason,
    true,
    `${check.name} must explain why capture execution stopped`,
  );
  assert.equal(
    check.stoppedBeforeDeviceEvidenceRefresh,
    true,
    `${check.name} must stop before device evidence refresh and adb capture`,
  );
  assert.equal(
    check.stoppedBeforeCompletionMessage,
    true,
    `${check.name} must stop before printing the capture completion message`,
  );
}
const confirmEachRerunGateExecutionBlockCheck = rerunGateExecutionBlockChecks.find((check) =>
  check.name === "confirm-each-rerun-gate-closed",
);
if (confirmEachRerunGateExecutionBlockCheck) {
  assert.equal(
    confirmEachRerunGateExecutionBlockCheck.stoppedBeforeInteractiveConfirmation,
    true,
    "closed native rerun gate must stop confirm-each capture before the interactive prompt",
  );
}
const staleOpenRerunGateReportBlockCheck = (() => {
  const tempReportPath = path.join(ARTIFACT_DIR, `.tmp-native-capture-target-signal-open-${process.pid}.json`);
  const tempScriptPath = path.join(ARTIFACT_DIR, `.tmp-native-manual-capture-commands-open-gate-${process.pid}.sh`);
  try {
    const openReport = {
      rerunGate: {
        ...nativeRerunGate,
        status: "native_target_signal_available",
        shouldRepeatBlockedNativeAttempts: true,
      },
    };
    writeFileSync(tempReportPath, `${JSON.stringify(openReport, null, 2)}\n`);
    const mutatedScript = scriptText.replace(NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT, path.relative(process.cwd(), tempReportPath));
    writeFileSync(tempScriptPath, mutatedScript);
    chmodSync(tempScriptPath, 0o755);
    const result = spawnSync("bash", [tempScriptPath], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 30000,
      env: {
        ...process.env,
        RUN_NATIVE_CAPTURE_COMMANDS: "1",
        CAPTURE_CASE_ID: "native-pattern-generated-grid",
        CAPTURE_LABEL_FILTER: "busy",
      },
    });
    const liveTargetCurrentlyUnavailable = !nativeRerunGate.hasOnlineAdbDevice && !nativeRerunGate.hasHardwareAcceleratedEmulator;
    return {
      name: "stale-open-rerun-gate-report",
      skipped: !liveTargetCurrentlyUnavailable,
      exitCode: result.status,
      signal: result.signal,
      stdoutTail: outputTail(result.stdout),
      stderrTail: outputTail(result.stderr),
      staleOpenReportRejected:
        liveTargetCurrentlyUnavailable &&
        result.status !== 0 &&
        result.stderr.includes("Native rerun gate report is open but no live native target signal is currently available.") &&
        result.stderr.includes("Refresh command: npm run test:native-target-signal"),
      stoppedBeforeDeviceEvidenceRefresh:
        !result.stdout.includes("Refreshing base native device evidence before capture.") &&
        !result.stdout.includes("Native device evidence ready before capture"),
      stoppedBeforeCompletionMessage: !result.stdout.includes("Native/manual capture command list finished"),
    };
  } finally {
    rmSync(tempReportPath, { force: true });
    rmSync(tempScriptPath, { force: true });
  }
})();
if (!staleOpenRerunGateReportBlockCheck.skipped) {
  assert.equal(
    staleOpenRerunGateReportBlockCheck.staleOpenReportRejected,
    true,
    "capture command script must reject an open rerun gate report when live native target probes are unavailable",
  );
  assert.equal(
    staleOpenRerunGateReportBlockCheck.stoppedBeforeDeviceEvidenceRefresh,
    true,
    "capture command script stale-open rerun gate check must stop before device evidence refresh",
  );
}
const runMutatedScriptPreflight = (mutate: (value: string) => string) => {
  const originalScriptText = readFileSync(COMMAND_SCRIPT_PATH, "utf8");
  const mutatedScriptText = mutate(originalScriptText);
  assert.notEqual(mutatedScriptText, originalScriptText, "mutated capture command script must change the generated script");
  try {
    writeFileSync(COMMAND_SCRIPT_PATH, mutatedScriptText);
    return runExecutionPreflightOnly({});
  } finally {
    writeFileSync(COMMAND_SCRIPT_PATH, originalScriptText);
  }
};
const invalidCommandCheckInputs: Array<{
  name: string;
  expectedError: string;
  mutate: (value: string) => string;
}> = [
  {
    name: "invalid embedded capture video",
    expectedError: "Capture command CAPTURE_VIDEO must be 1:",
    mutate: (value) => value.replace("CAPTURE_VIDEO=1 npm run test:native-case-evidence", "CAPTURE_VIDEO=0 npm run test:native-case-evidence"),
  },
  {
    name: "embedded validate-only in queued command",
    expectedError: "Capture command must not include CAPTURE_VALIDATE_ONLY:",
    mutate: (value) =>
      value.replace(
        "CAPTURE_LABEL=busy npm run test:native-case-evidence",
        "CAPTURE_LABEL=busy CAPTURE_VALIDATE_ONLY=1 npm run test:native-case-evidence",
      ),
  },
];
const invalidCommandChecks = invalidCommandCheckInputs.map((check) => {
  const result = runMutatedScriptPreflight(check.mutate);
  assert.notEqual(result.status, 0, `${check.name} must fail during execution preflight`);
  assert(result.stderr.includes(check.expectedError), `${check.name} must explain the invalid queued command`);
  assert(!result.stdout.includes("Native/manual capture preflight finished without executing adb capture."));
  return {
    name: check.name,
    expectedError: check.expectedError,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: outputTail(result.stdout),
    stderrTail: outputTail(result.stderr),
  };
});

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  manualPlanReport: manualPlanReportGate,
  passed: true,
  status: queueReport.status,
  rerunGate: nativeRerunGate,
  script: {
    file: path.relative(process.cwd(), COMMAND_SCRIPT_PATH),
    sha256: sha256Text(scriptText),
    executable: commandScriptExecutable,
    lineCount: scriptText.trimEnd().split(/\r?\n/).length,
    defaultMode: "dry-run",
    executionGate: "RUN_NATIVE_CAPTURE_COMMANDS=1",
    executionPreflightOnlyGate: "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1",
    perCaptureConfirmationGate: "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1",
    commandExecution: "parse command env assignments and run env ... npm run test:native-case-evidence without bash -lc",
    runtimeRerunGate: {
      report: NATIVE_TARGET_SIGNAL_REPORT_ARTIFACT,
      commandBeforeExecution: "npm run test:native-target-signal",
      field: "rerunGate.shouldRepeatBlockedNativeAttempts",
      liveSignalRecheck: "online adb device or hardware-accelerated emulator",
      behavior:
        "adb-backed capture execution reads the current native target signal report at execution time, then recheck live adb/KVM target availability before trusting an open rerun gate report",
    },
    androidSdkPathBootstrap: {
      defaultAndroidSdkRoot: SDK_ROOT,
      defaultPlatformToolsPath: PLATFORM_TOOLS_PATH,
      behavior:
        "preserve caller-provided ANDROID_SDK_ROOT/ANDROID_HOME when set, otherwise default to the local SDK and prepend platform-tools to PATH if present",
    },
    deviceEvidenceGate: "npm run test:native-device-evidence",
    deviceEvidenceReadyCheck: "docs/test-cases/native-device-evidence-report.json assessment.deviceEvidenceReady",
    rerunGate: nativeRerunGate,
    filters: ["CAPTURE_CASE_ID", "CAPTURE_LABEL_FILTER"],
    captureProvenanceChecklist: captureProvenanceChecklistLines,
  },
  caseCount: queueReport.totals.caseCount,
  commandCount: queueReport.allCaptureCommands.length,
  videoCommandCount: queueReport.allCaptureCommands.filter((command) => command.includes(" CAPTURE_VIDEO=1 ")).length,
  caseCommandCounts,
  caseResultEntryGuidance,
  resultEntryCompletionBoundary: nativeManualResultEntryCompletionBoundary,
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
  filterExamples: [
    {
      filter: "CAPTURE_CASE_ID=native-backup-import",
      expectedCommandCount: countMatchingCommands("native-backup-import"),
    },
    {
      filter: "CAPTURE_LABEL_FILTER=backup-export",
      expectedCommandCount: countMatchingCommands(undefined, "backup-export"),
    },
    {
      filter: "CAPTURE_CASE_ID=native-runtime-responsiveness CAPTURE_LABEL_FILTER=backup-export",
      expectedCommandCount: countMatchingCommands("native-runtime-responsiveness", "backup-export"),
    },
  ],
  staleSourceFilter: {
    gate: "STALE_SOURCE_ONLY=1",
    source: "native-manual-execution-queue case readyForResultEntry",
    caseIds: staleSourceRecaptureCaseIds,
    caseCount: staleSourceRecaptureCaseIds.length,
    commandCount: countStaleSourceCommands(),
    dryRunCheck: {
      env: { STALE_SOURCE_ONLY: "1" },
      exitCode: staleSourceDryRun.status,
      signal: staleSourceDryRun.signal,
      expectedMatchedCommandCount: countStaleSourceCommands(),
      matchedCommandCountReported: staleSourceDryRun.stdout.includes(`Matched command count: ${countStaleSourceCommands()}`),
      excludesNonStaleCases: !staleSourceDryRun.stdout.includes("Case: native-zoom-gesture"),
      stdoutTail: outputTail(staleSourceDryRun.stdout),
      stderrTail: outputTail(staleSourceDryRun.stderr),
    },
    executionPreflightOnlyCheck: {
      env: {
        RUN_NATIVE_CAPTURE_COMMANDS: "1",
        RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY: "1",
        STALE_SOURCE_ONLY: "1",
      },
      exitCode: staleSourceExecutionPreflightOnly.status,
      signal: staleSourceExecutionPreflightOnly.signal,
      expectedMatchedCommandCount: countStaleSourceCommands(),
      matchedCommandCountReported: staleSourceExecutionPreflightOnly.stdout.includes(
        `Matched command count: ${countStaleSourceCommands()}`,
      ),
      stoppedBeforeAdbCapture: staleSourceExecutionPreflightOnly.stdout.includes(
        "Native/manual capture preflight finished without executing adb capture.",
      ),
      stdoutTail: outputTail(staleSourceExecutionPreflightOnly.stdout),
      stderrTail: outputTail(staleSourceExecutionPreflightOnly.stderr),
    },
    invalidGateCheck: {
      env: { STALE_SOURCE_ONLY: "true" },
      expectedError: "Native/manual capture gate must be unset, 0, or 1: STALE_SOURCE_ONLY=true",
      exitCode: invalidStaleSourceGate.status,
      signal: invalidStaleSourceGate.signal,
      stdoutTail: outputTail(invalidStaleSourceGate.stdout),
      stderrTail: outputTail(invalidStaleSourceGate.stderr),
    },
  },
  rerunGateExecutionBlockCheck: rerunGateExecutionBlockCheck
    ? {
        env: rerunGateExecutionBlockCheck.env,
        exitCode: rerunGateExecutionBlockCheck.exitCode,
        signal: rerunGateExecutionBlockCheck.signal,
        stderrIncludesClosedGateReason: rerunGateExecutionBlockCheck.stderrIncludesClosedGateReason,
        stoppedBeforeDeviceEvidenceRefresh: rerunGateExecutionBlockCheck.stoppedBeforeDeviceEvidenceRefresh,
        stoppedBeforeCompletionMessage: rerunGateExecutionBlockCheck.stoppedBeforeCompletionMessage,
        stdoutTail: rerunGateExecutionBlockCheck.stdoutTail,
        stderrTail: rerunGateExecutionBlockCheck.stderrTail,
      }
    : null,
  rerunGateExecutionBlockChecks,
  staleOpenRerunGateReportBlockCheck,
  dryRunChecks,
  directExecutableDryRun: {
    name: "direct executable case and label dry run",
    command: commandScriptRelativePath,
    env: {
      CAPTURE_CASE_ID: "native-pattern-generated-grid",
      CAPTURE_LABEL_FILTER: "busy",
    },
    expectedMatchedCommandCount: 1,
    exitCode: directExecutableDryRun.status,
    signal: directExecutableDryRun.signal,
    matchedCommandCountReported: directExecutableDryRun.stdout.includes("Matched command count: 1"),
    finishedWithoutAdbCapture: directExecutableDryRun.stdout.includes("Native/manual capture command list finished"),
    stdoutTail: outputTail(directExecutableDryRun.stdout),
    stderrTail: outputTail(directExecutableDryRun.stderr),
  },
  executionPreflightOnlyChecks,
  zeroMatchDryRun: {
    env: { CAPTURE_CASE_ID: "not-a-native-manual-case" },
    exitCode: zeroMatchDryRun.status,
    signal: zeroMatchDryRun.signal,
    stdoutTail: outputTail(zeroMatchDryRun.stdout),
    stderrTail: outputTail(zeroMatchDryRun.stderr),
  },
  invalidFilterChecks,
  invalidGateChecks,
  dependentGateChecks,
  invalidCommandChecks,
  firstCommand: queueReport.allCaptureCommands[0],
  lastCommand: queueReport.allCaptureCommands[queueReport.allCaptureCommands.length - 1],
  assertions: [
    "generated shell script preserves every native/manual capture command in queue order",
    "generated shell script is written with executable permissions for direct native/manual use",
    "generated shell script can run dry-run directly through its executable entrypoint",
    "generated shell script defaults to dry-run mode unless RUN_NATIVE_CAPTURE_COMMANDS=1 is set",
    "generated shell script can filter by CAPTURE_CASE_ID or CAPTURE_LABEL_FILTER without editing commands",
    "generated shell script preflights every matched command before adb-backed execution",
    "generated shell script executes parsed capture commands directly without bash -lc",
    "generated shell script can run execution preflight without adb capture",
    "generated shell script can pause for per-capture confirmation before adb-backed execution",
    "generated shell script prints case-specific canonical notes, candidate, case readiness blocker, blocked reason, candidate validation commands, and result-entry evidence counts beside capture commands",
    "generated shell script prints adb serial, app foreground, current-screen, canonical-notes, evidence-review, and readiness guardrails before capture",
    "generated shell script bootstraps Android SDK platform-tools onto PATH before adb-backed capture",
    "generated shell script refreshes native-device-evidence and requires assessment.deviceEvidenceReady before adb-backed capture",
    "generated shell script prints the native rerun gate before dry-run or adb-backed execution",
    "generated shell script blocks direct and confirm-each adb-backed capture while the native rerun gate is closed",
    "generated shell script fails fast when filters match zero capture commands",
    "generated shell script rejects malformed CAPTURE_CASE_ID and CAPTURE_LABEL_FILTER values before command matching",
    "generated shell script rejects malformed RUN_NATIVE_CAPTURE_* gate values before command matching",
    "generated shell script requires RUN_NATIVE_CAPTURE_COMMANDS=1 before preflight-only or per-capture confirmation gates",
    "generated shell script rejects invalid queued CAPTURE_VIDEO and embedded CAPTURE_VALIDATE_ONLY before adb-backed capture",
    "generated shell script keeps manual-native-results.json and completion-evidence boundaries explicit",
    "generated shell script preserves required CAPTURE_VIDEO=1 commands",
  ],
  limitation:
    "This verifier writes a dry-run-gated shell helper for later device execution. It does not execute adb capture, native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows; it does not edit manual-native-results.json; and it must not be treated as completion evidence.",
};

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Native manual capture command script generated: ${queueReport.allCaptureCommands.length} commands in ${path.relative(
    process.cwd(),
    COMMAND_SCRIPT_PATH,
  )}.`,
);
