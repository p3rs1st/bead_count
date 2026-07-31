import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type SavedUiReport = {
  checked?: string[];
};

type ReportEvidence = {
  reports: string[];
  checkedItems: string[];
};

type FeedbackContract = {
  id: string;
  requirement: string;
  sourceChecks: Array<{
    file: "App.tsx" | "src/lib/files.ts" | "src/lib/storage.ts" | "tests/web-ui.spec.ts";
    snippet: string;
  }>;
  reportEvidence: ReportEvidence[];
};
type LongActionEntryPoint = {
  id: string;
  label: string;
  anchorSnippet: string;
  onPressSnippet: string;
  handlerSnippets: string[];
  reportEvidence: ReportEvidence[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const UI_DIR = path.join(ARTIFACT_DIR, "ui");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "interaction-feedback-report.json");

const sourceSnapshotPaths = [
  "scripts/verify-interaction-feedback.ts",
  "App.tsx",
  "src/lib/files.ts",
  "src/lib/storage.ts",
  "tests/web-ui.spec.ts",
] as const;

const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const appSource = readText("App.tsx");
const fileToolsSource = readText("src/lib/files.ts");
const storageSource = readText("src/lib/storage.ts");
const webTestSource = readText("tests/web-ui.spec.ts");
const sourceByFile = {
  "App.tsx": appSource,
  "src/lib/files.ts": fileToolsSource,
  "src/lib/storage.ts": storageSource,
  "tests/web-ui.spec.ts": webTestSource,
};

const readSavedUiReport = (reportFile: string) =>
  JSON.parse(readFileSync(path.join(UI_DIR, reportFile), "utf8")) as SavedUiReport;

const findPressableBlock = (anchorSnippet: string) => {
  const anchorIndex = appSource.indexOf(anchorSnippet);
  assert(anchorIndex >= 0, `missing long-action Pressable anchor: ${anchorSnippet}`);
  const blockStart = appSource.lastIndexOf("<Pressable", anchorIndex);
  const blockEnd = appSource.indexOf("</Pressable>", anchorIndex);
  assert(blockStart >= 0 && blockEnd > anchorIndex, `could not isolate Pressable block for ${anchorSnippet}`);
  return appSource.slice(blockStart, blockEnd + "</Pressable>".length);
};

const verifyReportEvidence = (id: string, reportEvidence: ReportEvidence[]) =>
  reportEvidence.map((evidence) => {
    for (const reportFile of evidence.reports) {
      const checked = readSavedUiReport(reportFile).checked ?? [];
      const missingItems = evidence.checkedItems.filter((item) => !checked.includes(item));
      assert.deepEqual(missingItems, [], `${id} missing checked items in ${reportFile}`);
    }
    return {
      ...evidence,
      reportCount: evidence.reports.length,
    };
  });

const longActionEntryPoints: LongActionEntryPoint[] = [
  {
    id: "single-inventory-apply",
    label: "应用单色库存",
    anchorSnippet: 'accessibilityLabel="应用单色库存"',
    onPressSnippet: "onPress={onSingleApply}",
    handlerSnippets: [
      "const onSingleApply = async () => {\n    if (isActionBlockedByBusy())",
      "const saved = await runBusy('保存库存', () => applyInventoryDeltas([delta]));",
    ],
    reportEvidence: [
      {
        reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
        checkedItems: ["visible completion notice after inventory edit"],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "single inventory save disables edit controls while local persistence is pending",
          "single inventory code input is disabled during inventory save",
          "single inventory amount input is disabled during inventory save",
        ],
      },
    ],
  },
  {
    id: "batch-inventory-apply",
    label: "应用批量库存",
    anchorSnippet: 'accessibilityLabel="应用批量库存"',
    onPressSnippet: "onPress={onBatchApply}",
    handlerSnippets: [
      "const onBatchApply = async () => {\n    if (isActionBlockedByBusy())",
      "await runBusy(\n      '保存库存',",
      "const preview = await buildBatchPreviewResponsive(batchCodes, batchDelta);",
    ],
    reportEvidence: [
      {
        reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
        checkedItems: [
          "successful batch inventory apply clears rows and shared amount",
          "batch apply notice reports ignored invalid rows",
        ],
      },
    ],
  },
  {
    id: "batch-palette-fill",
    label: "填入常用色卡到批量输入",
    anchorSnippet: "accessibilityLabel={`填入${collection.label}到批量输入`}",
    onPressSnippet: "onPress={() => fillCollectionToBatch(collection.id)}",
    handlerSnippets: [
      "const fillCollectionToBatch = async (collectionId: typeof COLOR_COLLECTIONS[number]['id']) => {\n    if (isActionBlockedByBusy())",
      "const collectionFillActionText = (label: string) => isBusy ? '处理中' : label;",
      "{collectionFillActionText(collection.label)}",
      "await runBusy('填入色卡', async () =>",
      "const batchCodes = await buildCollectionBatchInputResponsive(collection.colors);",
      "notify('已填入色卡', `${collection.label} · ${collection.colors.length} 种颜色已加入批量输入，共享数量已清空。`, 'info');",
    ],
    reportEvidence: [
      {
        reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
        checkedItems: [
          "batch palette shortcut fills all MARD/COCO rows",
          "batch palette shortcut closes pending color suggestions",
        ],
      },
    ],
  },
  {
    id: "low-stock-replenishment-fill",
    label: "填入低库存补货到批量输入",
    anchorSnippet: 'accessibilityLabel="填入低库存补货到批量输入"',
    onPressSnippet: "onPress={fillLowStockToBatch}",
    handlerSnippets: [
      "const fillLowStockToBatch = async () => {\n    if (isActionBlockedByBusy())",
      "const dataLowStockFillActionText = lowStockReplenishTotal > 0 ? isBusy ? '处理中' : '填入补货' : '无需补货';",
      "{dataLowStockFillActionText}",
      "await runBusy('生成补库存', async () =>",
      "const batchCodes = await buildLowStockBatchInputResponsive(lowStockRows, lowStockTarget);",
      "notify('已生成补库存记录', `已填入 ${lowStockRows.length} 种低库存颜色，补到 ${lowStockTarget} 个共需 ${lowStockReplenishTotal} 个。补齐后库存 ${totalBeads + lowStockReplenishTotal} 个。`, 'info');",
    ],
    reportEvidence: [
      {
        reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
        checkedItems: [
          "low stock warning can generate replenishment batch rows",
          "low stock replenishment notice summarizes target and total amount",
          "low stock replenishment notice shows inventory total after replenishment",
          "low stock replenishment action exposes an explicit batch-fill label",
        ],
      },
    ],
  },
  {
    id: "data-overview-low-stock-fill",
    label: "从数据概览填入低库存补货到批量输入",
    anchorSnippet: 'accessibilityLabel="从数据概览填入低库存补货到批量输入"',
    onPressSnippet: "onPress={fillLowStockToBatch}",
    handlerSnippets: [
      "const fillLowStockToBatch = async () => {\n    if (isActionBlockedByBusy())",
      "await runBusy('生成补库存', async () =>",
      "const batchCodes = await buildLowStockBatchInputResponsive(lowStockRows, lowStockTarget);",
      "notify('已生成补库存记录', `已填入 ${lowStockRows.length} 种低库存颜色，补到 ${lowStockTarget} 个共需 ${lowStockReplenishTotal} 个。补齐后库存 ${totalBeads + lowStockReplenishTotal} 个。`, 'info');",
    ],
    reportEvidence: [
      {
        reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
        checkedItems: [
          "data overview low-stock fill returns to inventory batch input",
          "low stock replenishment notice summarizes target and total amount",
          "low stock replenishment notice shows inventory total after replenishment",
        ],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: ["data overview low-stock fill explains global busy state"],
      },
    ],
  },
  {
    id: "account-card-low-stock-fill",
    label: "从账号卡片填入低库存补货到批量输入",
    anchorSnippet: "accessibilityLabel={`${account.name} 从账号卡片填入低库存补货到批量输入`}",
    onPressSnippet: "onPress={fillLowStockToBatch}",
    handlerSnippets: [
      "const accountLowStockFillText = accountLowStock.replenish > 0 ? isBusy ? '处理中' : '补货' : '无需补货';",
      "const isAccountLowStockFillDisabled = accountLowStock.replenish <= 0 || isBusy;",
      "isActiveAccount && accountLowStock.count",
      "{accountLowStockFillText}",
      "const fillLowStockToBatch = async () => {\n    if (isActionBlockedByBusy())",
      "await runBusy('生成补库存', async () =>",
      "const batchCodes = await buildLowStockBatchInputResponsive(lowStockRows, lowStockTarget);",
      "notify('已生成补库存记录', `已填入 ${lowStockRows.length} 种低库存颜色，补到 ${lowStockTarget} 个共需 ${lowStockReplenishTotal} 个。补齐后库存 ${totalBeads + lowStockReplenishTotal} 个。`, 'info');",
    ],
    reportEvidence: [
      {
        reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
        checkedItems: [
          "account list shows low-stock replenishment needs before account management",
          "active account card low-stock fill returns to inventory batch input",
          "active account card low-stock fill explains global busy state",
        ],
      },
    ],
  },
  {
    id: "excel-import",
    label: "导入 Excel 库存增删记录",
    anchorSnippet: 'accessibilityLabel="导入 Excel 库存增删记录"',
    onPressSnippet: "onPress={onImportExcel}",
    handlerSnippets: [
      "const onImportExcel = async () => {\n    if (isActionBlockedByBusy())",
      "await runBusy('选择 Excel', async () =>",
      "busyRef.current = '解析 Excel';\n          setBusy('解析 Excel');",
      "busyRef.current = '保存库存';\n      setBusy('保存库存');",
    ],
    reportEvidence: [
      {
        reports: ["desktop-excel-import-report.json", "mobile-excel-import-report.json"],
        checkedItems: ["visible completion notice after Excel import"],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "Excel import shows busy live region before file selection completes",
          "Excel import shows parsing and save busy phases after fixture selection",
        ],
      },
    ],
  },
  {
    id: "pattern-import",
    label: "选择图纸图片并识别",
    anchorSnippet: 'accessibilityLabel="选择图纸图片并识别"',
    onPressSnippet: "onPress={onImportPattern}",
    handlerSnippets: [
      "const onImportPattern = async () => {\n    if (isActionBlockedByBusy())",
      "busyRef.current = '选择图纸';\n      setBusy('选择图纸');",
      "busyRef.current = '准备图纸';\n        setBusy('准备图纸');",
      "busyRef.current = '识别图纸';\n      setBusy('识别图纸');",
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-import-report.json", "mobile-pattern-import-report.json"],
        checkedItems: ["visible completion notice after pattern image import"],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "pattern import shows busy live region before image selection completes",
          "pattern import shows preparation and recognition busy phases after fixture selection",
        ],
      },
    ],
  },
  {
    id: "filtered-pattern-shortage-fill",
    label: "填入当前筛选图纸合并缺口到批量输入",
    anchorSnippet: 'accessibilityLabel="填入当前筛选图纸合并缺口到批量输入"',
    onPressSnippet: "onPress={fillFilteredPatternShortageToBatch}",
    handlerSnippets: [
      "const fillFilteredPatternShortageToBatch = async () => {\n    if (isActionBlockedByBusy())",
      "const filteredPatternShortageFillText = filteredPatternCombinedShortage.colorCount",
      "? isBusy ? '处理中' : '补齐当前筛选缺口'",
      ": '当前筛选无需补货';",
      "{filteredPatternShortageFillText}",
      "await runBusy('生成筛选缺口', async () =>",
      "const shortageBatch = await buildCombinedPatternShortageBatchInputResponsive(filteredPatterns, activeInventoryCountMap);",
      "notify(\n        '已填入筛选缺口',",
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
        checkedItems: [
          "combined pattern shortage can be copied into batch inventory input",
          "combined pattern shortage copy returns to inventory batch input",
          "combined pattern shortage copy notice summarizes filtered pattern count and missing bead total",
          "combined pattern shortage copy notice shows inventory total after filling shortage",
        ],
      },
    ],
  },
  {
    id: "pattern-detail-open",
    label: "打开图纸明细",
    anchorSnippet: "accessibilityLabel={`${pattern.name} 明细`}",
    onPressSnippet: "onPress={() => openSelectedPattern(pattern)}",
    handlerSnippets: [
      "const openSelectedPattern = async (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "const opened = await runBusy('准备明细', async () =>",
      "const detailData = await buildPatternDetailDataResponsive(pattern, activeInventoryCountMap, totalBeads);",
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
        checkedItems: [
          "pattern detail action entry through UI",
          "pattern detail modal exposes a stable label",
          "pattern detail rows show current stock and shortage",
        ],
      },
    ],
  },
  {
    id: "pattern-deduct-entry",
    label: "图纸扣减入口",
    anchorSnippet: "accessibilityLabel={`${pattern.name} 扣减`}",
    onPressSnippet: "onPress={() => onPatternUsePress(pattern)}",
    handlerSnippets: [
      "const patternDeductActionText = pattern.status === 'deducted' ? '已扣减' : canInspect ? isBusy ? '处理中' : '扣减' : '待识别';",
      "const patternShortageFillActionText = isBusy ? '生成中' : '补齐缺口';",
      "const patternDeductConfirmActionText = isBusy ? '保存中' : patternActionShortageCount ? '先补缺口' : '数量扣减';",
      "const patternForceDeductActionText = isBusy ? '保存中' : '数量强制扣减';",
      "const dialogCancelActionText = isBusy ? '处理中' : '取消';",
      "{dialogCancelActionText}",
      "{patternShortageFillActionText}",
      "{patternDeductConfirmActionText}",
      "{patternForceDeductActionText}",
      "{patternDeductActionText}",
      "const onPatternUsePress = async (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "await runBusy('准备扣减', async () =>",
      "const dialogData = await buildPatternActionDialogDataResponsive(pattern, activeInventoryCountMap, totalBeads);",
      "const deductPattern = async (pattern: Pattern, force: boolean) => {\n    if (isActionBlockedByBusy())",
      "await runBusy('保存图纸', async () =>",
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
        checkedItems: [
          "pattern deduct shows busy state while local persistence is pending",
          "pattern deduct confirm button is disabled while local persistence is pending",
          "pattern action cancel button is disabled while local persistence is pending",
          "pattern deduct completion summarizes affected colors and bead totals",
          "pattern deduct dialog labels disabled normal deduct while shortages remain",
        ],
      },
    ],
  },
  {
    id: "pattern-shortage-fill",
    label: "填入图纸缺口到批量输入",
    anchorSnippet: 'accessibilityLabel="填入图纸缺口到批量输入"',
    onPressSnippet: "onPress={() => patternAction && fillShortageToBatch(patternAction, patternActionShortage)}",
    handlerSnippets: [
      "const fillShortageToBatch = async (pattern: Pattern, precomputedShortage?: PatternShortageRows) => {\n    if (isActionBlockedByBusy())",
      "await runBusy('生成缺口', async () =>",
      "const { batchCodes, shortageTotal } = await buildPatternShortageBatchInputResponsive(shortage);",
      "notify('已填入缺口', `${pattern.name} · 已生成 ${shortage.length} 种、共 ${shortageTotal} 个缺少拼豆的批量补库存记录。补齐后库存 ${totalBeads + shortageTotal} 个。`, 'info');",
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
        checkedItems: [
          "shortage can be copied into batch inventory input",
          "shortage copy closes dialog and returns to inventory batch input",
          "shortage copy notice summarizes pattern name and total missing bead count",
          "shortage copy notice shows inventory total after filling shortage",
        ],
      },
    ],
  },
  {
    id: "pattern-rerun-recognition",
    label: "图纸重新识别",
    anchorSnippet: "accessibilityLabel={`${pattern.name} 重新识别`}",
    onPressSnippet: "onPress={() => rerunPatternRecognition(pattern)}",
    handlerSnippets: [
      "const rerunPatternRecognition = async (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "busyRef.current = '识别图纸';\n      setBusy('识别图纸');",
      "const recognizingPatterns = await replacePatternByIdResponsive(currentAccountData.patterns, pattern.id",
      "const successPatterns = await replacePatternByIdResponsive(latestAccountData.patterns, pattern.id",
      "const restoredPatterns = await replacePatternByIdResponsive(currentAccountData.patterns, pattern.id, () => pattern);",
      "recognitionStatus: 'recognizing'",
      "notify(`${pattern.name} 重新识别成功`",
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-rerun-report.json", "mobile-pattern-rerun-report.json"],
        checkedItems: [
          "pattern re-recognition shows busy progress and an in-list recognition progress row",
          "recognizing pattern action buttons explain pending recognition",
          "pattern re-recognition completion notice summarizes recognized color count",
          "pattern re-recognition completion notice shows recognition method",
          "pattern re-recognition updates the method label, bead count, and detail note",
          "deducted pattern disables re-recognition until rollback and labels it as already deducted",
        ],
      },
    ],
  },
  {
    id: "pattern-rollback",
    label: "图纸回退",
    anchorSnippet: "accessibilityLabel={`${pattern.name} 回退`}",
    onPressSnippet: "onPress={() => requestRollbackPattern(pattern)}",
    handlerSnippets: [
      "const patternRollbackActionText = pattern.status === 'deducted' ? isBusy ? '处理中' : '回退' : '无需回退';",
      "{patternRollbackActionText}",
      "const patternRollbackConfirmActionText = isBusy ? '保存中' : '回退';",
      "{patternRollbackConfirmActionText}",
      "const requestRollbackPattern = (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "const rollbackPattern = async (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "await runBusy('保存图纸', async () =>",
      'accessibilityLabel="确认回退图纸库存"',
      "onPress={() => rollbackPatternTarget && rollbackPattern(rollbackPatternTarget)}",
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
        checkedItems: [
          "pattern rollback confirmation previews restored inventory",
          "pattern rollback cancel closes confirmation without changing inventory",
          "pattern rollback shows busy state while local persistence is pending",
          "pattern rollback confirm button is disabled while local persistence is pending",
          "pattern rollback confirm button explains save busy state",
          "pattern rollback cancel button is disabled while local persistence is pending",
          "pattern rollback completion summarizes restored colors and bead totals",
        ],
      },
    ],
  },
  {
    id: "pattern-export",
    label: "图纸导出",
    anchorSnippet: "accessibilityLabel={`${pattern.name} 导出`}",
    onPressSnippet: "onPress={() => onExportPattern(pattern)}",
    handlerSnippets: [
      "const onExportPattern = async (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "await runBusy(\n      '导出图纸',",
      "await exportPatternExcel(pattern, async (label) =>",
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
        checkedItems: [
          "pattern workbook download through UI",
          "pattern export completion summarizes exported colors and bead totals",
        ],
      },
    ],
  },
  {
    id: "pattern-delete-entry",
    label: "图纸删除入口",
    anchorSnippet: "accessibilityLabel={`${pattern.name} 删除`}",
    onPressSnippet: "onPress={() => requestDeletePattern(pattern)}",
    handlerSnippets: [
      "const requestDeletePattern = (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "setDeletePatternId(pattern.id);",
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
        checkedItems: [
          "pattern delete confirmation through UI",
          "pattern action and delete confirmation dialogs expose stable labels",
        ],
      },
    ],
  },
  {
    id: "pattern-delete-confirm",
    label: "确认删除图纸",
    anchorSnippet: 'accessibilityLabel="确认删除图纸"',
    onPressSnippet: "onPress={() => deletePatternTarget && confirmDeletePattern(deletePatternTarget)}",
    handlerSnippets: [
      "const confirmDeletePattern = async (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "await runBusy('保存图纸', async () =>",
      "const patternDeleteConfirmActionText = isBusy ? '保存中' : '删除';",
      "const dialogCancelActionText = isBusy ? '处理中' : '取消';",
      "{dialogCancelActionText}",
      "{patternDeleteConfirmActionText}",
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
        checkedItems: [
          "pattern delete shows busy state while local persistence is pending",
          "pattern delete confirm button is disabled while local persistence is pending",
          "pattern delete confirm button explains save busy state",
          "pattern delete cancel button is disabled while local persistence is pending",
          "pattern delete completion summarizes removed usage and unchanged inventory",
        ],
      },
    ],
  },
  {
    id: "inventory-export",
    label: "导出当前账号库存 Excel",
    anchorSnippet: 'accessibilityLabel="导出当前账号库存 Excel"',
    onPressSnippet: "onPress={onExportInventory}",
    handlerSnippets: [
      "const onExportInventory = async () => {\n    if (isActionBlockedByBusy())",
      "await runBusy(\n      '导出库存',",
      "await exportInventoryExcel(activeData, async (label) =>",
      "const isInventoryExportDisabled = isBusy;",
      "disabled={isInventoryExportDisabled}",
      "accessibilityState={{ disabled: isInventoryExportDisabled, busy: isBusy }}",
    ],
    reportEvidence: [
      {
        reports: ["desktop-report.json", "mobile-report.json"],
        checkedItems: [
          "inventory workbook download through UI",
          "inventory export completion summarizes exported colors and bead totals",
        ],
      },
    ],
  },
  {
    id: "backup-export",
    label: "导出当前账号完整数据备份",
    anchorSnippet: 'accessibilityLabel="导出当前账号完整数据备份"',
    onPressSnippet: "onPress={onExportBackup}",
    handlerSnippets: [
      "const onExportBackup = async () => {\n    if (isActionBlockedByBusy())",
      "await runBusy(\n      '导出数据',",
      "await buildBackupZip(activeAccount, activeData, async (label) =>",
      "const isBackupExportDisabled = isBusy;",
      "disabled={isBackupExportDisabled}",
      "accessibilityState={{ disabled: isBackupExportDisabled, busy: isBusy }}",
    ],
    reportEvidence: [
      {
        reports: ["desktop-report.json", "mobile-report.json"],
        checkedItems: [
          "full backup download through UI",
          "full backup export completion summarizes inventory and pattern totals",
        ],
      },
    ],
  },
  {
    id: "backup-import",
    label: "导入完整数据备份到当前账号",
    anchorSnippet: 'accessibilityLabel="导入完整数据备份到当前账号"',
    onPressSnippet: "onPress={onImportBackup}",
    handlerSnippets: [
      "const onImportBackup = async () => {\n    if (isActionBlockedByBusy())",
      "await runBusy('选择备份', async () =>",
      "busyRef.current = '解析备份';\n        setBusy('解析备份');",
      "busyRef.current = '保存数据';\n      setBusy('保存数据');",
      "const isBackupImportDisabled = isBusy;",
      "disabled={isBackupImportDisabled}",
      "accessibilityState={{ disabled: isBackupImportDisabled, busy: isBusy }}",
    ],
    reportEvidence: [
      {
        reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
        checkedItems: ["visible completion notice after backup import"],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "backup import shows busy live region before file selection completes",
          "backup import shows parsing sanitize restore and save busy phases after fixture selection",
        ],
      },
    ],
  },
  {
    id: "account-create",
    label: "创建账号并切换",
    anchorSnippet: 'accessibilityLabel="创建账号并切换"',
    onPressSnippet: "onPress={addAccount}",
    handlerSnippets: [
      "const addAccount = async () => {\n    if (isActionBlockedByBusy())",
      "await runBusy('保存账号', async () =>",
      "if (await accountNameExistsResponsive(stateRef.current?.accounts ?? [], nextName))",
    ],
    reportEvidence: [
      {
        reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
        checkedItems: [
          "account creation and switch through UI",
          "account creation button is disabled while local persistence is pending",
          "account creation completion summarizes empty account totals",
        ],
      },
    ],
  },
  {
    id: "account-switch",
    label: "切换账号",
    anchorSnippet: "onPress={() => switchAccount(account.id)}",
    onPressSnippet: "onPress={() => switchAccount(account.id)}",
    handlerSnippets: [
      "const switchAccount = async (accountId: string) => {\n    if (isActionBlockedByBusy())",
      "await runBusy('保存账号', async () =>",
    ],
    reportEvidence: [
      {
        reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
        checkedItems: [
          "account switch completion summarizes inventory and pattern totals",
          "account switch clears pending account rename editor",
          "account switch clears pending new-account name",
          "account switch closes pending color suggestions",
          "transient inventory inputs reset after account switch",
        ],
      },
    ],
  },
  {
    id: "account-rename-save",
    label: "保存重命名账号",
    anchorSnippet: 'accessibilityLabel="保存重命名账号"',
    onPressSnippet: "onPress={saveRenameAccount}",
    handlerSnippets: [
      "const saveRenameAccount = async () => {\n    if (isActionBlockedByBusy())",
      "await runBusy('保存账号', async () =>",
      "if (await accountNameExistsResponsive(stateRef.current?.accounts ?? [], nextName, accountId))",
    ],
    reportEvidence: [
      {
        reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
        checkedItems: [
          "account rename shows busy state while local persistence is pending",
          "account rename save button is disabled while local persistence is pending",
          "account rename cancel button is disabled while local persistence is pending",
          "account rename clear button is disabled while local persistence is pending",
          "account rename completion summarizes old and new names",
        ],
      },
    ],
  },
  {
    id: "account-delete-confirm",
    label: "确认删除账号",
    anchorSnippet: 'accessibilityLabel="确认删除账号"',
    onPressSnippet: "onPress={confirmDeleteAccount}",
    handlerSnippets: [
      "const confirmDeleteAccount = async () => {\n    if (isActionBlockedByBusy())",
      "await runBusy('保存账号', async () =>",
      "const accountDeleteConfirmActionText = isBusy ? '保存中' : '删除账号';",
      "const dialogCancelActionText = isBusy ? '处理中' : '取消';",
      "{dialogCancelActionText}",
      "{accountDeleteConfirmActionText}",
    ],
    reportEvidence: [
      {
        reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
        checkedItems: [
          "account delete shows busy state while local persistence is pending",
          "account delete confirm button is disabled while local persistence is pending",
          "account delete confirm button explains save busy state",
          "account delete controls recover after save failure",
          "account delete completion summarizes removed account impact",
        ],
      },
    ],
  },
];

const contracts: FeedbackContract[] = [
  {
    id: "startup-load-failure-feedback",
    requirement: "Startup storage load failure or corrupt saved state shows a visible error notice and recovers to an editable default account instead of leaving the app on the loading screen.",
    sourceChecks: [
      { file: "src/lib/storage.ts", snippet: "type LoadStateOptions = {\n  onRecover?: (error: unknown) => void;\n};" },
      { file: "src/lib/storage.ts", snippet: "options.onRecover?.(error);" },
      { file: "src/lib/storage.ts", snippet: "export const normalizeAppStateResponsive = async" },
      { file: "src/lib/storage.ts", snippet: "const normalized = await normalizeAppStateResponsive(parsed);" },
      { file: "App.tsx", snippet: 'accessibilityLabel="正在加载本地库存"' },
      { file: "App.tsx", snippet: 'accessibilityRole="progressbar"' },
      { file: "App.tsx", snippet: 'accessibilityLiveRegion="polite"' },
      { file: "App.tsx", snippet: '<ActivityIndicator size="large" color="#0F766E" accessibilityLabel="启动加载进度指示器" />' },
      { file: "App.tsx", snippet: "window.localStorage.getItem('bead-count/test-startup-load-delay-ms')" },
      { file: "App.tsx", snippet: "waitForStartupLoadDelayForTesting().then(() => loadState({" },
      { file: "App.tsx", snippet: "onRecover: (error) => {" },
      { file: "App.tsx", snippet: "const fallbackState = createInitialState();" },
      { file: "App.tsx", snippet: "setState(fallbackState);" },
      { file: "App.tsx", snippet: "void saveState(fallbackState).catch(() => undefined);" },
      { file: "App.tsx", snippet: "notify('加载失败', error instanceof Error ? error.message : String(error), 'error');" },
      { file: "tests/web-ui.spec.ts", snippet: "failNextStateLoadOnStartup(page, \"模拟启动读取失败\");" },
      { file: "tests/web-ui.spec.ts", snippet: "seedCorruptStateOnStartup(corruptPage, \"{坏掉的库存状态\");" },
      { file: "tests/web-ui.spec.ts", snippet: "startup storage load failure recovers to editable default account" },
      { file: "tests/web-ui.spec.ts", snippet: "corrupt saved state recovers to editable default account with a visible notice" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-persistence-report.json", "mobile-persistence-report.json"],
        checkedItems: [
          "startup loading state exposes an accessible progress label",
          "startup loading state exposes a visible progress indicator",
          "startup storage load failure recovers to editable default account",
          "corrupt saved state recovers to editable default account with a visible notice",
        ],
      },
    ],
  },
  {
    id: "busy-runner-contract",
    requirement: "All long actions share a guarded busy runner with visible busy text, UI paint yield, error notice, and cleanup.",
    sourceChecks: [
      { file: "App.tsx", snippet: "const busyRef = useRef('');" },
      { file: "App.tsx", snippet: "const isActionBusy = () => Boolean(busyRef.current || busy);" },
      { file: "App.tsx", snippet: "const notifyActionBusy = () =>" },
      { file: "App.tsx", snippet: "notify('正在处理', `${label}进行中，请稍后再试。`, 'info');" },
      { file: "App.tsx", snippet: "const isActionBlockedByBusy = () =>" },
      { file: "App.tsx", snippet: "const runBusy = async (label: string, action: () => Promise<void>, success?: Notice) =>" },
      { file: "App.tsx", snippet: "if (busyRef.current) {\n      notifyActionBusy();\n      return false;\n    }" },
      { file: "App.tsx", snippet: "setNotice(null);" },
      { file: "App.tsx", snippet: "busyRef.current = label;" },
      { file: "App.tsx", snippet: "setBusy(label);" },
      { file: "App.tsx", snippet: "await waitForUiPaint();" },
      { file: "App.tsx", snippet: "notify(busyRef.current || label, error instanceof Error ? error.message : String(error), 'error');" },
      { file: "App.tsx", snippet: "return false;" },
      { file: "App.tsx", snippet: "busyRef.current = '';" },
      { file: "App.tsx", snippet: "setBusy('');" },
      { file: "App.tsx", snippet: "const busyStatusText = busy ? `正在处理：${busy}` : '';" },
      { file: "App.tsx", snippet: "const busyProgressAccessibilityLabel = busyStatusText;" },
      { file: "App.tsx", snippet: "accessibilityLabel={busyProgressAccessibilityLabel}" },
      { file: "App.tsx", snippet: "{busyStatusText}" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByLabel(\"填入MARD/COCO 221色到批量输入\")).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: \"显示缺货颜色\" })).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: \"显示识别异常图纸\" })).toContainText(\"处理中\");" },
      { file: "App.tsx", snippet: "const accountMainStatusText = isBusy ? '处理中' : isActiveAccount ? '当前' : '';" },
      { file: "App.tsx", snippet: "{accountMainStatusText}" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(activeAccountCard).toContainText(\"处理中\");" },
      { file: "App.tsx", snippet: "metaLabel: isBusy ? '处理中' : summary.label," },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: /切换到图纸页/ })).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: /切换到账号页/ })).toContainText(\"处理中\");" },
      { file: "App.tsx", snippet: 'accessibilityLiveRegion="polite"' },
      { file: "App.tsx", snippet: 'accessibilityRole="progressbar"' },
      { file: "App.tsx", snippet: '<ActivityIndicator size="small" color="#0F766E" accessibilityLabel="处理进度指示器" />' },
      ...longActionEntryPoints.flatMap((entry) => entry.handlerSnippets.map((snippet) => ({ file: "App.tsx" as const, snippet }))),
    ],
    reportEvidence: [
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "single inventory save shows busy live region before local persistence completes",
          "busy live region is exposed as a progressbar",
          "busy live region includes a visible progress indicator",
          "bottom tabs are disabled while a long action is pending",
          "pattern tab is disabled while a long action is pending",
          "account tab is disabled while a long action is pending",
          "busy bottom tabs do not switch the active screen",
        ],
      },
    ],
  },
  {
    id: "windowed-list-busy-label-feedback",
    requirement: "Windowed list paging controls show visible busy text while unrelated long-running actions temporarily disable them.",
    sourceChecks: [
      { file: "App.tsx", snippet: "const showMoreInventoryActionText = isBusy ? '处理中' : showMoreInventoryText;" },
      { file: "App.tsx", snippet: "const collapseInventoryActionText = isBusy ? '处理中' : collapseInventoryText;" },
      { file: "App.tsx", snippet: "const showMorePatternsActionText = isBusy ? '处理中' : showMorePatternsText;" },
      { file: "App.tsx", snippet: "const collapsePatternsActionText = isBusy ? '处理中' : collapsePatternsText;" },
      { file: "App.tsx", snippet: "const showMorePatternDetailActionText = isBusy ? '处理中' : showMorePatternDetailText;" },
      { file: "App.tsx", snippet: "const collapsePatternDetailActionText = isBusy ? '处理中' : collapsePatternDetailText;" },
      { file: "App.tsx", snippet: "const showMoreAccountsActionText = isBusy ? '处理中' : showMoreAccountsText;" },
      { file: "App.tsx", snippet: "const collapseAccountsActionText = isBusy ? '处理中' : collapseAccountsText;" },
      { file: "App.tsx", snippet: "{showMoreInventoryActionText}" },
      { file: "App.tsx", snippet: "{collapseInventoryActionText}" },
      { file: "App.tsx", snippet: "{showMorePatternsActionText}" },
      { file: "App.tsx", snippet: "{collapsePatternsActionText}" },
      { file: "App.tsx", snippet: "{showMorePatternDetailActionText}" },
      { file: "App.tsx", snippet: "{collapsePatternDetailActionText}" },
      { file: "App.tsx", snippet: "{showMoreAccountsActionText}" },
      { file: "App.tsx", snippet: "{collapseAccountsActionText}" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: \"显示更多库存，剩余 12 色\" })).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: \"收起库存列表，当前显示 60 色，收起到 48 色\" })).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: \"显示更多图纸，剩余 3 张\" })).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: \"收起图纸列表，当前显示 13 张，收起到 10 张\" })).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: \"显示更多账号，剩余 3 个\" })).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: \"收起账号列表，当前显示 15 个，收起到 12 个\" })).toContainText(\"处理中\");" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-report.json", "mobile-report.json"],
        checkedItems: ["inventory summary and swatches"],
      },
    ],
  },
  {
    id: "notice-dismiss-feedback",
    requirement: "Operation notices can be dismissed after the user reads feedback, while long-running actions keep the current notice visible until the action finishes.",
    sourceChecks: [
      { file: "App.tsx", snippet: 'accessibilityLabel="操作通知"' },
      { file: "App.tsx", snippet: 'accessibilityRole="alert"' },
      { file: "App.tsx", snippet: 'accessibilityLabel="关闭操作通知"' },
      { file: "App.tsx", snippet: "const noticeCloseActionText = isBusy ? '处理中' : '关闭';" },
      { file: "App.tsx", snippet: "const dismissNotice = () => {\n    if (isActionBusy())" },
      { file: "App.tsx", snippet: "disabled={isBusy}" },
      { file: "App.tsx", snippet: "accessibilityState={{ disabled: isBusy, busy: isBusy }}" },
      { file: "App.tsx", snippet: "{noticeCloseActionText}" },
      { file: "App.tsx", snippet: "onPress={dismissNotice}" },
      { file: "tests/web-ui.spec.ts", snippet: 'await page.getByLabel("关闭操作通知").click();' },
      { file: "tests/web-ui.spec.ts", snippet: "operation notice can be dismissed after feedback is read" },
      { file: "tests/web-ui.spec.ts", snippet: "notice dismissal is disabled while a long action is pending" },
      { file: "tests/web-ui.spec.ts", snippet: "busy notice dismissal does not hide the existing operation notice" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
        checkedItems: ["operation notice can be dismissed after feedback is read"],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "notice dismissal is disabled while a long action is pending",
          "busy notice dismissal does not hide the existing operation notice",
        ],
      },
    ],
  },
  {
    id: "modal-close-busy-guards",
    requirement: "All modal request-close handlers are routed through the same busy guard before clearing dialog or detail state, so native back/escape close requests cannot dismiss in-progress workflows.",
    sourceChecks: [
      { file: "App.tsx", snippet: '<Modal visible={Boolean(selectedPattern)} animationType="slide" onRequestClose={closeSelectedPattern}>' },
      { file: "App.tsx", snippet: '<Modal visible={Boolean(patternAction)} transparent animationType="fade" onRequestClose={closePatternActionDialog}>' },
      { file: "App.tsx", snippet: '<Modal visible={Boolean(rollbackPatternTarget)} transparent animationType="fade" onRequestClose={closeRollbackPatternDialog}>' },
      { file: "App.tsx", snippet: '<Modal visible={Boolean(deletePatternTarget)} transparent animationType="fade" onRequestClose={closeDeletePatternDialog}>' },
      { file: "App.tsx", snippet: '<Modal visible={Boolean(deleteAccountTarget)} transparent animationType="fade" onRequestClose={closeDeleteAccountDialog}>' },
      { file: "App.tsx", snippet: '<Modal visible={Boolean(zoomedPattern)} animationType="fade" onRequestClose={closeZoomedPattern}>' },
      {
        file: "App.tsx",
        snippet: "const closeSelectedPattern = () => {\n    if (isActionBlockedByBusy()) {\n      return;\n    }\n    setSelectedPattern(null);\n    setSelectedPatternDetailData(null);\n    resetPatternDetailWindow();\n  };",
      },
      {
        file: "App.tsx",
        snippet: "const closeZoomedPattern = () => {\n    if (isActionBlockedByBusy()) {\n      return;\n    }\n    setZoomedPattern(null);\n  };",
      },
      {
        file: "App.tsx",
        snippet: "const closePatternActionDialog = () => {\n    if (isActionBlockedByBusy()) {\n      return;\n    }\n    setPatternActionId(null);\n    setPatternActionDialogData(null);\n  };",
      },
      {
        file: "App.tsx",
        snippet: "const closeRollbackPatternDialog = () => {\n    if (isActionBlockedByBusy()) {\n      return;\n    }\n    setRollbackPatternId(null);\n  };",
      },
      {
        file: "App.tsx",
        snippet: "const closeDeletePatternDialog = () => {\n    if (isActionBlockedByBusy()) {\n      return;\n    }\n    setDeletePatternId(null);\n  };",
      },
      {
        file: "App.tsx",
        snippet: "const closeDeleteAccountDialog = () => {\n    if (isActionBlockedByBusy()) {\n      return;\n    }\n    setDeleteAccountId(null);\n  };",
      },
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
        checkedItems: [
          "pattern detail and zoom entry points are disabled while local persistence is pending",
          "pattern zoom button is disabled while local persistence is pending",
          "pattern zoom button explains global busy state during pattern save",
          "pattern detail close button is disabled while local persistence is pending",
          "pattern detail close button explains global busy state during pattern save",
          "pattern detail inventory edit button is disabled while local persistence is pending",
          "pattern detail inventory edit button explains global busy state during pattern save",
          "pattern detail shortage fill button is disabled while local persistence is pending",
          "pattern detail shortage fill button explains generation busy state during pattern save",
          "pattern rollback button is disabled while local persistence is pending",
          "pattern rollback button explains global busy state during pattern save",
          "pattern export button is disabled while local persistence is pending",
          "pattern export button explains global busy state during pattern save",
          "pattern delete button is disabled while local persistence is pending",
          "pattern delete button explains global busy state during pattern save",
          "available pattern action buttons explain global busy state",
          "available pattern action buttons show their active labels",
          "pattern rollback shows busy state while local persistence is pending",
          "pattern delete shows busy state while local persistence is pending",
        ],
      },
      {
        reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
        checkedItems: ["account delete shows busy state while local persistence is pending"],
      },
    ],
  },
  {
    id: "file-picker-cancel-feedback",
    requirement: "File-picker cancellation produces a visible non-mutating notice, preserves active account data, and clears the busy state.",
    sourceChecks: [
      { file: "App.tsx", snippet: "const notifyFileSelectionCanceled = (target: string) =>" },
      { file: "App.tsx", snippet: "notify('已取消选择文件', `${target}未执行，数据未改变。`, 'info');" },
      { file: "App.tsx", snippet: "notifyFileSelectionCanceled('Excel 导入');" },
      { file: "App.tsx", snippet: "notifyFileSelectionCanceled('图纸导入');" },
      { file: "App.tsx", snippet: "notifyFileSelectionCanceled('完整备份导入');" },
      { file: "tests/web-ui.spec.ts", snippet: "file picker cancellation shows a completion notice and clears busy state" },
      { file: "tests/web-ui.spec.ts", snippet: "Excel picker cancellation preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "backup picker cancellation preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern picker cancellation preserves active account data snapshot" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "file picker cancellation shows a completion notice and clears busy state",
          "Excel picker cancellation preserves active account data snapshot",
          "backup picker cancellation preserves active account data snapshot",
          "pattern picker cancellation preserves active account data snapshot",
        ],
      },
    ],
  },
  {
    id: "inventory-feedback",
    requirement: "Single and batch inventory edits validate input, run under busy state, disable controls, and show success or error notices without mutating active account data on failed saves.",
    sourceChecks: [
      { file: "App.tsx", snippet: "const saved = await runBusy('保存库存', () => applyInventoryDeltas([delta]));" },
      { file: "App.tsx", snippet: "if (saved) {\n      setSingleDelta('');\n    }" },
      { file: "App.tsx", snippet: "const clearSingleEditInput = () => {" },
      { file: "App.tsx", snippet: "setSingleMard('');\n    setSingleCoco('');\n    closeColorSuggestionMenu();\n    setSingleDelta('');" },
      { file: "App.tsx", snippet: "notify('单色编辑已清空', '已清空 MARD、COCO 和数量。', 'info');" },
      { file: "App.tsx", snippet: "const singleApplyActionText = hasSingleEditInput ? isBusy ? '处理中' : '应用' : '待输入';" },
      { file: "App.tsx", snippet: "const singleClearActionText = hasSingleEditInput ? isBusy ? '处理中' : '清空' : '无内容';" },
      { file: "App.tsx", snippet: "{singleApplyActionText}" },
      { file: "App.tsx", snippet: "{singleClearActionText}" },
      { file: "App.tsx", snippet: "accessibilityLabel=\"清空单色编辑\"" },
      { file: "App.tsx", snippet: "stateRef.current = current;\n      setState(current);\n      throw error;" },
      { file: "App.tsx", snippet: "setSingleCoco(matchedColor?.coco ?? '');" },
      { file: "App.tsx", snippet: "setSingleMard(matchedColor?.mard ?? '');" },
      { file: "App.tsx", snippet: "notify('已选择颜色', `${displayCode(mard, coco)} · 当前库存 ${getMappedInventoryCount(activeInventoryCountMap, { mard, coco })} 个`, 'info');" },
      { file: "App.tsx", snippet: "const ignoredDetail = preview.ignored" },
      { file: "App.tsx", snippet: "共享数量需填写非 0 整数" },
      { file: "App.tsx", snippet: "applyInventoryDeltas(preview.deltas, '批量库存已更新', `${invalidSharedAmountDetail}${ignoredDetail}`)" },
      { file: "App.tsx", snippet: "setBatchCodes('');\n        setBatchDelta('');" },
      { file: "App.tsx", snippet: "notify('无法操作', '请填写 mard 或 coco，并填写非 0 整数数量。', 'error');" },
      { file: "App.tsx", snippet: "detail ? `请填写 MARD 或 COCO，并填写非 0 整数数量。${detail}` : '请填写 MARD 或 COCO，并填写非 0 整数数量。'" },
      { file: "App.tsx", snippet: "const totalInventoryBeads = (inventory: AccountData['inventory']) =>" },
      { file: "App.tsx", snippet: "const formatSignedCount = (value: number) =>" },
      { file: "App.tsx", snippet: "notify(title, `已处理 ${deltas.length} 种拼豆，库存总数 ${previousTotal} → ${nextTotal}（${formatSignedCount(totalDelta)}）。${detail ?? ''}`);" },
      { file: "App.tsx", snippet: "const buildCollectionBatchInputResponsive = async (colors: typeof COLOR_COLLECTIONS[number]['colors']) =>" },
      { file: "App.tsx", snippet: "await runBusy('填入色卡', async () =>" },
      { file: "App.tsx", snippet: "const batchCodes = await buildCollectionBatchInputResponsive(collection.colors);" },
      { file: "App.tsx", snippet: "closeColorSuggestionMenu();\n      setBatchCodes(batchCodes);\n      setBatchDelta('');" },
      { file: "App.tsx", snippet: "notify('已填入色卡', `${collection.label} · ${collection.colors.length} 种颜色已加入批量输入，共享数量已清空。`, 'info');" },
      { file: "App.tsx", snippet: "closeColorSuggestionMenu();\n    setBatchCodes('');\n    setBatchDelta('');" },
      { file: "App.tsx", snippet: "notify('批量输入已重置', '已清空批量颜色和共享数量。', 'info');" },
      { file: "App.tsx", snippet: "const batchApplyActionText = hasBatchInput ? isBusy ? '处理中' : '批量应用' : '待输入';" },
      { file: "App.tsx", snippet: "const batchResetActionText = hasBatchInput ? isBusy ? '处理中' : '重置' : '无内容';" },
      { file: "App.tsx", snippet: "{batchApplyActionText}" },
      { file: "App.tsx", snippet: "{batchResetActionText}" },
      { file: "App.tsx", snippet: "setQueryMard('');\n    setQueryCoco('');\n    closeColorSuggestionMenu();" },
      { file: "App.tsx", snippet: "notify('查询颜色已清空', '已清空查询 MARD 和 COCO。', 'info');" },
      { file: "App.tsx", snippet: "closeColorSuggestionMenu();\n    setSingleMard(normalizedMard);" },
      { file: "App.tsx", snippet: "const queryEditActionText = queryColor ? isBusy ? '处理中' : '编辑' : '待查询';" },
      { file: "App.tsx", snippet: "const queryReplenishFillText = !queryColor ? '待查询' : queryReplenishAmount <= 0 ? '无需补货' : isBusy ? '处理中' : '补齐';" },
      { file: "App.tsx", snippet: "closeColorSuggestionMenu();\n    setBatchCodes(`${queryColor.mard} ${queryColor.coco} ${queryReplenishAmount}`);" },
      { file: "App.tsx", snippet: "{queryEditActionText}" },
      { file: "App.tsx", snippet: "{queryReplenishFillText}" },
      { file: "App.tsx", snippet: "const queryPatternDemandFillText = !queryColor ? '待查询' : !queryPatternDemand?.combinedMissing ? '无需补图纸' : isBusy ? '处理中' : '补图纸';" },
      { file: "App.tsx", snippet: "closeColorSuggestionMenu();\n    setBatchCodes(`${queryColor.mard} ${queryColor.coco} ${combinedMissing}`);" },
      { file: "App.tsx", snippet: "{queryPatternDemandFillText}" },
      { file: "App.tsx", snippet: "const queryClearActionText = hasQueryInput ? isBusy ? '处理中' : '清空' : '无内容';" },
      { file: "App.tsx", snippet: "{queryClearActionText}" },
      { file: "App.tsx", snippet: "const inventoryCellStatusText = isBusy ? '处理中' : '';" },
      { file: "App.tsx", snippet: "{inventoryCellStatusText}" },
      { file: "App.tsx", snippet: "styles.inventoryCellStatusText" },
      { file: "App.tsx", snippet: "const lowStockTargetResetActionText = canResetLowStockTarget ? isBusy ? '处理中' : '重置' : '已默认';" },
      { file: "App.tsx", snippet: "{lowStockTargetResetActionText}" },
      { file: "App.tsx", snippet: "const isLowStockReplenishmentDisabled = lowStockReplenishTotal <= 0 || isBusy;" },
      { file: "App.tsx", snippet: "const lowStockReplenishmentActionText = lowStockReplenishTotal > 0 ? isBusy ? '处理中' : `补到 ${lowStockTarget} 个` : '无需补货';" },
      { file: "App.tsx", snippet: "disabled={isLowStockReplenishmentDisabled}" },
      { file: "App.tsx", snippet: "accessibilityState={{ disabled: isLowStockReplenishmentDisabled, busy: isBusy }}" },
      { file: "App.tsx", snippet: "{lowStockReplenishmentActionText}" },
      { file: "App.tsx", snippet: "const dataLowStockFillActionText = lowStockReplenishTotal > 0 ? isBusy ? '处理中' : '填入补货' : '无需补货';" },
      { file: "App.tsx", snippet: "{dataLowStockFillActionText}" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(dataLowStockFillButton).toContainText(\"处理中\");" },
      { file: "App.tsx", snippet: "await runBusy('生成补库存', async () =>" },
      { file: "App.tsx", snippet: "const batchCodes = await buildLowStockBatchInputResponsive(lowStockRows, lowStockTarget);" },
      { file: "App.tsx", snippet: "closeColorSuggestionMenu();\n      setBatchCodes(batchCodes);\n      setBatchDelta('');\n      setTab('inventory');" },
      { file: "App.tsx", snippet: "共需 ${lowStockReplenishTotal} 个。补齐后库存 ${totalBeads + lowStockReplenishTotal} 个。" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByLabel(\"填入低库存补货到批量输入\")).toContainText(\"补到 12 个\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByLabel(\"填入低库存补货到批量输入\")).toContainText(\"处理中\");" },
      { file: "App.tsx", snippet: "const switchTab = (nextTab: Tab) => {\n    if (isActionBlockedByBusy())" },
      { file: "App.tsx", snippet: "onPress={() => switchTab(item.key)}" },
      { file: "App.tsx", snippet: "const switchInventoryFilter = (nextFilter: InventoryFilter) => {\n    if (isActionBlockedByBusy())" },
      { file: "App.tsx", snippet: "onPress={() => switchInventoryFilter(filter.key)}" },
      { file: "tests/web-ui.spec.ts", snippet: "visible completion notice after inventory edit" },
      { file: "tests/web-ui.spec.ts", snippet: "single inventory save failure keeps typed amount and restores inventory" },
      { file: "tests/web-ui.spec.ts", snippet: "single inventory save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "single inventory edit inputs can be cleared" },
      { file: "tests/web-ui.spec.ts", snippet: "batch inventory save failure keeps rows and restores inventory" },
      { file: "tests/web-ui.spec.ts", snippet: "batch inventory save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "batch apply notice reports ignored invalid rows" },
      { file: "tests/web-ui.spec.ts", snippet: "invalid single inventory edit shows failure notice and preserves inventory" },
      { file: "tests/web-ui.spec.ts", snippet: "fractional single inventory amount is rejected without changing inventory" },
      { file: "tests/web-ui.spec.ts", snippet: "fractional and zero batch row amounts are ignored without changing inventory" },
      { file: "tests/web-ui.spec.ts", snippet: "invalid batch inventory edit shows actionable failure notice and preserves inventory" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
        checkedItems: [
          "visible completion notice after inventory edit",
          "single inventory save failure keeps typed amount and restores inventory",
          "single inventory save failure preserves active account data snapshot",
          "single inventory edit inputs can be cleared",
          "single inventory clear closes pending color suggestions",
          "batch inventory save failure keeps rows and restores inventory",
          "batch inventory save failure preserves active account data snapshot",
          "single inventory unmatched MARD clears stale COCO code",
          "single inventory unmatched COCO clears stale MARD code",
          "successful batch inventory apply clears rows and shared amount",
          "batch palette shortcut closes pending color suggestions",
          "batch reset closes pending color suggestions",
          "inventory swatch selection closes pending color suggestions",
          "low stock warning keeps replenishment action visible and disabled when every threshold color is already at target",
          "low stock replenishment action closes pending color suggestions",
          "data overview low-stock fill returns to inventory batch input",
          "query replenishment action closes pending color suggestions",
          "bottom tab switch closes pending color suggestions",
          "inventory filter switch closes pending color suggestions",
          "batch apply notice reports ignored invalid rows",
          "invalid single inventory edit shows failure notice and preserves inventory",
          "fractional single inventory amount is rejected without changing inventory",
          "fractional and zero batch row amounts are ignored without changing inventory",
          "invalid shared batch quantity shows a specific preview and notice",
          "fractional and zero shared batch quantities preserve inventory",
          "invalid batch inventory edit shows actionable failure notice and preserves inventory",
          "query clear closes pending color suggestions",
        ],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "single inventory save disables edit controls while local persistence is pending",
          "inventory mutating controls are disabled while a file action is pending",
          "inventory mutating controls explain global busy state",
          "single inventory apply button is disabled while a file action is pending",
          "single inventory clear button is disabled while a file action is pending",
          "batch inventory apply button is disabled while a file action is pending",
          "query action controls explain global busy state",
          "query clear button is disabled while a file action is pending",
          "query edit button is disabled while a file action is pending",
          "query replenish button is disabled while a file action is pending",
          "query pattern shortage fill button is disabled while a file action is pending",
          "inventory search and target controls explain global busy state",
          "inventory search clear button is disabled while a file action is pending",
          "inventory color edit card is disabled while a file action is pending",
          "low-stock target reset button is disabled while a file action is pending",
          "low-stock fill button is disabled while a file action is pending",
          "query MARD input is disabled while a file action is pending",
          "query COCO input is disabled while a file action is pending",
          "batch inventory code list is read-only while a file action is pending",
          "batch shared amount input is read-only while a file action is pending",
          "batch palette fill button is disabled while a file action is pending",
          "batch reset button is disabled while a file action is pending",
          "inventory shortage filter button is disabled while a file action is pending",
          "pattern setup controls explain global busy state",
        ],
      },
    ],
  },
  {
    id: "excel-import-feedback",
    requirement: "Excel import exposes selection, parsing, and save busy phases with success, cancellation, or parse failure feedback.",
    sourceChecks: [
      { file: "App.tsx", snippet: "await runBusy('选择 Excel', async () =>" },
      { file: "App.tsx", snippet: "const waitForFileStageDelayForTesting = async () =>" },
      { file: "App.tsx", snippet: "window.localStorage.getItem('bead-count/test-file-stage-delay-ms')" },
      { file: "App.tsx", snippet: "busyRef.current = '解析 Excel';\n          setBusy('解析 Excel');" },
      { file: "App.tsx", snippet: "await waitForFileStageDelayForTesting();" },
      { file: "App.tsx", snippet: "parseExcelDeltasBase64Responsive(browserFile.base64)" },
      { file: "App.tsx", snippet: "parseExcelDeltas(file.assets[0].uri)" },
      { file: "App.tsx", snippet: "busyRef.current = '保存库存';\n      setBusy('保存库存');" },
      { file: "App.tsx", snippet: "const excelImportActionText = busy === '选择 Excel' ? '选择中' : busy === '解析 Excel' || busy === '保存库存' ? '导入中' : isBusy ? '处理中' : '从 Excel 导入增删记录';" },
      { file: "App.tsx", snippet: "{excelImportActionText}" },
      { file: "App.tsx", snippet: "await applyInventoryDeltas(deltas, 'Excel 已导入');" },
      { file: "tests/web-ui.spec.ts", snippet: "Excel import shows busy live region before file selection completes" },
      { file: "tests/web-ui.spec.ts", snippet: "Excel import shows parsing and save busy phases after fixture selection" },
      { file: "tests/web-ui.spec.ts", snippet: "Excel import button explains selection and import busy phases" },
      { file: "tests/web-ui.spec.ts", snippet: "Excel import save failure restores inventory and clears busy state" },
      { file: "tests/web-ui.spec.ts", snippet: "Excel import save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "empty Excel import shows actionable failure notice and preserves inventory" },
      { file: "tests/web-ui.spec.ts", snippet: "empty Excel import preserves active account data snapshot" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-excel-import-report.json", "mobile-excel-import-report.json"],
        checkedItems: [
          "visible completion notice after Excel import",
          "Excel import save failure restores inventory and clears busy state",
          "Excel import save failure preserves active account data snapshot",
          "empty Excel import shows actionable failure notice and preserves inventory",
          "empty Excel import preserves active account data snapshot",
        ],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "Excel import shows busy live region before file selection completes",
          "Excel import shows parsing and save busy phases after fixture selection",
          "Excel import button is disabled while the file picker is pending",
          "Excel import button explains selection and import busy phases",
        ],
      },
    ],
  },
  {
    id: "pattern-import-feedback",
    requirement: "Pattern import exposes selection, preparation, and recognition busy phases with success or failure notices without mutating active account data on failures.",
    sourceChecks: [
      { file: "App.tsx", snippet: "busyRef.current = '选择图纸';" },
      { file: "App.tsx", snippet: "setBusy('选择图纸');" },
      { file: "App.tsx", snippet: "busyRef.current = '准备图纸';" },
      { file: "App.tsx", snippet: "setBusy('准备图纸');" },
      { file: "App.tsx", snippet: "await waitForFileStageDelayForTesting();" },
      { file: "App.tsx", snippet: "const asset = result.assets[0];\n        const { copyPatternImage } = await loadPatternStorageTools();" },
      { file: "App.tsx", snippet: "busyRef.current = '识别图纸';" },
      { file: "App.tsx", snippet: "setBusy('识别图纸');" },
      { file: "App.tsx", snippet: "const patternImportActionText = busy === '选择图纸' ? '选择中' : busy === '准备图纸' ? '准备中' : busy === '识别图纸' ? '识别中' : isBusy ? '处理中' : '选择图片并识别';" },
      { file: "App.tsx", snippet: "{patternImportActionText}" },
      { file: "App.tsx", snippet: "accessibilityLabel={`${pattern.name} 正在识别色号用量`}" },
      { file: "App.tsx", snippet: "正在识别色号用量，完成后会提示。" },
      { file: "App.tsx", snippet: "accessibilityLiveRegion=\"polite\"" },
      { file: "App.tsx", snippet: "const nextPatterns = await replacePatternByIdResponsive(currentAccountData.patterns, patternId" },
      { file: "App.tsx", snippet: "const nextPatterns = await replacePatternByIdResponsive(currentData.patterns, importedPatternId" },
      { file: "App.tsx", snippet: "const clearPatternNameInput = () => {" },
      { file: "App.tsx", snippet: "accessibilityLabel=\"清空图纸名称\"" },
      { file: "App.tsx", snippet: "const patternNameClearActionText = patternName.trim() ? isBusy ? '处理中' : '清空' : '无内容';" },
      { file: "App.tsx", snippet: "{patternNameClearActionText}" },
      { file: "App.tsx", snippet: "notify('图纸名称已清空', '已清空待导入图纸名称。', 'info');" },
      { file: "App.tsx", snippet: "notify(`${patternDisplayName} 识别成功`, `识别方式：${recognitionMethod} · 识别到 ${recognition.beads.length} 种颜色、${recognizedBeadTotal} 个图纸用量。`);" },
      { file: "App.tsx", snippet: "notify('图纸识别失败', message, 'error');" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern name input can be cleared before import" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern name clear also clears stale failure panel" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern import save failure preserves name and leaves no pattern record" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern import save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern import shows preparation and recognition busy phases after fixture selection" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern import shows an in-list recognition progress row while image recognition is pending" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern import button explains selection, preparation, and recognition busy phases" },
      { file: "tests/web-ui.spec.ts", snippet: "invalid pattern image shows failure notice and clears busy state" },
      { file: "tests/web-ui.spec.ts", snippet: "invalid pattern image preserves active account data snapshot" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-import-report.json", "mobile-pattern-import-report.json"],
        checkedItems: [
          "visible completion notice after pattern image import",
          "pattern import completion notice shows recognition method",
          "pattern import completion notice summarizes recognized color and bead totals",
          "pattern name input can be cleared before import",
          "pattern name clear also clears stale failure panel",
          "pattern import save failure preserves name and leaves no pattern record",
          "pattern import save failure preserves active account data snapshot",
          "invalid pattern image shows failure notice and clears busy state",
          "invalid pattern image preserves active account data snapshot",
        ],
      },
      {
        reports: ["desktop-real-pattern-import-report.json", "mobile-real-pattern-import-report.json"],
        checkedItems: [
          "visible completion notice after real WebP pattern import",
          "real WebP import completion notice shows recognition method",
          "real WebP import completion notice summarizes recognized color and bead totals",
        ],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "pattern import shows busy live region before image selection completes",
          "pattern import shows preparation and recognition busy phases after fixture selection",
          "pattern name input is read-only while image selection is pending",
          "pattern search input is read-only while image selection is pending",
          "pattern name clear button is disabled while image selection is pending",
          "pattern search clear button is disabled while image selection is pending",
          "pattern import button is disabled while the file picker is pending",
          "pattern import button explains selection, preparation, and recognition busy phases",
          "pattern import button is disabled during image preparation",
          "pattern import shows recognition busy live region after fixture selection",
          "filtered pattern shortage fill button is disabled while image selection is pending",
          "pattern anomaly filter button is disabled while image selection is pending",
          "busy pattern anomaly filter does not change the active pattern list",
          "pattern import shows an in-list recognition progress row while image recognition is pending",
        ],
      },
    ],
  },
  {
    id: "account-backup-feedback",
    requirement: "Full-account backup import and export expose staged busy phases with visible completion or friendly failure notices.",
    sourceChecks: [
      { file: "App.tsx", snippet: "await runBusy(\n      '导出数据'," },
      { file: "App.tsx", snippet: "await buildBackupZip(activeAccount, activeData, async (label) =>" },
      { file: "App.tsx", snippet: "busyRef.current = label;\n          setBusy(label);" },
      { file: "App.tsx", snippet: "await waitForUiPaint();" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"打包备份\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"准备备份文件\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"保存备份\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"分享备份\");" },
      { file: "App.tsx", snippet: "const exportSummary = await summarizeAccountDataResponsive(activeData);" },
      { file: "App.tsx", snippet: "notify('导出完整数据备份完成', `已导出 ${exportSummary.message}。`);" },
      { file: "App.tsx", snippet: "const inventoryExportActionText = ['导出库存', '生成库存表', '准备库存文件', '保存库存文件', '分享库存文件'].includes(busy) ? '导出中' : isBusy ? '处理中' : '导出库存 Excel';" },
      { file: "App.tsx", snippet: "const backupExportActionText = ['导出数据', '打包备份', '准备备份文件', '保存备份', '分享备份'].includes(busy) ? '导出中' : isBusy ? '处理中' : '导出完整数据备份';" },
      { file: "App.tsx", snippet: "await runBusy('选择备份', async () =>" },
      { file: "App.tsx", snippet: "busyRef.current = '解析备份';\n        setBusy('解析备份');" },
      { file: "App.tsx", snippet: "await waitForFileStageDelayForTesting();" },
      { file: "App.tsx", snippet: "parseBackupZipBase64(backupFile.base64)" },
      { file: "App.tsx", snippet: "parseBackupZip(file.assets[0].uri)" },
      { file: "App.tsx", snippet: "busyRef.current = '整理备份';\n      setBusy('整理备份');" },
      { file: "App.tsx", snippet: "const imported = await sanitizeImportedDataResponsive(manifest.data);" },
      { file: "App.tsx", snippet: "let skippedPatternImageCount = 0;" },
      { file: "App.tsx", snippet: "skippedPatternImageCount += 1;" },
      { file: "App.tsx", snippet: "busyRef.current = '还原图纸';\n        setBusy('还原图纸');" },
      { file: "App.tsx", snippet: "busyRef.current = '保存数据';\n      setBusy('保存数据');" },
      { file: "App.tsx", snippet: "const backupImportActionText = busy === '选择备份' ? '选择中' : ['解析备份', '整理备份', '还原图纸', '保存数据'].includes(busy) ? '导入中' : isBusy ? '处理中' : '导入完整数据到当前账号';" },
      { file: "App.tsx", snippet: "{inventoryExportActionText}" },
      { file: "App.tsx", snippet: "{backupExportActionText}" },
      { file: "App.tsx", snippet: "{backupImportActionText}" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(backupExportButton).toContainText(\"处理中\");" },
      { file: "App.tsx", snippet: "await buildImportedInventoryDeltasResponsive(imported.inventory);" },
      { file: "App.tsx", snippet: "await mergeBackupImportPatternsResponsive(restoredPatterns, currentData.patterns);" },
      { file: "App.tsx", snippet: "const mergedInventoryTotal = await totalInventoryBeadsResponsive(mergedInventory);" },
      { file: "App.tsx", snippet: "const backupImportMergedSummary = `已合并到 ${backupImportTargetName}，当前账号共 ${mergedInventory.length} 色、${mergedInventoryTotal} 个拼豆、${mergedPatterns.length} 张图纸、${patternMerge.mergedPatternTotal} 个图纸用量。`;" },
      { file: "App.tsx", snippet: "张图纸图片未恢复，可重新导入图片。" },
      { file: "tests/web-ui.spec.ts", snippet: "backup import save failure restores account data and clears busy state" },
      { file: "tests/web-ui.spec.ts", snippet: "backup import save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "backup import button recovers after save failure" },
      { file: "tests/web-ui.spec.ts", snippet: "backup import shows parsing sanitize restore and save busy phases after fixture selection" },
      { file: "tests/web-ui.spec.ts", snippet: "backup import and export buttons explain selection, import, and blocked busy phases" },
      { file: "tests/web-ui.spec.ts", snippet: "backup import with missing pattern image keeps pattern, reports image recovery warning, and labels unavailable image actions" },
      { file: "tests/web-ui.spec.ts", snippet: "incomplete backup manifest shows failure notice and preserves account data" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
        checkedItems: [
          "visible completion notice after backup import",
          "backup import completion names target account and merged totals",
          "backup import save failure restores account data and clears busy state",
          "backup import save failure preserves active account data snapshot",
          "backup import button recovers after save failure",
          "invalid backup import shows friendly failure notice and preserves account data",
          "corrupt backup manifest shows friendly failure notice and preserves account data",
          "missing backup manifest shows failure notice and preserves account data",
          "incompatible backup manifest shows failure notice and preserves account data",
          "incomplete backup manifest shows failure notice and preserves account data",
          "invalid backup imports preserve active account data snapshot",
          "backup import with missing pattern image keeps pattern, reports image recovery warning, and labels unavailable image actions",
          "dirty backup import sanitizes fractional, negative, and unknown inventory rows",
          "dirty backup import filters invalid pattern beads and empty patterns",
        ],
      },
      {
        reports: ["desktop-report.json", "mobile-report.json"],
        checkedItems: ["full backup export completion summarizes inventory and pattern totals"],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "backup import shows busy live region before file selection completes",
          "backup import shows parsing sanitize restore and save busy phases after fixture selection",
          "backup import disables data action buttons while the file picker is pending",
          "backup import and export buttons explain selection, import, and blocked busy phases",
          "backup import button is disabled during backup import selection",
          "inventory export button is disabled during backup import selection",
          "backup export button is disabled during backup import selection",
          "backup export button explains global busy state during backup import",
          "data overview low-stock fill button is disabled during backup import selection",
          "backup import disables pattern tab while the file picker is pending",
          "backup import disables account tab while the file picker is pending",
        ],
      },
    ],
  },
  {
    id: "export-and-pattern-action-feedback",
    requirement: "Inventory export, pattern export, pattern deduct/rollback/delete, and account mutations show busy and completion feedback without mutating active account data on failed saves or downloads.",
    sourceChecks: [
      { file: "App.tsx", snippet: "await runBusy(\n      '导出库存'," },
      { file: "App.tsx", snippet: "const nextInventory = await applyDeltasResponsive(currentData.inventory, deltas);" },
      { file: "App.tsx", snippet: "await exportInventoryExcel(activeData, async (label) =>" },
      { file: "src/lib/files.ts", snippet: "const base64 = await createInventoryWorkbookResponsive(data);" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"生成库存表\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"准备库存文件\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"保存库存文件\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"分享库存文件\");" },
      { file: "App.tsx", snippet: "title: '导出库存 Excel 完成'" },
      { file: "App.tsx", snippet: "message: `已导出 ${activeData.inventory.length} 色、${totalBeads} 个拼豆。`," },
      { file: "App.tsx", snippet: "await runBusy(\n      '导出图纸'," },
      { file: "App.tsx", snippet: "await exportPatternExcel(pattern, async (label) =>" },
      { file: "src/lib/files.ts", snippet: "const base64 = await createPatternWorkbookResponsive(pattern);" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"生成图纸表\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"准备图纸文件\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"保存图纸文件\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"分享图纸文件\");" },
      { file: "src/lib/files.ts", snippet: "throw new Error(\"当前设备不支持系统分享面板，请稍后重试或换用支持分享的设备。\");" },
      { file: "App.tsx", snippet: "const patternTotal = await totalPatternsBeadsResponsive([pattern]);" },
      { file: "App.tsx", snippet: "notify('导出图纸 Excel 完成', `${pattern.name} · ${pattern.beads.length} 色、${patternTotal} 个图纸用量。`);" },
      { file: "App.tsx", snippet: "await runBusy('保存图纸', async () =>" },
      { file: "App.tsx", snippet: "const patternInspectActionText = canInspect ? isBusy ? '处理中' : '明细' : pattern.recognitionStatus === 'success' ? '无明细' : '待识别';" },
      { file: "App.tsx", snippet: "const patternZoomActionText = pattern.imageUri ? isBusy ? '处理中' : '放大' : '无图片';" },
      { file: "App.tsx", snippet: "const patternRerunActionText = pattern.status === 'deducted' ? '已扣减' : pattern.imageUri ? isBusy ? '处理中' : '重识别' : '无图片';" },
      { file: "App.tsx", snippet: "const patternDeductActionText = pattern.status === 'deducted' ? '已扣减' : canInspect ? isBusy ? '处理中' : '扣减' : '待识别';" },
      { file: "App.tsx", snippet: "const selectedPatternCloseActionText = isBusy ? '处理中' : '关闭';" },
      { file: "App.tsx", snippet: "const selectedPatternShortageFillActionText = isBusy ? '生成中' : '补齐该图纸缺口';" },
      { file: "App.tsx", snippet: "const selectedPatternZoomActionText = isBusy ? '处理中' : '打开全屏';" },
      { file: "App.tsx", snippet: "const selectedPatternEditActionText = isBusy ? '处理中' : '编辑';" },
      { file: "App.tsx", snippet: "const zoomedPatternCloseActionText = isBusy ? '处理中' : '关闭';" },
      { file: "App.tsx", snippet: "? isBusy ? '处理中' : '补齐当前筛选缺口'" },
      { file: "App.tsx", snippet: "const patternShortageFillActionText = isBusy ? '生成中' : '补齐缺口';" },
      { file: "App.tsx", snippet: "const patternDeductConfirmActionText = isBusy ? '保存中' : patternActionShortageCount ? '先补缺口' : '数量扣减';" },
      { file: "App.tsx", snippet: "const patternForceDeductActionText = isBusy ? '保存中' : '数量强制扣减';" },
      { file: "App.tsx", snippet: "const patternRollbackConfirmActionText = isBusy ? '保存中' : '回退';" },
      { file: "App.tsx", snippet: "const patternDeleteConfirmActionText = isBusy ? '保存中' : '删除';" },
      { file: "App.tsx", snippet: "const dialogCancelActionText = isBusy ? '处理中' : '取消';" },
      { file: "App.tsx", snippet: "{patternShortageFillActionText}" },
      { file: "App.tsx", snippet: "{patternDeductConfirmActionText}" },
      { file: "App.tsx", snippet: "{patternForceDeductActionText}" },
      { file: "App.tsx", snippet: "{dialogCancelActionText}" },
      { file: "App.tsx", snippet: "const patternRollbackActionText = pattern.status === 'deducted' ? isBusy ? '处理中' : '回退' : '无需回退';" },
      { file: "App.tsx", snippet: "const patternExportActionText = canInspect ? isBusy ? '处理中' : '导出' : pattern.recognitionStatus === 'success' ? '无用量' : '待识别';" },
      { file: "App.tsx", snippet: "const patternDeleteActionText = isBusy ? '处理中' : '删除';" },
      { file: "App.tsx", snippet: "{patternInspectActionText}" },
      { file: "App.tsx", snippet: "{patternZoomActionText}" },
      { file: "App.tsx", snippet: "{patternRerunActionText}" },
      { file: "App.tsx", snippet: "{patternDeductActionText}" },
      { file: "App.tsx", snippet: "{selectedPatternCloseActionText}" },
      { file: "App.tsx", snippet: "{selectedPatternShortageFillActionText}" },
      { file: "App.tsx", snippet: "{selectedPatternZoomActionText}" },
      { file: "App.tsx", snippet: "{selectedPatternEditActionText}" },
      { file: "App.tsx", snippet: "{zoomedPatternCloseActionText}" },
      { file: "App.tsx", snippet: "{patternRollbackActionText}" },
      { file: "App.tsx", snippet: "{patternExportActionText}" },
      { file: "App.tsx", snippet: "{patternDeleteActionText}" },
      { file: "App.tsx", snippet: "{patternRollbackConfirmActionText}" },
      { file: "App.tsx", snippet: "{patternDeleteConfirmActionText}" },
      { file: "App.tsx", snippet: "notify(\n        '无法扣减图纸'," },
      { file: "App.tsx", snippet: "<Text style={styles.dialogTitle}>扣减图纸库存</Text>" },
      { file: "App.tsx", snippet: "notify(\n        '无法回退图纸'," },
      { file: "App.tsx", snippet: "notify('需要确认缺口', `当前缺少 ${shortage.length} 种拼豆，请补齐缺口或使用强制扣减。`, 'info');" },
      { file: "App.tsx", snippet: "const describeDeltaImpactResponsive = async" },
      { file: "App.tsx", snippet: "deductedDeltas = await buildPatternDeductDeltasResponsive(pattern, currentData.inventory, force);" },
      { file: "App.tsx", snippet: "const nextPatterns = await replacePatternByIdResponsive(currentData.patterns, pattern.id" },
      { file: "App.tsx", snippet: "const deductSummary = await describeDeltaImpactResponsive(deductedDeltas);" },
      { file: "App.tsx", snippet: "const rollbackDeltas = await patternRollbackDeltasResponsive(pattern);" },
      { file: "App.tsx", snippet: "const nextInventory = await applyDeltasResponsive(currentData.inventory, rollbackDeltas);" },
      { file: "App.tsx", snippet: "const nextPatterns = await removePatternByIdResponsive(currentData.patterns, pattern.id);" },
      { file: "App.tsx", snippet: "notify(force ? '已强制扣减' : '已扣减', `已扣减 ${deductSummary}。`);" },
      { file: "App.tsx", snippet: "const rollbackSummary = await describeDeltaImpactResponsive(rollbackDeltas);" },
      { file: "App.tsx", snippet: "notify('已回退图纸', `已回退 ${rollbackSummary}。`);" },
      { file: "App.tsx", snippet: "const patternTotal = await totalPatternsBeadsResponsive([pattern]);" },
      { file: "App.tsx", snippet: "notify('图纸已删除', `${pattern.name} · 已删除 ${pattern.beads.length} 色、${patternTotal} 个图纸用量，库存未改变。`);" },
      { file: "App.tsx", snippet: "notify('无法编辑颜色', '请先选择或输入有效的 MARD/COCO 色号。', 'error');" },
      { file: "App.tsx", snippet: "notify('无法补齐颜色', '请先选择或输入有效的 MARD/COCO 色号。', 'error');" },
      { file: "App.tsx", snippet: "notify('库存已充足', `${displayCode(queryColor.mard, queryColor.coco)} 当前不需要补货。`, 'info');" },
      { file: "App.tsx", snippet: "notify('无法导入图纸', '当前没有可用账号，请先创建或切换账号。', 'error');" },
      { file: "App.tsx", snippet: "notify('无法导出备份', '当前没有可用账号，请先创建或切换账号。', 'error');" },
      { file: "App.tsx", snippet: "await runBusy('保存账号', async () =>" },
      { file: "App.tsx", snippet: "const accountNameExistsResponsive = async (accounts: AppState['accounts'], name: string, excludeAccountId = '') =>" },
      { file: "App.tsx", snippet: "if (await accountNameExistsResponsive(stateRef.current?.accounts ?? [], nextName))" },
      { file: "App.tsx", snippet: "if (await accountNameExistsResponsive(stateRef.current?.accounts ?? [], nextName, accountId))" },
      { file: "App.tsx", snippet: "const clearAccountNameInput = () => {" },
      { file: "App.tsx", snippet: "accessibilityLabel=\"清空新账号名称\"" },
      { file: "App.tsx", snippet: "const accountNameClearActionText = accountName.trim() ? isBusy ? '处理中' : '清空' : '无内容';" },
      { file: "App.tsx", snippet: "{accountNameClearActionText}" },
      { file: "App.tsx", snippet: "const accountCreateActionText = isBusy ? '保存中' : accountName.trim() ? '创建并切换' : '待名称';" },
      { file: "App.tsx", snippet: "{accountCreateActionText}" },
      { file: "App.tsx", snippet: "const isAccountSearchClearDisabled = !hasAccountSearch || isBusy;" },
      { file: "App.tsx", snippet: "const accountSearchClearActionText = hasAccountSearch ? isBusy ? '处理中' : '清空' : '无内容';" },
      { file: "App.tsx", snippet: "{accountSearchClearActionText}" },
      { file: "App.tsx", snippet: "notify('新账号名称已清空', '已清空待创建账号名称。', 'info');" },
      { file: "App.tsx", snippet: "notify('账号已创建', `${account.name} · ${describeAccountData(emptyAccountData())}`);" },
      { file: "App.tsx", snippet: "const describeAccountData = (data: AccountData) =>" },
      { file: "App.tsx", snippet: "await runBusy('整理账号', async () =>" },
      { file: "App.tsx", snippet: "const accountSummary = await summarizeAccountDataResponsive(currentData);" },
      { file: "App.tsx", snippet: "notify('已在当前账号', `${currentAccount?.name ?? '当前账号'} · ${accountSummary.message}`, 'info');" },
      { file: "App.tsx", snippet: "const accountSummary = await summarizeAccountDataResponsive(targetData);" },
      { file: "App.tsx", snippet: "notify('账号已切换', `${account.name} · ${accountSummary.message}`);" },
      { file: "App.tsx", snippet: "notify('无法切换账号', '目标账号不存在，请刷新账号列表后重试。', 'error');" },
      { file: "App.tsx", snippet: "notify('重命名账号名称已清空', '已清空待重命名账号名称。', 'info');" },
      { file: "App.tsx", snippet: "const renameClearActionText = editingAccountName.trim() ? isBusy ? '处理中' : '清空' : '无内容';" },
      { file: "App.tsx", snippet: "{renameClearActionText}" },
      { file: "App.tsx", snippet: "const renameCancelActionText = isBusy ? '处理中' : '取消';" },
      { file: "App.tsx", snippet: "{renameCancelActionText}" },
      { file: "App.tsx", snippet: "const renameSaveActionText = isBusy ? '保存中' : editingAccountName.trim() ? '保存' : '待名称';" },
      { file: "App.tsx", snippet: "{renameSaveActionText}" },
      { file: "App.tsx", snippet: "notify('账号已重命名', `${account.name} → ${nextName}`);" },
      { file: "App.tsx", snippet: "notify('账号名称未改变', `${account.name} 已保持原名称。`, 'info');" },
      { file: "App.tsx", snippet: "notify('无法重命名', '当前没有正在编辑的账号，请重新选择。', 'error');" },
      { file: "App.tsx", snippet: "notify('无法重命名', '目标账号不存在，请刷新账号列表后重试。', 'error');" },
      { file: "App.tsx", snippet: "const buildAccountDeletePlanResponsive = async (accounts: AppState['accounts'], accountId: string, activeAccountId: string) =>" },
      { file: "App.tsx", snippet: "const { remainingAccounts, nextActiveAccountId, nextActiveAccount } =\n        await buildAccountDeletePlanResponsive(current.accounts, account.id, current.activeAccountId);" },
      { file: "App.tsx", snippet: "const nextActiveAccount = remainingAccounts.find((item) => item.id === nextActiveAccountId);" },
      { file: "App.tsx", snippet: "const accountRenameActionText = isBusy ? '保存中' : '重命名';" },
      { file: "App.tsx", snippet: "const accountDeleteActionText = isBusy ? '保存中' : isOnlyAccount ? '需保留' : '删除';" },
      { file: "App.tsx", snippet: "const accountDeleteConfirmActionText = isBusy ? '保存中' : '删除账号';" },
      { file: "App.tsx", snippet: "const dialogCancelActionText = isBusy ? '处理中' : '取消';" },
      { file: "App.tsx", snippet: "{accountRenameActionText}" },
      { file: "App.tsx", snippet: "{accountDeleteActionText}" },
      { file: "App.tsx", snippet: "{accountDeleteConfirmActionText}" },
      { file: "App.tsx", snippet: "{dialogCancelActionText}" },
      { file: "App.tsx", snippet: "已切换到 ${nextActiveAccount.name}。" },
      { file: "App.tsx", snippet: "notify('账号已删除', `${account.name} · ${deleteCompletionText}`);" },
      { file: "App.tsx", snippet: "notify('无法删除账号', '账号数据尚未加载完成，请稍后再试。', 'error');" },
      { file: "App.tsx", snippet: "notify('无法删除账号', '目标账号不存在，请刷新账号列表后重试。', 'error');" },
      { file: "tests/web-ui.spec.ts", snippet: "account creation save failure keeps typed name and active account" },
      { file: "tests/web-ui.spec.ts", snippet: "account creation save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "new account name input can be cleared after save failure" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(newAccountNameInput).not.toBeEditable();" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(newAccountNameClearButton).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(createAndSwitchAccountButton).toContainText(\"保存中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "account switch save failure keeps active account and transient inputs" },
      { file: "tests/web-ui.spec.ts", snippet: "account switch save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByLabel(\"默认账号 当前账号，重新选择\")).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByLabel(\"新账号 切换账号\")).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "account rename save failure keeps editable name and restores account list" },
      { file: "tests/web-ui.spec.ts", snippet: "account rename save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(accountSearchInput).not.toBeEditable();" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(clearAccountSearchButton).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(renameAccountClearButton).toContainText(\"处理中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "account delete save failure keeps confirmation open and restores account list" },
      { file: "tests/web-ui.spec.ts", snippet: "account delete save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern deduct save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern deduct controls recover after save failure" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern deduct dialog labels disabled normal deduct while shortages remain" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: \"强制扣减图纸库存到零\" })).toContainText(\"保存中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByRole(\"button\", { name: \"填入图纸缺口到批量输入\" })).toContainText(\"生成中\");" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern rollback save failure keeps deducted state and inventory" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern rollback save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern export download failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern delete save failure keeps confirmation open and restores pattern list" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern delete save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "await expect(page.getByLabel(\"库存不足图纸 从明细填入缺口到批量输入\")).toContainText(\"生成中\");" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-report.json", "mobile-report.json"],
        checkedItems: [
          "inventory workbook download through UI",
          "inventory export completion summarizes exported colors and bead totals",
          "inventory export download failure shows error notice and clears busy state",
          "inventory export download failure preserves active account data snapshot",
          "full backup download through UI",
          "full backup export completion summarizes inventory and pattern totals",
          "full backup export download failure shows error notice and clears busy state",
          "full backup export download failure preserves active account data snapshot",
        ],
      },
      {
        reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
        checkedItems: [
          "pattern workbook download through UI",
          "pattern export completion summarizes exported colors and bead totals",
          "pattern export download failure shows error notice and clears busy state",
          "pattern export download failure preserves active account data snapshot",
          "pattern deduct completion summarizes affected colors and bead totals",
          "pattern deduct dialog labels disabled normal deduct while shortages remain",
          "pattern deduct save failure keeps action dialog and restores inventory",
          "pattern deduct save failure preserves active account data snapshot",
          "pattern deduct controls recover after save failure",
          "force pattern deduct button is disabled while local persistence is pending",
          "force pattern deduct dialog explains save busy state",
          "pattern rollback completion summarizes restored colors and bead totals",
          "pattern rollback save failure keeps deducted state and inventory",
          "pattern rollback save failure preserves active account data snapshot",
          "pattern rollback confirm button explains save busy state",
          "pattern delete save failure keeps confirmation open and restores pattern list",
          "pattern delete save failure preserves active account data snapshot",
          "pattern deduct shows busy state while local persistence is pending",
          "pattern deduct confirm button is disabled while local persistence is pending",
          "pattern action cancel button is disabled while local persistence is pending",
          "pattern action cancel explains save busy state",
          "pattern detail and zoom entry points are disabled while local persistence is pending",
          "pattern zoom button is disabled while local persistence is pending",
          "pattern zoom button explains global busy state during pattern save",
          "pattern detail close button is disabled while local persistence is pending",
          "pattern detail close button explains global busy state during pattern save",
          "pattern detail inventory edit button is disabled while local persistence is pending",
          "pattern detail inventory edit button explains global busy state during pattern save",
          "pattern detail shortage fill button is disabled while local persistence is pending",
          "pattern detail shortage fill button explains generation busy state during pattern save",
          "pattern rollback button is disabled while local persistence is pending",
          "pattern rollback button explains global busy state during pattern save",
          "pattern export button is disabled while local persistence is pending",
          "pattern export button explains global busy state during pattern save",
          "pattern delete button is disabled while local persistence is pending",
          "pattern delete button explains global busy state during pattern save",
          "pattern detail shortage fill explains global busy state",
          "available pattern action buttons explain global busy state",
          "pattern rollback shows busy state while local persistence is pending",
          "pattern rollback confirm button is disabled while local persistence is pending",
          "pattern rollback cancel button is disabled while local persistence is pending",
          "pattern rollback cancel explains save busy state",
          "pattern delete shows busy state while local persistence is pending",
          "pattern delete confirm button is disabled while local persistence is pending",
          "pattern delete confirm button explains save busy state",
          "pattern delete cancel button is disabled while local persistence is pending",
          "pattern delete cancel explains save busy state",
          "pattern delete completion summarizes removed usage and unchanged inventory",
          "visible completion notices after pattern actions",
        ],
      },
      {
        reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
        checkedItems: [
          "reselecting the active account preserves transient inventory inputs",
          "account creation save failure keeps typed name and active account",
          "account creation save failure preserves active account data snapshot",
          "new account name clear notice confirms cleared pending name",
          "account creation completion summarizes empty account totals",
          "account creation controls explain save busy state",
          "account creation button is disabled while local persistence is pending",
          "new account name input is disabled during account creation save",
          "new account name clear button is disabled while account creation save is pending",
          "new account name clear button explains save busy state",
          "account switch save failure keeps active account and transient inputs",
          "account switch save failure preserves active account data snapshot",
          "account switch controls explain save busy state",
          "account switch completion summarizes inventory and pattern totals",
          "account switch clears pending account rename editor",
          "account switch clears pending new-account name",
          "account switch closes pending color suggestions",
        ],
      },
      {
        reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
        checkedItems: [
          "account rename shows busy state while local persistence is pending",
          "account rename save failure keeps editable name and restores account list",
          "account rename save failure preserves active account data snapshot",
          "account rename clear notice confirms cleared pending name",
          "account rename clear button explains save busy state",
          "account rename save button is disabled while local persistence is pending",
          "account rename cancel button is disabled while local persistence is pending",
          "account rename clear button is disabled while local persistence is pending",
          "account rename name input is disabled during account rename save",
          "unchanged account rename exits edit mode without saving",
          "account search input is disabled during account save",
          "account search controls explain global busy state during account save",
          "account delete save failure keeps confirmation open and restores account list",
          "account delete save failure preserves active account data snapshot",
          "account delete shows busy state while local persistence is pending",
          "account delete confirm button is disabled while local persistence is pending",
          "account delete confirm button explains save busy state",
          "account delete cancel button is disabled while local persistence is pending",
          "account delete cancel explains save busy state",
          "account rename completion summarizes old and new names",
          "account delete completion summarizes removed account impact",
          "active account delete notice names the next active account",
          "visible completion notices after account rename and delete",
        ],
      },
    ],
  },
];

const verifiedContracts = contracts.map((contract) => {
  const missingSourceChecks = contract.sourceChecks.filter(({ file, snippet }) => !sourceByFile[file].includes(snippet));
  assert.deepEqual(
    missingSourceChecks,
    [],
    `${contract.id} is missing source checks`,
  );

  const verifiedReportEvidence = verifyReportEvidence(contract.id, contract.reportEvidence);

  return {
    id: contract.id,
    requirement: contract.requirement,
    sourceCheckCount: contract.sourceChecks.length,
    reportEvidence: verifiedReportEvidence,
  };
});

assert(
  !appSource.includes("setBatchCodes(collection.colors.map((item) => `${item.mard} ${item.coco}`).join('\\n'));"),
  "color collection fill must build batch input through the responsive helper",
);
assert(
  !appSource.includes("const remainingAccounts = current.accounts.filter((item) => item.id !== account.id);"),
  "account delete must build the remaining account list through the responsive helper",
);
assert(
  !appSource.includes("const accountNameExists = (name: string, excludeAccountId = '') =>"),
  "account duplicate-name checks must use the responsive helper inside the save-account busy state",
);
assert(
  !appSource.includes("if (accountNameExists(nextName"),
  "account duplicate-name checks must not run synchronously before save-account busy feedback is visible",
);
assert(
  !appSource.includes("const preview = buildBatchPreview(batchCodes, batchDelta);\n    const invalidSharedAmountDetail"),
  "batch inventory apply must parse large input inside the save-inventory busy state",
);

const verifiedLongActionEntryPoints = longActionEntryPoints.map((entry) => {
  const block = findPressableBlock(entry.anchorSnippet);
  assert(block.includes(entry.onPressSnippet), `${entry.id} entry point is not wired to ${entry.onPressSnippet}`);
  assert(block.includes("accessibilityState={{"), `${entry.id} entry point must expose accessibility state`);
  assert(block.includes("busy: isBusy"), `${entry.id} entry point must expose busy accessibility state`);
  assert(block.includes("disabled="), `${entry.id} entry point must be disabled while busy or unavailable`);
  const missingHandlerSnippets = entry.handlerSnippets.filter((snippet) => !appSource.includes(snippet));
  assert.deepEqual(missingHandlerSnippets, [], `${entry.id} handler is missing busy guard or staged feedback`);
  return {
    id: entry.id,
    label: entry.label,
    sourceCheckCount: entry.handlerSnippets.length + 4,
    reportEvidence: verifyReportEvidence(entry.id, entry.reportEvidence),
  };
});

mkdirSync(ARTIFACT_DIR, { recursive: true });
const report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  contracts: verifiedContracts,
  longActionEntryPoints: verifiedLongActionEntryPoints,
  limitation:
    "This source and saved-Web-report verifier proves visible feedback contracts for locally executable flows. It does not execute native picker, share-sheet, gesture, or real-device responsiveness cases.",
};

writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Interaction feedback verification passed: ${verifiedContracts.length} contracts and ${verifiedLongActionEntryPoints.length} long-action entry points.`,
);
