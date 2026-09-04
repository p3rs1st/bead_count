import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as ts from "typescript";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type PackageJson = {
  scripts: Record<string, string>;
};

type CompletionBoundary = {
  isCompletionEvidence: boolean;
  refreshOrchestrationOnly: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  clearsCompletionAuditBlockers: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-manual-audit-refresh-report.json");
const REFRESH_SCRIPT = "scripts/refresh-native-manual-audit-evidence.ts";
const sourceSnapshotPaths = [
  "scripts/verify-native-manual-audit-refresh.ts",
  "scripts/stableGeneratedReport.ts",
  REFRESH_SCRIPT,
] as const;

const sha256RepoFile = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256RepoFile(relativePath),
  }));
const unique = <T>(values: readonly T[]) => Array.from(new Set(values));

const refreshSource = readText(REFRESH_SCRIPT);
const packageJson = JSON.parse(readText("package.json")) as PackageJson;
const sourceFile = ts.createSourceFile(REFRESH_SCRIPT, refreshSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const canonicalConnectedDevicePrefix = [
  "native-target-wait",
  "test:native-target-signal",
  "test:native-unblocker",
  "test:native-target-signal",
  "test:native-manual-session-script",
  "native-manual-post-signal-check",
] as const;
const openGateConnectedDevicePrefix = [
  "test:native-unblocker",
  "test:native-target-signal",
  "test:native-manual-session-script",
  "native-manual-post-signal-check",
] as const;
const connectedDeviceSequenceArtifacts = [
  "docs/test-cases/native-target-gate.md",
  "docs/test-cases/native-target-signal.md",
  "docs/test-cases/native-manual-runbook.md",
  "docs/test-cases/native-manual-handoff.md",
  "docs/test-cases/native-manual-device-session.sh",
  "docs/test-cases/completion-audit-summary.md",
] as const;

const assertOrderedTokens = (label: string, text: string, tokens: readonly string[]) => {
  let cursor = -1;
  for (const token of tokens) {
    const nextIndex = text.indexOf(token, cursor + 1);
    assert(nextIndex > cursor, `${label} must preserve connected-device token order and duplicates: ${token}`);
    cursor = nextIndex;
  }
};

const readStringArrayConst = (name: string) => {
  let values: string[] | undefined;

  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer &&
      ts.isAsExpression(node.initializer) &&
      ts.isArrayLiteralExpression(node.initializer.expression)
    ) {
      values = node.initializer.expression.elements.map((element) => {
        assert(ts.isStringLiteral(element), `${name} must contain only string literal npm script names`);
        return element.text;
      });
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  assert(values, `${name} const array is missing`);
  return values;
};

const guardrailCommands = readStringArrayConst("guardrailCommands");
const finalSnapshotCommands = readStringArrayConst("finalSnapshotCommands");
const postLocalSnapshotCommands = readStringArrayConst("postLocalSnapshotCommands");
const allCommands = [...guardrailCommands, ...finalSnapshotCommands, ...postLocalSnapshotCommands];
const completionBoundary: CompletionBoundary = {
  isCompletionEvidence: false,
  refreshOrchestrationOnly: true,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  clearsCompletionAuditBlockers: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "A real device or stable simulator target signal is available, native/manual picker, share-sheet, gesture, responsiveness, and visual-review cases run, results are applied from a readiness-accepted completed candidate, and completion audit has zero blockers.",
};
const indexInFinal = (scriptName: string) => finalSnapshotCommands.indexOf(scriptName);
const assertBeforeInFinal = (producer: string, consumer: string) => {
  assert(indexInFinal(producer) >= 0, `${producer} must be present in final snapshot commands`);
  assert(indexInFinal(consumer) >= 0, `${consumer} must be present in final snapshot commands`);
  assert(indexInFinal(producer) < indexInFinal(consumer), `${producer} must run before ${consumer}`);
};
const indexInPostLocal = (scriptName: string) => postLocalSnapshotCommands.indexOf(scriptName);
const assertBeforeInPostLocal = (producer: string, consumer: string) => {
  assert(indexInPostLocal(producer) >= 0, `${producer} must be present in post-local snapshot commands`);
  assert(indexInPostLocal(consumer) >= 0, `${consumer} must be present in post-local snapshot commands`);
  assert(indexInPostLocal(producer) < indexInPostLocal(consumer), `${producer} must run before ${consumer} after local audit`);
};

assert.equal(
  postLocalSnapshotCommands[postLocalSnapshotCommands.length - 1],
  "test:completion-audit",
  "completion audit must be the final refresh step",
);
assert.equal(
  finalSnapshotCommands[finalSnapshotCommands.length - 1],
  "test:local-audit",
  "local audit must be refreshed before post-local sourceSnapshot settling",
);
assert.equal(
  finalSnapshotCommands[finalSnapshotCommands.length - 2],
  "test:web-run-report",
  "Web UI run report must be refreshed before local and completion audits",
);
assert(postLocalSnapshotCommands.length > 1, "post-local snapshot settling commands must run before completion audit");
assert(
  !finalSnapshotCommands.includes("test:completion-audit"),
  "completion audit must run after post-local sourceSnapshot consumers are rebuilt",
);
assert(guardrailCommands.includes("test:native-result-readiness-negative"), "readiness negative guardrail must run before final rebuild");
assert(guardrailCommands.includes("test:native-result-apply-negative"), "apply negative guardrail must run before final rebuild");
assert(
  !finalSnapshotCommands.includes("test:native-result-readiness-negative"),
  "readiness negative must not run after final sourceSnapshot consumers are rebuilt",
);
assert(
  !finalSnapshotCommands.includes("test:native-result-apply-negative"),
  "apply negative must not run after final sourceSnapshot consumers are rebuilt",
);
assertBeforeInFinal("test:native-result-draft", "test:manual-plan");
assertBeforeInFinal("test:manual-plan", "test:native-case-evidence");
assertBeforeInFinal("test:native-result-draft", "test:native-manual-execution-queue");
assertBeforeInFinal("test:native-launch-attempt", "test:native-unblocker");
assertBeforeInFinal("test:native-unblocker", "test:native-target-signal");
assertBeforeInFinal("test:native-unblocker", "test:native-fixture-staging");
assertBeforeInFinal("test:native-unblocker", "test:native-app-launch-prep");
assertBeforeInFinal("test:native-unblocker", "test:native-case-evidence");
assertBeforeInFinal("test:native-target-signal", "test:native-case-evidence");
assertBeforeInFinal("test:native-unblocker", "test:native-manual-execution-queue");
assertBeforeInFinal("test:native-case-evidence", "test:native-manual-evidence-gaps");
assertBeforeInFinal("test:native-target-signal", "test:native-device-evidence");
assertBeforeInFinal("test:native-case-evidence", "test:native-device-evidence");
assertBeforeInFinal("test:native-manual-execution-queue", "test:native-device-evidence");
assertBeforeInFinal("test:native-manual-execution-queue", "test:native-manual-capture-commands");
assertBeforeInFinal("test:native-unblocker", "test:native-manual-capture-commands");
assertBeforeInFinal("test:native-case-evidence", "test:native-case-evidence-negative");
assertBeforeInFinal("test:native-manual-execution-queue", "test:native-case-evidence-queue-preflight");
assertBeforeInFinal("test:native-case-evidence", "test:native-case-evidence-queue-preflight");
assertBeforeInFinal("test:native-manual-execution-queue", "test:native-notes-templates");
assertBeforeInFinal("test:native-case-evidence", "test:native-notes-templates");
assertBeforeInFinal("test:native-manual-execution-queue", "test:native-result-candidate-init-verify");
assertBeforeInFinal("test:native-manual-execution-queue", "test:native-result-readiness");
assertBeforeInFinal("test:native-manual-execution-queue", "test:native-readiness");
assertBeforeInFinal("test:native-manual-clean-state", "test:native-manual-next-actions");
assertBeforeInFinal("test:native-manual-execution-queue", "test:native-manual-next-actions");
assertBeforeInFinal("test:native-target-signal", "test:native-manual-next-actions");
assertBeforeInFinal("test:native-manual-next-actions", "test:native-manual-result-entry-checklist");
assertBeforeInFinal("test:native-manual-execution-queue", "test:native-manual-result-entry-checklist");
assertBeforeInFinal("test:native-manual-result-entry-checklist", "test:native-manual-session-script");
assertBeforeInFinal("test:native-manual-session-script", "test:native-manual-session-preflight");
assertBeforeInFinal("test:native-manual-session-preflight", "test:native-manual-handoff");
assertBeforeInFinal("test:native-manual-execution-queue", "test:native-manual-handoff");
assertBeforeInFinal("test:native-manual-handoff", "test:native-manual-execution-queue-negative");
assertBeforeInFinal("test:native-manual-execution-queue-negative", "test:web-run-report");
assertBeforeInFinal("test:web-run-report", "test:local-audit");
assertBeforeInPostLocal("test:native-device-evidence", "test:native-manual-next-actions");
assertBeforeInPostLocal("test:native-case-evidence", "test:native-case-evidence-negative");
assertBeforeInPostLocal("test:native-case-evidence", "test:native-device-evidence");
assertBeforeInPostLocal("test:native-case-evidence", "test:native-manual-evidence-gaps");
assertBeforeInPostLocal("test:native-case-evidence", "test:native-case-evidence-queue-preflight");
assertBeforeInPostLocal("test:native-case-evidence", "test:native-notes-templates");
assertBeforeInPostLocal("test:native-manual-evidence-gaps", "test:native-manual-next-actions");
assertBeforeInPostLocal("test:native-manual-evidence-gaps", "test:native-readiness");
assertBeforeInPostLocal("test:native-manual-execution-queue-negative", "test:completion-audit");
assertBeforeInPostLocal("test:native-manual-capture-commands", "test:native-manual-next-actions");
assertBeforeInPostLocal("test:native-case-evidence-queue-preflight", "test:completion-audit");
assertBeforeInPostLocal("test:native-notes-templates", "test:completion-audit");
assertBeforeInPostLocal("test:native-manual-next-actions", "test:native-manual-result-entry-checklist");
assertBeforeInPostLocal("test:native-manual-next-actions", "test:native-manual-session-script");
assertBeforeInPostLocal("test:native-manual-next-actions", "test:native-manual-session-preflight");
assertBeforeInPostLocal("test:native-manual-result-entry-checklist", "test:native-manual-session-script");
assertBeforeInPostLocal("test:native-manual-result-entry-checklist", "test:native-readiness");
assertBeforeInPostLocal("test:native-manual-session-script", "test:native-manual-session-preflight");
assertBeforeInPostLocal("test:native-device-evidence", "test:native-manual-session-preflight");
assertBeforeInPostLocal("test:native-manual-capture-commands", "test:native-manual-session-preflight");
assertBeforeInPostLocal("test:native-manual-session-preflight", "test:native-manual-session-preflight-negative");
assertBeforeInPostLocal("test:native-manual-session-preflight", "test:native-manual-runbook");
assertBeforeInPostLocal("test:native-manual-session-preflight", "test:native-manual-handoff");
assertBeforeInPostLocal("test:native-manual-next-actions", "test:native-manual-runbook");
assertBeforeInPostLocal("test:native-manual-next-actions", "test:native-manual-handoff");
assertBeforeInPostLocal("test:native-manual-handoff", "test:native-target-handoff-consistency");
assertBeforeInPostLocal("test:native-manual-handoff", "test:native-manual-execution-queue-negative");
assertBeforeInPostLocal("test:native-manual-next-actions", "test:native-manual-blocker-action-matrix");
assertBeforeInPostLocal("test:native-manual-session-script", "test:native-manual-blocker-action-matrix");
assertBeforeInPostLocal("test:native-manual-handoff", "test:native-manual-blocker-action-matrix");
assertBeforeInPostLocal("test:native-target-handoff-consistency", "test:completion-audit");
assertBeforeInPostLocal("test:native-manual-execution-queue-negative", "test:completion-audit");
assertBeforeInPostLocal("test:native-manual-blocker-action-matrix", "test:completion-traceability");
assertBeforeInPostLocal("test:completion-traceability", "test:test-evidence-integrity");
assertBeforeInPostLocal("test:completion-traceability", "test:completion-audit");
assertBeforeInPostLocal("test:native-manual-blocker-action-matrix", "test:test-evidence-integrity");
assertBeforeInPostLocal("test:test-evidence-integrity", "test:completion-audit");

const duplicateCommands = allCommands.filter((command, index) => allCommands.indexOf(command) !== index);
const allowedDuplicateCommands = new Set([
  "test:manual-plan",
  "test:native-result-draft",
  "test:native-unblocker",
  "test:native-manual-execution-queue",
  "test:native-device-evidence",
  "test:native-manual-capture-commands",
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
  "test:native-result-candidate-init-verify",
  "test:native-result-readiness",
  "test:native-result-apply",
  "test:native-case-evidence",
  "test:native-case-evidence-negative",
  "test:native-manual-evidence-gaps",
  "test:native-case-evidence-queue-preflight",
  "test:native-notes-templates",
]);
assert.deepEqual(
  unique(duplicateCommands).filter((command) => !allowedDuplicateCommands.has(command)),
  [],
  "only upstream reset producers may intentionally appear in both phases",
);
assert(
  refreshSource.includes('afterScript: "test:native-target-signal"') &&
    refreshSource.includes('args: ["run", "test:native-target-wait"]') &&
    refreshSource.includes('report: "docs/test-cases/native-target-wait-report.json"'),
  "refresh script must define the native target wait verifier hook after target-signal refresh",
);
assert(
  refreshSource.includes("scriptName === nativeTargetWaitVerifier.afterScript") &&
    refreshSource.includes("spawnSync(nativeTargetWaitVerifier.command, nativeTargetWaitVerifier.args"),
  "refresh script must execute the native target wait verifier hook during the final refresh sequence",
);
assert(
  refreshSource.includes("sourceSnapshotMismatches: completionAudit.sourceSnapshotMismatches") &&
    refreshSource.includes("completionClaimMismatches: completionAudit.completionClaimMismatches"),
  "refresh script summary must expose completion audit integrity mismatch counts",
);
for (const artifact of connectedDeviceSequenceArtifacts) {
  const artifactText = readText(artifact);
  assertOrderedTokens(artifact, artifactText, openGateConnectedDevicePrefix);
}
assert.equal(
  packageJson.scripts["native-manual-audit-refresh"],
  "tsx scripts/refresh-native-manual-audit-evidence.ts",
  "package.json must expose the full native/manual audit refresh runner as an npm script",
);
assert.equal(
  packageJson.scripts["test:native-manual-audit-refresh"],
  "tsx scripts/verify-native-manual-audit-refresh.ts",
  "package.json must keep the native/manual audit refresh verifier as a separate npm script",
);
assert.equal(completionBoundary.isCompletionEvidence, false, "native/manual audit refresh report must not be completion evidence");
assert.equal(completionBoundary.refreshOrchestrationOnly, true, "native/manual audit refresh report must identify orchestration-only scope");
assert.equal(completionBoundary.executesNativeManualCases, false, "native/manual audit refresh report must not claim native/manual execution");
assert.equal(completionBoundary.collectsNativeEvidence, false, "native/manual audit refresh report must not claim evidence collection");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "native/manual audit refresh report must not claim candidate creation or apply",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "native/manual audit refresh report must not edit live manual results");
assert.equal(
  completionBoundary.clearsCompletionAuditBlockers,
  false,
  "native/manual audit refresh report must not claim blocker clearance",
);
assert.equal(
  completionBoundary.requiresRealNativeManualEvidence,
  true,
  "native/manual audit refresh report must require real native/manual evidence",
);
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "native/manual audit refresh report must require final zero-blocker completion audit",
);

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  refreshScript: REFRESH_SCRIPT,
  refreshCommand: "npm run native-manual-audit-refresh",
  verifierCommand: "npm run test:native-manual-audit-refresh",
  nativeTargetWaitVerifier: {
    afterScript: "test:native-target-signal",
    command: "npm run test:native-target-wait",
    report: "docs/test-cases/native-target-wait-report.json",
  },
  guardrailCommandCount: guardrailCommands.length,
  finalSnapshotCommandCount: finalSnapshotCommands.length,
  postLocalSnapshotCommandCount: postLocalSnapshotCommands.length,
  totalCommandCount: allCommands.length,
  assertions: [
    "guardrail commands run before final sourceSnapshot rebuild",
    "readiness and apply negative guardrails are excluded from the final rebuild phase",
    "native result draft settles the manual result template before manual plan is rebuilt for downstream native/manual reports",
    "manual plan is rebuilt before native case evidence reads it",
    "native launch attempt is rebuilt before native unblocker",
    "native unblocker is rebuilt before target-signal and execution-queue consumers",
    "native case evidence is rebuilt after unblocker and target-signal, then before case-evidence consumers",
    "native target wait verifier is refreshed immediately after target-signal before downstream native/manual consumers",
    "generated connected-device handoff artifacts preserve the unblocker, target-signal confirmation, session-script, and post-signal gate order; the refresh script separately preserves the bounded wait hook",
    "native device evidence is rebuilt after case-capture and execution-queue producers",
    "execution queue is rebuilt before capture-command, queue-preflight, notes-template, candidate-init, readiness, next-actions, result-entry, and handoff consumers",
    "clean-state, next-actions, result-entry, session-script, preflight, handoff, and queue-negative run in dependency order",
    "local audit is followed by a post-local sourceSnapshot settling chain before completion audit",
    "post-local native case evidence and its direct consumers are rebuilt before next-actions, preflight, and completion-audit consumers",
    "post-local native device evidence and capture commands are rebuilt before next-actions and preflight consumers",
    "post-local next-actions, result-entry, session-script, preflight, handoff, handoff-consistency, and queue-negative reports are rebuilt in dependency order",
    "Web UI run report is refreshed after native/manual sourceSnapshot producers and before local audit",
    "local audit is refreshed before post-local sourceSnapshot settling",
    "completion audit is the final command",
    "package.json exposes separate commands for running and verifying the native/manual audit refresh sequence",
    "native/manual refresh summary prints completion audit source snapshot and completion claim mismatch counts",
  ],
  completionBoundary,
  limitation:
    "This verifier checks the refresh orchestration order only. It does not execute native/manual cases, collect native evidence, create or apply completed candidates, edit live manual results, or replace real device or stable simulator evidence.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Native manual audit refresh verification passed: ${guardrailCommands.length} guardrail commands, ${finalSnapshotCommands.length} final commands.`,
);
