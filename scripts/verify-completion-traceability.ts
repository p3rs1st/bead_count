import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type PromptChecklistRow = {
  promptItem?: string;
  sourceText?: string;
  status: "covered" | "partial" | "blocked";
  artifacts?: string[];
  commands?: string[];
  evidenceArtifacts?: string[];
  verificationCommands?: string[];
  nativeCaseIds?: string[];
};

type Blocker = {
  requirement: string;
  status: "covered" | "partial" | "blocked";
  nativeCaseIds: string[];
  nextActions: Array<{
    id: string;
    allCaptureCommands: string[];
    nextCaptureCommand: string;
  }>;
};

type CompletionAuditReport = {
  completionAchieved: boolean;
  blockerCount: number;
  localActionableCompletionGaps: number;
  nextRequiredGate: {
    id: string;
    command: string;
  };
  currentNativeTargetSignalStatus: {
    status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  };
  promptToArtifactChecklist: PromptChecklistRow[];
  objectiveTraceability: PromptChecklistRow[];
  blockers: Blocker[];
  nativeManualBlockerActionMatrix: {
    rowCount: number;
    blockerCount: number;
    uniqueNativeCaseCount: number;
    caseReferenceCount: number;
    finalizationCommandCount: number;
  };
};

type BlockerActionMatrixReport = {
  passed: boolean;
  summary: {
    blockerCount: number;
    rowCount: number;
    caseReferenceCount: number;
    uniqueNativeCaseCount: number;
    fullCaptureCommandCount: number;
    finalizationCommandCount: number;
    nextRequiredGate: string;
    nextRequiredCommand: string;
  };
  matrix: {
    rows: Array<{
      requirement: string;
      nativeCaseIds: string[];
      cases: Array<{
        caseId: string;
        firstBlockedCaptureCommand: string;
      }>;
    }>;
  };
  nativeCaseActionIndex: Array<{
    caseId: string;
    allCaptureCommands: string[];
    allCaptureCommandCount: number;
    canonicalNotesFile: string;
    readinessCommand: string;
    applyCommand: string;
  }>;
  completionBoundary: {
    isCompletionEvidence: boolean;
    requiresNativeTargetSignal: boolean;
    requiresRealNativeManualEvidence: boolean;
    requiresZeroBlockerCompletionAudit: boolean;
  };
};

type ExecutionQueueReport = {
  passed: boolean;
  status: string;
  totals: {
    caseCount: number;
    captureCommandCount: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
  };
  allCaptureCommands: string[];
  postSignalVerificationCommands: string[];
  preparationCommands: string[];
  finalizationCommands: string[];
  caseQueue: Array<{
    id: string;
    allCaptureCommands: string[];
    nextCaptureCommand: string;
    readyForResultEntry: string;
    candidateCheckStatus: string;
    missingRequiredEvidenceCount: number;
  }>;
  completionBoundary: {
    isCompletionEvidence: boolean;
    requiresRealNativeManualEvidence: boolean;
    requiresZeroBlockerCompletionAudit: boolean;
  };
};

type PackageJson = {
  scripts: Record<string, string>;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "completion-traceability-report.json");
const COMPLETION_AUDIT_PATH = "docs/test-cases/completion-audit-report.json";
const BLOCKER_ACTION_MATRIX_PATH = "docs/test-cases/native-manual-blocker-action-matrix.json";
const EXECUTION_QUEUE_PATH = "docs/test-cases/native-manual-execution-queue-report.json";
const sourceSnapshotPaths = [
  "scripts/verify-completion-traceability.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "scripts/stableGeneratedReport.ts",
  "package.json",
  COMPLETION_AUDIT_PATH,
  BLOCKER_ACTION_MATRIX_PATH,
  EXECUTION_QUEUE_PATH,
] as const;

const requiredPromptItems = [
  "基础功能正常",
  "方便使用",
  "使用过程无卡顿",
  "UI符合现代审美",
  "核心功能是向用户展示拼豆库存数量，方便用户在下次拼豆时统计拼豆数量是否充足",
  "查看库存数量",
  "单色/批量增删库存数量",
  "查询指定颜色库存数量",
  "导入拼豆图纸",
  "自动识别拼豆图纸中的拼豆数量",
  "识别方式按优先级‘识别图纸上已标注的豆色栏‘>‘按格提取所有拼豆格的rgb颜色并匹配对应的豆色后统计’",
  "识别方式显示标明",
  "支持切换账号",
  "支持导入导出账号内容",
  "在使用任何功能按钮时不能出现突然卡住且无提示的情况",
  "较长时间的操作放在后台，完成时提示",
  "参考流行app的ui配色、框架",
  "自行生成测试用例",
  "多次测试，要求保证功能的正确性",
  "测试所有功能",
  "测试所有ui",
  "测试的用例、方式均保存下来",
  "部分功能需要从网上下载测试用例，比如拼豆图纸",
  "测试用例要求尽可能覆盖",
] as const;

const requiredBlockedRequirements = [
  "方便使用：常用流程可快捷完成且状态清晰",
  "导入拼豆图纸并自动识别数量",
  "支持导入导出账号内容",
  "使用功能按钮时不能无提示卡住，长操作完成时提示",
  "UI 符合现代审美且可读",
  "多次测试并保证功能正确性",
  "测试所有功能",
  "测试所有 UI",
  "测试用例尽可能覆盖",
] as const;

const requiredNativeCaseIds = [
  "native-pattern-generated-grid",
  "native-pattern-downloaded-webp",
  "native-excel-import",
  "native-backup-import",
  "native-export-share-sheets",
  "native-runtime-responsiveness",
  "native-zoom-gesture",
  "human-visual-review",
] as const;

const protectedAbsentPaths = [
  nativeManualResultArtifacts.completedCandidate,
  "docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt",
  "docs/test-cases/.tmp-manual-negative",
] as const;

const repoPath = (relativePath: string) => path.join(process.cwd(), relativePath);
const readText = (relativePath: string) => readFileSync(repoPath(relativePath), "utf8");
const readJson = <T>(relativePath: string) => JSON.parse(readText(relativePath)) as T;
const sha256File = (relativePath: string) => createHash("sha256").update(readFileSync(repoPath(relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const uniqueSorted = (values: readonly string[]) => [...new Set(values)].sort((left, right) => left.localeCompare(right));
const promptRowLabel = (row: PromptChecklistRow) => row.promptItem ?? row.sourceText;
const promptRowArtifacts = (row: PromptChecklistRow) => row.artifacts ?? row.evidenceArtifacts ?? [];
const promptRowCommands = (row: PromptChecklistRow) => row.commands ?? row.verificationCommands ?? [];
const assertUnique = (label: string, values: readonly string[]) => {
  const duplicates = values.filter((value, index) => values.indexOf(value) !== index);
  assert.deepEqual([...new Set(duplicates)], [], `${label} must not contain duplicates`);
};
const scriptRefsFromCommands = (commands: readonly string[]) =>
  commands.flatMap((command) => [...command.matchAll(/npm run ([A-Za-z0-9:_-]+)/g)].map((match) => match[1]));

const packageJson = readJson<PackageJson>("package.json");
const completionAudit = readJson<CompletionAuditReport>(COMPLETION_AUDIT_PATH);
const blockerActionMatrix = readJson<BlockerActionMatrixReport>(BLOCKER_ACTION_MATRIX_PATH);
const executionQueue = readJson<ExecutionQueueReport>(EXECUTION_QUEUE_PATH);

const promptRowsByItem = new Map(completionAudit.promptToArtifactChecklist.map((row) => [promptRowLabel(row), row]));
const traceRowsByItem = new Map(completionAudit.objectiveTraceability.map((row) => [promptRowLabel(row), row]));
const blockersByRequirement = new Map(completionAudit.blockers.map((blocker) => [blocker.requirement, blocker]));
const queueCasesById = new Map(executionQueue.caseQueue.map((manualCase) => [manualCase.id, manualCase]));
const matrixCasesById = new Map(blockerActionMatrix.nativeCaseActionIndex.map((manualCase) => [manualCase.caseId, manualCase]));
const matrixRowsByRequirement = new Map(blockerActionMatrix.matrix.rows.map((row) => [row.requirement, row]));

assert.equal(completionAudit.completionAchieved, false, "traceability verifier must not run against a completed audit state");
assert.equal(completionAudit.localActionableCompletionGaps, 0, "local actionable gaps must stay resolved before native/manual evidence");
assert.equal(completionAudit.nextRequiredGate.id, "native-target-signal", "next required gate must remain native-target-signal");
assert.equal(
  completionAudit.currentNativeTargetSignalStatus.status,
  "blocked_until_new_native_target_signal",
  "current native target signal must still be blocked without new native/manual evidence",
);
assert.equal(completionAudit.blockerCount, requiredBlockedRequirements.length);
assert.equal(completionAudit.blockers.length, completionAudit.blockerCount);
assert.equal(blockerActionMatrix.passed, true, "standalone blocker action matrix must pass before traceability is trusted");
assert.equal(executionQueue.passed, true, "native/manual execution queue must pass before traceability is trusted");
assert.equal(blockerActionMatrix.summary.blockerCount, completionAudit.blockerCount);
assert.equal(blockerActionMatrix.summary.rowCount, completionAudit.blockerCount);
assert.equal(blockerActionMatrix.summary.uniqueNativeCaseCount, requiredNativeCaseIds.length);
assert.equal(executionQueue.totals.caseCount, requiredNativeCaseIds.length);
assert.equal(blockerActionMatrix.summary.fullCaptureCommandCount, executionQueue.totals.captureCommandCount);
assert.equal(executionQueue.totals.captureCommandCount, executionQueue.allCaptureCommands.length);
assert.equal(executionQueue.totals.captureCommandCount, 31);
assert.equal(executionQueue.postSignalVerificationCommands.length, 14);
assert.equal(executionQueue.preparationCommands.length, 5);
assert.equal(executionQueue.finalizationCommands.length, 9);
assert.equal(blockerActionMatrix.completionBoundary.isCompletionEvidence, false);
assert.equal(blockerActionMatrix.completionBoundary.requiresNativeTargetSignal, true);
assert.equal(blockerActionMatrix.completionBoundary.requiresRealNativeManualEvidence, true);
assert.equal(blockerActionMatrix.completionBoundary.requiresZeroBlockerCompletionAudit, true);
assert.equal(executionQueue.completionBoundary.isCompletionEvidence, false);
assert.equal(executionQueue.completionBoundary.requiresRealNativeManualEvidence, true);
assert.equal(executionQueue.completionBoundary.requiresZeroBlockerCompletionAudit, true);

assertUnique(
  "prompt-to-artifact checklist prompt items",
  completionAudit.promptToArtifactChecklist.map((row) => promptRowLabel(row) ?? ""),
);
assertUnique(
  "objective traceability prompt items",
  completionAudit.objectiveTraceability.map((row) => promptRowLabel(row) ?? ""),
);
assertUnique("completion blockers", completionAudit.blockers.map((blocker) => blocker.requirement));
assertUnique("queue case ids", executionQueue.caseQueue.map((manualCase) => manualCase.id));
assertUnique("matrix native case ids", blockerActionMatrix.nativeCaseActionIndex.map((manualCase) => manualCase.caseId));
assertUnique("queue capture commands", executionQueue.allCaptureCommands);

const promptCoverage = requiredPromptItems.map((promptItem) => {
  const promptRow = promptRowsByItem.get(promptItem);
  const traceRow = traceRowsByItem.get(promptItem);
  assert(promptRow, `prompt-to-artifact checklist missing prompt item: ${promptItem}`);
  assert(traceRow, `objective traceability missing prompt item: ${promptItem}`);
  const artifacts = promptRowArtifacts(promptRow);
  const commands = promptRowCommands(promptRow);
  const traceArtifacts = promptRowArtifacts(traceRow);
  const traceCommands = promptRowCommands(traceRow);
  assert.equal(traceRow.status, promptRow.status, `${promptItem} status must match between prompt checklist and traceability`);
  assert(artifacts.length > 0, `${promptItem} must list at least one artifact`);
  assert(commands.length > 0, `${promptItem} must list at least one command`);
  assert.deepEqual(traceArtifacts, artifacts, `${promptItem} artifacts must match between prompt checklist and traceability`);
  assert.deepEqual(traceCommands, commands, `${promptItem} commands must match between prompt checklist and traceability`);
  for (const scriptName of scriptRefsFromCommands(commands)) {
    assert(packageJson.scripts[scriptName], `${promptItem} references missing package script: ${scriptName}`);
  }
  return {
    promptItem,
    status: promptRow.status,
    artifactCount: artifacts.length,
    commandCount: commands.length,
    nativeCaseIds: promptRow.nativeCaseIds ?? [],
  };
});

const blockerTraceability = requiredBlockedRequirements.map((requirement) => {
  const blocker = blockersByRequirement.get(requirement);
  const matrixRow = matrixRowsByRequirement.get(requirement);
  assert(blocker, `completion audit missing blocker: ${requirement}`);
  assert(matrixRow, `blocker action matrix missing row: ${requirement}`);
  assert.equal(blocker.status, "partial", `${requirement} must remain partial until native/manual evidence is complete`);
  assert.deepEqual(matrixRow.nativeCaseIds, blocker.nativeCaseIds, `${requirement} native case ids must match matrix row`);
  assert.deepEqual(
    matrixRow.cases.map((manualCase) => manualCase.caseId),
    blocker.nativeCaseIds,
    `${requirement} matrix case order must match completion blocker order`,
  );
  const nextActionIds = blocker.nextActions.map((action) => action.id);
  assert.deepEqual(nextActionIds, blocker.nativeCaseIds, `${requirement} next actions must cover native cases in order`);
  for (const action of blocker.nextActions) {
    const queueCase = queueCasesById.get(action.id);
    const matrixCase = matrixCasesById.get(action.id);
    assert(queueCase, `${requirement} next action missing from execution queue: ${action.id}`);
    assert(matrixCase, `${requirement} next action missing from matrix case index: ${action.id}`);
    assert.deepEqual(action.allCaptureCommands, queueCase.allCaptureCommands, `${requirement}/${action.id} capture commands must mirror queue`);
    assert.deepEqual(matrixCase.allCaptureCommands, queueCase.allCaptureCommands, `${requirement}/${action.id} matrix commands must mirror queue`);
    assert.equal(action.nextCaptureCommand, queueCase.nextCaptureCommand, `${requirement}/${action.id} next capture command must mirror queue`);
    assert(queueCase.missingRequiredEvidenceCount > 0, `${requirement}/${action.id} must remain evidence-blocked`);
  }
  return {
    requirement,
    nativeCaseIds: blocker.nativeCaseIds,
    nextActionCount: blocker.nextActions.length,
    firstNextCaptureCommand: blocker.nextActions[0]?.nextCaptureCommand,
  };
});

const queueCaseTraceability = requiredNativeCaseIds.map((caseId) => {
  const queueCase = queueCasesById.get(caseId);
  const matrixCase = matrixCasesById.get(caseId);
  assert(queueCase, `execution queue missing required case: ${caseId}`);
  assert(matrixCase, `action matrix missing required case: ${caseId}`);
  assert.deepEqual(matrixCase.allCaptureCommands, queueCase.allCaptureCommands, `${caseId} capture command list mismatch`);
  assert.equal(matrixCase.allCaptureCommandCount, queueCase.allCaptureCommands.length, `${caseId} capture command count mismatch`);
  assert(queueCase.nextCaptureCommand.startsWith(`CASE_ID=${caseId} `), `${caseId} next capture command must be case-specific`);
  assert(matrixCase.canonicalNotesFile.endsWith(`${caseId}-notes.txt`), `${caseId} canonical notes path mismatch`);
  assert(matrixCase.readinessCommand.includes("npm run test:native-result-readiness"), `${caseId} must expose readiness command`);
  assert(matrixCase.applyCommand.includes("npm run test:native-result-apply"), `${caseId} must expose apply command`);
  return {
    caseId,
    captureCommandCount: queueCase.allCaptureCommands.length,
    nextCaptureCommand: queueCase.nextCaptureCommand,
    readyForResultEntry: queueCase.readyForResultEntry,
    candidateCheckStatus: queueCase.candidateCheckStatus,
    missingRequiredEvidenceCount: queueCase.missingRequiredEvidenceCount,
  };
});

for (const command of [
  ...executionQueue.postSignalVerificationCommands,
  ...executionQueue.preparationCommands,
  ...executionQueue.allCaptureCommands,
  ...executionQueue.finalizationCommands,
]) {
  for (const scriptName of scriptRefsFromCommands([command])) {
    assert(packageJson.scripts[scriptName], `native/manual command references missing package script: ${scriptName}`);
  }
}

const protectedState = protectedAbsentPaths.map((relativePath) => ({
  file: relativePath,
  exists: existsSync(repoPath(relativePath)),
}));
assert.deepEqual(
  protectedState.filter((entry) => entry.exists),
  [],
  "traceability verification must not create protected native/manual result artifacts",
);

const report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  objectiveRestatement: {
    deliverables: [...requiredPromptItems],
    acceptanceRule:
      "Every explicit objective item must map to concrete artifacts and commands; native/manual-only requirements remain incomplete until real device or stable simulator evidence is captured, applied, and the completion audit reaches zero blockers.",
  },
  currentGates: {
    completionAchieved: completionAudit.completionAchieved,
    blockerCount: completionAudit.blockerCount,
    localActionableCompletionGaps: completionAudit.localActionableCompletionGaps,
    nextRequiredGate: completionAudit.nextRequiredGate.id,
    nextRequiredCommand: completionAudit.nextRequiredGate.command,
    currentNativeTargetSignalStatus: completionAudit.currentNativeTargetSignalStatus.status,
    nativeManualQueueStatus: executionQueue.status,
  },
  promptCoverageSummary: {
    requiredPromptItemCount: requiredPromptItems.length,
    checklistRowCount: completionAudit.promptToArtifactChecklist.length,
    objectiveTraceabilityRowCount: completionAudit.objectiveTraceability.length,
    coveredPromptItemCount: promptCoverage.filter((row) => row.status === "covered").length,
    partialPromptItemCount: promptCoverage.filter((row) => row.status === "partial").length,
    blockedPromptItemCount: promptCoverage.filter((row) => row.status === "blocked").length,
  },
  blockerTraceabilitySummary: {
    requiredBlockedRequirementCount: requiredBlockedRequirements.length,
    blockerCount: completionAudit.blockerCount,
    matrixRowCount: blockerActionMatrix.summary.rowCount,
    caseReferenceCount: blockerActionMatrix.summary.caseReferenceCount,
    uniqueNativeCaseCount: blockerActionMatrix.summary.uniqueNativeCaseCount,
    captureCommandCount: executionQueue.totals.captureCommandCount,
    finalizationCommandCount: executionQueue.finalizationCommands.length,
    missingRequiredEvidence: executionQueue.totals.missingRequiredEvidence,
    missingRequiredSteps: executionQueue.totals.missingRequiredSteps,
    missingExpectedResults: executionQueue.totals.missingExpectedResults,
    missingRequiredOutcomeNotes: executionQueue.totals.missingRequiredOutcomeNotes,
  },
  promptCoverage,
  blockerTraceability,
  queueCaseTraceability,
  commandCoverage: {
    postSignalVerificationCommandCount: executionQueue.postSignalVerificationCommands.length,
    preparationCommandCount: executionQueue.preparationCommands.length,
    captureCommandCount: executionQueue.allCaptureCommands.length,
    finalizationCommandCount: executionQueue.finalizationCommands.length,
  },
  protectedState,
  completionBoundary: {
    isCompletionEvidence: false,
    traceabilityAuditOnly: true,
    executesAppWorkflows: false,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    clearsCompletionAuditBlockers: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil:
      "A new native target signal is available, native/manual capture artifacts and notes are collected on a real device or stable simulator, completed candidate readiness/apply succeeds, and completion audit has zero blockers.",
  },
  limitation:
    "This verifier checks traceability between the completion audit, blocker action matrix, execution queue, and package scripts. It does not execute Web workflows, native/manual cases, or final completion.",
});

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Completion traceability verified: ${requiredPromptItems.length} prompt items, ${requiredBlockedRequirements.length} blockers, ${requiredNativeCaseIds.length} native/manual cases, ${executionQueue.totals.captureCommandCount} capture commands.`,
);
