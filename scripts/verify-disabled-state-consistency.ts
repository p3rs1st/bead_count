import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type CheckedControl = {
  line: number;
  label: string;
  disabledCondition: string;
  kind: "complex" | "busy-only";
};

type DynamicDisabledReasonLabel = {
  id: string;
  actionLabel: string;
  disabledReasonLabel: string;
  variableName: string;
  conditionSnippet: string;
  bindingSnippet: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "disabled-state-consistency-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-disabled-state-consistency.ts",
  "scripts/stableGeneratedReport.ts",
  "App.tsx",
] as const;
const expectedControlBreakdown = {
  complex: 51,
  busyOnly: 20,
  dynamicTextColorExceptions: 1,
} as const;
const expectedCheckedControlCount = expectedControlBreakdown.complex + expectedControlBreakdown.busyOnly;
const expectedDynamicDisabledReasonLabels: DynamicDisabledReasonLabel[] = [
  {
    id: "single-clear",
    actionLabel: "清空单色编辑",
    disabledReasonLabel: "单色编辑暂无内容可清空",
    variableName: "singleClearAccessibilityLabel",
    conditionSnippet: "const singleClearAccessibilityLabel = hasSingleEditInput ? isBusy ? '清空单色编辑，处理中' : '清空单色编辑' : '单色编辑暂无内容可清空';",
    bindingSnippet: "accessibilityLabel={singleClearAccessibilityLabel}",
  },
  {
    id: "query-clear",
    actionLabel: "清空查询颜色",
    disabledReasonLabel: "查询颜色暂无内容可清空",
    variableName: "queryClearAccessibilityLabel",
    conditionSnippet: "const queryClearAccessibilityLabel = hasQueryInput ? isBusy ? '清空查询颜色，处理中' : '清空查询颜色' : '查询颜色暂无内容可清空';",
    bindingSnippet: "accessibilityLabel={queryClearAccessibilityLabel}",
  },
  {
    id: "batch-reset",
    actionLabel: "重置批量输入",
    disabledReasonLabel: "批量输入暂无内容可重置",
    variableName: "batchResetAccessibilityLabel",
    conditionSnippet: "const batchResetAccessibilityLabel = hasBatchInput ? isBusy ? '重置批量输入，处理中' : '重置批量输入' : '批量输入暂无内容可重置';",
    bindingSnippet: "accessibilityLabel={batchResetAccessibilityLabel}",
  },
  {
    id: "low-stock-target-reset",
    actionLabel: "重置补货目标 / 重置无效补货目标",
    disabledReasonLabel: "补货目标已是默认值",
    variableName: "lowStockTargetResetAccessibilityLabel",
    conditionSnippet: "const lowStockTargetResetAccessibilityLabel = hasCustomLowStockTarget\n    ? isBusy\n      ? lowStockTargetInputInvalid ? '重置无效补货目标，处理中' : '重置补货目标，处理中'\n      : lowStockTargetInputInvalid ? '重置无效补货目标' : '重置补货目标'\n    : '补货目标已是默认值';",
    bindingSnippet: "accessibilityLabel={lowStockTargetResetAccessibilityLabel}",
  },
  {
    id: "inventory-search-clear",
    actionLabel: "清空库存搜索",
    disabledReasonLabel: "库存搜索暂无内容可清空",
    variableName: "inventorySearchClearAccessibilityLabel",
    conditionSnippet: "const inventorySearchClearAccessibilityLabel = hasInventorySearch ? isBusy ? '清空库存搜索，处理中' : '清空库存搜索' : '库存搜索暂无内容可清空';",
    bindingSnippet: "accessibilityLabel={inventorySearchClearAccessibilityLabel}",
  },
  {
    id: "inventory-list-reset",
    actionLabel: "恢复全部库存筛选和搜索",
    disabledReasonLabel: "库存已显示全部筛选和搜索",
    variableName: "inventoryListViewResetAccessibilityLabel",
    conditionSnippet: "const inventoryListViewResetAccessibilityLabel = hasCustomInventoryListView ? isBusy ? '恢复全部库存筛选和搜索，处理中' : '恢复全部库存筛选和搜索' : '库存已显示全部筛选和搜索';",
    bindingSnippet: "accessibilityLabel={inventoryListViewResetAccessibilityLabel}",
  },
  {
    id: "pattern-name-clear",
    actionLabel: "清空图纸名称",
    disabledReasonLabel: "图纸名称暂无内容可清空",
    variableName: "patternNameClearAccessibilityLabel",
    conditionSnippet: "const patternNameClearAccessibilityLabel = hasPatternNameInput ? isBusy ? '清空图纸名称，处理中' : '清空图纸名称' : '图纸名称暂无内容可清空';",
    bindingSnippet: "accessibilityLabel={patternNameClearAccessibilityLabel}",
  },
  {
    id: "pattern-search-clear",
    actionLabel: "清空图纸搜索",
    disabledReasonLabel: "图纸搜索暂无内容可清空",
    variableName: "patternSearchClearAccessibilityLabel",
    conditionSnippet: "const patternSearchClearAccessibilityLabel = hasPatternSearch ? isBusy ? '清空图纸搜索，处理中' : '清空图纸搜索' : '图纸搜索暂无内容可清空';",
    bindingSnippet: "accessibilityLabel={patternSearchClearAccessibilityLabel}",
  },
  {
    id: "pattern-list-reset",
    actionLabel: "恢复全部图纸筛选和搜索",
    disabledReasonLabel: "图纸已显示全部筛选和搜索",
    variableName: "patternListViewResetAccessibilityLabel",
    conditionSnippet: "const patternListViewResetAccessibilityLabel = hasCustomPatternListView ? isBusy ? '恢复全部图纸筛选和搜索，处理中' : '恢复全部图纸筛选和搜索' : '图纸已显示全部筛选和搜索';",
    bindingSnippet: "accessibilityLabel={patternListViewResetAccessibilityLabel}",
  },
  {
    id: "account-search-clear",
    actionLabel: "清空账号搜索",
    disabledReasonLabel: "账号搜索暂无内容可清空",
    variableName: "accountSearchClearAccessibilityLabel",
    conditionSnippet: "const accountSearchClearAccessibilityLabel = hasAccountSearch ? isBusy ? '清空账号搜索，处理中' : '清空账号搜索' : '账号搜索暂无内容可清空';",
    bindingSnippet: "accessibilityLabel={accountSearchClearAccessibilityLabel}",
  },
  {
    id: "account-search-restore",
    actionLabel: "恢复全部账号搜索",
    disabledReasonLabel: "账号已显示全部搜索结果",
    variableName: "accountSearchRestoreAccessibilityLabel",
    conditionSnippet: "const accountSearchRestoreAccessibilityLabel = hasAccountSearch ? isBusy ? '恢复全部账号搜索，处理中' : '恢复全部账号搜索' : '账号已显示全部搜索结果';",
    bindingSnippet: "accessibilityLabel={accountSearchRestoreAccessibilityLabel}",
  },
  {
    id: "account-name-clear",
    actionLabel: "清空新账号名称",
    disabledReasonLabel: "新账号名称暂无内容可清空",
    variableName: "accountNameClearAccessibilityLabel",
    conditionSnippet: "const accountNameClearAccessibilityLabel = hasAccountNameInput ? isBusy ? '清空新账号名称，处理中' : '清空新账号名称' : '新账号名称暂无内容可清空';",
    bindingSnippet: "accessibilityLabel={accountNameClearAccessibilityLabel}",
  },
  {
    id: "rename-clear",
    actionLabel: "清空重命名账号名称",
    disabledReasonLabel: "重命名账号名称暂无内容可清空",
    variableName: "renameClearAccessibilityLabel",
    conditionSnippet: "const renameClearAccessibilityLabel = hasEditingAccountNameInput ? isBusy ? '清空重命名账号名称，处理中' : '清空重命名账号名称' : '重命名账号名称暂无内容可清空';",
    bindingSnippet: "accessibilityLabel={renameClearAccessibilityLabel}",
  },
];

const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const appSource = readText("App.tsx");

const normalizeExpression = (value: string) =>
  value
    .replace(/\s+/g, "")
    .replace(/^\((.*)\)$/u, "$1")
    .replace(/[()]/g, "");

const disabledStateAliases = new Map(
  Array.from(appSource.matchAll(/\bconst\s+(is[A-Z][A-Za-z0-9]*Disabled)\s*=\s*([^;]+);/gu)).map((match) => [
    match[1],
    normalizeExpression(match[2]),
  ]),
);
const busyOnlyAliasControls = new Set([
  "isInventoryExportDisabled",
  "isBackupExportDisabled",
  "isBackupImportDisabled",
]);

const extractBracedExpression = (block: string, marker: string) => {
  const start = block.indexOf(marker);
  if (start < 0) {
    return null;
  }
  const expressionStart = start + marker.length;
  let depth = 1;
  for (let index = expressionStart; index < block.length; index += 1) {
    const char = block[index];
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return block.slice(expressionStart, index).trim();
      }
    }
  }
  return null;
};

const extractLabel = (block: string) => {
  const quotedLabel = block.match(/accessibilityLabel="([^"]+)"/u)?.[1];
  if (quotedLabel) {
    return quotedLabel;
  }
  const templatedLabel = extractBracedExpression(block, "accessibilityLabel={");
  return templatedLabel ? templatedLabel.replace(/\s+/g, " ") : "unlabeled Pressable";
};

const lineForOffset = (offset: number) => appSource.slice(0, offset).split(/\r?\n/u).length;
const pressableBlocks = Array.from(appSource.matchAll(/<Pressable[\s\S]*?<\/Pressable>/gu)).map((match) => ({
  block: match[0],
  line: lineForOffset(match.index ?? 0),
}));

const checkedControls: CheckedControl[] = [];
const allowedDynamicTextColorControls: CheckedControl[] = [];
const issues: string[] = [];

for (const { block, line } of pressableBlocks) {
  const disabledCondition = extractBracedExpression(block, "disabled={");
  if (!disabledCondition) {
    continue;
  }
  const normalizedDisabled = normalizeExpression(disabledCondition);
  const hasComplexCondition =
    /[!|&?:<>]/u.test(disabledCondition) || /^is[A-Z][A-Za-z0-9]*Disabled$/u.test(disabledCondition);
  const hasBusyOnlyCondition =
    normalizedDisabled === "isBusy" ||
    (busyOnlyAliasControls.has(normalizedDisabled) && disabledStateAliases.get(normalizedDisabled) === "isBusy");
  if (!hasComplexCondition && !hasBusyOnlyCondition) {
    continue;
  }

  const label = extractLabel(block);
  const normalizedBlock = normalizeExpression(block);
  const hasStyleDisabled = normalizedBlock.includes(`${normalizedDisabled}&&styles.disabledButton`);
  const hasTextDisabled = normalizedBlock.includes(`${normalizedDisabled}&&styles.disabledButtonText`);
  const allowsDynamicReadableTextColor =
    block.includes("styles.inventoryCell") &&
    block.includes("{ color: textColor }") &&
    hasStyleDisabled;
  const accessibilityDisabled = block.match(/accessibilityState=\{\{[\s\S]*?disabled:\s*([^,}\n]+)/u)?.[1]?.trim();
  const hasAccessibilityDisabled =
    Boolean(accessibilityDisabled) && normalizeExpression(accessibilityDisabled as string) === normalizedDisabled;

  const checkedControl: CheckedControl = {
    line,
    label,
    disabledCondition: disabledCondition.replace(/\s+/g, " "),
    kind: hasBusyOnlyCondition ? "busy-only" : "complex",
  };
  checkedControls.push(checkedControl);
  if (allowsDynamicReadableTextColor) {
    allowedDynamicTextColorControls.push(checkedControl);
  }

  if (!hasStyleDisabled) {
    issues.push(`${line} ${label}: visual button disabled style does not use ${disabledCondition}`);
  }
  if (!hasTextDisabled && !allowsDynamicReadableTextColor) {
    issues.push(`${line} ${label}: disabled text style does not use ${disabledCondition}`);
  }
  if (!hasAccessibilityDisabled) {
    issues.push(`${line} ${label}: accessibility disabled state does not use ${disabledCondition}`);
  }
}

const complexDisabledControls = checkedControls.filter((control) => control.kind === "complex");
const busyOnlyDisabledControls = checkedControls.filter((control) => control.kind === "busy-only");

assert.equal(checkedControls.length, expectedCheckedControlCount, "disabled-state checked control count changed unexpectedly");
assert.equal(
  complexDisabledControls.length,
  expectedControlBreakdown.complex,
  "complex disabled Pressable coverage changed unexpectedly",
);
assert.equal(
  busyOnlyDisabledControls.length,
  expectedControlBreakdown.busyOnly,
  "busy-only disabled Pressable coverage changed unexpectedly",
);
assert.equal(
  allowedDynamicTextColorControls.length,
  expectedControlBreakdown.dynamicTextColorExceptions,
  "dynamic text-color disabled-state exception count changed unexpectedly",
);
for (const labelContract of expectedDynamicDisabledReasonLabels) {
  assert(appSource.includes(labelContract.conditionSnippet), `${labelContract.id} must define a dynamic disabled-reason accessibility label`);
  assert(appSource.includes(labelContract.bindingSnippet), `${labelContract.id} must bind its dynamic disabled-reason accessibility label`);
}
assert(
  appSource.includes("const noticeCloseActionText = isBusy ? '处理中' : '关闭';") &&
    appSource.includes("accessibilityState={{ disabled: isBusy, busy: isBusy }}") &&
    appSource.includes("notifyActionBusy();\n      return;"),
  "busy notice close button must stay clickable while exposing blocked busy state and feedback",
);
assert.deepEqual(issues, [], "complex Pressable disabled state consistency issues were found");

const completionBoundary = {
  isCompletionEvidence: false,
  sourceOrSavedWebOnly: true,
  executesNativeRuntime: false,
  executesNativeTouchHandling: false,
  executesNativeKeyboardFocus: false,
  executesNativeScreenReader: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  measuresNativeFrameTiming: false,
  replacesRealDeviceResponsiveness: false,
  replacesNativeVisualReview: false,
  replacesHumanVisualJudgment: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "real native/manual UI, accessibility, responsiveness, and visual review evidence plus zero-blocker completion audit",
};

assert.equal(completionBoundary.isCompletionEvidence, false, "disabled-state report must not be completion evidence");
assert.equal(completionBoundary.sourceOrSavedWebOnly, true, "disabled-state report must identify source or saved-Web scope");
assert.equal(completionBoundary.executesNativeTouchHandling, false, "disabled-state report must not execute native touch handling");
assert.equal(completionBoundary.executesNativeManualCases, false, "disabled-state report must not execute native/manual cases");
assert.equal(completionBoundary.collectsNativeEvidence, false, "disabled-state report must not collect native evidence");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "disabled-state report must not create or apply completed candidates",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "disabled-state report must not edit live manual results");
assert.equal(
  completionBoundary.replacesRealDeviceResponsiveness,
  false,
  "disabled-state report must not replace real-device responsiveness evidence",
);
assert.equal(completionBoundary.requiresRealNativeManualEvidence, true, "disabled-state report must require native/manual evidence");
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "disabled-state report must require a zero-blocker completion audit",
);

let report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  checkedControlCount: checkedControls.length,
  checkedControls,
  checkedControlBreakdown: {
    complex: complexDisabledControls.length,
    busyOnly: busyOnlyDisabledControls.length,
    dynamicTextColorExceptions: allowedDynamicTextColorControls.length,
  },
  dynamicTextColorExceptions: allowedDynamicTextColorControls,
  dynamicDisabledReasonLabels: expectedDynamicDisabledReasonLabels.map((labelContract) => ({
    id: labelContract.id,
    actionLabel: labelContract.actionLabel,
    disabledReasonLabel: labelContract.disabledReasonLabel,
    variableName: labelContract.variableName,
  })),
  completionBoundary,
  assertions: [
    "complex Pressable disabled conditions share the same visual disabled style",
    "complex Pressable disabled conditions share the same disabled text style",
    "complex Pressable disabled conditions share the same accessibility disabled state",
    "busy-only Pressable disabled conditions share the same visual, text, and accessibility disabled state",
    "busy notice close remains clickable during busy work and reports the blocked action instead of closing the notice",
    "inventory swatch Pressable controls may keep dynamic readable text color while still sharing visual and accessibility disabled state",
    "empty or default disabled utility controls expose reason-specific accessibility labels",
  ],
  limitation:
    "This verifier statically checks React Native Pressable disabled-state consistency in App.tsx, including busy-only controls. It does not execute native touch handling or replace device accessibility review.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Disabled-state consistency verification passed: ${checkedControls.length} controls.`);
