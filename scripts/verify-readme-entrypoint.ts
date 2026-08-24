import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type CompletionAuditReport = {
  completionAchieved: boolean;
  blockerCount: number;
  nextRequiredGate: {
    id: string;
    command: string;
    evidence: string;
    verificationCommandsAfterNewSignal: string[];
  };
  verificationCommandsAfterNewSignal: string[];
  nativeManualBlockerActionMatrix: {
    rowCount: number;
    blockerCount: number;
    uniqueNativeCaseCount: number;
    caseReferenceCount: number;
    finalizationCommandCount: number;
  };
};

type PackageJson = {
  scripts: Record<string, string>;
};

type CompletionBoundary = {
  isCompletionEvidence: boolean;
  documentationEntrypointOnly: boolean;
  verifiesCurrentGateReferences: boolean;
  executesWebWorkflows: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  replacesCompletionAudit: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "readme-entrypoint-report.json");
const README_PATH = "README.md";
const COMPLETION_AUDIT_PATH = "docs/test-cases/completion-audit-report.json";
const sourceSnapshotPaths = [
  "scripts/verify-readme-entrypoint.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "scripts/stableGeneratedReport.ts",
  README_PATH,
  "package.json",
] as const;

const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const readJson = <T>(relativePath: string) => JSON.parse(readText(relativePath)) as T;
const sha256File = (relativePath: string) => createHash("sha256").update(readText(relativePath)).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const readme = readText(README_PATH);
const completionAudit = readJson<CompletionAuditReport>(COMPLETION_AUDIT_PATH);
const packageJson = readJson<PackageJson>("package.json");
const postSignalVerificationCommands = completionAudit.verificationCommandsAfterNewSignal;
const completionBoundary: CompletionBoundary = {
  isCompletionEvidence: false,
  documentationEntrypointOnly: true,
  verifiesCurrentGateReferences: true,
  executesWebWorkflows: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  replacesCompletionAudit: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "The referenced gates run, real native/manual evidence is captured on a real device or stable simulator, completed candidate readiness/apply succeeds, and completion audit has zero blockers.",
};

const nativeTargetWaitCommand =
  "NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait";
const wirelessAdbPairCommand =
  "WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const wirelessAdbConnectCommand =
  "WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const wirelessAdbRetryHistoricalCommand =
  "WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target";
const requiredCommands = [
  "npm run web",
  "npm run typecheck",
  "npm run test:process-cleanup",
  "npm run test:core",
  "npm run test:web-run-report",
  "npm run test:completion-traceability",
  "npm run test:local-audit",
  "npm run test:completion-audit",
  "npm run test:native-target-signal",
  "npm run test:native-unblocker",
  "npm run test:native-host-capability",
  nativeTargetWaitCommand,
  "npm run test:wireless-adb-target",
  wirelessAdbPairCommand,
  wirelessAdbConnectCommand,
  wirelessAdbRetryHistoricalCommand,
  "npm run test:native-manual-session-script",
  "docs/test-cases/native-manual-device-session.sh",
  "npm run test:native-manual-blocker-action-matrix",
  "npm run native-manual-post-signal-check",
  "npm run native-manual-session",
] as const;

const requiredReferences = [
  COMPLETION_AUDIT_PATH,
  "docs/test-cases/completion-audit-summary.md",
  "docs/test-cases/completion-traceability-report.json",
  "docs/test-cases/local-audit-report.json",
  "docs/test-cases/process-cleanup-report.json",
  "docs/test-cases/web-ui-run-report.json",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/native-target-signal.md",
  "docs/test-cases/native-target-signal-wait-report.json",
  "docs/test-cases/native-target-gate.md",
  "docs/test-cases/native-manual-device-session.sh",
  "docs/test-cases/native-manual-session-preflight-report.json",
  "docs/test-cases/native-manual-handoff.md",
  "docs/test-cases/native-manual-runbook.md",
  "docs/test-cases/native-manual-blocker-action-matrix.md",
  "docs/test-cases/native-manual-result-entry-checklist.md",
  nativeManualResultArtifacts.liveResults,
] as const;

const requiredPhrases = [
  "Completion is not achieved yet.",
  "Prompt-to-artifact traceability",
  "Native/manual evidence is still required",
  "historical wait evidence only",
  "does not unlock the current `native-target-signal` gate",
  "fresh `docs/test-cases/native-target-signal-report.json`",
  "Do not treat generated reports, runbooks, queue files, result-entry checklists, or candidate skeletons as completion evidence.",
  "Final completion requires real native/manual capture artifacts",
  "Do not edit it directly.",
] as const;

assert(readme.startsWith("# Bead Count"), "README must start with the project title");
assert(readme.includes("Expo/React Native bead inventory app"), "README must describe the app type");
assert(
  readme.includes("The authoritative completion gate is:") &&
    readme.includes("npm run test:completion-audit"),
  "README must expose the authoritative completion gate",
);
assert(
  readme.includes(`currently reports ${completionAudit.blockerCount} blocker groups`),
  "README blocker count must match completion audit",
);
assert(
  readme.includes(
    `maps ${completionAudit.nativeManualBlockerActionMatrix.rowCount} blocker rows to ${completionAudit.nativeManualBlockerActionMatrix.uniqueNativeCaseCount} required native cases, ${completionAudit.nativeManualBlockerActionMatrix.caseReferenceCount} case references, and ${completionAudit.nativeManualBlockerActionMatrix.finalizationCommandCount} finalization commands`,
  ),
  "README native/manual blocker action matrix counts must match completion audit",
);
assert(
  readme.includes("docs/test-cases/native-manual-blocker-action-matrix.md"),
  "README must point to the standalone native/manual blocker action matrix guide",
);
assert(
  readme.includes("per-native-case action index") || readme.includes("per-case execution index"),
  "README must describe the standalone native/manual blocker guide as a per-case execution index",
);
assert(
  readme.includes("stale-source recapture plan"),
  "README must describe the standalone native/manual blocker guide as a stale-source recapture plan",
);
assert(
  readme.includes("all 31 capture commands"),
  "README must describe the standalone native/manual blocker guide as covering all capture commands",
);
assert.equal(
  completionAudit.nativeManualBlockerActionMatrix.rowCount,
  completionAudit.nativeManualBlockerActionMatrix.blockerCount,
  "README verifier requires action matrix rows to mirror blocker rows",
);
assert.equal(completionAudit.completionAchieved, false, "README verifier currently expects an incomplete audit state");
assert(
  readme.includes("Completion is not achieved yet."),
  "README must not imply completion while completion audit is blocked",
);
assert(
  readme.includes(`The next required gate is \`${completionAudit.nextRequiredGate.id}\`.`),
  "README next required gate must match completion audit",
);

for (const phrase of requiredPhrases) {
  assert(readme.includes(phrase), `README is missing required boundary phrase: ${phrase}`);
}

for (const command of requiredCommands) {
  assert(readme.includes(command), `README is missing command: ${command}`);
  const scriptName = /(?:^|\s)npm run ([^\s]+)$/.exec(command)?.[1];
  if (scriptName) {
    assert(packageJson.scripts[scriptName], `README command must exist in package.json scripts: ${command}`);
  }
}
assert.deepEqual(
  postSignalVerificationCommands,
  completionAudit.nextRequiredGate.verificationCommandsAfterNewSignal,
  "README verifier must use the same post-signal command sequence as the next required gate",
);
assert.equal(postSignalVerificationCommands.length, 14, "README verifier expects the full native/manual post-signal command sequence");

const assertCommandOrder = (before: string, after: string, message: string) => {
  const beforeIndex = readme.indexOf(before);
  const afterIndex = readme.indexOf(after);
  assert(beforeIndex > -1 && afterIndex > -1 && beforeIndex < afterIndex, message);
};

for (const command of postSignalVerificationCommands) {
  assert(readme.includes(command), `README is missing post-signal verification command: ${command}`);
}
let postSignalSearchIndex = 0;
for (const command of postSignalVerificationCommands) {
  const commandIndex = readme.indexOf(command, postSignalSearchIndex);
  assert(commandIndex > -1, `README post-signal command order changed near: ${command}`);
  postSignalSearchIndex = commandIndex + command.length;
}

assertCommandOrder(
  nativeTargetWaitCommand,
  "npm run test:wireless-adb-target",
  "README native/manual gate must run the bounded target wait before wireless adb discovery",
);
assertCommandOrder(
  wirelessAdbConnectCommand,
  wirelessAdbRetryHistoricalCommand,
  "README native/manual gate must list historical retry after direct wireless adb connect",
);
assertCommandOrder(
  wirelessAdbRetryHistoricalCommand,
  "npm run test:native-target-signal",
  "README native/manual gate must refresh target signal after wireless adb setup commands",
);

const missingReferences = requiredReferences.filter((reference) => !existsSync(path.join(process.cwd(), reference)));
assert.deepEqual(missingReferences, [], "README must only reference existing canonical artifacts");
for (const reference of requiredReferences) {
  assert(readme.includes(reference), `README is missing artifact reference: ${reference}`);
}
assert.equal(completionBoundary.isCompletionEvidence, false, "README entrypoint report must not be completion evidence");
assert.equal(completionBoundary.documentationEntrypointOnly, true, "README entrypoint report must identify documentation-only scope");
assert.equal(completionBoundary.verifiesCurrentGateReferences, true, "README entrypoint report must verify current gate references");
assert.equal(completionBoundary.executesWebWorkflows, false, "README entrypoint report must not claim Web workflow execution");
assert.equal(completionBoundary.executesNativeManualCases, false, "README entrypoint report must not claim native/manual execution");
assert.equal(completionBoundary.collectsNativeEvidence, false, "README entrypoint report must not claim native evidence collection");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "README entrypoint report must not claim candidate creation or apply",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "README entrypoint report must not edit live manual results");
assert.equal(completionBoundary.replacesCompletionAudit, false, "README entrypoint report must not replace completion audit");
assert.equal(
  completionBoundary.requiresRealNativeManualEvidence,
  true,
  "README entrypoint report must require real native/manual evidence",
);
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "README entrypoint report must require final zero-blocker completion audit",
);

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  readme: README_PATH,
  completionAudit: {
    file: COMPLETION_AUDIT_PATH,
    completionAchieved: completionAudit.completionAchieved,
    blockerCount: completionAudit.blockerCount,
    nextRequiredGate: completionAudit.nextRequiredGate.id,
  },
  checkedCommands: [...requiredCommands],
  postSignalVerificationCommands: [...postSignalVerificationCommands],
  checkedReferences: [...requiredReferences],
  checkedBoundaryPhrases: [...requiredPhrases],
  nativeManualBlockerActionMatrix: {
    rowCount: completionAudit.nativeManualBlockerActionMatrix.rowCount,
    blockerCount: completionAudit.nativeManualBlockerActionMatrix.blockerCount,
    uniqueNativeCaseCount: completionAudit.nativeManualBlockerActionMatrix.uniqueNativeCaseCount,
    caseReferenceCount: completionAudit.nativeManualBlockerActionMatrix.caseReferenceCount,
    finalizationCommandCount: completionAudit.nativeManualBlockerActionMatrix.finalizationCommandCount,
  },
  completionBoundary,
  limitation:
    "This verifier checks that the root README points to current gates and artifacts. It does not execute Web workflows, native/manual workflows, collect evidence, edit live manual results, create or apply candidates, or replace completion-audit evidence.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `README entrypoint verification passed: ${requiredCommands.length} commands, ${postSignalVerificationCommands.length} post-signal commands, ${requiredReferences.length} references.`,
);
