import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

type CompletionAuditReport = {
  completionAchieved: boolean;
  blockerCount: number;
  sourceSnapshotMismatches: number;
  completionClaimMismatches: number;
};

type NativeTargetSignalReport = {
  status: string;
  rerunGate: {
    shouldRepeatBlockedNativeAttempts: boolean;
  };
  observedSignals: {
    onlineAdbDeviceCount: number;
    devKvmExists: boolean;
    localTargetSignalAvailable: boolean;
  };
};

type NativeManualExecutionQueueReport = {
  captureEvidenceManifestSummary: {
    commandCount: number;
    readyCommandCount: number;
    notReadyCommandCount: number;
    missingArtifactCount: number;
    invalidArtifactCount: number;
    allCommandsReady: boolean;
  };
};

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const nativeTargetWaitVerifier = {
  afterScript: "test:native-target-signal",
  command: npmCommand,
  args: ["run", "test:native-target-wait"],
  report: "docs/test-cases/native-target-wait-report.json",
} as const;

// Some guardrail verifiers intentionally reset upstream reports while testing
// rejected candidates. Run those first, then rebuild every downstream snapshot.
const guardrailCommands = [
  "test:manual-plan",
  "test:native-result-draft",
  "test:manual-plan",
  "test:native-unblocker",
  "test:native-manual-execution-queue",
  "test:native-result-candidate-init-verify",
  "test:native-result-readiness",
  "test:native-result-readiness-negative",
  "test:native-result-apply",
  "test:native-result-apply-negative",
] as const;

// Keep producer reports before their sourceSnapshot consumers. The guardrail
// phase refreshes manual-plan first so result-draft can run; the final phase
// then lets result-draft settle the template before rebuilding manual-plan.
const finalSnapshotCommands = [
  "test:native-result-draft",
  "test:manual-plan",
  "test:native-direct-build-attempt",
  "test:native-launch-attempt",
  "test:native-unblocker",
  "test:native-target-signal",
  "test:native-fixture-staging",
  "test:native-app-launch-prep",
  "test:native-case-evidence",
  "test:native-manual-evidence-gaps",
  "test:native-manual-execution-queue",
  "test:native-device-evidence",
  "test:native-manual-capture-commands",
  "test:native-case-evidence-negative",
  "test:native-case-evidence-queue-preflight",
  "test:native-notes-templates",
  "test:native-result-candidate-init-verify",
  "test:native-result-readiness",
  "test:native-result-apply",
  "test:native-manual-clean-state",
  // clean-state feeds next-actions and result-entry, which feed session script,
  // which feeds preflight, which feeds handoff.
  "test:native-manual-next-actions",
  "test:native-manual-result-entry-checklist",
  "test:native-manual-session-script",
  "test:native-manual-session-preflight",
  "test:native-manual-session-preflight-negative",
  "test:native-readiness",
  "test:native-manual-runbook",
  "test:native-manual-handoff",
  "test:native-manual-execution-queue-negative",
  "test:web-run-report",
  "test:local-audit",
] as const;

// local-audit intentionally regenerates several native/manual reports. Settle
// the reports that snapshot those regenerated artifacts before the final audit.
const postLocalSnapshotCommands = [
  "test:native-case-evidence",
  "test:native-case-evidence-negative",
  "test:native-device-evidence",
  "test:native-manual-evidence-gaps",
  "test:native-manual-capture-commands",
  "test:native-case-evidence-queue-preflight",
  "test:native-notes-templates",
  "test:native-manual-next-actions",
  "test:native-manual-result-entry-checklist",
  "test:native-manual-session-script",
  "test:native-manual-session-preflight",
  "test:native-manual-session-preflight-negative",
  "test:native-readiness",
  "test:native-manual-runbook",
  "test:native-manual-handoff",
  "test:native-target-handoff-consistency",
  "test:native-manual-execution-queue-negative",
  "test:native-manual-blocker-action-matrix",
  "test:completion-traceability",
  "test:test-evidence-integrity",
  "test:completion-audit",
] as const;

const readJson = <T>(relativePath: string): T =>
  JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;

const startedAt = Date.now();

const commands = [...guardrailCommands, ...finalSnapshotCommands, ...postLocalSnapshotCommands] as const;

for (const scriptName of commands) {
  console.log(`\n> npm run ${scriptName}`);
  const result = spawnSync(npmCommand, ["run", scriptName], {
    cwd: process.cwd(),
    env: process.env,
    stdio: "inherit",
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }

  if (scriptName === nativeTargetWaitVerifier.afterScript) {
    console.log(`\n> ${nativeTargetWaitVerifier.command} ${nativeTargetWaitVerifier.args.join(" ")}`);
    const waitVerifierResult = spawnSync(nativeTargetWaitVerifier.command, nativeTargetWaitVerifier.args, {
      cwd: process.cwd(),
      env: process.env,
      stdio: "inherit",
    });

    if (waitVerifierResult.error) {
      throw waitVerifierResult.error;
    }

    if (waitVerifierResult.status !== 0) {
      process.exit(waitVerifierResult.status ?? 1);
    }
  }
}

const completionAudit = readJson<CompletionAuditReport>("docs/test-cases/completion-audit-report.json");
const targetSignal = readJson<NativeTargetSignalReport>("docs/test-cases/native-target-signal-report.json");
const executionQueue = readJson<NativeManualExecutionQueueReport>(
  "docs/test-cases/native-manual-execution-queue-report.json",
);
const elapsedSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);

console.log("\nNative/manual audit evidence refresh complete.");
console.log(
  JSON.stringify(
    {
      elapsedSeconds,
      completionAchieved: completionAudit.completionAchieved,
      blockerCount: completionAudit.blockerCount,
      sourceSnapshotMismatches: completionAudit.sourceSnapshotMismatches,
      completionClaimMismatches: completionAudit.completionClaimMismatches,
      nativeTargetStatus: targetSignal.status,
      shouldRepeatBlockedNativeAttempts: targetSignal.rerunGate.shouldRepeatBlockedNativeAttempts,
      onlineAdbDeviceCount: targetSignal.observedSignals.onlineAdbDeviceCount,
      devKvmExists: targetSignal.observedSignals.devKvmExists,
      localTargetSignalAvailable: targetSignal.observedSignals.localTargetSignalAvailable,
      captureEvidenceManifestSummary: executionQueue.captureEvidenceManifestSummary,
    },
    null,
    2,
  ),
);
