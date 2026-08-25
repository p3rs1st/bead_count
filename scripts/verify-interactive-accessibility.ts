import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type CheckedElement = {
  line: number;
  kind: "Pressable" | "TextInput" | "ActivityIndicator" | "progressbar" | "Image";
  label: string;
};

type CheckedDisabledPressable = {
  line: number;
  label: string;
  disabledCondition: string;
};

type CheckedEnabledPressableException = {
  line: number;
  label: string;
  reason: string;
};

type CheckedModal = {
  line: number;
  label: string;
};

type CheckedLiveRegion = {
  line: number;
  label: string;
};

type PressableActionCategory =
  | "async-feedback-covered"
  | "sync-visible-feedback-or-navigation"
  | "guarded-rendered-option"
  | "immediate-gesture-control"
  | "busy-feedback-exception";

type CheckedPressableAction = {
  line: number;
  label: string;
  onPress: string;
  category: PressableActionCategory;
};

type CheckedPressablePressIn = {
  line: number;
  label: string;
  onPressIn: string;
};

type KeyboardTapPersistence = {
  handledCount: number;
  containers: string[];
  dragDismissCount: number;
  dragDismissContainers: string[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "interactive-accessibility-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-interactive-accessibility.ts",
  "scripts/stableGeneratedReport.ts",
  "App.tsx",
] as const;
const expectedCounts = {
  Pressable: 74,
  TextInput: 12,
  Image: 2,
  ActivityIndicator: 2,
  progressbar: 2,
} as const;
const expectedCheckedElementCount = Object.values(expectedCounts).reduce((total, count) => total + count, 0);
const expectedDisabledPressableCount = 72;
const expectedEnabledPressableExceptionCount = 2;
const expectedModalCount = 6;
const expectedLiveRegionCount = 6;
const expectedPressablePressInHandlerCount = 0;
const expectedPressableActionCategoryCounts: Record<PressableActionCategory, number> = {
  "async-feedback-covered": 28,
  "sync-visible-feedback-or-navigation": 43,
  "guarded-rendered-option": 1,
  "immediate-gesture-control": 1,
  "busy-feedback-exception": 1,
};
const expectedPressableOnPressExpressions = [
  "() => { onChangeText(option.value); onBlur(); }",
  "onDoubleTapZoom",
  "dismissNotice",
  "onSingleApply",
  "clearSingleEditInput",
  "selectQueryColorForEdit",
  "fillQueryColorToBatch",
  "fillQueryPatternDemandToBatch",
  "clearQueryColor",
  "() => fillCollectionToBatch(collection.id)",
  "onBatchApply",
  "resetBatchInput",
  "onImportExcel",
  "resetLowStockTargetInput",
  "fillLowStockToBatch",
  "() => switchInventoryFilter(filter.key)",
  "clearInventorySearch",
  "resetInventoryListView",
  "() => selectInventoryItemForEdit(item.mard, item.coco)",
  "showMoreInventory",
  "collapseInventoryList",
  "resetInventoryListView",
  "clearPatternNameInput",
  "onImportPattern",
  "() => switchPatternFilter(filter.key)",
  "clearPatternSearch",
  "resetPatternListView",
  "fillFilteredPatternShortageToBatch",
  "() => openSelectedPattern(pattern)",
  "() => openZoomedPattern(pattern)",
  "() => rerunPatternRecognition(pattern)",
  "() => onPatternUsePress(pattern)",
  "() => requestRollbackPattern(pattern)",
  "() => onExportPattern(pattern)",
  "() => requestDeletePattern(pattern)",
  "showMorePatterns",
  "collapsePatternList",
  "resetPatternListView",
  "fillLowStockToBatch",
  "onExportInventory",
  "onExportBackup",
  "onImportBackup",
  "clearAccountSearch",
  "restoreAccountSearch",
  "clearRenameAccountInput",
  "cancelRenameAccount",
  "saveRenameAccount",
  "() => switchAccount(account.id)",
  "fillLowStockToBatch",
  "() => startRenameAccount(account.id, account.name)",
  "() => requestDeleteAccount(account.id)",
  "showMoreAccounts",
  "collapseAccountList",
  "restoreAccountSearch",
  "clearAccountNameInput",
  "addAccount",
  "() => switchTab(item.key)",
  "closeSelectedPattern",
  "() => fillShortageToBatch(selectedPattern, selectedPatternDetail.shortage)",
  "() => openZoomedPattern(selectedPattern)",
  "() => editPatternBeadInventory(bead.mard, bead.coco)",
  "showMorePatternDetailRows",
  "collapsePatternDetailRows",
  "closePatternActionDialog",
  "() => patternAction && fillShortageToBatch(patternAction, patternActionShortage)",
  "() => patternAction && deductPattern(patternAction, false)",
  "() => patternAction && deductPattern(patternAction, true)",
  "closeRollbackPatternDialog",
  "() => rollbackPatternTarget && rollbackPattern(rollbackPatternTarget)",
  "closeDeletePatternDialog",
  "() => deletePatternTarget && confirmDeletePattern(deletePatternTarget)",
  "closeDeleteAccountDialog",
  "confirmDeleteAccount",
  "closeZoomedPattern",
] as const;
const pressableActionCategoryByOnPress = new Map<string, PressableActionCategory>([
  ["onSingleApply", "async-feedback-covered"],
  ["fillQueryColorToBatch", "async-feedback-covered"],
  ["fillQueryPatternDemandToBatch", "async-feedback-covered"],
  ["() => fillCollectionToBatch(collection.id)", "async-feedback-covered"],
  ["onBatchApply", "async-feedback-covered"],
  ["onImportExcel", "async-feedback-covered"],
  ["fillLowStockToBatch", "async-feedback-covered"],
  ["onImportPattern", "async-feedback-covered"],
  ["fillFilteredPatternShortageToBatch", "async-feedback-covered"],
  ["() => openSelectedPattern(pattern)", "async-feedback-covered"],
  ["() => rerunPatternRecognition(pattern)", "async-feedback-covered"],
  ["() => onPatternUsePress(pattern)", "async-feedback-covered"],
  ["() => onExportPattern(pattern)", "async-feedback-covered"],
  ["onExportInventory", "async-feedback-covered"],
  ["onExportBackup", "async-feedback-covered"],
  ["onImportBackup", "async-feedback-covered"],
  ["saveRenameAccount", "async-feedback-covered"],
  ["() => switchAccount(account.id)", "async-feedback-covered"],
  ["addAccount", "async-feedback-covered"],
  ["() => fillShortageToBatch(selectedPattern, selectedPatternDetail.shortage)", "async-feedback-covered"],
  ["() => patternAction && fillShortageToBatch(patternAction, patternActionShortage)", "async-feedback-covered"],
  ["() => patternAction && deductPattern(patternAction, false)", "async-feedback-covered"],
  ["() => patternAction && deductPattern(patternAction, true)", "async-feedback-covered"],
  ["() => rollbackPatternTarget && rollbackPattern(rollbackPatternTarget)", "async-feedback-covered"],
  ["() => deletePatternTarget && confirmDeletePattern(deletePatternTarget)", "async-feedback-covered"],
  ["confirmDeleteAccount", "async-feedback-covered"],
  ["clearSingleEditInput", "sync-visible-feedback-or-navigation"],
  ["selectQueryColorForEdit", "sync-visible-feedback-or-navigation"],
  ["clearQueryColor", "sync-visible-feedback-or-navigation"],
  ["resetBatchInput", "sync-visible-feedback-or-navigation"],
  ["resetLowStockTargetInput", "sync-visible-feedback-or-navigation"],
  ["() => switchInventoryFilter(filter.key)", "sync-visible-feedback-or-navigation"],
  ["clearInventorySearch", "sync-visible-feedback-or-navigation"],
  ["resetInventoryListView", "sync-visible-feedback-or-navigation"],
  ["() => selectInventoryItemForEdit(item.mard, item.coco)", "sync-visible-feedback-or-navigation"],
  ["showMoreInventory", "sync-visible-feedback-or-navigation"],
  ["collapseInventoryList", "sync-visible-feedback-or-navigation"],
  ["clearPatternNameInput", "sync-visible-feedback-or-navigation"],
  ["() => switchPatternFilter(filter.key)", "sync-visible-feedback-or-navigation"],
  ["clearPatternSearch", "sync-visible-feedback-or-navigation"],
  ["resetPatternListView", "sync-visible-feedback-or-navigation"],
  ["() => openZoomedPattern(pattern)", "sync-visible-feedback-or-navigation"],
  ["() => requestRollbackPattern(pattern)", "sync-visible-feedback-or-navigation"],
  ["() => requestDeletePattern(pattern)", "sync-visible-feedback-or-navigation"],
  ["showMorePatterns", "sync-visible-feedback-or-navigation"],
  ["collapsePatternList", "sync-visible-feedback-or-navigation"],
  ["clearAccountSearch", "sync-visible-feedback-or-navigation"],
  ["restoreAccountSearch", "sync-visible-feedback-or-navigation"],
  ["clearRenameAccountInput", "sync-visible-feedback-or-navigation"],
  ["cancelRenameAccount", "sync-visible-feedback-or-navigation"],
  ["() => startRenameAccount(account.id, account.name)", "sync-visible-feedback-or-navigation"],
  ["() => requestDeleteAccount(account.id)", "sync-visible-feedback-or-navigation"],
  ["showMoreAccounts", "sync-visible-feedback-or-navigation"],
  ["collapseAccountList", "sync-visible-feedback-or-navigation"],
  ["clearAccountNameInput", "sync-visible-feedback-or-navigation"],
  ["() => switchTab(item.key)", "sync-visible-feedback-or-navigation"],
  ["closeSelectedPattern", "sync-visible-feedback-or-navigation"],
  ["() => openZoomedPattern(selectedPattern)", "sync-visible-feedback-or-navigation"],
  ["() => editPatternBeadInventory(bead.mard, bead.coco)", "sync-visible-feedback-or-navigation"],
  ["showMorePatternDetailRows", "sync-visible-feedback-or-navigation"],
  ["collapsePatternDetailRows", "sync-visible-feedback-or-navigation"],
  ["closePatternActionDialog", "sync-visible-feedback-or-navigation"],
  ["closeRollbackPatternDialog", "sync-visible-feedback-or-navigation"],
  ["closeDeletePatternDialog", "sync-visible-feedback-or-navigation"],
  ["closeDeleteAccountDialog", "sync-visible-feedback-or-navigation"],
  ["closeZoomedPattern", "sync-visible-feedback-or-navigation"],
  ["() => { onChangeText(option.value); onBlur(); }", "guarded-rendered-option"],
  ["onDoubleTapZoom", "immediate-gesture-control"],
  ["dismissNotice", "busy-feedback-exception"],
]);

const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const appSource = readText("App.tsx");

const countOccurrences = (source: string, needle: string) => source.split(needle).length - 1;

const lineForOffset = (offset: number) => appSource.slice(0, offset).split(/\r?\n/u).length;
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
  const bracedLabel = extractBracedExpression(block, "accessibilityLabel={");
  return bracedLabel ? bracedLabel.replace(/\s+/g, " ") : "";
};
const blocks = (regex: RegExp) =>
  Array.from(appSource.matchAll(regex)).map((match) => ({
    block: match[0],
    line: lineForOffset(match.index ?? 0),
  }));

const checkedElements: CheckedElement[] = [];
const checkedDisabledPressables: CheckedDisabledPressable[] = [];
const checkedEnabledPressableExceptions: CheckedEnabledPressableException[] = [];
const checkedModals: CheckedModal[] = [];
const checkedLiveRegions: CheckedLiveRegion[] = [];
const checkedPressableActions: CheckedPressableAction[] = [];
const checkedPressablePressInHandlers: CheckedPressablePressIn[] = [];
const issues: string[] = [];

for (const { block, line } of blocks(/<Modal[\s\S]*?<\/Modal>/gu)) {
  if (!block.includes("onRequestClose={")) {
    issues.push(`${line} Modal is missing onRequestClose`);
  }
  const modalContentStart = block.match(/<(SafeAreaView|View)[\s\S]*?accessibilityLabel=/u);
  if (!modalContentStart) {
    issues.push(`${line} Modal is missing a labelled root view`);
  }
  const label = modalContentStart ? extractLabel(block.slice(modalContentStart.index ?? 0)) : "";
  if (!label) {
    issues.push(`${line} Modal root is missing an accessibilityLabel`);
  }
  if (!block.includes("accessibilityViewIsModal")) {
    issues.push(`${line} Modal root is missing accessibilityViewIsModal`);
  }
  checkedModals.push({ line, label });
}

for (const { block, line } of blocks(/<Pressable[\s\S]*?<\/Pressable>/gu)) {
  const label = extractLabel(block);
  const onPress = extractBracedExpression(block, "onPress={")?.replace(/\s+/g, " ") ?? "";
  const onPressIn = extractBracedExpression(block, "onPressIn={")?.replace(/\s+/g, " ") ?? "";
  const actionCategory = pressableActionCategoryByOnPress.get(onPress);
  if (!label) {
    issues.push(`${line} Pressable is missing an accessibilityLabel`);
  }
  if (!onPress) {
    issues.push(`${line} Pressable is missing an onPress handler`);
  }
  if (!actionCategory) {
    issues.push(`${line} Pressable onPress={${onPress}} is not classified by feedback behavior`);
  } else {
    checkedPressableActions.push({
      line,
      label,
      onPress,
      category: actionCategory,
    });
  }
  if (onPressIn) {
    checkedPressablePressInHandlers.push({ line, label, onPressIn });
    if (onPressIn === onPress) {
      issues.push(`${line} Pressable binds ${onPress} to both onPressIn and onPress`);
    }
  }
  if (!block.includes('accessibilityRole="button"')) {
    issues.push(`${line} Pressable is missing accessibilityRole="button"`);
  }
  if (!block.includes("accessibilityHint=")) {
    issues.push(`${line} Pressable is missing accessibilityHint`);
  }
  const accessibilityState = extractBracedExpression(block, "accessibilityState={");
  if (!accessibilityState) {
    issues.push(`${line} Pressable is missing accessibilityState`);
  } else if (!/disabled\s*:/u.test(accessibilityState)) {
    issues.push(`${line} Pressable accessibilityState is missing disabled`);
  }
  const disabledCondition = extractBracedExpression(block, "disabled={");
  if (disabledCondition) {
    checkedDisabledPressables.push({
      line,
      label,
      disabledCondition: disabledCondition.replace(/\s+/g, " "),
    });
  } else {
    const isColorSuggestionOption =
      block.includes("selected && styles.suggestionItemSelected") &&
      block.includes("pressed && styles.suggestionItemPressed") &&
      block.includes("accessibilityState={{ selected, disabled: false }}") &&
      block.includes("accessibilityLabel={`${label} 色号 ${option.value}，${option.pairedLabel}${selected ? '，当前输入' : ''}`}") &&
      block.includes("onChangeText(option.value);") &&
      appSource.includes("const suggestionLabel = `${option.value} · ${option.pairedLabel}`;") &&
      appSource.includes("const selectedSuggestionValue = codeKind === 'coco' ? normalizeCocoCode(value) : normalizeMardCode(value);") &&
      appSource.includes("const isSuggestionOpen = focused && !disabled;") &&
      appSource.includes("{isSuggestionOpen ? (");
    const isBusyNoticeCloseButton =
      block.includes("accessibilityLabel={noticeCloseAccessibilityLabel}") &&
      block.includes("accessibilityHint={noticeCloseAccessibilityHint}") &&
      block.includes("accessibilityState={{ disabled: isBusy, busy: isBusy }}") &&
      block.includes("onPress={dismissNotice}") &&
      appSource.includes("const noticeCloseActionText = isBusy ? '处理中' : '关闭';") &&
      appSource.includes("notifyActionBusy();\n      return;");
    if (isColorSuggestionOption) {
      checkedEnabledPressableExceptions.push({
        line,
        label,
        reason: "ColorCodeInput suggestion options are only rendered inside the parent focused && !disabled gate.",
      });
    } else if (isBusyNoticeCloseButton) {
      checkedEnabledPressableExceptions.push({
        line,
        label,
        reason: "The notice close button stays clickable during busy work so it can show an explicit blocked-action notice.",
      });
    } else {
      issues.push(`${line} Pressable without disabled state is not an allowed enabled-only control`);
    }
  }
  checkedElements.push({ line, kind: "Pressable", label });
}

for (const { block, line } of blocks(/<TextInput[\s\S]*?\/>/gu)) {
  const label = extractLabel(block);
  if (!label) {
    issues.push(`${line} TextInput is missing an accessibilityLabel`);
  }
  if (!block.includes("accessibilityState={{")) {
    issues.push(`${line} TextInput is missing accessibilityState`);
  }
  checkedElements.push({ line, kind: "TextInput", label });
}

for (const { block, line } of blocks(/<Image[\s\S]*?\/>/gu)) {
  const label = extractLabel(block);
  if (!label) {
    issues.push(`${line} Image is missing an accessibilityLabel`);
  }
  if (!block.includes('accessibilityRole="image"')) {
    issues.push(`${line} Image is missing accessibilityRole="image"`);
  }
  checkedElements.push({ line, kind: "Image", label });
}

for (const { block, line } of blocks(/<ActivityIndicator[\s\S]*?\/>/gu)) {
  const label = extractLabel(block);
  if (!label) {
    issues.push(`${line} ActivityIndicator is missing an accessibilityLabel`);
  }
  checkedElements.push({ line, kind: "ActivityIndicator", label });
}

for (const { block, line } of blocks(/<[^>]+accessibilityRole="progressbar"[\s\S]*?>/gu)) {
  const label = extractLabel(block);
  if (!label) {
    issues.push(`${line} progressbar is missing an accessibilityLabel`);
  }
  if (!block.includes('accessibilityLiveRegion="polite"')) {
    issues.push(`${line} progressbar is missing polite accessibilityLiveRegion`);
  }
  checkedElements.push({ line, kind: "progressbar", label });
}

for (const { block, line } of blocks(/<[^>]+accessibilityLiveRegion="polite"[\s\S]*?>/gu)) {
  if (block.includes('accessibilityRole="progressbar"')) {
    continue;
  }
  const label = extractLabel(block);
  if (!label) {
    issues.push(`${line} polite live region is missing an accessibilityLabel`);
  }
  checkedLiveRegions.push({ line, label });
}

const counts = checkedElements.reduce<Record<string, number>>((summary, element) => {
  summary[element.kind] = (summary[element.kind] ?? 0) + 1;
  return summary;
}, {});

assert.equal(
  checkedElements.length,
  expectedCheckedElementCount,
  "interactive accessibility checked element count changed unexpectedly",
);
assert.deepEqual(counts, expectedCounts, "interactive accessibility element-kind matrix changed unexpectedly");
assert.deepEqual(
  checkedPressableActions.map((action) => action.onPress),
  [...expectedPressableOnPressExpressions],
  "interactive accessibility Pressable action inventory changed unexpectedly",
);
assert.deepEqual(
  checkedPressableActions.reduce<Record<PressableActionCategory, number>>(
    (summary, action) => ({
      ...summary,
      [action.category]: summary[action.category] + 1,
    }),
    { ...expectedPressableActionCategoryCounts, ...Object.fromEntries(Object.keys(expectedPressableActionCategoryCounts).map((key) => [key, 0])) },
  ),
  expectedPressableActionCategoryCounts,
  "interactive accessibility Pressable action category matrix changed unexpectedly",
);
assert.equal(
  checkedDisabledPressables.length,
  expectedDisabledPressableCount,
  "interactive accessibility disabled Pressable count changed unexpectedly",
);
assert.equal(
  checkedEnabledPressableExceptions.length,
  expectedEnabledPressableExceptionCount,
  "enabled-only Pressable exception count changed unexpectedly",
);
assert.equal(checkedModals.length, expectedModalCount, "interactive accessibility modal count changed unexpectedly");
assert.equal(
  checkedLiveRegions.length,
  expectedLiveRegionCount,
  "interactive accessibility live-region count changed unexpectedly",
);
assert.equal(
  checkedPressablePressInHandlers.length,
  expectedPressablePressInHandlerCount,
  "interactive accessibility Pressable onPressIn handler count changed unexpectedly",
);
assert(
  ["单色预览", "查询颜色结果", "批量预览", "低库存预警", "操作通知"].every((label) =>
    checkedLiveRegions.some((region) => region.label === label),
  ),
  "interactive accessibility check must cover dynamic preview, query, low-stock, and notice live regions",
);
assert(appSource.includes('accessibilityLabel={`${pattern.name} 图纸预览图片`}'), "pattern thumbnail images must expose pattern-specific labels");
assert(appSource.includes('accessibilityLabel={`${selectedPattern.name} 图纸明细图片`}'), "pattern detail images must expose pattern-specific labels");
assert(appSource.includes('accessibilityLabel={`${zoomedPattern.name} 全屏图纸图片`}'), "fullscreen pattern images must expose pattern-specific labels");
assert(
  appSource.includes("const selectedPatternDialogAccessibilityHint = [") &&
    appSource.includes("accessibilityHint={selectedPatternDialogAccessibilityHint}"),
  "pattern detail modal must expose status, usage, and stock summary through its accessibility hint",
);
assert(
  appSource.includes("const zoomedPatternModalAccessibilityHint = '双指缩放或拖动查看图纸细节，关闭后返回图纸明细';") &&
    appSource.includes("accessibilityHint={zoomedPatternModalAccessibilityHint}"),
  "fullscreen pattern modal must expose pinch and drag affordance in its accessibility hint",
);
assert(
  appSource.includes("const zoomableImageAccessibilityHint =\n    '双击可在放大和原始大小之间切换；双指缩放，放大后拖动查看细节。';") &&
    countOccurrences(appSource, "accessibilityHint={zoomableImageAccessibilityHint}") === 2,
  "zoomable image gesture surface must expose double-tap, pinch, and drag affordances through accessibility hints",
);
assert(
  appSource.includes("? `切换到${item.label}页，${summary.accessibilityLabel}，处理中`"),
  "busy tabs must expose the processing reason in their accessibility labels",
);
assert(
  appSource.includes("accessibilityHint: isBusy\n        ? '当前正在处理操作，完成前不能切换页面。'") &&
    appSource.includes("? `${item.label}页当前已打开；切换页面不会修改库存、图纸或账号数据。`") &&
    appSource.includes(": `会打开${item.label}页，只切换工作区，不会修改库存、图纸或账号数据。`") &&
    appSource.includes("accessibilityHint={item.accessibilityHint}"),
  "bottom tabs must explain navigation impact and selected or busy state through accessibility hints",
);
assert(
  appSource.includes("const noticeCloseAccessibilityLabel = isBusy ? '关闭操作通知，处理中' : '关闭操作通知';") &&
    appSource.includes("const noticeCloseAccessibilityHint = isBusy\n    ? '当前操作还在处理中，本次点击不会关闭通知、重复执行操作或修改库存、图纸、账号数据和页面草稿；完成或失败都会提示结果。'\n    : '只会关闭当前提示，不会修改库存、图纸或账号数据。';") &&
    appSource.includes("accessibilityLabel={noticeCloseAccessibilityLabel}") &&
    appSource.includes("accessibilityHint={noticeCloseAccessibilityHint}"),
  "busy notice close button must expose the processing reason and blocked close state in its accessibility metadata",
);
assert(
  [
    "const busyDismissAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能关闭或取消此面板。` : hint;",
    "const selectedPatternCloseAccessibilityLabel = isBusy ? '关闭图纸明细，处理中' : '关闭图纸明细';",
    "const selectedPatternCloseAccessibilityHint = busyDismissAccessibilityHint('只会关闭图纸明细并返回图纸列表，不会修改图纸、库存、账号数据或页面草稿。');",
    "const zoomedPatternCloseAccessibilityLabel = isBusy ? '关闭全屏图纸，处理中' : '关闭全屏图纸';",
    "const zoomedPatternCloseAccessibilityHint = busyDismissAccessibilityHint('只会关闭全屏图纸并返回图纸明细，不会修改图纸、库存、账号数据或页面草稿。');",
    "const patternActionCancelAccessibilityLabel = isBusy ? '取消图纸扣减，处理中' : '取消图纸扣减';",
    "const patternRollbackCancelAccessibilityLabel = isBusy ? '取消回退图纸，处理中' : '取消回退图纸';",
    "const patternDeleteCancelAccessibilityLabel = isBusy ? '取消删除图纸，处理中' : '取消删除图纸';",
    "const accountDeleteCancelAccessibilityLabel = isBusy ? '取消删除账号，处理中' : '取消删除账号';",
    "const patternActionCancelAccessibilityHint = busyDismissAccessibilityHint('只会关闭扣减确认，图纸保持未扣减；不会扣减库存、修改图纸状态、账号数据或页面草稿。');",
    "const patternRollbackCancelAccessibilityHint = busyDismissAccessibilityHint('只会关闭回退确认，图纸保持已扣减；不会恢复库存、修改图纸状态、账号数据或页面草稿。');",
    "const patternDeleteCancelAccessibilityHint = busyDismissAccessibilityHint('只会关闭删除确认，图纸会保留；不会删除图纸、扣减或回退库存，也不会修改账号数据或页面草稿。');",
    "const accountDeleteCancelAccessibilityHint = busyDismissAccessibilityHint('只会关闭删除确认，不会删除账号、切换账号或修改库存、图纸、账号数据。');",
    "const renameCancelAccessibilityLabel = isBusy ? '取消重命名账号，处理中' : '取消重命名账号';",
    "const renameCancelAccessibilityHint = busyDismissAccessibilityHint('只会退出重命名编辑；不会保存账号名称、切换账号或修改库存、图纸、账号数据。');",
    "accessibilityLabel={selectedPatternCloseAccessibilityLabel}",
    "accessibilityLabel={zoomedPatternCloseAccessibilityLabel}",
    "accessibilityHint={selectedPatternCloseAccessibilityHint}",
    "accessibilityHint={zoomedPatternCloseAccessibilityHint}",
    "accessibilityLabel={patternActionCancelAccessibilityLabel}",
    "accessibilityLabel={patternRollbackCancelAccessibilityLabel}",
    "accessibilityLabel={patternDeleteCancelAccessibilityLabel}",
    "accessibilityLabel={accountDeleteCancelAccessibilityLabel}",
    "accessibilityLabel={renameCancelAccessibilityLabel}",
    "accessibilityHint={patternActionCancelAccessibilityHint}",
    "accessibilityHint={patternRollbackCancelAccessibilityHint}",
    "accessibilityHint={patternDeleteCancelAccessibilityHint}",
    "accessibilityHint={accountDeleteCancelAccessibilityHint}",
    "accessibilityHint={renameCancelAccessibilityHint}",
  ].every((snippet) => appSource.includes(snippet)),
  "busy modal close and cancel buttons must expose the processing reason and non-mutating cancel impact in their accessibility metadata",
);
assert(
  [
    "const patternDeductBusyActionText = busy === '计算扣减' ? '计算中' : '保存中';",
    "const patternRollbackBusyActionText = busy === '计算回退' ? '计算中' : '保存中';",
    "const patternDeleteBusyActionText = busy === '计算删除' ? '计算中' : '保存中';",
    "const patternDeductConfirmAccessibilityLabel = isBusy\n    ? `确认扣减图纸库存，${patternDeductBusyActionText}`\n    : patternActionShortageCount\n      ? '确认扣减图纸库存，先补缺口'\n      : '确认扣减图纸库存';",
    "const patternForceDeductAccessibilityLabel = isBusy\n    ? `强制扣减图纸库存到零，${patternDeductBusyActionText}`\n    : '强制扣减图纸库存到零，数量强制扣减';",
    "const appendCompletionFeedbackHint = (text: string) => `${text}完成或失败都会提示。`;",
    "const busyConfirmActionAccessibilityHint = (hint: string, action: string) => isBusy ? `${hint}当前正在处理操作，完成前不能${action}。` : hint;",
    "const singleApplyAccessibilityHint = !hasSingleEditInput\n    ? '填写 MARD 或 COCO，并填写非 0 整数数量后才能应用。'\n    : singleEditInvalidReason\n      ? `${singleEditInvalidReason}已保留单色编辑草稿，可修正内容或清空输入，库存数量未改变。`\n      : busyConfirmActionAccessibilityHint(",
    "const batchApplyAccessibilityHint = hasBatchInput\n    ? batchPreview.invalidSharedAmount",
    "共享数量需填写非 0 整数；已保留批量输入草稿，可修正数量或重置输入，库存数量未改变。",
    "当前没有可应用的有效颜色或数量；已保留批量输入草稿，可修正内容或重置输入，库存数量未改变。",
    "const patternDeductConfirmAccessibilityHint = patternActionShortageCount\n    ? '库存不足时普通扣减不可用，可先补齐缺口或使用强制扣减。'\n    : busyConfirmActionAccessibilityHint(",
    "busyConfirmActionAccessibilityHint(\n      appendCompletionFeedbackHint('会按该图纸用量扣减当前账号库存，并把图纸标记为已扣减。'),\n      '重复确认扣减',\n    );",
    "const patternForceDeductAccessibilityHint = busyConfirmActionAccessibilityHint(\n    appendCompletionFeedbackHint('库存不足时也会扣减该图纸用量，缺货颜色会扣到零，并把图纸标记为已扣减。'),\n    '重复强制扣减',\n  );",
    "const patternRollbackConfirmAccessibilityLabel = isBusy ? `确认回退图纸库存，${patternRollbackBusyActionText}` : '确认回退图纸库存';",
    "const patternDeleteConfirmAccessibilityLabel = isBusy ? `确认删除图纸，${patternDeleteBusyActionText}` : '确认删除图纸';",
    "const accountDeleteConfirmBusyActionText = busy === '整理删除' ? '整理中' : '保存中';",
    "const accountDeleteConfirmAccessibilityLabel = isBusy ? `确认删除账号，${accountDeleteConfirmBusyActionText}` : '确认删除账号';",
    "const patternRollbackConfirmAccessibilityHint = busyConfirmActionAccessibilityHint(\n    appendCompletionFeedbackHint(rollbackPatternImpactText || '会恢复该图纸上次实际扣减的库存。'),\n    '重复确认回退',\n  );",
    "const patternDeleteConfirmAccessibilityHint = busyConfirmActionAccessibilityHint(\n    appendCompletionFeedbackHint(deletePatternImpactText || '会删除图纸记录，库存数量不会扣减或回退，已扣减图纸删除后也不会自动恢复库存。'),\n    '重复确认删除图纸',\n  );",
    "const deleteAccountSwitchText = deleteAccountTarget && deleteAccountNextActiveName\n    ? state?.activeAccountId === deleteAccountTarget.id\n      ? `删除后会切换到 ${deleteAccountNextActiveName}。`\n      : `当前账号仍为 ${deleteAccountNextActiveName}。`\n    : '';",
    "const deleteAccountImpactText = deleteAccountDataLossText\n    ? [deleteAccountDataLossText, deleteAccountSwitchText].filter(Boolean).join(' ')\n    : '';",
    "const accountDeleteConfirmAccessibilityHint = busyConfirmActionAccessibilityHint(\n    appendCompletionFeedbackHint(deleteAccountImpactText || '会删除该账号的库存和图纸记录。'),\n    '重复确认删除账号',\n  );",
    "const accountCreateBusyActionText = busy === '检查账号' ? '检查中' : '保存中';",
    "const accountCreateAccessibilityLabel = isBusy",
    "? '创建账号并切换，名称重复'",
    "const renameSaveBusyActionText = busy === '检查账号' ? '检查中' : '保存中';",
    "const renameSaveAccessibilityLabel = isBusy",
    "? '保存重命名账号，名称重复'",
    "? '保存重命名账号，未改名'",
    "busyConfirmActionAccessibilityHint(",
    "appendCompletionFeedbackHint('只会保存这个账号名称；不会切换账号，除账号名称外不会修改库存、图纸或账号数据。'),",
    "'重复保存账号名称',",
    "accessibilityLabel={patternDeductConfirmAccessibilityLabel}",
    "accessibilityLabel={patternForceDeductAccessibilityLabel}",
    "accessibilityHint={patternDeductConfirmAccessibilityHint}",
    "accessibilityHint={patternForceDeductAccessibilityHint}",
    "accessibilityLabel={patternRollbackConfirmAccessibilityLabel}",
    "accessibilityLabel={patternDeleteConfirmAccessibilityLabel}",
    "accessibilityLabel={accountDeleteConfirmAccessibilityLabel}",
    "accessibilityHint={patternRollbackConfirmAccessibilityHint}",
    "accessibilityHint={patternDeleteConfirmAccessibilityHint}",
    "accessibilityHint={accountDeleteConfirmAccessibilityHint}",
    "accessibilityHint={singleApplyAccessibilityHint}",
    "accessibilityHint={batchApplyAccessibilityHint}",
    "accessibilityLabel={accountCreateAccessibilityLabel}",
    "accessibilityLabel={renameSaveAccessibilityLabel}",
  ].every((snippet) => appSource.includes(snippet)),
  "busy save and confirm buttons must expose the save reason and mutating impact in their accessibility metadata",
);
assert(
  [
    "const rollbackPatternDialogAccessibilityHint = [rollbackPatternConfirmText, rollbackPatternImpactText].filter(Boolean).join(' ');",
    "accessibilityHint={rollbackPatternDialogAccessibilityHint}",
    "const deletePatternDialogAccessibilityHint = [deletePatternConfirmText, deletePatternImpactText].filter(Boolean).join(' ');",
    "accessibilityHint={deletePatternDialogAccessibilityHint}",
    "const deleteAccountDialogAccessibilityHint = [deleteAccountConfirmText, deleteAccountImpactText].filter(Boolean).join(' ');",
    "accessibilityHint={deleteAccountDialogAccessibilityHint}",
  ].every((snippet) => appSource.includes(snippet)),
  "destructive confirmation modals must expose visible impact text through accessibility hints",
);
assert(
  [
    "const isExcelImportBusy = excelImportBusyLabels.has(busy);",
    "const excelImportActionText = busy === '选择 Excel' ? '选择中' : isExcelImportBusy ? '导入中' : `Excel 导入到${dataActionAccountName}`;",
    "const excelImportBusyAccessibilityText = isExcelImportBusy ? excelImportActionText : '处理中';",
    "const excelImportAccessibilityLabel = isBusy ? `导入 Excel 库存增删记录到${activeAccountName}，${excelImportBusyAccessibilityText}` : `导入 Excel 库存增删记录到${activeAccountName}`;",
    "const patternImportActionText = busy === '选择图纸' ? '选择中' : busy === '准备图纸' ? '准备中' : busy === '识别图纸' ? '识别中' : busy === '保存识别结果' ? '保存中' : `图纸导入到${dataActionAccountName}`;",
    "const patternImportBusyAccessibilityText = isPatternImportBusy ? patternImportActionText : '处理中';",
    "const patternImportAccessibilityLabel = isBusy ? `选择图纸图片并识别到${activeAccountName}，${patternImportBusyAccessibilityText}` : `选择图纸图片并识别到${activeAccountName}`;",
    "const dataActionAccountName = accountTabMetaName;",
    "const isInventoryExportBusy = inventoryExportBusyLabels.has(busy);",
    "const inventoryExportActionText = isInventoryExportBusy ? '导出中' : `导出${dataActionAccountName}库存 Excel`;",
    "const backupExportActionText = isBackupExportProgressBusy ? '导出中' : `导出${dataActionAccountName}完整备份`;",
    "const backupImportActionText = busy === '选择备份' ? '选择中' : isBackupImportProgressBusy ? '导入中' : `导入备份到${dataActionAccountName}`;",
    "const inventoryExportBusyAccessibilityText = isInventoryExportBusy ? inventoryExportActionText : '处理中';",
    "const backupExportBusyAccessibilityText = isBackupExportBusy ? backupExportActionText : '处理中';",
    "const backupImportBusyAccessibilityText = isBackupImportBusy ? backupImportActionText : '处理中';",
    "const inventoryExportAccessibilityLabel = isBusy ? `导出${activeAccountName}库存 Excel，${inventoryExportBusyAccessibilityText}` : `导出${activeAccountName}库存 Excel`;",
    "const backupExportAccessibilityLabel = isBusy ? `导出${activeAccountName}完整数据备份，${backupExportBusyAccessibilityText}` : `导出${activeAccountName}完整数据备份`;",
    "const backupImportAccessibilityLabel = isBusy ? `导入完整数据备份到${activeAccountName}，${backupImportBusyAccessibilityText}` : `导入完整数据备份到${activeAccountName}`;",
    "const busyFileActionAccessibilityHint = (hint: string, action: string) => isBusy ? `${hint}当前正在处理操作，完成前不能${action}。` : hint;",
    "const excelImportBaseAccessibilityHint = `会打开文件选择器，并把 Excel 增删记录应用到当前账号：${activeAccount?.name ?? '当前账号'}；正数增加、负数扣减，其他账号不会被修改，完成或失败都会提示。`;",
    "const excelImportAccessibilityHint = busyFileActionAccessibilityHint(excelImportBaseAccessibilityHint, '再次导入 Excel');",
    "const patternImportBaseAccessibilityHint = `会打开图片选择器，以 ${trimmedPatternName || '图片文件名'} 新增图纸到当前账号：${activeAccount?.name ?? '当前账号'}，并在后台识别用量；不会立即扣减库存，完成或失败都会提示。`;",
    "const patternImportAccessibilityHint = busyFileActionAccessibilityHint(patternImportBaseAccessibilityHint, '选择或识别新图纸');",
    "const inventoryExportBaseAccessibilityHint = `会导出 ${activeAccount?.name ?? '当前账号'} 的库存 Excel，适合补货核对；不会修改库存、图纸或账号数据，完成或失败都会提示。`;",
    "const inventoryExportAccessibilityHint = busyFileActionAccessibilityHint(inventoryExportBaseAccessibilityHint, '再次导出库存');",
    "const backupExportBaseAccessibilityHint = `会导出 ${activeAccount?.name ?? '当前账号'} 的完整备份，包含库存、图纸记录和图片；不会修改账号数据，完成或失败都会提示。`;",
    "const backupExportAccessibilityHint = busyFileActionAccessibilityHint(backupExportBaseAccessibilityHint, '再次导出完整备份');",
    "const backupImportBaseAccessibilityHint = `会打开文件选择器，并把完整备份合并到当前账号：${activeAccount?.name ?? '当前账号'}；其他账号不会被覆盖，同色库存按数量累加，图纸会新增到列表顶部，完成或失败都会提示。`;",
    "const backupImportAccessibilityHint = busyFileActionAccessibilityHint(backupImportBaseAccessibilityHint, '再次导入完整备份');",
    "accessibilityLabel={excelImportAccessibilityLabel}",
    "accessibilityLabel={patternImportAccessibilityLabel}",
    "accessibilityLabel={inventoryExportAccessibilityLabel}",
    "accessibilityLabel={backupExportAccessibilityLabel}",
    "accessibilityLabel={backupImportAccessibilityLabel}",
    "accessibilityHint={excelImportAccessibilityHint}",
    "accessibilityHint={patternImportAccessibilityHint}",
    "accessibilityHint={inventoryExportAccessibilityHint}",
    "accessibilityHint={backupExportAccessibilityHint}",
    "accessibilityHint={backupImportAccessibilityHint}",
  ].every((snippet) => appSource.includes(snippet)),
  "busy file import and export buttons must expose their current phase and data impact in accessibility metadata",
);
assert(
  [
    "const lowStockBatchFillAccessibilityHint = hasLowStockReplenishment\n    ? `会把 ${lowStockReplenishRows.length} 色低库存建议补货填入批量输入，补到 ${lowStockTarget} 个共需 ${lowStockReplenishTotal} 个；仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${totalBeads + lowStockReplenishTotal} 个。`\n    : '当前没有需要填入批量输入的补货数量，不会修改库存数量。';",
    "accessibilityHint={busyBatchFillAccessibilityHint(lowStockBatchFillAccessibilityHint)}",
    "const batchInputOnlyAccessibilityHint = '只会把内容填入批量输入，仅更新批量输入，库存数量未改变；批量应用后才会修改库存。';",
    "const unavailableBatchInputAccessibilityHint = '当前没有可填入批量输入的数量，不会修改库存或图纸。';",
    "const accountCreateBaseAccessibilityHint = isDuplicateAccountNameDraft\n    ? `已存在名为“${trimmedAccountName}”的账号，请换一个名称；已保留待创建名称草稿，没有新增账号、切换当前账号或修改库存、图纸。`",
    "const accountCreateAccessibilityHint = busyAccountActionAccessibilityHint(accountCreateBaseAccessibilityHint, '创建或切换账号');",
    "const queryEditAccessibilityHint = queryColor\n    ? busyInputAccessibilityHint(`会把 ${displayCode(queryColor.mard, queryColor.coco)} 填入单色编辑，当前库存 ${queryInventoryCount} 个；不会立即修改库存，检查数量后点应用保存。`)\n    : '先查询到有效 MARD 或 COCO 色号后才能编辑。';",
    "const queryReplenishAccessibilityHint = queryColor && queryReplenishAmount > 0\n    ? `会把 ${displayCode(queryColor.mard, queryColor.coco)} 需补 ${queryReplenishAmount} 个填入批量输入，仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${totalBeads + queryReplenishAmount} 个。`\n    : unavailableBatchInputAccessibilityHint;",
    "const queryPatternDemandFillAccessibilityHint = queryColor && queryPatternDemand?.combinedMissing\n    ? `会把 ${displayCode(queryColor.mard, queryColor.coco)} 当前未扣减图纸缺口 ${queryPatternDemand.combinedMissing} 个填入批量输入，仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${totalBeads + queryPatternDemand.combinedMissing} 个。`\n    : unavailableBatchInputAccessibilityHint;",
    "const collectionFillAccessibilityHint = (label: string, colorCount: number) => `会把 ${label} 的 ${colorCount} 种颜色填入批量输入，共享数量会清空；仅更新批量输入，库存数量未改变；批量应用后才会修改库存。`;",
    "const inputClearAccessibilityHint = '只会清空当前输入内容，不会修改库存、图纸或账号数据。';",
    "const busyClearAccessibilityHint = (hint: string, target = '此输入内容') => isBusy ? `${hint}当前正在处理操作，完成前不能清空或重置${target}。` : hint;",
    "const busyAccountActionAccessibilityHint = (hint: string, action: string) => isBusy ? `${hint}当前正在处理操作，完成前不能${action}。` : hint;",
    "const inventorySearchInputAccessibilityHint = '按 MARD 或 COCO 色号筛选当前库存列表，只改变显示结果，不会修改库存数量、单色编辑、批量输入或查询草稿。';",
    "const singleClearAccessibilityHint = hasSingleEditInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '单色编辑输入') : '当前没有可清空的单色编辑输入。';",
    "const queryClearAccessibilityHint = hasQueryInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '查询输入') : '当前没有可清空的查询输入。';",
    "const batchResetAccessibilityHint = hasBatchInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '批量输入') : '当前没有可重置的批量输入。';",
    "const inventorySearchClearAccessibilityHint = hasInventorySearch ? busyClearAccessibilityHint(inputClearAccessibilityHint, '库存搜索输入') : '当前没有可清空的库存搜索输入。';",
    "const patternSearchInputAccessibilityHint = '按图纸名称、MARD 或 COCO 色号筛选图纸列表，只改变显示结果，不会修改图纸、库存、账号数据或页面草稿。';",
    "const patternNameClearAccessibilityHint = hasPatternNameInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '图纸名称输入') : '当前没有可清空的图纸名称输入。';",
    "const patternSearchClearAccessibilityHint = hasPatternSearch ? busyClearAccessibilityHint(inputClearAccessibilityHint, '图纸搜索输入') : '当前没有可清空的图纸搜索输入。';",
    "const accountSearchInputAccessibilityHint = '按账号名称、库存色号、图纸名称或图纸用色筛选账号列表，只改变显示结果，不会切换当前账号或修改账号列表、库存、图纸、页面草稿。';",
    "const accountSearchClearAccessibilityHint = hasAccountSearch ? busyClearAccessibilityHint(inputClearAccessibilityHint, '账号搜索输入') : '当前没有可清空的账号搜索输入。';",
    "const accountNameClearAccessibilityHint = hasAccountNameInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '新账号名称输入') : '当前没有可清空的新账号名称输入。';",
    "const accountNameInputAccessibilityHint = isDuplicateAccountNameDraft\n    ? `已存在名为“${trimmedAccountName}”的账号，请换一个名称；当前草稿不会新增账号、切换账号或修改库存、图纸。`",
    "const accountMainBaseAccessibilityHint = isActiveAccount\n        ? `会重新整理 ${account.name} 的账号摘要；该账号包含 ${accountSummaryHint}；不会切换账号或修改库存、图纸，完成或失败都会提示。`\n        : `会切换到 ${account.name}；该账号包含 ${accountSummaryHint}；不会合并或修改任何账号数据，完成或失败都会提示。`;",
    "const accountMainAccessibilityHint = busyAccountActionAccessibilityHint(\n        accountMainBaseAccessibilityHint,\n        isActiveAccount ? '重新整理账号摘要' : '切换账号',\n      );",
    "const accountRenameAccessibilityHint = busyAccountActionAccessibilityHint(\n        `会进入 ${account.name} 的重命名编辑；该账号包含 ${accountSummaryHint}；保存前不会修改账号名称、库存或图纸，也不会切换账号或影响账号数据。`,\n        '进入账号重命名',\n      );",
    "const accountDeleteBaseAccessibilityHint = isOnlyAccount\n        ? '至少保留一个账号，当前账号不能删除。'\n        : `会先打开 ${account.name} 删除确认；该账号包含 ${accountSummaryHint}；确认前不会删除账号、切换账号或修改库存、图纸、账号数据。`;",
    "const accountDeleteAccessibilityHint = busyAccountActionAccessibilityHint(accountDeleteBaseAccessibilityHint, '打开账号删除确认');",
    "const accountLowStockFillAccessibilityHint = accountLowStock.replenish > 0\n        ? `会从 ${account.name} 账号卡片把 ${accountLowStock.count} 色低库存建议补货填入批量输入，补到 ${lowStockTarget} 个共需 ${accountLowStock.replenish} 个；仅更新批量输入，库存数量未改变；批量应用后该账号库存 ${accountTotalBeads + accountLowStock.replenish} 个。`\n        : '当前账号卡片没有需要填入批量输入的补货数量，不会修改库存数量。';",
    "const renameClearAccessibilityHint = hasEditingAccountNameInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '重命名账号名称输入') : '当前没有可清空的重命名账号名称输入。';",
    "const renameInputAccessibilityHint = isDuplicateRenameAccountNameDraft\n                ? `已存在名为“${trimmedEditingAccountName}”的账号，请换一个名称；当前草稿不会修改账号名称、切换账号或修改库存、图纸。`",
    "const renameSaveAccessibilityHint = isDuplicateRenameAccountNameDraft\n                ? `已存在名为“${trimmedEditingAccountName}”的账号，请换一个名称；已保留当前重命名草稿，账号名称、库存、图纸和当前账号均未改变。`",
    "appendCompletionFeedbackHint('只会保存这个账号名称；不会切换账号，除账号名称外不会修改库存、图纸或账号数据。'),",
    "'重复保存账号名称',",
    "const patternCardUsageText = `${pattern.beads.length} 色 / ${cardSummary.beadTotal} 个`;",
    "const patternCardStockText = cardSummary.shortageCount\n        ? `缺 ${cardSummary.shortageCount} 色 / ${cardSummary.missingTotal} 个`\n        : '库存充足';",
    "const rollbackImpactText = formatRollbackImpactText(getPatternRollbackDeltas(pattern));",
    "const busyPatternCardActionAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能操作该图纸。` : hint;",
    "const busyInputAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能编辑此输入内容。` : hint;",
    "const busyBatchFillAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能填入或修改批量输入。` : hint;",
    "const patternRerunAccessibilityHint = canRerunRecognition\n        ? `会重新识别 ${pattern.name} 的图纸用量，并替换当前 ${patternCardUsageText}结果；不会立即扣减库存，完成或失败都会提示。`\n        : pattern.status === 'deducted'\n          ? '已扣减图纸需先回退库存后才能重新识别。'\n          : '需要保留图纸图片后才能重新识别。';",
    "const patternDeductAccessibilityHint = canDeduct\n        ? `会先打开 ${pattern.name} 扣减预览，核对 ${patternCardUsageText}用量和${patternCardStockText}状态；确认前不会扣减库存、标记图纸已扣减、修改账号数据或页面草稿。`\n        : pattern.status === 'deducted'\n          ? '该图纸已扣减库存，需先回退后才能再次扣减。'\n          : '识别成功且有用量明细后才能扣减库存。';",
    "const patternExportAccessibilityHint = canInspect\n        ? `会导出 ${pattern.name} 的 ${patternCardUsageText}用量明细，不会修改库存、图纸、账号数据或页面草稿；完成或失败都会提示。`\n        : '识别成功且有用量明细后才能导出。';",
    "const patternRollbackAccessibilityHint = canRollback\n        ? `会打开 ${pattern.name} 回退确认，并预览${rollbackImpactText}；确认前不会恢复库存、修改图纸状态、账号数据或页面草稿。`\n        : '当前图纸未扣减库存，无需回退。';",
    "const patternDeleteAccessibilityHint = `会先打开 ${pattern.name} 删除确认，将删除 ${patternCardUsageText}图纸用量；确认前图纸仍保留，不会扣减或回退库存，也不会修改账号数据或页面草稿。`;",
    "const filteredPatternShortageFillAccessibilityHint = filteredPatternCombinedShortage.colorCount\n    ? `会把当前筛选 ${filteredPatternCombinedShortage.activePatternCount} 张可制作图纸的合并缺口填入批量输入，共 ${filteredPatternCombinedShortage.colorCount} 色 / ${filteredPatternCombinedShortage.missingTotal} 个；仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${filteredPatternCombinedShortage.afterRefillTotal} 个。`\n    : unavailableBatchInputAccessibilityHint;",
    "const selectedPatternShortageFillAccessibilityHint = selectedPatternDetail?.shortageCount\n    ? `会把 ${selectedPatternDetail.shortageCount} 色图纸缺口填入批量输入，共缺 ${selectedPatternDetail.missingTotal} 个；仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${selectedPatternDetail.afterRefillTotal} 个。`\n    : unavailableBatchInputAccessibilityHint;",
    "const patternShortageFillAccessibilityHint = patternActionShortageCount\n    ? `会把 ${patternActionShortageCount} 色图纸缺口填入批量输入，共缺 ${patternActionData?.shortageTotal ?? 0} 个；仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${patternActionData?.afterRefillTotal ?? totalBeads} 个。`\n    : unavailableBatchInputAccessibilityHint;",
    "accessibilityHint={busyBatchFillAccessibilityHint(queryReplenishAccessibilityHint)}",
    "accessibilityHint={busyBatchFillAccessibilityHint(queryPatternDemandFillAccessibilityHint)}",
    "const queryResultAccessibilityHint = queryColor",
    "accessibilityHint={queryResultAccessibilityHint}",
    "accessibilityHint={busyBatchFillAccessibilityHint(collectionFillAccessibilityHint(collection.label, collection.colors.length))}",
    "accessibilityHint={accountCreateAccessibilityHint}",
    "accessibilityHint={singleClearAccessibilityHint}",
    "accessibilityHint={queryClearAccessibilityHint}",
    "accessibilityHint={busyInputAccessibilityHint(inventorySearchInputAccessibilityHint)}",
    "accessibilityHint={inventorySearchClearAccessibilityHint}",
    "accessibilityHint={batchResetAccessibilityHint}",
    "accessibilityHint={busyInputAccessibilityHint(patternSearchInputAccessibilityHint)}",
    "accessibilityHint={patternNameClearAccessibilityHint}",
    "accessibilityHint={patternSearchClearAccessibilityHint}",
    "accessibilityHint={busyInputAccessibilityHint(accountSearchInputAccessibilityHint)}",
    "accessibilityHint={accountSearchClearAccessibilityHint}",
    "accessibilityHint={accountNameClearAccessibilityHint}",
    "accessibilityHint={accountMainAccessibilityHint}",
    "accessibilityHint={accountRenameAccessibilityHint}",
    "accessibilityHint={accountDeleteAccessibilityHint}",
    "accessibilityHint={busyBatchFillAccessibilityHint(accountLowStockFillAccessibilityHint)}",
    "accessibilityHint={renameClearAccessibilityHint}",
    "accessibilityHint={renameSaveAccessibilityHint}",
    "accessibilityHint={busyPatternCardActionAccessibilityHint(patternRerunAccessibilityHint)}",
    "accessibilityHint={busyPatternCardActionAccessibilityHint(patternDeductAccessibilityHint)}",
    "accessibilityHint={busyPatternCardActionAccessibilityHint(patternExportAccessibilityHint)}",
    "accessibilityHint={busyPatternCardActionAccessibilityHint(patternRollbackAccessibilityHint)}",
    "accessibilityHint={busyPatternCardActionAccessibilityHint(patternDeleteAccessibilityHint)}",
    "accessibilityHint={busyBatchFillAccessibilityHint(filteredPatternShortageFillAccessibilityHint)}",
    "accessibilityHint={busyBatchFillAccessibilityHint(selectedPatternShortageFillAccessibilityHint)}",
    "accessibilityHint={busyBatchFillAccessibilityHint(patternShortageFillAccessibilityHint)}",
    "const inventoryListViewResetBaseAccessibilityHint = hasCustomInventoryListView\n    ? `会清空库存搜索并切回全部筛选，恢复后显示 ${activeData.inventory.length} 色库存；不会修改库存数量、单色编辑、批量输入或查询草稿。`\n    : `当前已显示全部库存，共 ${activeData.inventory.length} 色；不会修改库存数量、单色编辑、批量输入或查询草稿。`;",
    "const inventoryListViewResetAccessibilityHint = hasCustomInventoryListView\n    ? busyClearAccessibilityHint(inventoryListViewResetBaseAccessibilityHint, '库存筛选和搜索')\n    : inventoryListViewResetBaseAccessibilityHint;",
    "const patternListViewResetBaseAccessibilityHint = hasCustomPatternListView\n    ? `会清空图纸搜索并切回全部筛选，恢复后显示 ${activeData.patterns.length} 张图纸；不会修改图纸、库存、账号数据或页面草稿。`\n    : `当前已显示全部图纸，共 ${activeData.patterns.length} 张；不会修改图纸、库存、账号数据或页面草稿。`;",
    "const patternListViewResetAccessibilityHint = hasCustomPatternListView\n    ? busyClearAccessibilityHint(patternListViewResetBaseAccessibilityHint, '图纸筛选和搜索')\n    : patternListViewResetBaseAccessibilityHint;",
    "const accountSearchRestoreBaseAccessibilityHint = hasAccountSearch\n    ? `会清空账号搜索，恢复后显示 ${state?.accounts.length ?? 0} 个账号；不会切换当前账号或修改账号列表、库存、图纸数据。`\n    : `当前已显示全部账号，共 ${state?.accounts.length ?? 0} 个；不会切换当前账号或修改账号列表、库存、图纸数据。`;",
    "const accountSearchRestoreAccessibilityHint = hasAccountSearch\n    ? busyClearAccessibilityHint(accountSearchRestoreBaseAccessibilityHint, '账号搜索')\n    : accountSearchRestoreBaseAccessibilityHint;",
    "accessibilityHint={inventoryListViewResetAccessibilityHint}",
    "accessibilityHint={patternListViewResetAccessibilityHint}",
    "accessibilityHint={accountSearchRestoreAccessibilityHint}",
    "const showMoreInventoryBusyAccessibilityLabel = isBusy ? `${showMoreInventoryAccessibilityLabel}，处理中` : showMoreInventoryAccessibilityLabel;",
    "const collapseInventoryBusyAccessibilityLabel = isBusy ? `${collapseInventoryAccessibilityLabel}，处理中` : collapseInventoryAccessibilityLabel;",
    "const showMorePatternsBusyAccessibilityLabel = isBusy ? `${showMorePatternsAccessibilityLabel}，处理中` : showMorePatternsAccessibilityLabel;",
    "const collapsePatternsBusyAccessibilityLabel = isBusy ? `${collapsePatternsAccessibilityLabel}，处理中` : collapsePatternsAccessibilityLabel;",
    "const showMoreAccountsBusyAccessibilityLabel = isBusy ? `${showMoreAccountsAccessibilityLabel}，处理中` : showMoreAccountsAccessibilityLabel;",
    "const collapseAccountsBusyAccessibilityLabel = isBusy ? `${collapseAccountsAccessibilityLabel}，处理中` : collapseAccountsAccessibilityLabel;",
    "accessibilityLabel={showMoreInventoryBusyAccessibilityLabel}",
    "accessibilityLabel={collapseInventoryBusyAccessibilityLabel}",
    "accessibilityLabel={showMorePatternsBusyAccessibilityLabel}",
    "accessibilityLabel={collapsePatternsBusyAccessibilityLabel}",
    "accessibilityLabel={showMoreAccountsBusyAccessibilityLabel}",
    "accessibilityLabel={collapseAccountsBusyAccessibilityLabel}",
  ].every((snippet) => appSource.includes(snippet)),
  "busy batch-fill and windowed list controls must expose their processing state and action impact in accessibility metadata",
);
assert.equal(
  (appSource.match(/keyboardShouldPersistTaps="handled"/gu) ?? []).length,
  6,
  "keyboard tap persistence must be pinned for code suggestions, editable content, and horizontal quick-action scroll containers",
);
assert.equal(
  (appSource.match(/keyboardDismissMode="on-drag"/gu) ?? []).length,
  2,
  "editable content scroll containers must dismiss the keyboard on drag",
);
assert(appSource.includes('<ScrollView keyboardShouldPersistTaps="handled" style={styles.suggestionMenu}>'), "color-code suggestions must keep tap handling while the keyboard is open");
assert(
  appSource.includes('style={styles.content}\n        contentContainerStyle={styles.contentInner}\n        keyboardDismissMode="on-drag"\n        keyboardShouldPersistTaps="handled"'),
  "main editable content must keep tap handling while the keyboard is open",
);
assert(
  appSource.includes('accessibilityLabel="图纸明细内容"\n            keyboardDismissMode="on-drag"\n            keyboardShouldPersistTaps="handled"'),
  "pattern detail content must keep tap handling while the keyboard is open",
);
assert(
  appSource.includes('horizontal\n              keyboardShouldPersistTaps="handled"\n              showsHorizontalScrollIndicator={false}\n              contentContainerStyle={styles.collectionChips}'),
  "batch palette shortcuts must keep tap handling while the keyboard is open",
);
assert(
  appSource.includes('horizontal\n                keyboardShouldPersistTaps="handled"\n                showsHorizontalScrollIndicator={false}\n                contentContainerStyle={styles.collectionChips}\n                accessibilityLabel="库存筛选"'),
  "inventory filters must keep tap handling while the keyboard is open",
);
assert(
  appSource.includes('horizontal\n                keyboardShouldPersistTaps="handled"\n                showsHorizontalScrollIndicator={false}\n                contentContainerStyle={styles.collectionChips}\n                accessibilityLabel="图纸筛选"'),
  "pattern filters must keep tap handling while the keyboard is open",
);
assert(
  [
    "const inventoryFilterAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能切换库存筛选。` : hint;",
    "accessibilityHint={inventoryFilterAccessibilityHint(filter.accessibilityHint)}",
    "const patternFilterAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能切换图纸筛选。` : hint;",
    "accessibilityHint={patternFilterAccessibilityHint(filter.accessibilityHint)}",
  ].every((snippet) => appSource.includes(snippet)),
  "busy filter controls must explain why filtering is unavailable",
);
assert(
  [
    "const busyListRangeAccessibilityHint = (hint: string, target: string) => isBusy ? `${hint}当前正在处理操作，完成前不能调整${target}显示范围。` : hint;",
    "const showMoreInventoryAccessibilityHint = busyListRangeAccessibilityHint('只展开当前库存列表显示范围，不会修改库存数量、单色编辑、批量输入或查询草稿。', '库存列表');",
    "const collapseInventoryAccessibilityHint = busyListRangeAccessibilityHint('只收起当前库存列表显示范围，不会修改库存数量、单色编辑、批量输入或查询草稿。', '库存列表');",
    "const showMorePatternsAccessibilityHint = busyListRangeAccessibilityHint('只展开当前图纸列表显示范围，不会修改图纸、库存、待导入图纸名称或当前选中图纸。', '图纸列表');",
    "const collapsePatternsAccessibilityHint = busyListRangeAccessibilityHint('只收起当前图纸列表显示范围，不会修改图纸、库存、待导入图纸名称或当前选中图纸。', '图纸列表');",
    "const showMorePatternDetailAccessibilityHint = busyListRangeAccessibilityHint('只展开当前图纸明细显示范围，不会修改图纸数据或库存。', '图纸明细');",
    "const collapsePatternDetailAccessibilityHint = busyListRangeAccessibilityHint('只收起当前图纸明细显示范围，不会修改图纸数据或库存。', '图纸明细');",
    "const showMoreAccountsAccessibilityHint = busyListRangeAccessibilityHint('只展开当前账号列表显示范围，不会切换当前账号、重命名、删除账号或修改库存、图纸数据。', '账号列表');",
    "const collapseAccountsAccessibilityHint = busyListRangeAccessibilityHint('只收起当前账号列表显示范围，不会切换当前账号、重命名、删除账号或修改库存、图纸数据。', '账号列表');",
  ].every((snippet) => appSource.includes(snippet)),
  "busy windowed list controls must explain why display range controls are unavailable",
);
assert.deepEqual(issues, [], "interactive accessibility issues were found");

const keyboardTapPersistence: KeyboardTapPersistence = {
  handledCount: 6,
  containers: [
    "color-code suggestions",
    "main editable content",
    "batch palette shortcuts",
    "inventory filters",
    "pattern filters",
    "pattern detail content",
  ],
  dragDismissCount: 2,
  dragDismissContainers: ["main editable content", "pattern detail content"],
};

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

assert.equal(completionBoundary.isCompletionEvidence, false, "interactive accessibility report must not be completion evidence");
assert.equal(
  completionBoundary.sourceOrSavedWebOnly,
  true,
  "interactive accessibility report must identify source or saved-Web scope",
);
assert.equal(
  completionBoundary.executesNativeScreenReader,
  false,
  "interactive accessibility report must not execute native screen-reader testing",
);
assert.equal(
  completionBoundary.executesNativeTouchHandling,
  false,
  "interactive accessibility report must not execute native touch handling",
);
assert.equal(
  completionBoundary.executesNativeManualCases,
  false,
  "interactive accessibility report must not execute native/manual cases",
);
assert.equal(
  completionBoundary.collectsNativeEvidence,
  false,
  "interactive accessibility report must not collect native evidence",
);
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "interactive accessibility report must not create or apply completed candidates",
);
assert.equal(
  completionBoundary.editsLiveManualResults,
  false,
  "interactive accessibility report must not edit live manual results",
);
assert.equal(
  completionBoundary.requiresRealNativeManualEvidence,
  true,
  "interactive accessibility report must require native/manual evidence",
);
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "interactive accessibility report must require a zero-blocker completion audit",
);

let report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  checkedElementCount: checkedElements.length,
  counts,
  checkedElements,
  checkedPressableActionCount: checkedPressableActions.length,
  checkedPressableActionCategoryCounts: checkedPressableActions.reduce<Record<PressableActionCategory, number>>(
    (summary, action) => ({
      ...summary,
      [action.category]: summary[action.category] + 1,
    }),
    { ...expectedPressableActionCategoryCounts, ...Object.fromEntries(Object.keys(expectedPressableActionCategoryCounts).map((key) => [key, 0])) },
  ),
  checkedPressableActions,
  checkedPressablePressInHandlerCount: checkedPressablePressInHandlers.length,
  checkedPressablePressInHandlers,
  checkedDisabledPressableCount: checkedDisabledPressables.length,
  checkedDisabledPressables,
  checkedEnabledPressableExceptionCount: checkedEnabledPressableExceptions.length,
  checkedEnabledPressableExceptions,
  checkedModalCount: checkedModals.length,
  checkedModals,
  checkedLiveRegionCount: checkedLiveRegions.length,
  checkedLiveRegions,
  keyboardTapPersistence,
  completionBoundary,
  assertions: [
    "all Pressable controls expose accessibility labels and button roles",
    "all Pressable controls expose accessibility hints and disabled state metadata",
    "all Pressable onPress handlers are inventoried and classified by feedback behavior",
    "Pressable controls do not duplicate the same action across onPressIn and onPress",
    "color-code suggestion options expose current-value selected state",
    "only registered enabled-only Pressable controls omit an explicit disabled prop",
    "all modals expose request-close handlers, labelled roots, and modal accessibility boundaries",
    "dynamic single preview, query result, batch preview, low-stock, and notice panels expose polite live regions",
    "all TextInput controls expose accessibility labels and state",
    "all pattern images expose image roles and pattern-specific accessibility labels",
    "pattern detail modal exposes status, usage, and stock summary through its accessibility hint",
    "fullscreen pattern modal exposes pinch and drag affordance in its accessibility hint",
    "busy tabs expose processing state in their accessibility labels",
    "bottom tabs explain navigation impact and selected or busy state through accessibility hints",
    "busy notice close button exposes processing state and non-canceling impact in its accessibility metadata",
    "busy modal close and cancel buttons expose processing state in their accessibility labels",
    "busy save and confirm buttons expose save state in their accessibility labels",
    "destructive confirmation modals expose visible impact text through accessibility hints",
    "busy file import and export buttons expose current phase and data impact in accessibility metadata",
    "busy batch-fill and windowed list controls expose processing state and action impact in accessibility metadata",
    "all visible progress indicators expose accessibility labels",
    "startup and busy progress containers expose progressbar roles and polite live regions",
    "editable and horizontal quick-action scroll containers keep tap handling while the keyboard is open",
    "editable scroll containers dismiss the keyboard when dragged",
  ],
  limitation:
    "This verifier statically checks interactive accessibility labels, roles, and progress semantics in App.tsx. It does not replace native screen-reader or device accessibility testing.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Interactive accessibility verification passed: ${checkedElements.length} elements across ${Object.keys(counts).length} kinds.`,
);
