import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { acquireNativeManualMutationLock } from "./nativeManualMutationLock";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type NegativeCase = {
  id: string;
  mutatedArtifact: string;
  expectedFailure: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdoutTail: string[];
  stderrTail: string[];
  passed: boolean;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-session-preflight-negative-report.json");
const SESSION_SCRIPT = path.join(ARTIFACT_DIR, "native-manual-device-session.sh");
const SESSION_SCRIPT_REPORT = path.join(ARTIFACT_DIR, "native-manual-session-script-report.json");
const NEXT_ACTIONS_REPORT = path.join(ARTIFACT_DIR, "native-manual-next-actions-report.json");
const FIXTURE_STAGING_REPORT = path.join(ARTIFACT_DIR, "native-fixture-staging-report.json");
const APP_LAUNCH_PREP_REPORT = path.join(ARTIFACT_DIR, "native-app-launch-prep-report.json");
const DEVICE_EVIDENCE_REPORT = path.join(ARTIFACT_DIR, "native-device-evidence-report.json");
const DIRECT_BUILD_REPORT = path.join(ARTIFACT_DIR, "native-direct-build-attempt-report.json");
const CLEAN_STATE_REPORT = path.join(ARTIFACT_DIR, "native-manual-clean-state-report.json");
const PREFLIGHT_REPORT = path.join(ARTIFACT_DIR, "native-manual-session-preflight-report.json");
const MANUAL_PLAN_REPORT = path.join(ARTIFACT_DIR, "manual-native-plan-report.json");
const DEFAULT_CANDIDATE = path.join(process.cwd(), nativeManualResultArtifacts.completedCandidate);
const releaseMutationLock = acquireNativeManualMutationLock("verify-native-manual-session-preflight-negative");
const sourceSnapshotPaths = [
  "scripts/verify-native-manual-session-preflight-negative.ts",
  "scripts/nativeManualMutationLock.ts",
  "scripts/verify-native-manual-session-preflight.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "scripts/stableGeneratedReport.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "package.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-manual-device-session.sh",
  "docs/test-cases/native-manual-session-script-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-fixture-staging-report.json",
  "docs/test-cases/native-app-launch-prep-report.json",
  "docs/test-cases/native-device-evidence-report.json",
  "docs/test-cases/native-direct-build-attempt-report.json",
  "docs/test-cases/native-manual-clean-state-report.json",
  "docs/test-cases/native-manual-session-preflight-report.json",
] as const;
const assertions = [
  "session preflight negative verifier rejects a mutated RUN_NATIVE_SESSION gate",
  "session preflight negative verifier rejects an ungated generated session shell",
  "session preflight negative verifier rejects a generated session shell without finalization candidate gating",
  "session preflight negative verifier rejects a generated session shell without forbidden finalization candidate path gating",
  "session preflight negative verifier rejects a stale next-actions session command sequence",
  "session preflight negative verifier rejects a stale session app source fingerprint",
  "session preflight negative verifier rejects a stale direct-build APK app source fingerprint",
  "session preflight negative verifier rejects a stale device-evidence app source fingerprint",
  "session preflight negative verifier rejects a stale manual plan report app source fingerprint",
  "session preflight negative verifier rejects stale fixture hashes",
  "session preflight negative verifier rejects a dirty completed-candidate clean-state report",
  "session preflight negative verifier rejects an accidentally created default completed-candidate file",
  "session preflight negative verifier restores every mutated dependency report and generated shell",
  "session preflight negative verifier refreshes the normal no-device preflight report after negative cases",
  "session preflight negative verifier does not create native/manual completion evidence",
] as const;

const tail = (text: string, lines = 24) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const sha256Path = (filePath: string) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
const sha256File = (relativePath: string) => sha256Path(path.join(process.cwd(), relativePath));
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const writeJson = (filePath: string, value: unknown) => writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const originalTexts = {
  sessionScript: readFileSync(SESSION_SCRIPT, "utf8"),
  sessionScriptReport: readFileSync(SESSION_SCRIPT_REPORT, "utf8"),
  nextActionsReport: readFileSync(NEXT_ACTIONS_REPORT, "utf8"),
  fixtureStagingReport: readFileSync(FIXTURE_STAGING_REPORT, "utf8"),
  appLaunchPrepReport: readFileSync(APP_LAUNCH_PREP_REPORT, "utf8"),
  deviceEvidenceReport: readFileSync(DEVICE_EVIDENCE_REPORT, "utf8"),
  directBuildReport: readFileSync(DIRECT_BUILD_REPORT, "utf8"),
  cleanStateReport: readFileSync(CLEAN_STATE_REPORT, "utf8"),
  preflightReport: readFileSync(PREFLIGHT_REPORT, "utf8"),
  manualPlanReport: readFileSync(MANUAL_PLAN_REPORT, "utf8"),
};
const originalHashes = {
  sessionScript: sha256Path(SESSION_SCRIPT),
  sessionScriptReport: sha256Path(SESSION_SCRIPT_REPORT),
  nextActionsReport: sha256Path(NEXT_ACTIONS_REPORT),
  fixtureStagingReport: sha256Path(FIXTURE_STAGING_REPORT),
  appLaunchPrepReport: sha256Path(APP_LAUNCH_PREP_REPORT),
  deviceEvidenceReport: sha256Path(DEVICE_EVIDENCE_REPORT),
  directBuildReport: sha256Path(DIRECT_BUILD_REPORT),
  cleanStateReport: sha256Path(CLEAN_STATE_REPORT),
  preflightReport: sha256Path(PREFLIGHT_REPORT),
  manualPlanReport: sha256Path(MANUAL_PLAN_REPORT),
};

const restoreInputs = () => {
  writeFileSync(SESSION_SCRIPT, originalTexts.sessionScript);
  writeFileSync(SESSION_SCRIPT_REPORT, originalTexts.sessionScriptReport);
  writeFileSync(NEXT_ACTIONS_REPORT, originalTexts.nextActionsReport);
  writeFileSync(FIXTURE_STAGING_REPORT, originalTexts.fixtureStagingReport);
  writeFileSync(APP_LAUNCH_PREP_REPORT, originalTexts.appLaunchPrepReport);
  writeFileSync(DEVICE_EVIDENCE_REPORT, originalTexts.deviceEvidenceReport);
  writeFileSync(DIRECT_BUILD_REPORT, originalTexts.directBuildReport);
  writeFileSync(CLEAN_STATE_REPORT, originalTexts.cleanStateReport);
  writeFileSync(PREFLIGHT_REPORT, originalTexts.preflightReport);
  writeFileSync(MANUAL_PLAN_REPORT, originalTexts.manualPlanReport);
  rmSync(DEFAULT_CANDIDATE, { force: true });
};
const runPreflight = () =>
  spawnSync("npm", ["run", "test:native-manual-session-preflight"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30000,
  });
const runNegativeCase = (
  id: string,
  mutatedArtifact: string,
  expectedFailure: string,
  mutate: () => void,
): NegativeCase => {
  restoreInputs();
  mutate();
  const result = runPreflight();
  const stderrTail = tail(result.stderr);
  const stdoutTail = tail(result.stdout);
  const passed =
    result.status !== 0 &&
    result.signal === null &&
    (result.stderr.includes(expectedFailure) || result.stdout.includes(expectedFailure));
  assert(passed, `${id} must fail with expected preflight rejection: ${expectedFailure}`);
  return {
    id,
    mutatedArtifact,
    expectedFailure,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail,
    stderrTail,
    passed,
  };
};

const negativeCases: NegativeCase[] = [];
try {
  negativeCases.push(
    runNegativeCase(
      "reject-mutated-session-execution-gate",
      "docs/test-cases/native-manual-session-script-report.json",
      "session preflight requires session script execution gate to remain RUN_NATIVE_SESSION=1",
      () => {
        const report = readJson<any>(SESSION_SCRIPT_REPORT);
        report.script.executionGate = "RUN_NATIVE_SESSION=0";
        writeJson(SESSION_SCRIPT_REPORT, report);
        const nextActionsReport = readJson<any>(NEXT_ACTIONS_REPORT);
        nextActionsReport.recommendedSession.helper.executionGate = "RUN_NATIVE_SESSION=0";
        writeJson(NEXT_ACTIONS_REPORT, nextActionsReport);
      },
    ),
  );

  negativeCases.push(
    runNegativeCase(
      "reject-ungated-session-shell-capture",
      "docs/test-cases/native-manual-device-session.sh",
      "session shell must keep capture execution phases behind RUN_NATIVE_SESSION and finalization behind MANUAL_NATIVE_RESULTS_PATH",
      () => {
        const script = readFileSync(SESSION_SCRIPT, "utf8");
        assert(
          script.includes("run_command 'RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1"),
          "session shell must contain gated capture preflight command before mutation",
        );
        const mutatedScript = script.replace(
          "run_command 'RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 bash docs/test-cases/native-manual-capture-commands.sh'",
          "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 bash 'docs/test-cases/native-manual-capture-commands.sh'",
        );
        writeFileSync(SESSION_SCRIPT, mutatedScript);
        const report = readJson<any>(SESSION_SCRIPT_REPORT);
        report.script.sha256 = createHash("sha256").update(mutatedScript).digest("hex");
        report.script.lineCount = mutatedScript.split(/\r?\n/).length;
        writeJson(SESSION_SCRIPT_REPORT, report);
      },
    ),
  );

  negativeCases.push(
    runNegativeCase(
      "reject-ungated-session-shell-finalize",
      "docs/test-cases/native-manual-device-session.sh",
      "session shell must keep capture execution phases behind RUN_NATIVE_SESSION and finalization behind MANUAL_NATIVE_RESULTS_PATH",
      () => {
        const script = readFileSync(SESSION_SCRIPT, "utf8");
        assert(
          script.includes("require_finalization_candidate") && script.includes("Set MANUAL_NATIVE_RESULTS_PATH"),
          "session shell must contain finalization candidate gate before mutation",
        );
        const mutatedScript = script
          .replace(/  require_finalization_candidate\n/, "")
          .replace(/  if \[\[ -z "\$\{MANUAL_NATIVE_RESULTS_PATH:-\}" \]\]; then\n    echo "Set MANUAL_NATIVE_RESULTS_PATH to the completed native\/manual result candidate before finalization\." >&2\n    return 1\n  fi\n/g, "");
        writeFileSync(SESSION_SCRIPT, mutatedScript);
        const report = readJson<any>(SESSION_SCRIPT_REPORT);
        report.script.sha256 = createHash("sha256").update(mutatedScript).digest("hex");
        report.script.lineCount = mutatedScript.split(/\r?\n/).length;
        writeJson(SESSION_SCRIPT_REPORT, report);
      },
    ),
  );

  negativeCases.push(
    runNegativeCase(
      "reject-session-shell-without-forbidden-finalization-candidate-gate",
      "docs/test-cases/native-manual-device-session.sh",
      "session shell must keep capture execution phases behind RUN_NATIVE_SESSION and finalization behind MANUAL_NATIVE_RESULTS_PATH",
      () => {
        const script = readFileSync(SESSION_SCRIPT, "utf8");
        assert(
          script.includes("reject_forbidden_finalization_candidate") &&
            script.includes("MANUAL_NATIVE_RESULTS_PATH must point to a separate completed candidate"),
          "session shell must contain forbidden finalization candidate path gate before mutation",
        );
        const mutatedScript = script
          .replace(/  reject_forbidden_finalization_candidate "\$MANUAL_NATIVE_RESULTS_PATH"\n/g, "")
          .replace(/reject_forbidden_finalization_candidate\(\) \{\n[\s\S]*?\n\}\n\n/, "");
        writeFileSync(SESSION_SCRIPT, mutatedScript);
        const report = readJson<any>(SESSION_SCRIPT_REPORT);
        report.script.sha256 = createHash("sha256").update(mutatedScript).digest("hex");
        report.script.lineCount = mutatedScript.split(/\r?\n/).length;
        writeJson(SESSION_SCRIPT_REPORT, report);
      },
    ),
  );

  negativeCases.push(
    runNegativeCase(
      "reject-stale-next-actions-session-sequence",
      "docs/test-cases/native-manual-next-actions-report.json",
      "session preflight requires next-actions to expose the phase-by-phase connected-device, candidate initialization, and completion audit sequence",
      () => {
        const report = readJson<any>(NEXT_ACTIONS_REPORT);
        assert(
          Array.isArray(report.recommendedSession?.recommendedConnectedDeviceSequence),
          "next-actions report must contain recommended session sequence before mutation",
        );
        report.recommendedSession.recommendedConnectedDeviceSequence =
          report.recommendedSession.recommendedConnectedDeviceSequence.filter(
            (command: string) => !command.includes("capture-preflight"),
          );
        writeJson(NEXT_ACTIONS_REPORT, report);
      },
    ),
  );

  negativeCases.push(
    runNegativeCase(
      "reject-stale-session-app-source-fingerprint",
      "docs/test-cases/native-manual-session-script-report.json",
      "session preflight requires session script app source fingerprint to match manual plan report",
      () => {
        const report = readJson<any>(SESSION_SCRIPT_REPORT);
        assert(
          /^[a-f0-9]{64}$/.test(report.script?.appSourceFingerprint?.value ?? ""),
          "session script report must contain app source fingerprint before mutation",
        );
        report.script.appSourceFingerprint.value = "0".repeat(64);
        writeJson(SESSION_SCRIPT_REPORT, report);
      },
    ),
  );

  negativeCases.push(
    runNegativeCase(
      "reject-stale-direct-build-apk-source-fingerprint",
      "docs/test-cases/native-direct-build-attempt-report.json",
      "direct build APK rebuild flag must follow debug/release source freshness",
      () => {
        const report = readJson<any>(DIRECT_BUILD_REPORT);
        assert(
          typeof report.appSourceFreshness?.rebuildRequired === "boolean",
          "direct build report must contain APK source freshness before mutation",
        );
        report.appSourceFreshness.rebuildRequired = !(
          !report.appSourceFreshness.debugApkMatchesCurrentSource || !report.appSourceFreshness.releaseApkMatchesCurrentSource
        );
        writeJson(DIRECT_BUILD_REPORT, report);
      },
    ),
  );

  negativeCases.push(
    runNegativeCase(
      "reject-stale-device-evidence-source-fingerprint",
      "docs/test-cases/native-device-evidence-report.json",
      "session preflight requires device evidence app source fingerprint to match manual plan report",
      () => {
        const report = readJson<any>(DEVICE_EVIDENCE_REPORT);
        assert(
          /^[a-f0-9]{64}$/.test(report.appSourceFingerprint?.value ?? ""),
          "device evidence report must contain app source fingerprint before mutation",
        );
        report.appSourceFingerprint.value = "0".repeat(64);
        writeJson(DEVICE_EVIDENCE_REPORT, report);
      },
    ),
  );

  negativeCases.push(
    runNegativeCase(
      "reject-stale-manual-plan-report-source-fingerprint",
      "docs/test-cases/manual-native-plan-report.json",
      "session preflight requires manual-native-plan-report.json app source fingerprint to match current app source before device execution",
      () => {
        const report = readJson<any>(MANUAL_PLAN_REPORT);
        assert(
          /^[a-f0-9]{64}$/.test(report.appSourceFingerprint?.value ?? ""),
          "manual plan report must contain app source fingerprint before mutation",
        );
        report.appSourceFingerprint.value = "0".repeat(64);
        writeJson(MANUAL_PLAN_REPORT, report);
      },
    ),
  );

  negativeCases.push(
    runNegativeCase(
      "reject-stale-fixture-hash",
      "docs/test-cases/native-fixture-staging-report.json",
      "local fixture inputs must match the fixture staging report",
      () => {
        const report = readJson<any>(FIXTURE_STAGING_REPORT);
        assert(report.localFixtures.length > 0, "fixture staging report must contain local fixtures");
        report.localFixtures[0].sha256 = "0".repeat(64);
        writeJson(FIXTURE_STAGING_REPORT, report);
      },
    ),
  );

  negativeCases.push(
    runNegativeCase(
      "reject-dirty-clean-state-report",
      "docs/test-cases/native-manual-clean-state-report.json",
      "session preflight result-entry default candidate state must match clean-state report",
      () => {
        const report = readJson<any>(CLEAN_STATE_REPORT);
        report.defaultCandidate.exists = true;
        writeJson(CLEAN_STATE_REPORT, report);
      },
    ),
  );

  negativeCases.push(
    runNegativeCase(
      "reject-created-default-candidate-file",
      nativeManualResultArtifacts.completedCandidate,
      "default completed candidate file must remain absent until real execution",
      () => {
        assert(!existsSync(DEFAULT_CANDIDATE), "default candidate must be absent before mutation");
        writeFileSync(DEFAULT_CANDIDATE, "{}\n");
      },
    ),
  );
} finally {
  restoreInputs();
}

assert.deepEqual(
  {
    sessionScript: sha256Path(SESSION_SCRIPT),
    sessionScriptReport: sha256Path(SESSION_SCRIPT_REPORT),
    nextActionsReport: sha256Path(NEXT_ACTIONS_REPORT),
    fixtureStagingReport: sha256Path(FIXTURE_STAGING_REPORT),
    appLaunchPrepReport: sha256Path(APP_LAUNCH_PREP_REPORT),
    deviceEvidenceReport: sha256Path(DEVICE_EVIDENCE_REPORT),
    directBuildReport: sha256Path(DIRECT_BUILD_REPORT),
    cleanStateReport: sha256Path(CLEAN_STATE_REPORT),
    manualPlanReport: sha256Path(MANUAL_PLAN_REPORT),
    defaultCandidateAbsent: !existsSync(DEFAULT_CANDIDATE),
  },
  {
    sessionScript: originalHashes.sessionScript,
    sessionScriptReport: originalHashes.sessionScriptReport,
    nextActionsReport: originalHashes.nextActionsReport,
    fixtureStagingReport: originalHashes.fixtureStagingReport,
    appLaunchPrepReport: originalHashes.appLaunchPrepReport,
    deviceEvidenceReport: originalHashes.deviceEvidenceReport,
    directBuildReport: originalHashes.directBuildReport,
    cleanStateReport: originalHashes.cleanStateReport,
    manualPlanReport: originalHashes.manualPlanReport,
    defaultCandidateAbsent: true,
  },
  "session preflight negative verifier must restore mutated dependency reports, generated shell, and default candidate state",
);

const positiveReset = runPreflight();
assert.equal(positiveReset.status, 0, `session preflight reset must pass after negative cases:\n${positiveReset.stderr}`);
assert.equal(positiveReset.signal, null, "session preflight reset must exit without a signal");
const finalPreflight = readJson<{ passed: boolean; status: string; manualCasesStillRequired: boolean }>(PREFLIGHT_REPORT);
assert.equal(finalPreflight.passed, true, "session preflight reset report must pass");
assert(
  [
    "blocked_stale_apk_source",
    "blocked_no_adb_device",
    "device_connected_prepare_required",
    "ready_for_native_manual_capture",
  ].includes(finalPreflight.status),
  "session preflight reset must preserve the current APK-source blocker, native target blocker, prepare-required state, or ready-for-capture gate",
);
assert.equal(finalPreflight.manualCasesStillRequired, true, "session preflight reset must keep manual cases required");

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  caseCount: negativeCases.length,
  cases: negativeCases,
  restored: {
    sessionScript: sha256Path(SESSION_SCRIPT) === originalHashes.sessionScript,
    sessionScriptReport: sha256Path(SESSION_SCRIPT_REPORT) === originalHashes.sessionScriptReport,
    nextActionsReport: sha256Path(NEXT_ACTIONS_REPORT) === originalHashes.nextActionsReport,
    fixtureStagingReport: sha256Path(FIXTURE_STAGING_REPORT) === originalHashes.fixtureStagingReport,
    appLaunchPrepReport: sha256Path(APP_LAUNCH_PREP_REPORT) === originalHashes.appLaunchPrepReport,
    deviceEvidenceReport: sha256Path(DEVICE_EVIDENCE_REPORT) === originalHashes.deviceEvidenceReport,
    directBuildReport: sha256Path(DIRECT_BUILD_REPORT) === originalHashes.directBuildReport,
    cleanStateReport: sha256Path(CLEAN_STATE_REPORT) === originalHashes.cleanStateReport,
    manualPlanReport: sha256Path(MANUAL_PLAN_REPORT) === originalHashes.manualPlanReport,
    defaultCandidateAbsent: !existsSync(DEFAULT_CANDIDATE),
  },
  finalPreflight: {
    exitCode: positiveReset.status,
    status: finalPreflight.status,
    manualCasesStillRequired: finalPreflight.manualCasesStillRequired,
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
    blockedUntil: "native-target-signal",
  },
  assertions,
  limitation:
    "This negative verifier mutates only temporary in-place report contents, restores them, and confirms the native/manual session preflight rejects unsafe inputs. It does not execute preparation, adb capture, native picker, document-picker, share-sheet, gesture, responsiveness, visual-review, result application, or native/manual completion workflows, and it must not be treated as completion evidence.",
};

assert.equal(report.passed, true, "session preflight negative report must pass");
assert.equal(
  report.caseCount,
  assertions.filter((assertion) => assertion.startsWith("session preflight negative verifier rejects ")).length,
  "session preflight negative verifier must cover every planned negative case",
);
assert.deepEqual(
  report.cases.map((negativeCase) => negativeCase.passed),
  Array.from({ length: report.caseCount }, () => true),
  "session preflight negative cases must all pass",
);
assert.deepEqual(
  report.restored,
  {
    sessionScript: true,
    sessionScriptReport: true,
    nextActionsReport: true,
    fixtureStagingReport: true,
    appLaunchPrepReport: true,
    deviceEvidenceReport: true,
    directBuildReport: true,
    cleanStateReport: true,
    manualPlanReport: true,
    defaultCandidateAbsent: true,
  },
  "session preflight negative verifier must restore dependency reports and generated shell",
);
assert(
  /does not execute preparation/.test(report.limitation) &&
    /does not execute.*capture/.test(report.limitation) &&
    /does not execute.*result application/.test(report.limitation) &&
    /must not be treated as completion evidence/.test(report.limitation),
  "session preflight negative limitation must keep execution and completion boundaries explicit",
);
assert.deepEqual(
  report.completionBoundary,
  {
    isCompletionEvidence: false,
    resultEntryAidOnly: false,
    connectsToDevice: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil: "native-target-signal",
  },
  "session preflight negative report must expose a structured non-completion boundary",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native manual session preflight negative verification passed: ${negativeCases.length} rejected inputs.`);
