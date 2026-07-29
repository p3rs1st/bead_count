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

const contracts: FeedbackContract[] = [
  {
    id: "startup-load-failure-feedback",
    requirement: "Startup storage load failure or corrupt saved state shows a visible error notice and recovers to an editable default account instead of leaving the app on the loading screen.",
    sourceChecks: [
      { file: "src/lib/storage.ts", snippet: "type LoadStateOptions = {\n  onRecover?: (error: unknown) => void;\n};" },
      { file: "src/lib/storage.ts", snippet: "options.onRecover?.(error);" },
      { file: "App.tsx", snippet: 'accessibilityLabel="正在加载本地库存"' },
      { file: "App.tsx", snippet: 'accessibilityRole="progressbar"' },
      { file: "App.tsx", snippet: 'accessibilityLiveRegion="polite"' },
      { file: "App.tsx", snippet: "loadState({\n      onRecover: (error) => {" },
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
      { file: "App.tsx", snippet: "accessibilityLabel={`正在处理：${busy}`}" },
      { file: "App.tsx", snippet: 'accessibilityLiveRegion="polite"' },
    ],
    reportEvidence: [
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "single inventory save shows busy live region before local persistence completes",
          "bottom tabs are disabled while a long action is pending",
          "busy bottom tabs do not switch the active screen",
        ],
      },
    ],
  },
  {
    id: "notice-dismiss-feedback",
    requirement: "Operation notices can be dismissed after the user reads feedback so stale messages do not obscure the next action.",
    sourceChecks: [
      { file: "App.tsx", snippet: 'accessibilityLabel="操作通知"' },
      { file: "App.tsx", snippet: 'accessibilityRole="alert"' },
      { file: "App.tsx", snippet: 'accessibilityLabel="关闭操作通知"' },
      { file: "App.tsx", snippet: "onPress={() => setNotice(null)}" },
      { file: "tests/web-ui.spec.ts", snippet: 'await page.getByLabel("关闭操作通知").click();' },
      { file: "tests/web-ui.spec.ts", snippet: "operation notice can be dismissed after feedback is read" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
        checkedItems: ["operation notice can be dismissed after feedback is read"],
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
      { file: "App.tsx", snippet: "setSingleMard('');\n    setSingleCoco('');\n    setSingleDelta('');" },
      { file: "App.tsx", snippet: "notify('单色编辑已清空', '已清空 MARD、COCO 和数量。', 'info');" },
      { file: "App.tsx", snippet: "accessibilityLabel=\"清空单色编辑\"" },
      { file: "App.tsx", snippet: "stateRef.current = current;\n      setState(current);\n      throw error;" },
      { file: "App.tsx", snippet: "setSingleCoco(matchedColor?.coco ?? '');" },
      { file: "App.tsx", snippet: "setSingleMard(matchedColor?.mard ?? '');" },
      { file: "App.tsx", snippet: "notify('已选择颜色', `${displayCode(mard, coco)} · 当前库存 ${getInventoryCount(activeData.inventory, { mard, coco })} 个`, 'info');" },
      { file: "App.tsx", snippet: "const ignoredDetail = preview.ignored" },
      { file: "App.tsx", snippet: "共享数量需填写非 0 整数" },
      { file: "App.tsx", snippet: "applyInventoryDeltas(preview.deltas, '批量库存已更新', `${invalidSharedAmountDetail}${ignoredDetail}`)" },
      { file: "App.tsx", snippet: "setBatchCodes('');\n        setBatchDelta('');" },
      { file: "App.tsx", snippet: "notify('无法操作', '请填写 mard 或 coco，并填写非 0 整数数量。', 'error');" },
      { file: "App.tsx", snippet: "detail ? `请填写 MARD 或 COCO，并填写非 0 整数数量。${detail}` : '请填写 MARD 或 COCO，并填写非 0 整数数量。'" },
      { file: "App.tsx", snippet: "const totalInventoryBeads = (inventory: AccountData['inventory']) =>" },
      { file: "App.tsx", snippet: "const formatSignedCount = (value: number) =>" },
      { file: "App.tsx", snippet: "notify(title, `已处理 ${deltas.length} 种拼豆，库存总数 ${previousTotal} → ${nextTotal}（${formatSignedCount(totalDelta)}）。${detail ?? ''}`);" },
      { file: "App.tsx", snippet: "notify('已填入色卡', `${collection.label} · ${collection.colors.length} 种颜色已加入批量输入，共享数量已清空。`, 'info');" },
      { file: "App.tsx", snippet: "notify('批量输入已重置', '已清空批量颜色和共享数量。', 'info');" },
      { file: "App.tsx", snippet: "notify('查询颜色已清空', '已清空查询 MARD 和 COCO。', 'info');" },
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
          "batch inventory save failure keeps rows and restores inventory",
          "batch inventory save failure preserves active account data snapshot",
          "single inventory unmatched MARD clears stale COCO code",
          "single inventory unmatched COCO clears stale MARD code",
          "successful batch inventory apply clears rows and shared amount",
          "batch apply notice reports ignored invalid rows",
          "invalid single inventory edit shows failure notice and preserves inventory",
          "fractional single inventory amount is rejected without changing inventory",
          "fractional and zero batch row amounts are ignored without changing inventory",
          "invalid shared batch quantity shows a specific preview and notice",
          "fractional and zero shared batch quantities preserve inventory",
          "invalid batch inventory edit shows actionable failure notice and preserves inventory",
        ],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "single inventory save disables edit controls while local persistence is pending",
          "inventory mutating controls are disabled while a file action is pending",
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
      { file: "App.tsx", snippet: "await applyInventoryDeltas(deltas, 'Excel 已导入');" },
      { file: "tests/web-ui.spec.ts", snippet: "Excel import shows busy live region before file selection completes" },
      { file: "tests/web-ui.spec.ts", snippet: "Excel import shows parsing and save busy phases after fixture selection" },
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
      { file: "App.tsx", snippet: "const clearPatternNameInput = () => {" },
      { file: "App.tsx", snippet: "accessibilityLabel=\"清空图纸名称\"" },
      { file: "App.tsx", snippet: "notify('图纸名称已清空', '已清空待导入图纸名称。', 'info');" },
      { file: "App.tsx", snippet: "notify(`${patternDisplayName} 识别成功`, `识别到 ${recognition.beads.length} 种颜色。`);" },
      { file: "App.tsx", snippet: "notify('图纸识别失败', message, 'error');" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern name input can be cleared before import" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern name clear also clears stale failure panel" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern import save failure preserves name and leaves no pattern record" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern import save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern import shows preparation and recognition busy phases after fixture selection" },
      { file: "tests/web-ui.spec.ts", snippet: "invalid pattern image shows failure notice and clears busy state" },
      { file: "tests/web-ui.spec.ts", snippet: "invalid pattern image preserves active account data snapshot" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-pattern-import-report.json", "mobile-pattern-import-report.json"],
        checkedItems: [
          "visible completion notice after pattern image import",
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
        checkedItems: ["visible completion notice after real WebP pattern import"],
      },
      {
        reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
        checkedItems: [
          "pattern import shows busy live region before image selection completes",
          "pattern import shows preparation and recognition busy phases after fixture selection",
          "pattern name input is read-only while image selection is pending",
          "pattern import button is disabled while the file picker is pending",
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
      { file: "App.tsx", snippet: "title: '导出完整数据备份完成'" },
      { file: "App.tsx", snippet: "message: `已导出 ${activeData.inventory.length} 色、${inventoryTotal} 个拼豆、${activeData.patterns.length} 张图纸、${patternTotal} 个图纸用量。`," },
      { file: "App.tsx", snippet: "await runBusy('选择备份', async () =>" },
      { file: "App.tsx", snippet: "busyRef.current = '解析备份';\n        setBusy('解析备份');" },
      { file: "App.tsx", snippet: "await waitForFileStageDelayForTesting();" },
      { file: "App.tsx", snippet: "parseBackupZipBase64(backupFile.base64)" },
      { file: "App.tsx", snippet: "parseBackupZip(file.assets[0].uri)" },
      { file: "App.tsx", snippet: "const imported = sanitizeImportedData(manifest.data);" },
      { file: "App.tsx", snippet: "let skippedPatternImageCount = 0;" },
      { file: "App.tsx", snippet: "skippedPatternImageCount += 1;" },
      { file: "App.tsx", snippet: "busyRef.current = '还原图纸';\n        setBusy('还原图纸');" },
      { file: "App.tsx", snippet: "busyRef.current = '保存数据';\n      setBusy('保存数据');" },
      { file: "App.tsx", snippet: "张图纸图片未恢复，可重新导入图片。" },
      { file: "tests/web-ui.spec.ts", snippet: "backup import save failure restores account data and clears busy state" },
      { file: "tests/web-ui.spec.ts", snippet: "backup import save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "backup import shows parsing restore and save busy phases after fixture selection" },
      { file: "tests/web-ui.spec.ts", snippet: "backup import with missing pattern image keeps pattern and reports image recovery warning" },
      { file: "tests/web-ui.spec.ts", snippet: "incomplete backup manifest shows failure notice and preserves account data" },
    ],
    reportEvidence: [
      {
        reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
        checkedItems: [
          "visible completion notice after backup import",
          "backup import save failure restores account data and clears busy state",
          "backup import save failure preserves active account data snapshot",
          "invalid backup import shows friendly failure notice and preserves account data",
          "corrupt backup manifest shows friendly failure notice and preserves account data",
          "missing backup manifest shows failure notice and preserves account data",
          "incompatible backup manifest shows failure notice and preserves account data",
          "incomplete backup manifest shows failure notice and preserves account data",
          "invalid backup imports preserve active account data snapshot",
          "backup import with missing pattern image keeps pattern and reports image recovery warning",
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
          "backup import shows parsing restore and save busy phases after fixture selection",
          "backup import disables data action buttons while the file picker is pending",
        ],
      },
    ],
  },
  {
    id: "export-and-pattern-action-feedback",
    requirement: "Inventory export, pattern export, pattern deduct/rollback/delete, and account mutations show busy and completion feedback without mutating active account data on failed saves or downloads.",
    sourceChecks: [
      { file: "App.tsx", snippet: "await runBusy(\n      '导出库存'," },
      { file: "App.tsx", snippet: "await exportInventoryExcel(activeData, async (label) =>" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"生成库存表\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"准备库存文件\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"保存库存文件\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"分享库存文件\");" },
      { file: "App.tsx", snippet: "title: '导出库存 Excel 完成'" },
      { file: "App.tsx", snippet: "message: `已导出 ${activeData.inventory.length} 色、${inventoryTotal} 个拼豆。`," },
      { file: "App.tsx", snippet: "await runBusy(\n      '导出图纸'," },
      { file: "App.tsx", snippet: "await exportPatternExcel(pattern, async (label) =>" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"生成图纸表\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"准备图纸文件\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"保存图纸文件\");" },
      { file: "src/lib/files.ts", snippet: "await onProgress?.(\"分享图纸文件\");" },
      { file: "src/lib/files.ts", snippet: "throw new Error(\"当前设备不支持系统分享面板，请稍后重试或换用支持分享的设备。\");" },
      { file: "App.tsx", snippet: "title: '导出图纸 Excel 完成'" },
      { file: "App.tsx", snippet: "message: `${pattern.name} · ${pattern.beads.length} 色、${patternTotal} 个图纸用量。`," },
      { file: "App.tsx", snippet: "await runBusy('保存图纸', async () =>" },
      { file: "App.tsx", snippet: "notify(\n        '无法扣减图纸'," },
      { file: "App.tsx", snippet: "<Text style={styles.dialogTitle}>扣减图纸库存</Text>" },
      { file: "App.tsx", snippet: "notify(\n        '无法回退图纸'," },
      { file: "App.tsx", snippet: "notify('需要确认缺口', `当前缺少 ${shortage.length} 种拼豆，请补齐缺口或使用强制扣减。`, 'info');" },
      { file: "App.tsx", snippet: "const describeDeltaImpact = (deltas: BeadDelta[]) =>" },
      { file: "App.tsx", snippet: "notify(force ? '已强制扣减' : '已扣减', `已扣减 ${describeDeltaImpact(deductedDeltas)}。`);" },
      { file: "App.tsx", snippet: "notify('已回退图纸', `已回退 ${describeDeltaImpact(rollbackDeltas)}。`);" },
      { file: "App.tsx", snippet: "notify('图纸已删除', `${pattern.name} · 已删除 ${pattern.beads.length} 色、${totalPatternBeads(pattern)} 个图纸用量，库存未改变。`);" },
      { file: "App.tsx", snippet: "notify('无法编辑颜色', '请先选择或输入有效的 MARD/COCO 色号。', 'error');" },
      { file: "App.tsx", snippet: "notify('无法补齐颜色', '请先选择或输入有效的 MARD/COCO 色号。', 'error');" },
      { file: "App.tsx", snippet: "notify('库存已充足', `${displayCode(queryColor.mard, queryColor.coco)} 当前不需要补货。`, 'info');" },
      { file: "App.tsx", snippet: "notify('无法导入图纸', '当前没有可用账号，请先创建或切换账号。', 'error');" },
      { file: "App.tsx", snippet: "notify('无法导出备份', '当前没有可用账号，请先创建或切换账号。', 'error');" },
      { file: "App.tsx", snippet: "await runBusy('保存账号', async () =>" },
      { file: "App.tsx", snippet: "const clearAccountNameInput = () => {" },
      { file: "App.tsx", snippet: "accessibilityLabel=\"清空新账号名称\"" },
      { file: "App.tsx", snippet: "notify('新账号名称已清空', '已清空待创建账号名称。', 'info');" },
      { file: "App.tsx", snippet: "notify('账号已创建', `${account.name} · ${describeAccountData(emptyAccountData())}`);" },
      { file: "App.tsx", snippet: "const describeAccountData = (data: AccountData) =>" },
      { file: "App.tsx", snippet: "notify('已在当前账号', `${currentAccount?.name ?? '当前账号'} · ${describeAccountData(currentData)}`, 'info');" },
      { file: "App.tsx", snippet: "notify('账号已切换', `${account.name} · ${describeAccountData(targetData)}`);" },
      { file: "App.tsx", snippet: "notify('无法切换账号', '目标账号不存在，请刷新账号列表后重试。', 'error');" },
      { file: "App.tsx", snippet: "notify('重命名账号名称已清空', '已清空待重命名账号名称。', 'info');" },
      { file: "App.tsx", snippet: "notify('账号已重命名', `${account.name} → ${nextName}`);" },
      { file: "App.tsx", snippet: "notify('无法重命名', '当前没有正在编辑的账号，请重新选择。', 'error');" },
      { file: "App.tsx", snippet: "notify('无法重命名', '目标账号不存在，请刷新账号列表后重试。', 'error');" },
      { file: "App.tsx", snippet: "const nextActiveAccount = remainingAccounts.find((item) => item.id === nextActiveAccountId);" },
      { file: "App.tsx", snippet: "已切换到 ${nextActiveAccount.name}。" },
      { file: "App.tsx", snippet: "notify('账号已删除', `${account.name} · ${deleteCompletionText}`);" },
      { file: "App.tsx", snippet: "notify('无法删除账号', '账号数据尚未加载完成，请稍后再试。', 'error');" },
      { file: "App.tsx", snippet: "notify('无法删除账号', '目标账号不存在，请刷新账号列表后重试。', 'error');" },
      { file: "tests/web-ui.spec.ts", snippet: "account creation save failure keeps typed name and active account" },
      { file: "tests/web-ui.spec.ts", snippet: "account creation save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "new account name input can be cleared after save failure" },
      { file: "tests/web-ui.spec.ts", snippet: "account switch save failure keeps active account and transient inputs" },
      { file: "tests/web-ui.spec.ts", snippet: "account switch save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "account rename save failure keeps editable name and restores account list" },
      { file: "tests/web-ui.spec.ts", snippet: "account rename save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "account delete save failure keeps confirmation open and restores account list" },
      { file: "tests/web-ui.spec.ts", snippet: "account delete save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern deduct save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern rollback save failure keeps deducted state and inventory" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern rollback save failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern export download failure preserves active account data snapshot" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern delete save failure keeps confirmation open and restores pattern list" },
      { file: "tests/web-ui.spec.ts", snippet: "pattern delete save failure preserves active account data snapshot" },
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
          "pattern deduct save failure keeps action dialog and restores inventory",
          "pattern deduct save failure preserves active account data snapshot",
          "pattern rollback completion summarizes restored colors and bead totals",
          "pattern rollback save failure keeps deducted state and inventory",
          "pattern rollback save failure preserves active account data snapshot",
          "pattern delete save failure keeps confirmation open and restores pattern list",
          "pattern delete save failure preserves active account data snapshot",
          "pattern deduct shows busy state while local persistence is pending",
          "pattern detail and zoom entry points are disabled while local persistence is pending",
          "pattern rollback shows busy state while local persistence is pending",
          "pattern delete shows busy state while local persistence is pending",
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
          "account switch save failure keeps active account and transient inputs",
          "account switch save failure preserves active account data snapshot",
          "account switch completion summarizes inventory and pattern totals",
        ],
      },
      {
        reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
        checkedItems: [
          "account rename shows busy state while local persistence is pending",
          "account rename save failure keeps editable name and restores account list",
          "account rename save failure preserves active account data snapshot",
          "account rename clear notice confirms cleared pending name",
          "account delete save failure keeps confirmation open and restores account list",
          "account delete save failure preserves active account data snapshot",
          "account delete shows busy state while local persistence is pending",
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

  const verifiedReportEvidence = contract.reportEvidence.map((evidence) => {
    for (const reportFile of evidence.reports) {
      const checked = readSavedUiReport(reportFile).checked ?? [];
      const missingItems = evidence.checkedItems.filter((item) => !checked.includes(item));
      assert.deepEqual(missingItems, [], `${contract.id} missing checked items in ${reportFile}`);
    }
    return {
      ...evidence,
      reportCount: evidence.reports.length,
    };
  });

  return {
    id: contract.id,
    requirement: contract.requirement,
    sourceCheckCount: contract.sourceChecks.length,
    reportEvidence: verifiedReportEvidence,
  };
});

mkdirSync(ARTIFACT_DIR, { recursive: true });
const report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  contracts: verifiedContracts,
  limitation:
    "This source and saved-Web-report verifier proves visible feedback contracts for locally executable flows. It does not execute native picker, share-sheet, gesture, or real-device responsiveness cases.",
};

writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Interaction feedback verification passed: ${verifiedContracts.length} contracts.`);
