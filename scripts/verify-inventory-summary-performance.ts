import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type Check = {
  id: string;
  requirement: string;
  evidence: string[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "inventory-summary-performance-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-inventory-summary-performance.ts",
  "scripts/stableGeneratedReport.ts",
  "App.tsx",
  "src/lib/inventory.ts",
  "scripts/verify-core.ts",
  "scripts/verify-ui-artifacts.ts",
  "scripts/verify-interaction-feedback.ts",
] as const;

const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const appSource = readText("App.tsx");
const inventorySource = readText("src/lib/inventory.ts");
const coreVerifierSource = readText("scripts/verify-core.ts");
const uiArtifactSource = readText("scripts/verify-ui-artifacts.ts");
const interactionFeedbackSource = readText("scripts/verify-interaction-feedback.ts");

const assertIncludes = (source: string, snippet: string, label: string) => {
  assert(source.includes(snippet), `${label} is missing snippet: ${snippet}`);
};
const assertExcludes = (source: string, snippet: string, label: string) => {
  assert(!source.includes(snippet), `${label} must not contain snippet: ${snippet}`);
};

const checks: Check[] = [
  {
    id: "single-inventory-summary-pass",
    requirement: "Always-visible inventory totals, low-stock totals, low-stock rows, filter counts, and filtered inventory summary use memoized single-pass helpers.",
    evidence: [
      "summarizeInventory uses one inventory.forEach pass",
      "activeInventorySummary is memoized by active inventory and low-stock target",
      "totalBeads, lowStockItems, lowStockTotal, lowStockReplenishTotal, and inventoryFilterCounts read from activeInventorySummary",
      "lowStockItems keeps only precomputed visible preview rows while lowStockReplenishRows keeps the full refill list",
      "low-stock panel summary, replenish, hidden-row, and empty copy read from activeInventorySummary",
      "buildFilteredInventorySummary returns filtered items, total, and search label in one pass",
      "filteredInventory, inventorySearchLabel, and filteredInventoryTotal read from filteredInventorySummary",
    ],
  },
  {
    id: "mapped-inventory-preview-counts",
    requirement: "Query, single-edit preview, batch preview, selected-color notices, visible inventory cells, query pattern demand, and pattern detail rows reuse optimized mapped or memoized paths.",
    evidence: [
      "queryInventoryCount uses getMappedInventoryCount(activeInventoryCountMap, queryColor)",
      "queryPatternDemand uses buildQueryPatternDemand to avoid chained full-list filter/map/reduce work while typing",
      "queryPatternDemand keeps only preview rows instead of sorting and storing the full matched pattern list",
      "queryPatternDemand precomputes summary, status, row, and hidden-count display text before rendering",
      "singlePreview and batchPreview use getMappedInventoryCount instead of getInventoryCount(activeData.inventory, ...)",
      "singlePreview precomputes its impact text before rendering",
      "batchPreview keeps only visible impact preview rows while preserving hidden and total deltas",
      "batchPreview parses only the preview line window and stops after detecting a hidden row while the apply path keeps responsive full parsing",
      "batchPreview and full batch apply share a streaming non-empty line iterator instead of materializing all trimmed lines before parsing",
      "batchPreview precomputes visible impact display text and hidden-impact summary text before rendering",
      "visible inventory cells precompute swatch background, readable text color, labels, accessibility copy, and search-match copy before rendering",
      "selected color notices and pattern detail rows read inventory count from activeInventoryCountMap",
      "selected color notices append reused single-edit quantity text without changing the mapped count lookup",
    ],
  },
  {
    id: "merged-inventory-deltas-before-zero-floor",
    requirement: "Repeated same-color inventory deltas merge by normalized color before previewing or applying the zero floor, and over-deductions visibly explain when the count clamps to 0.",
    evidence: [
      "batch preview merges valid deltas before computing mapped current counts and impact rows",
      "single and batch preview impact text appends '扣到 0' when a requested negative delta is clamped",
      "completion notices append the number of colors that clamp to 0",
      "applyDeltas and applyDeltasResponsive merge repeated valid deltas before applying Math.max(0, current + delta)",
      "core verifier pins a same-color -150 then +130 case from F2=100 to F2=80",
      "UI and interaction verifiers pin the new zero-floor completion and preview snippets",
    ],
  },
  {
    id: "low-stock-action-reuse",
    requirement: "The low-stock refill action reuses precomputed low-stock rows and totals, then yields while building long batch input.",
    evidence: [
      "summarizeInventory stores lowStockReplenishRows",
      "fillLowStockToBatch reads lowStockReplenishRows and lowStockReplenishTotal",
      "buildLowStockBatchInputResponsive yields while generating batch input rows",
      "old activeData.inventory.filter(item.count < lowStockTarget) action path is absent",
    ],
  },
  {
    id: "export-total-reuse",
    requirement: "Inventory export reuses the memoized total bead count, while backup export summarizes full account totals after busy state with yielding helpers.",
    evidence: [
      "inventory export completion message uses totalBeads",
      "backup export completion message uses summarizeAccountDataResponsive",
      "old export-local inventoryTotal reductions are absent",
    ],
  },
  {
    id: "verifier-contracts-updated",
    requirement: "Existing UI and interaction verifiers pin the optimized inventory summary paths.",
    evidence: [
      "verify-ui-artifacts expects totalBeads and mapped inventory count snippets",
      "verify-interaction-feedback expects mapped inventory count snippets",
    ],
  },
  {
    id: "precomputed-inventory-disabled-states",
    requirement: "High-frequency inventory actions share named disabled states instead of rebuilding equivalent boolean expressions in JSX.",
    evidence: [
      "query color input state reuses trimmed MARD and COCO values for empty-state checks and unmatched-input copy",
      "single edit state reuses trimmed MARD, COCO, and delta values for preview, empty-state checks, saving, and reuse copy",
      "batch input state reuses trimmed code and shared-delta values for preview copy, empty-state checks, and preview visibility",
      "low-stock target parsing reuses one trimmed input value for numeric parsing, empty-state validation, and reset availability",
      "single edit, query actions, batch actions, low-stock target reset, inventory search clear, and inventory window controls expose named disabled state constants",
      "matching Pressable controls reuse the same named state for visual disabled style, disabled prop, text style, and accessibility state",
      "verify-ui-artifacts pins the named disabled states so source-contract coverage catches regressions",
    ],
  },
  {
    id: "synchronous-inventory-window-reset",
    requirement: "Inventory filtering and account switches use the initial visible window during the reset render, avoiding one-frame over-mounting from a previously expanded list.",
    evidence: [
      "inventoryWindowResetKey includes account, filter, low-stock target, and normalized search terms",
      "appliedInventoryWindowResetKey tracks the last committed window reset key",
      "effectiveVisibleInventoryCount falls back to inventoryListInitialVisibleCount until the reset effect commits",
      "visibleInventory slices by effectiveVisibleInventoryCount instead of the stale requested visible count",
    ],
  },
];

assertIncludes(appSource, "const summarizeInventory = (inventory: AccountData['inventory'], lowStockTarget: number) =>", "inventory summary helper");
assertIncludes(appSource, "inventory.forEach((item) => {", "inventory summary helper");
assertIncludes(appSource, "summary.totalBeads += item.count;", "inventory summary helper");
assertIncludes(appSource, "summary.filterCounts.empty += 1;", "inventory summary helper");
assertIncludes(appSource, "summary.filterCounts.low += 1;", "inventory summary helper");
assertIncludes(appSource, "summary.filterCounts.enough += 1;", "inventory summary helper");
assertIncludes(appSource, "const lowStockPreviewLimit = 6;", "inventory summary helper");
assertIncludes(appSource, "type LowStockPreviewRow = AccountData['inventory'][number] & {", "inventory summary helper");
assertIncludes(appSource, "lowStockItems: [] as LowStockPreviewRow[],", "inventory summary helper");
assertIncludes(appSource, "hiddenLowStockCount: 0,", "low stock panel display text");
assertIncludes(appSource, "lowStockSummaryText: '全部充足',", "low stock panel display text");
assertIncludes(appSource, "lowStockReplenishText: '',", "low stock panel display text");
assertIncludes(appSource, "hiddenLowStockText: '',", "low stock panel display text");
assertIncludes(appSource, "lowStockEmptyText: `暂无 ${lowStockTarget} 个及以下的颜色。`,", "low stock panel display text");
assertIncludes(appSource, "const lowStockRow = {", "low stock preview display rows");
assertIncludes(appSource, "codeLabel: displayCode(item.mard, item.coco),", "low stock preview display rows");
assertIncludes(appSource, "countText: item.count < lowStockTarget", "low stock preview display rows");
assertIncludes(appSource, "当前 ${item.count} · 阈值内 · 无需补", "low stock preview display rows");
assertIncludes(appSource, "const insertIndex = summary.lowStockItems.findIndex((current) =>", "inventory summary helper");
assertIncludes(appSource, "if (summary.lowStockItems.length > lowStockPreviewLimit)", "inventory summary helper");
assertIncludes(appSource, "summary.lowStockReplenishRows.push(item);", "inventory summary helper");
assertIncludes(appSource, "summary.hiddenLowStockCount = Math.max(0, summary.lowStockTotal - summary.lowStockItems.length);", "low stock panel display text");
assertIncludes(appSource, "summary.lowStockSummaryText = summary.lowStockTotal", "low stock panel display text");
assertIncludes(appSource, "summary.lowStockReplenishText = summary.lowStockTotal", "low stock panel display text");
assertIncludes(appSource, "预警阈值内颜色均已达到补货目标，无需补货。", "low stock panel display text");
assertIncludes(appSource, "summary.hiddenLowStockText = summary.hiddenLowStockCount", "low stock panel display text");
assertIncludes(appSource, "const activeInventorySummary = useMemo(", "active inventory summary");
assertIncludes(appSource, "() => summarizeInventory(activeData.inventory, lowStockTarget)", "active inventory summary");
assertIncludes(appSource, "const totalBeads = activeInventorySummary.totalBeads;", "active inventory summary");
assertIncludes(appSource, "const lowStockItems = activeInventorySummary.lowStockItems;", "active inventory summary");
assertIncludes(appSource, "const lowStockTotal = activeInventorySummary.lowStockTotal;", "active inventory summary");
assertIncludes(appSource, "const hiddenLowStockCount = activeInventorySummary.hiddenLowStockCount;", "active inventory summary");
assertIncludes(appSource, "const lowStockReplenishTotal = activeInventorySummary.lowStockReplenishTotal;", "active inventory summary");
assertIncludes(appSource, "const lowStockReplenishRows = activeInventorySummary.lowStockReplenishRows;", "active inventory summary");
assertIncludes(appSource, "const hasLowStockReplenishment = lowStockReplenishTotal > 0;", "active inventory summary");
assertIncludes(appSource, "const lowStockSummaryText = activeInventorySummary.lowStockSummaryText;", "low stock panel display text");
assertIncludes(appSource, "const lowStockReplenishText = activeInventorySummary.lowStockReplenishText;", "low stock panel display text");
assertIncludes(appSource, "const hiddenLowStockText = activeInventorySummary.hiddenLowStockText;", "low stock panel display text");
assertIncludes(appSource, "const lowStockEmptyText = activeInventorySummary.lowStockEmptyText;", "low stock panel display text");
assertIncludes(appSource, "const inventoryFilterCounts = activeInventorySummary.filterCounts;", "active inventory summary");
assertIncludes(appSource, "const buildFilteredInventorySummary = (", "filtered inventory summary helper");
assertIncludes(appSource, "const hasSearch = Boolean(normalizedMardSearch || normalizedCocoSearch);", "filtered inventory summary helper");
assertIncludes(appSource, "items.push(item);", "filtered inventory summary helper");
assertIncludes(appSource, "total += item.count;", "filtered inventory summary helper");
assertIncludes(appSource, "firstCocoMatch || firstMardMatch || (normalizedCocoSearch || normalizedMardSearch)", "filtered inventory search label");
assertIncludes(appSource, "const filteredInventorySummary = useMemo(", "filtered inventory summary");
assertIncludes(appSource, "() => buildFilteredInventorySummary(", "filtered inventory summary");
assertIncludes(appSource, "const filteredInventory = filteredInventorySummary.items;", "filtered inventory summary");
assertIncludes(appSource, "const inventorySearchLabel = filteredInventorySummary.searchLabel;", "filtered inventory summary");
assertIncludes(appSource, "const filteredInventoryTotal = filteredInventorySummary.total;", "filtered inventory summary");
assertIncludes(appSource, "{item.codeLabel}", "low stock preview UI");
assertIncludes(appSource, "{item.countText}", "low stock preview UI");
assertIncludes(appSource, "{lowStockSummaryText}", "low stock panel UI");
assertIncludes(appSource, "{lowStockReplenishText}", "low stock panel UI");
assertIncludes(appSource, "{hiddenLowStockText}", "low stock panel UI");
assertIncludes(appSource, "{lowStockEmptyText}", "low stock panel UI");
assertIncludes(appSource, "const queryInventoryCount = queryColor ? getMappedInventoryCount(activeInventoryCountMap, queryColor) : 0;", "mapped inventory preview counts");
assertIncludes(appSource, "const buildQueryPatternDemand = (", "query pattern demand helper");
assertIncludes(appSource, "return buildQueryPatternDemand(activeData.patterns, queryColor, queryInventoryCount);", "query pattern demand helper");
assertIncludes(appSource, "const previewRows: Array<{ id: string; name: string; required: number; missing: number; demandText: string }> = [];", "query pattern demand helper");
assertIncludes(appSource, "patternCount += 1;", "query pattern demand helper");
assertIncludes(appSource, "shortagePatternCount += 1;", "query pattern demand helper");
assertIncludes(appSource, "demandText: `${pattern.name} 需 ${bead.count} 个 · ${missing ? `单张缺 ${missing}` : '单张充足'}`", "query pattern demand display text");
assertIncludes(appSource, "const insertIndex = previewRows.findIndex((item) =>", "query pattern demand helper");
assertIncludes(appSource, "if (previewRows.length > queryPatternDemandPreviewLimit)", "query pattern demand helper");
assertIncludes(appSource, "const combinedMissing = Math.max(0, totalRequired - queryInventoryCount);", "query pattern demand helper");
assertIncludes(appSource, "const hiddenPatternCount = Math.max(0, patternCount - previewRows.length);", "query pattern demand helper");
assertIncludes(appSource, "demandSummaryText: patternCount", "query pattern demand display text");
assertIncludes(appSource, "demandStatusText: combinedMissing", "query pattern demand display text");
assertIncludes(appSource, "hiddenPatternText: hiddenPatternCount", "query pattern demand display text");
assertIncludes(appSource, "{queryPatternDemand.previewRows.map((item) => (", "query pattern demand UI");
assertIncludes(appSource, "{queryPatternDemand.demandSummaryText}", "query pattern demand UI");
assertIncludes(appSource, "{queryPatternDemand.demandStatusText}", "query pattern demand UI");
assertIncludes(appSource, "{item.demandText}", "query pattern demand UI");
assertIncludes(appSource, "{queryPatternDemand.hiddenPatternText}", "query pattern demand UI");
assertIncludes(appSource, "const current = getMappedInventoryCount(activeInventoryCountMap, delta);", "mapped inventory preview counts");
assertIncludes(appSource, "const previousTotal = totalBeads;", "inventory preview totals");
assertIncludes(appSource, "impactText: describePreviewImpact(delta.delta, current, next),", "single preview impact text");
assertIncludes(appSource, "const isZeroFloorProtectedDelta = (requestedDelta: number, current: number, next: number) =>", "zero-floor preview impact text");
assertIncludes(appSource, "const floorText = isZeroFloorProtectedDelta(requestedDelta, current, next) ? ' · 扣到 0' : '';", "zero-floor preview impact text");
assertIncludes(appSource, "const describeZeroFloorProtectedCount = (count: number) =>\n  count ? `其中 ${count} 色会扣到 0。` : '';", "zero-floor preview summary");
assertIncludes(appSource, "{singlePreview.code} · 当前 {singlePreview.current} · 变化 {singlePreview.impactText}", "single preview impact UI");
assertIncludes(appSource, "const trimmedSingleMard = singleMard.trim();", "precomputed single edit input");
assertIncludes(appSource, "const trimmedSingleCoco = singleCoco.trim();", "precomputed single edit input");
assertIncludes(appSource, "const trimmedSingleDelta = singleDelta.trim();", "precomputed single edit input");
assertIncludes(appSource, "const delta = buildBeadDelta(trimmedSingleMard, trimmedSingleCoco, trimmedSingleDelta);", "precomputed single edit input");
assertIncludes(appSource, "if (!delta || !trimmedSingleDelta)", "precomputed single edit input");
assertIncludes(appSource, "const hasSingleEditColorInput = Boolean(trimmedSingleMard || trimmedSingleCoco);", "precomputed single edit input");
assertIncludes(appSource, "const hasSingleEditInput = Boolean(hasSingleEditColorInput || trimmedSingleDelta);", "precomputed single edit input");
assertIncludes(appSource, "const singleEditDraftInputText = describeSingleEditDraftInput(hasSingleEditColorInput, Boolean(trimmedSingleDelta));", "precomputed single edit input");
assertIncludes(appSource, "const singleEditMatchedColor = hasSingleEditColorInput ? findPaletteColorByMard(trimmedSingleMard) ?? findPaletteColorByCoco(trimmedSingleCoco) : null;", "single edit invalid reason feedback");
assertIncludes(appSource, "const singleEditInvalidReason = hasSingleEditInput && !singlePreview", "single edit invalid reason feedback");
assertIncludes(appSource, "const describeSingleEditInvalidReason = (mard: string, coco: string, amountText: string) =>", "single edit invalid reason feedback");
assertIncludes(appSource, "请先填写或选择有效的 MARD/COCO 色号。", "single edit invalid reason feedback");
assertIncludes(appSource, "当前色号未匹配色卡，请选择有效的 MARD 或 COCO。", "single edit invalid reason feedback");
assertIncludes(appSource, "请填写非 0 整数数量。", "single edit invalid reason feedback");
assertIncludes(appSource, "数量需为非 0 整数，不能是小数、0 或文本。", "single edit invalid reason feedback");
assertIncludes(appSource, "notify('无法操作', `${describeSingleEditInvalidReason(trimmedSingleMard, trimmedSingleCoco, trimmedSingleDelta)}已保留单色编辑草稿，可直接修正后重试；库存数量未改变。`, 'error');", "single edit invalid reason feedback");
assertIncludes(appSource, "const singleDeltaReuseText = trimmedSingleDelta ? `将沿用当前数量 ${trimmedSingleDelta}。` : '';", "precomputed single edit input");
assertExcludes(appSource, "const delta = buildBeadDelta(singleMard, singleCoco, singleDelta);", "repeated single edit trim");
assertExcludes(appSource, "if (!delta || !String(singleDelta).trim())", "repeated single edit trim");
assertExcludes(appSource, "const hasSingleEditInput = Boolean(singleMard.trim() || singleCoco.trim() || singleDelta.trim());", "repeated single edit trim");
assertExcludes(appSource, "if (!singleDelta.trim())", "repeated single edit trim");
assertExcludes(appSource, "notify('无法操作', '请填写 mard 或 coco，并填写非 0 整数数量。', 'error');", "single edit invalid reason feedback must be specific");
assertExcludes(appSource, "const singleDeltaReuseText = singleDelta.trim() ? `将沿用当前数量 ${singleDelta.trim()}。` : '';", "repeated single edit trim");
assertIncludes(appSource, "const batchPreviewLineLimit = 300;", "windowed batch preview parsing");
assertIncludes(appSource, "const iterateBatchInputLines = function* (codes: string) {", "streaming batch input line parsing");
assertIncludes(appSource, "const lineEnd = codes.indexOf('\\n', start);", "streaming batch input line parsing");
assertIncludes(appSource, "const collectBatchPreviewLines = (codes: string) => {", "single-scan windowed batch preview parsing");
assertIncludes(appSource, "let hasMoreLines = false;", "single-scan windowed batch preview parsing");
assertIncludes(appSource, "for (const line of iterateBatchInputLines(codes)) {", "streaming batch input line parsing");
assertIncludes(appSource, "if (previewLines.length < batchPreviewLineLimit) {", "single-scan windowed batch preview parsing");
assertIncludes(appSource, "hasMoreLines = true;\n      break;", "single-scan windowed batch preview parsing");
assertIncludes(appSource, "return { previewLines, hasMoreLines };", "single-scan windowed batch preview parsing");
assertIncludes(appSource, "const { previewLines, hasMoreLines } = collectBatchPreviewLines(codes);", "single-scan windowed batch preview parsing");
assertIncludes(appSource, "hasMoreLines,", "windowed batch preview parsing");
assertExcludes(appSource, "const lines = codes.split(/\\n+/).map((line) => line.trim()).filter(Boolean);\n  const previewLines = lines.slice(0, batchPreviewLineLimit);", "batch preview full line materialization");
assertExcludes(appSource, "const truncatedLineCount = Math.max(0, lineCount - previewLines.length);", "batch preview full-line count");
assertIncludes(appSource, "预览仅统计前 {batchPreviewLineLimit} 行，后续行会在应用时完整解析。", "windowed batch preview UI");
assertIncludes(appSource, "const trimmedBatchCodes = batchCodes.trim();", "precomputed batch input");
assertIncludes(appSource, "const trimmedBatchDelta = batchDelta.trim();", "precomputed batch input");
assertIncludes(appSource, "const preview = buildBatchPreview(batchCodes, trimmedBatchDelta);", "precomputed batch input");
assertIncludes(appSource, "const batchParseSummaryText = trimmedBatchDelta", "precomputed batch input");
assertIncludes(appSource, "共享数量 ${trimmedBatchDelta} 需为非 0 整数", "precomputed batch input");
assertIncludes(appSource, "共享数量 ${trimmedBatchDelta} 会应用到每一行", "precomputed batch input");
assertIncludes(appSource, "解析方式：使用每行数量；未填写、非整数或 0 数量的行会被忽略。", "precomputed batch input");
assertIncludes(appSource, "const describeBatchIgnoredReason = (invalidSharedAmount: boolean) =>", "batch ignored reason feedback");
assertIncludes(appSource, "色号需匹配色卡，数量需为非 0 整数", "batch ignored reason feedback");
assertIncludes(appSource, "共享数量无效，预览行暂不应用", "batch ignored reason feedback");
assertIncludes(appSource, "const hasBatchInput = Boolean(trimmedBatchCodes || trimmedBatchDelta);", "precomputed batch input");
assertIncludes(appSource, "{hasBatchInput ? (", "precomputed batch input");
assertExcludes(appSource, "const batchParseSummaryText = batchDelta.trim()", "repeated batch input trim");
assertExcludes(appSource, "共享数量 ${batchDelta.trim()} 需为非 0 整数", "repeated batch input trim");
assertExcludes(appSource, "共享数量 ${batchDelta.trim()} 会应用到每一行", "repeated batch input trim");
assertExcludes(appSource, "解析方式：使用每行数量；未填写数量的行会被忽略。", "batch ignored reason feedback must name invalid row quantities");
assertExcludes(appSource, "const hasBatchInput = Boolean(batchCodes.trim() || batchDelta.trim());", "repeated batch input trim");
assertExcludes(appSource, "{batchCodes.trim() || batchDelta.trim() ? (", "repeated batch input trim");
assertIncludes(appSource, "const isSingleApplyBlockedByValidation = !hasSingleEditInput || Boolean(singleEditInvalidReason);", "precomputed inventory disabled states");
assertIncludes(appSource, "const isSingleApplyDisabled = isSingleApplyBlockedByValidation || isBusy;", "precomputed inventory disabled states");
assertIncludes(appSource, "const isSingleClearDisabled = !hasSingleEditInput || isBusy;", "precomputed inventory disabled states");
assertIncludes(appSource, "const isQueryEditDisabled = !queryColor || isBusy;", "precomputed inventory disabled states");
assertIncludes(appSource, "const isQueryReplenishDisabled = !queryColor || queryReplenishAmount <= 0 || isBusy;", "precomputed inventory disabled states");
assertIncludes(appSource, "const isQueryPatternDemandFillDisabled = !queryColor || !queryPatternDemand?.combinedMissing || isBusy;", "precomputed inventory disabled states");
assertIncludes(appSource, "const trimmedQueryMard = queryMard.trim();", "precomputed query input");
assertIncludes(appSource, "const trimmedQueryCoco = queryCoco.trim();", "precomputed query input");
assertIncludes(appSource, "const hasQueryInput = Boolean(trimmedQueryMard || trimmedQueryCoco);", "precomputed query input");
assertIncludes(appSource, "trimmedQueryMard ? `MARD ${trimmedQueryMard}` : '',", "precomputed query input");
assertIncludes(appSource, "trimmedQueryCoco ? `COCO ${trimmedQueryCoco}` : '',", "precomputed query input");
assertExcludes(appSource, "const hasQueryInput = Boolean(queryMard.trim() || queryCoco.trim());", "repeated query input trim");
assertExcludes(appSource, "queryMard.trim() ? `MARD ${queryMard.trim()}` : '',", "repeated query input trim");
assertExcludes(appSource, "queryCoco.trim() ? `COCO ${queryCoco.trim()}` : '',", "repeated query input trim");
assertIncludes(appSource, "const isQueryClearDisabled = !hasQueryInput || isBusy;", "precomputed inventory disabled states");
assertIncludes(appSource, "const queryEditActionText = queryColor ? '编辑' : '待查询';", "empty query action labels");
assertIncludes(appSource, "const queryReplenishBusyActionText = busy === '生成查询补货' ? '生成中' : busy === '整理查询补货' ? '整理中' : '处理中';", "query fill busy action labels");
assertIncludes(appSource, "const queryPatternDemandFillBusyActionText = busy === '生成查询缺口' ? '生成中' : busy === '整理查询缺口' ? '整理中' : '处理中';", "query fill busy action labels");
assertIncludes(appSource, "const queryReplenishFillText = !queryColor ? '待查询' : queryReplenishAmount <= 0 ? '无需补货' : isBusy ? queryReplenishBusyActionText : '补齐';", "empty query action labels");
assertIncludes(appSource, "const queryPatternDemandFillText = !queryColor ? '待查询' : !queryPatternDemand?.combinedMissing ? '无需补图纸' : isBusy ? queryPatternDemandFillBusyActionText : '补图纸';", "empty query action labels");
assertIncludes(appSource, "const queryClearActionText = hasQueryInput ? '清空' : '无内容';", "empty query action labels");
assertIncludes(appSource, "const isBatchApplyBlockedByValidation = !hasBatchInput || batchPreview.invalidSharedAmount || (!batchPreview.count && !batchPreview.hasMoreLines);", "precomputed inventory disabled states");
assertIncludes(appSource, "const isBatchApplyDisabled = isBatchApplyBlockedByValidation || isBusy;", "precomputed inventory disabled states");
assertIncludes(appSource, "const isBatchResetDisabled = !hasBatchInput || isBusy;", "precomputed inventory disabled states");
assertIncludes(appSource, "const singleApplyBusyActionText = busy === '保存库存' ? '保存中' : '处理中';", "empty inventory action labels");
assertIncludes(appSource, "const singleApplyIdleActionText = !hasSingleEditInput", "empty inventory action labels");
assertIncludes(appSource, "? '修正色号'", "empty inventory action labels");
assertIncludes(appSource, ": !trimmedSingleDelta ? '填数量' : '修正数量'", "empty inventory action labels");
assertIncludes(appSource, "const singleApplyActionText = isBusy && hasSingleEditInput ? singleApplyBusyActionText : singleApplyIdleActionText;", "empty inventory action labels");
assertIncludes(appSource, "const singleApplyAccessibilityLabel = hasSingleEditInput", "empty inventory action labels");
assertIncludes(appSource, "? `${singleEditInvalidReason}已保留单色编辑草稿，可修正内容或清空输入，库存数量未改变。`", "single edit invalid reason feedback");
assertIncludes(appSource, "const singleClearActionText = hasSingleEditInput ? '清空' : '无内容';", "empty inventory action labels");
assertIncludes(appSource, "const batchApplyBusyActionText = busy === '解析批量输入' ? '解析中' : busy === '应用批量库存' ? '应用中' : '处理中';", "empty inventory action labels");
assertIncludes(appSource, "const batchApplyIdleActionText = batchPreview.invalidSharedAmount", "empty inventory action labels");
assertIncludes(appSource, "? '修正数量'", "empty inventory action labels");
assertIncludes(appSource, "? '无有效记录'", "empty inventory action labels");
assertIncludes(appSource, ": batchPreview.hasMoreLines ? '完整解析并应用' : '批量应用';", "empty inventory action labels");
assertIncludes(appSource, "const batchApplyActionText = hasBatchInput ? isBusy ? batchApplyBusyActionText : batchApplyIdleActionText : '待输入';", "empty inventory action labels");
assertIncludes(appSource, "const batchResetActionText = hasBatchInput ? '重置' : '无内容';", "empty inventory action labels");
assertIncludes(appSource, "const trimmedLowStockTargetText = lowStockTargetText.trim();", "precomputed low stock target input");
assertIncludes(appSource, "const parsedLowStockTarget = Number(trimmedLowStockTargetText);", "precomputed low stock target input");
assertIncludes(appSource, "const hasLowStockTargetInput = Boolean(trimmedLowStockTargetText);", "precomputed low stock target input");
assertIncludes(appSource, "const hasCustomLowStockTarget = hasLowStockTargetInput && trimmedLowStockTargetText !== String(defaultLowStockTarget);", "precomputed low stock target input");
assertExcludes(appSource, "const parsedLowStockTarget = Number(lowStockTargetText);", "repeated low stock target parsing");
assertExcludes(appSource, "const hasLowStockTargetInput = Boolean(lowStockTargetText.trim());", "repeated low stock target trim");
assertExcludes(appSource, "const canResetLowStockTarget = lowStockTargetText.trim() !== String(defaultLowStockTarget);", "repeated low stock target trim");
assertExcludes(appSource, "const canResetLowStockTarget = trimmedLowStockTargetText !== String(defaultLowStockTarget);", "raw low stock target reset state");
assertExcludes(appSource, "const hasCustomLowStockTarget = trimmedLowStockTargetText !== String(defaultLowStockTarget);", "empty low stock target reset state");
assertIncludes(appSource, "const isLowStockTargetResetDisabled = !hasCustomLowStockTarget || isBusy;", "precomputed inventory disabled states");
assertIncludes(appSource, "const lowStockTargetResetActionText = hasCustomLowStockTarget ? '重置' : '已默认';", "empty low stock target action labels");
assertIncludes(appSource, "const lowStockTargetResetBaseAccessibilityHint = hasCustomLowStockTarget\n    ? lowStockTargetInputInvalid\n      ? `会清除无效补货目标输入，并恢复为默认 ${defaultLowStockTarget} 个统计；不会修改库存数量、单色编辑、查询输入或批量输入。`\n      : `只会把补货目标恢复为默认 ${defaultLowStockTarget} 个，不会修改库存数量、单色编辑、查询输入或批量输入。`\n    : `当前补货目标已经是默认 ${defaultLowStockTarget} 个，不会修改库存数量、单色编辑、查询输入或批量输入。`;", "low stock target reset accessibility hint");
assertIncludes(appSource, "const lowStockTargetResetAccessibilityHint = hasCustomLowStockTarget\n    ? busyClearAccessibilityHint(lowStockTargetResetBaseAccessibilityHint, '补货目标')\n    : lowStockTargetResetBaseAccessibilityHint;", "low stock target busy reset accessibility hint");
assertIncludes(appSource, "const isInventorySearchClearDisabled = !hasInventorySearch || isBusy;", "precomputed inventory disabled states");
assertIncludes(appSource, "const inventorySearchClearActionText = hasInventorySearch ? '清空' : '无内容';", "empty inventory search action labels");
assertIncludes(appSource, "const hasHiddenInventoryRows = hiddenFilteredInventoryCount > 0;", "precomputed inventory window visibility state");
assertIncludes(appSource, "const isInventoryListExpanded = visibleInventory.length > inventoryListInitialVisibleCount;", "precomputed inventory window visibility state");
assertExcludes(appSource, "const canShowMoreInventory = hiddenFilteredInventoryCount > 0;", "raw inventory window visibility state");
assertExcludes(appSource, "const canCollapseInventory = visibleInventory.length > inventoryListInitialVisibleCount;", "raw inventory window visibility state");
assertIncludes(appSource, "const isShowMoreInventoryDisabled = isBusy;", "precomputed inventory window disabled states");
assertIncludes(appSource, "const isCollapseInventoryDisabled = isBusy;", "precomputed inventory window disabled states");
assertIncludes(appSource, "const hasCustomInventoryListView = inventoryFilter !== 'all' || hasInventorySearch;", "precomputed inventory window reset state");
assertIncludes(appSource, "const isInventoryListViewResetDisabled = !hasCustomInventoryListView || isBusy;", "precomputed inventory window reset state");
assertIncludes(appSource, "const inventoryListViewResetActionText = hasCustomInventoryListView ? '恢复全部' : '已全部';", "inventory window reset action labels");
assertExcludes(appSource, "const canResetInventoryListView = inventoryFilter !== 'all' || hasInventorySearch;", "raw inventory window reset state");
assertExcludes(appSource, "const isInventoryListViewResetDisabled = !canResetInventoryListView || isBusy;", "raw inventory window reset state");
assertIncludes(appSource, "const showMoreInventoryText = `显示更多 ${Math.min(inventoryListVisibleBatchSize, hiddenFilteredInventoryCount)} 色`;", "inventory window show-more label");
assertIncludes(appSource, "const collapseInventoryText = `收起到 ${inventoryListInitialVisibleCount} 色`;", "inventory window collapse label");
assertIncludes(appSource, "const showMoreInventoryActionText = showMoreInventoryText;", "inventory window keeps range action labels");
assertIncludes(appSource, "const collapseInventoryActionText = collapseInventoryText;", "inventory window keeps range action labels");
assertIncludes(appSource, "const collapseInventoryAccessibilityLabel = `收起库存列表，当前显示 ${visibleInventory.length} 色，收起到 ${inventoryListInitialVisibleCount} 色`;", "inventory window collapse accessibility label");
assertIncludes(appSource, "const showMoreInventoryAccessibilityHint = busyListRangeAccessibilityHint('只展开当前库存列表显示范围，不会修改库存数量、单色编辑、批量输入或查询草稿。', '库存列表');", "inventory window accessibility hints");
assertIncludes(appSource, "const collapseInventoryAccessibilityHint = busyListRangeAccessibilityHint('只收起当前库存列表显示范围，不会修改库存数量、单色编辑、批量输入或查询草稿。', '库存列表');", "inventory window accessibility hints");
assertIncludes(appSource, "const nextVisibleCount = Math.min(filteredInventory.length, visibleInventory.length + inventoryListVisibleBatchSize);", "inventory window show-more notice");
assertIncludes(appSource, "notifyWindowedListRangeChange('库存列表已展开', visibleInventory.length, nextVisibleCount, filteredInventory.length, '色', '只调整库存列表显示范围，库存数量、单色编辑、批量输入和查询草稿均未改变。');", "inventory window show-more notice");
assertIncludes(appSource, "notifyWindowedListRangeChange('库存列表已收起', visibleInventory.length, inventoryListInitialVisibleCount, filteredInventory.length, '色', '只调整库存列表显示范围，库存数量、单色编辑、批量输入和查询草稿均未改变。');", "inventory window collapse notice");
assertIncludes(appSource, "const getEffectiveWindowedVisibleCount = (requestedCount: number, initialCount: number, activeKey: string, resetKey: string) =>", "synchronous inventory window reset");
assertIncludes(appSource, "const inventoryWindowResetKey = [", "synchronous inventory window reset");
assertIncludes(appSource, "const [appliedInventoryWindowResetKey, setAppliedInventoryWindowResetKey] = useState(inventoryWindowResetKey);", "synchronous inventory window reset");
assertIncludes(appSource, "setAppliedInventoryWindowResetKey(inventoryWindowResetKey);", "synchronous inventory window reset");
assertIncludes(appSource, "const effectiveVisibleInventoryCount = getEffectiveWindowedVisibleCount(", "synchronous inventory window reset");
assertIncludes(appSource, "appliedInventoryWindowResetKey,", "synchronous inventory window reset");
assertIncludes(appSource, "inventoryWindowResetKey,", "synchronous inventory window reset");
assertIncludes(appSource, "() => filteredInventory.slice(0, effectiveVisibleInventoryCount)", "synchronous inventory window reset");
assertExcludes(appSource, "() => filteredInventory.slice(0, visibleInventoryCount)", "stale inventory window reset render");
assertIncludes(appSource, "pressed && !isSingleApplyDisabled && styles.primaryButtonPressed", "precomputed inventory disabled states");
assertIncludes(appSource, "isSingleApplyDisabled && styles.disabledButton", "precomputed inventory disabled states");
assertIncludes(appSource, "disabled={isSingleApplyDisabled}", "precomputed inventory disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isSingleApplyDisabled, busy: isBusy }}", "precomputed inventory disabled states");
assertIncludes(appSource, "pressed && !isSingleClearDisabled && styles.compactSecondaryButtonPressed", "precomputed inventory disabled states");
assertIncludes(appSource, "isSingleClearDisabled && styles.disabledButton", "precomputed inventory disabled states");
assertIncludes(appSource, "disabled={isSingleClearDisabled}", "precomputed inventory disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isSingleClearDisabled, busy: isBusy }}", "precomputed inventory disabled states");
assertIncludes(appSource, "{singleApplyActionText}", "empty inventory action labels");
assertIncludes(appSource, "{singleClearActionText}", "empty inventory action labels");
assertIncludes(appSource, "pressed && !isQueryEditDisabled && styles.compactSecondaryButtonPressed", "precomputed inventory disabled states");
assertIncludes(appSource, "isQueryEditDisabled && styles.disabledButton", "precomputed inventory disabled states");
assertIncludes(appSource, "{queryEditActionText}", "empty query action labels");
assertIncludes(appSource, "disabled={isQueryReplenishDisabled}", "precomputed inventory disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isQueryPatternDemandFillDisabled, busy: isBusy }}", "precomputed inventory disabled states");
assertIncludes(appSource, "disabled={isQueryClearDisabled}", "precomputed inventory disabled states");
assertIncludes(appSource, "{queryReplenishFillText}", "empty query action labels");
assertIncludes(appSource, "{queryPatternDemandFillText}", "empty query action labels");
assertIncludes(appSource, "{queryClearActionText}", "empty query action labels");
assertIncludes(appSource, "pressed && !isBatchApplyDisabled && styles.primaryButtonPressed", "precomputed inventory disabled states");
assertIncludes(appSource, "isBatchApplyDisabled && styles.disabledButton", "precomputed inventory disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isBatchApplyDisabled, busy: isBusy }}", "precomputed inventory disabled states");
assertIncludes(appSource, "pressed && !isBatchResetDisabled && styles.compactSecondaryButtonPressed", "precomputed inventory disabled states");
assertIncludes(appSource, "isBatchResetDisabled && styles.disabledButton", "precomputed inventory disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isBatchResetDisabled, busy: isBusy }}", "precomputed inventory disabled states");
assertIncludes(appSource, "{batchApplyActionText}", "empty inventory action labels");
assertIncludes(appSource, "{batchResetActionText}", "empty inventory action labels");
assertIncludes(appSource, "disabled={isLowStockTargetResetDisabled}", "precomputed inventory disabled states");
assertIncludes(appSource, "{lowStockTargetResetActionText}", "empty low stock target action labels");
assertIncludes(appSource, "accessibilityHint={lowStockTargetResetAccessibilityHint}", "low stock target reset accessibility hint");
assertIncludes(appSource, "accessibilityState={{ disabled: isInventorySearchClearDisabled, busy: isBusy }}", "precomputed inventory disabled states");
assertIncludes(appSource, "{inventorySearchClearActionText}", "empty inventory search action labels");
assertIncludes(appSource, "{hasHiddenInventoryRows ? (", "inventory window visibility state");
assertIncludes(appSource, "{isInventoryListExpanded ? (", "inventory window visibility state");
assertIncludes(appSource, "pressed && !isShowMoreInventoryDisabled && styles.compactSecondaryButtonPressed", "precomputed inventory window disabled states");
assertIncludes(appSource, "disabled={isShowMoreInventoryDisabled}", "precomputed inventory window disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isShowMoreInventoryDisabled, busy: isBusy }}", "precomputed inventory window disabled states");
assertIncludes(appSource, "const showMoreInventoryBusyAccessibilityLabel = isBusy ? `${showMoreInventoryAccessibilityLabel}，处理中` : showMoreInventoryAccessibilityLabel;", "inventory window busy accessibility label");
assertIncludes(appSource, "{showMoreInventoryActionText}", "inventory window show-more label");
assertIncludes(appSource, "pressed && !isCollapseInventoryDisabled && styles.compactSecondaryButtonPressed", "precomputed inventory window disabled states");
assertIncludes(appSource, "disabled={isCollapseInventoryDisabled}", "precomputed inventory window disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isCollapseInventoryDisabled, busy: isBusy }}", "precomputed inventory window disabled states");
assertIncludes(appSource, "const collapseInventoryBusyAccessibilityLabel = isBusy ? `${collapseInventoryAccessibilityLabel}，处理中` : collapseInventoryAccessibilityLabel;", "inventory window busy accessibility label");
assertIncludes(appSource, "accessibilityLabel={showMoreInventoryBusyAccessibilityLabel}", "inventory window show-more accessibility label");
assertIncludes(appSource, "accessibilityLabel={collapseInventoryBusyAccessibilityLabel}", "inventory window collapse accessibility label");
assertIncludes(appSource, "accessibilityHint={showMoreInventoryAccessibilityHint}", "inventory window accessibility hints");
assertIncludes(appSource, "accessibilityHint={collapseInventoryAccessibilityHint}", "inventory window accessibility hints");
assertIncludes(appSource, "{collapseInventoryActionText}", "inventory window collapse label");
assertIncludes(appSource, "isShowMoreInventoryDisabled && styles.disabledButtonText", "precomputed inventory window disabled states");
assertIncludes(appSource, "isCollapseInventoryDisabled && styles.disabledButtonText", "precomputed inventory window disabled states");
assertIncludes(appSource, "const preview = await buildBatchPreviewResponsive(batchCodes, batchDelta);", "full responsive batch apply parsing");
assertIncludes(appSource, "let processedLineCount = 0;", "streaming full batch apply parsing");
assertIncludes(appSource, "processedLineCount > 0 && processedLineCount % batchApplyParseYieldInterval === 0", "streaming full batch apply parsing");
assertExcludes(appSource, "const lines = codes.split(/\\n+/).map((line) => line.trim()).filter(Boolean);", "full batch apply line materialization");
assertIncludes(appSource, "const impactPreviewRows: BatchPreviewImpactRow[] = [];", "batch preview impact window");
assertIncludes(appSource, "type BatchPreviewImpactRow = BeadDelta & {\n  current: number;\n  next: number;\n  zeroFloorProtected: boolean;\n};", "zero-floor batch preview row");
assertIncludes(appSource, "const mergeInventoryDeltasForPreview = (deltas: BeadDelta[]) =>", "merged batch preview deltas");
assertIncludes(appSource, "const mergedDeltas = mergeInventoryDeltasForPreview(preview.deltas);", "merged batch preview deltas");
assertIncludes(appSource, "for (const delta of mergedDeltas.values()) {", "merged batch preview deltas");
assertIncludes(appSource, "zeroFloorProtected: isZeroFloorProtectedDelta(delta.delta, current, next),", "zero-floor batch preview row");
assertIncludes(appSource, "if (row.zeroFloorProtected) {\n        zeroFloorProtectedCount += 1;\n      }", "zero-floor batch preview summary");
assertIncludes(appSource, "const insertIndex = impactPreviewRows.findIndex((item) => compareInventoryByMard(row, item) < 0);", "batch preview impact window");
assertIncludes(appSource, "if (impactPreviewRows.length > batchImpactPreviewLimit)", "batch preview impact window");
assertIncludes(appSource, "hiddenImpactCount,", "batch preview impact window");
assertIncludes(appSource, "type BatchPreviewImpactDisplayRow = BatchPreviewImpactRow & {", "batch preview impact display rows");
assertIncludes(appSource, "const impactPreviewDisplayRows: BatchPreviewImpactDisplayRow[] = impactPreviewRows.map((item) => ({", "batch preview impact display rows");
assertIncludes(appSource, "label: displayCode(item.mard, item.coco),", "batch preview impact display rows");
assertIncludes(appSource, "impactText: describePreviewImpact(item.delta, item.current, item.next),", "batch preview impact display rows");
assertIncludes(appSource, "const hiddenImpactCount = Math.max(0, count - impactPreviewRows.length);", "batch preview hidden summary");
assertIncludes(appSource, "const hiddenImpactSummaryText = hiddenImpactCount", "batch preview hidden summary");
assertIncludes(appSource, "hiddenZeroFloorProtectedCount ? ` · ${hiddenZeroFloorProtectedCount} 色扣到 0` : ''", "batch preview hidden zero-floor summary");
assertIncludes(appSource, "const zeroFloorSummaryText = describeZeroFloorProtectedCount(zeroFloorProtectedCount);", "zero-floor batch preview summary");
assertExcludes(appSource, "const hiddenImpactSummaryText = hiddenImpactDelta", "batch preview hidden summary must not disappear when hidden deltas cancel out");
assertIncludes(appSource, "impactPreviewDisplayRows,", "batch preview impact display rows");
assertIncludes(appSource, "hiddenImpactSummaryText,", "batch preview hidden summary");
assertIncludes(appSource, "zeroFloorSummaryText,", "zero-floor batch preview summary");
assertIncludes(appSource, "{batchPreview.impactPreviewDisplayRows.map((item) => (", "batch preview impact UI");
assertIncludes(appSource, "{item.label} 当前 {item.current} · {item.impactText}", "batch preview impact UI");
assertIncludes(appSource, "{batchPreview.zeroFloorSummaryText ? (", "zero-floor batch preview UI");
assertIncludes(appSource, "{batchPreview.zeroFloorSummaryText}", "zero-floor batch preview UI");
assertIncludes(appSource, "const visibleInventoryCells = useMemo(() => {", "visible inventory cell memo");
assertIncludes(appSource, "return visibleInventory.map((item) => {", "visible inventory cell memo");
assertIncludes(appSource, "const backgroundColor = paletteColor?.hex ?? '#FFFFFF';", "visible inventory cell memo");
assertIncludes(appSource, "const textColor = readableTextColor(backgroundColor);", "visible inventory cell memo");
assertIncludes(appSource, "const inventorySearchMatchText = hasInventorySearch", "visible inventory cell memo");
assertIncludes(appSource, "const codeLabel = displayCode(item.mard, item.coco);", "visible inventory cell memo");
assertIncludes(appSource, "const mardLabel = normalizeMardCode(item.mard) || '-';", "visible inventory cell memo");
assertIncludes(appSource, "const cocoLabel = normalizeCocoCode(item.coco) || '-';", "visible inventory cell memo");
assertIncludes(appSource, "const accessibilityLabel = `${codeLabel} 当前库存 ${item.count}${inventorySearchMatchText ? `，${inventorySearchMatchText}` : ''}，选择编辑`;", "visible inventory cell memo");
assertIncludes(appSource, "const accessibilityHint = busyInputAccessibilityHint(`会把 ${codeLabel} 填入单色编辑，当前库存 ${item.count} 个；不会立即修改库存，检查数量后点应用保存。`);", "visible inventory cell memo");
assertIncludes(appSource, "return { item, backgroundColor, textColor, inventorySearchMatchText, codeLabel, mardLabel, cocoLabel, accessibilityLabel, accessibilityHint };", "visible inventory cell memo");
assertIncludes(appSource, "}, [hasInventorySearch, normalizedInventoryCocoSearch, normalizedInventoryMardSearch, visibleInventory]);", "visible inventory cell memo");
assertIncludes(appSource, "{visibleInventoryCells.map(({ item, backgroundColor, textColor, inventorySearchMatchText, mardLabel, cocoLabel, accessibilityLabel, accessibilityHint }) => (", "visible inventory cell render");
assertIncludes(appSource, "accessibilityLabel={accessibilityLabel}", "visible inventory cell render");
assertIncludes(appSource, "accessibilityHint={accessibilityHint}", "visible inventory cell render");
assertIncludes(appSource, "{mardLabel}", "visible inventory cell render");
assertIncludes(appSource, "{cocoLabel}", "visible inventory cell render");
assertIncludes(appSource, "const previousSingleEditColor = (trimmedSingleMard || trimmedSingleCoco)", "mapped selected color notice");
assertIncludes(appSource, "const replacementText = previousSingleEditColor && previousSingleEditColor !== displayCode(normalizedMard, normalizedCoco)", "mapped selected color notice");
assertIncludes(appSource, "const singleDeltaReuseText = trimmedSingleDelta ? `将沿用当前数量 ${trimmedSingleDelta}。` : '';", "mapped selected color notice");
assertIncludes(appSource, "notify('已选择颜色', `${displayCode(mard, coco)} · 当前库存 ${getMappedInventoryCount(activeInventoryCountMap, { mard, coco })} 个。${replacementText}仅填入单色编辑，库存数量未改变；点应用后才会更新库存。${singleDeltaReuseText}`, 'info');", "mapped selected color notice");
assertIncludes(appSource, "const lowStockRows = lowStockReplenishRows;", "low stock action reuse");
assertIncludes(appSource, "const buildLowStockBatchInputResponsive = async (rows: AccountData['inventory'], target: number) =>", "low stock responsive batch helper");
assertIncludes(appSource, "await runBusy('生成补库存', async () =>", "low stock responsive batch action");
assertIncludes(appSource, "const batchCodes = await buildLowStockBatchInputResponsive(lowStockRows, lowStockTarget);", "low stock responsive batch action");
assertIncludes(appSource, "共需 ${lowStockReplenishTotal} 个。${batchPrefillNoInventoryChangeText} 批量应用后当前账号库存 ${totalBeads + lowStockReplenishTotal} 个。", "low stock precomputed total reuse");
assertIncludes(appSource, "message: `已导出 ${activeData.inventory.length} 色、${totalBeads} 个拼豆；只生成库存 Excel 文件，没有修改库存、图纸、账号数据或页面草稿。`,", "export total reuse");
assertIncludes(appSource, "const totalPatternsBeadsResponsive = async", "backup export yielding summary");
assertIncludes(appSource, "const summarizeAccountDataResponsive = async", "backup export yielding summary");
assertIncludes(appSource, "const exportSummary = await summarizeAccountDataResponsive(activeData);", "backup export yielding summary");
assertIncludes(appSource, "notify('导出完整数据备份完成', `已导出 ${exportSummary.message}；只生成备份文件，没有修改库存、图纸、账号列表、当前账号或页面草稿。`);", "backup export yielding summary");
assertIncludes(appSource, "const inventoryCount = getMappedInventoryCount(inventoryMap, bead);", "mapped pattern detail counts");
assertIncludes(appSource, "const buildPatternDetailDataResponsive = async (", "responsive mapped pattern detail counts");
assertExcludes(appSource, "activeData.inventory.reduce((sum, item) => sum + item.count, 0)", "repeated inventory total reductions");
assertExcludes(appSource, "const filteredInventory = useMemo(\n    () => activeData.inventory.filter((item) => {", "chained filtered inventory scan");
assertExcludes(appSource, "filteredInventory.find((item) => normalizeCocoCode(item.coco).includes(normalizedInventoryCocoSearch))", "repeated filtered inventory search label scan");
assertExcludes(appSource, "filteredInventory.find((item) => normalizeMardCode(item.mard).includes(normalizedInventoryMardSearch))", "repeated filtered inventory search label scan");
assertExcludes(appSource, "filteredInventory.reduce((sum, item) => sum + item.count, 0)", "repeated filtered inventory total scan");
assertExcludes(appSource, "activeData.inventory.filter((item) => item.count <= lowStockTarget)", "repeated low-stock filter");
assertExcludes(appSource, "activeData.inventory.filter((item) => item.count < lowStockTarget)", "repeated low-stock refill filter");
assertExcludes(appSource, ".slice(0, 6);", "hard-coded low-stock preview slice");
assertExcludes(appSource, ".slice(0, lowStockPreviewLimit);", "post-sort low-stock preview slice");
assertExcludes(appSource, "{displayCode(item.mard, item.coco)}", "render-time low stock display code");
assertExcludes(appSource, "{lowStockTotal ? `${lowStockTotal} 色 ≤ ${lowStockTarget} 个` : '全部充足'}", "render-time low stock summary text");
assertExcludes(appSource, "`补到 ${lowStockTarget} 个还需 ${lowStockReplenishTotal} 个，补齐后当前账号库存 ${totalBeads + lowStockReplenishTotal} 个。`", "render-time low stock replenish text");
assertExcludes(appSource, "还有 {hiddenLowStockCount} 色低库存未展开，补货按钮会一并填入。", "render-time low stock hidden text");
assertExcludes(appSource, "暂无 {lowStockTarget} 个及以下的颜色。", "render-time low stock empty text");
assertExcludes(appSource, "const totalReplenish = lowStockRows.reduce((sum, item) => sum + Math.max(0, lowStockTarget - item.count), 0);", "synchronous low-stock refill total");
assertExcludes(appSource, "setBatchCodes(lowStockRows.map((item) => `${item.mard} ${item.coco} ${lowStockTarget - item.count}`).join('\\n'));", "synchronous low-stock batch generation");
assertExcludes(appSource, "const isLowStockReplenishmentDisabled = lowStockReplenishTotal <= 0 || isBusy;", "raw low-stock disabled state");
assertExcludes(appSource, "const isDataLowStockFillDisabled = lowStockReplenishTotal <= 0 || isBusy;", "raw data low-stock disabled state");
assertExcludes(appSource, "const lowStockReplenishmentActionText = lowStockReplenishTotal > 0 ? isBusy ? '处理中' : `补到 ${lowStockTarget} 个` : '无需补货';", "raw low-stock action state");
assertExcludes(appSource, "const dataLowStockFillActionText = lowStockReplenishTotal > 0 ? isBusy ? '处理中' : '填入补货' : '无需补货';", "raw data low-stock action state");
assertExcludes(appSource, "getInventoryCount(activeData.inventory, delta)", "batch preview inventory scan");
assertExcludes(appSource, "return lines.reduce<BatchPreview>((preview, line) => {", "unbounded synchronous batch preview parsing");
assertExcludes(appSource, "getInventoryCount(activeData.inventory, { mard, coco })", "selected color inventory scan");
assertExcludes(appSource, "totalInventoryBeads(activeData.inventory)", "preview total inventory scan");
assertExcludes(appSource, "{describePreviewImpact(singlePreview.delta, singlePreview.current, singlePreview.next)}", "render-time single preview impact text");
assertExcludes(appSource, "const inventoryCount = getMappedInventoryCount(activeInventoryCountMap, bead);", "synchronous mapped pattern detail counts");
assertExcludes(appSource, ".filter(canDeductPattern)\n      .map((pattern) => {\n        const bead = pattern.beads.find((item) =>", "chained query pattern demand scan");
assertExcludes(appSource, "const rows: Array<{ id: string; name: string; required: number; missing: number }> = [];", "full query pattern demand rows");
assertExcludes(appSource, "rows.sort((left, right) => right.missing - left.missing || right.required - left.required || left.name.localeCompare(right.name));", "full query pattern demand sort");
assertExcludes(appSource, "hiddenPatternCount: Math.max(0, rows.length - queryPatternDemandPreviewLimit),", "full query pattern demand rows");
assertExcludes(appSource, "queryPatternDemand.rows.slice(0, queryPatternDemandPreviewLimit)", "full query pattern demand rows");
assertExcludes(appSource, "`${queryPatternDemand.patternCount} 张未扣减图纸共需 ${queryPatternDemand.totalRequired} 个`", "render-time query pattern demand summary");
assertExcludes(appSource, "按全部制作还缺 ${queryPatternDemand.combinedMissing} 个", "render-time query pattern demand status");
assertExcludes(appSource, "{item.name} 需 {item.required} 个 · {item.missing ? `单张缺 ${item.missing}` : '单张充足'}", "render-time query pattern demand row");
assertExcludes(appSource, "还有 {queryPatternDemand.hiddenPatternCount} 张相关图纸未展开，补图纸会按全部需求填入。", "render-time query pattern demand hidden text");
assertExcludes(appSource, "const impactRows = Array.from(", "full batch preview impact rows");
assertExcludes(appSource, "const actualTotalDelta = impactRows.reduce((sum, item) => sum + item.next - item.current, 0);", "full batch preview impact rows");
assertExcludes(appSource, "hiddenImpactDelta: impactRows.slice(batchImpactPreviewLimit).reduce((sum, item) => sum + item.delta, 0),", "full batch preview impact rows");
assertExcludes(appSource, "hiddenActualImpactDelta: impactRows.slice(batchImpactPreviewLimit).reduce((sum, item) => sum + item.next - item.current, 0),", "full batch preview impact rows");
assertExcludes(appSource, "batchPreview.impactRows.slice(0, batchImpactPreviewLimit)", "full batch preview impact rows");
assertExcludes(appSource, "{batchPreview.impactPreviewRows.map((item) => (", "render-time batch preview impact rows");
assertExcludes(appSource, "{displayCode(item.mard, item.coco)} 当前 {item.current} · {describePreviewImpact(item.delta, item.current, item.next)}", "render-time batch preview impact text");
assertExcludes(appSource, "{`还有 ${batchPreview.hiddenImpactCount} 种将在应用后更新，合计 ${formatSignedCount(batchPreview.hiddenImpactDelta)}", "render-time batch preview hidden summary");
assertExcludes(appSource, "const impactRows = Array.from(preview.deltas.reduce", "unmerged batch preview impact rows");
assertExcludes(appSource, "accessibilityLabel={`${displayCode(item.mard, item.coco)} 当前库存 ${item.count}${inventorySearchMatchText ? `，${inventorySearchMatchText}` : ''}，选择编辑`}", "render-time visible inventory accessibility label");
assertExcludes(appSource, "{normalizeMardCode(item.mard) || '-'}", "render-time visible inventory mard label");
assertExcludes(appSource, "{normalizeCocoCode(item.coco) || '-'}", "render-time visible inventory coco label");
assertExcludes(appSource, "{visibleInventory.map((item) => {\n                    const paletteColor = findPaletteColorByMard(item.mard) ?? findPaletteColorByCoco(item.coco);", "inline visible inventory cell color lookup");
assertExcludes(appSource, "{visibleInventory.map((item) => {\n                    const textColor = readableTextColor(backgroundColor);", "inline visible inventory cell text color");
assertIncludes(uiArtifactSource, "const previousTotal = totalBeads;", "UI artifact verifier optimized snippet");
assertIncludes(uiArtifactSource, "getMappedInventoryCount(activeInventoryCountMap, { mard, coco })", "UI artifact verifier optimized snippet");
assertIncludes(uiArtifactSource, "notify(title, `已处理 ${recordCountText}，库存总数 ${previousTotal} → ${nextTotal}（${formatSignedCount(totalDelta)}）。${detail ?? ''}${zeroFloorDetail}${completionScopeText}`);", "UI artifact verifier zero-floor completion snippet");
assertIncludes(uiArtifactSource, "const mergeInventoryDeltasForPreview = (deltas: BeadDelta[]) =>", "UI artifact verifier zero-floor preview snippet");
assertIncludes(uiArtifactSource, "{batchPreview.zeroFloorSummaryText}", "UI artifact verifier zero-floor preview snippet");
assertIncludes(uiArtifactSource, "const isSingleApplyBlockedByValidation = !hasSingleEditInput || Boolean(singleEditInvalidReason);", "UI artifact verifier precomputed disabled state snippet");
assertIncludes(uiArtifactSource, "const isSingleClearDisabled = !hasSingleEditInput || isBusy;", "UI artifact verifier precomputed disabled state snippet");
assertIncludes(uiArtifactSource, "const isBatchApplyDisabled = isBatchApplyBlockedByValidation || isBusy;", "UI artifact verifier precomputed disabled state snippet");
assertIncludes(uiArtifactSource, "const trimmedLowStockTargetText = lowStockTargetText.trim();", "UI artifact verifier optimized low stock target snippet");
assertIncludes(uiArtifactSource, "const isLowStockTargetResetDisabled = !hasCustomLowStockTarget || isBusy;", "UI artifact verifier precomputed disabled state snippet");
assertIncludes(uiArtifactSource, "const isInventorySearchClearDisabled = !hasInventorySearch || isBusy;", "UI artifact verifier precomputed disabled state snippet");
assertIncludes(interactionFeedbackSource, "getMappedInventoryCount(activeInventoryCountMap, { mard, coco })", "interaction feedback verifier optimized snippet");
assertIncludes(interactionFeedbackSource, "notify(title, `已处理 ${recordCountText}，库存总数 ${previousTotal} → ${nextTotal}（${formatSignedCount(totalDelta)}）。${detail ?? ''}${zeroFloorDetail}${completionScopeText}`);", "interaction feedback verifier zero-floor completion snippet");
assertIncludes(interactionFeedbackSource, "const mergeInventoryDeltasForPreview = (deltas: BeadDelta[]) =>", "interaction feedback verifier zero-floor preview snippet");
assertIncludes(interactionFeedbackSource, "{batchPreview.zeroFloorSummaryText}", "interaction feedback verifier zero-floor preview snippet");
assertIncludes(appSource, "const zeroFloorDetail = await describeZeroFloorProtectedDeltasResponsive(\n      deltas,\n      buildInventoryCountMap(currentData.inventory),\n    );", "zero-floor completion detail");
assertIncludes(appSource, "const completionScopeText = '只更新当前账号库存；不会修改图纸、账号列表或切换当前账号。';", "zero-floor completion notice");
assertIncludes(appSource, "notify(title, `已处理 ${recordCountText}，库存总数 ${previousTotal} → ${nextTotal}（${formatSignedCount(totalDelta)}）。${detail ?? ''}${zeroFloorDetail}${completionScopeText}`);", "zero-floor completion notice");
assertIncludes(inventorySource, "const mergeValidDeltas = (deltas: BeadDelta[]) => {", "merged inventory deltas before zero floor");
assertIncludes(inventorySource, "delta: (existing?.delta ?? 0) + normalizedDelta.delta,", "merged inventory deltas before zero floor");
assertIncludes(inventorySource, "return Array.from(map.values()).filter((delta) => delta.delta !== 0);", "merged inventory deltas before zero floor");
assertIncludes(inventorySource, "mergeValidDeltas(deltas).forEach((delta) => {", "merged inventory deltas before zero floor");
assertIncludes(inventorySource, "const mergedDeltas = await mergeValidDeltasResponsive(deltas);", "responsive merged inventory deltas before zero floor");
assertIncludes(inventorySource, "const nextCount = Math.max(0, (existing?.count ?? 0) + delta.delta);", "merged inventory deltas before zero floor");
assertIncludes(coreVerifierSource, "repeated same-color inventory deltas merge before the zero floor is applied", "core verifier merged delta assertion");
assertIncludes(coreVerifierSource, "repeatedSameColorDeltasMergeBeforeZeroFloor: inventoryCount(netMerged, \"F2\") === 80,", "core verifier merged delta report");

const completionBoundary = {
  isCompletionEvidence: false,
  staticSourceContractOnly: true,
  executesNativeRuntime: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  measuresNativeFrameTiming: false,
  observesRealDeviceResponsiveness: false,
  replacesRealDeviceResponsiveness: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil: "real native/manual responsiveness evidence plus zero-blocker completion audit",
};
assert.equal(completionBoundary.isCompletionEvidence, false, "inventory summary performance report must not be completion evidence");
assert.equal(completionBoundary.staticSourceContractOnly, true, "inventory summary performance report must identify static source scope");
assert.equal(completionBoundary.executesNativeRuntime, false, "inventory summary performance report must not execute native runtime flows");
assert.equal(completionBoundary.executesNativeManualCases, false, "inventory summary performance report must not execute native/manual cases");
assert.equal(completionBoundary.collectsNativeEvidence, false, "inventory summary performance report must not collect native evidence");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "inventory summary performance report must not create or apply completed candidates",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "inventory summary performance report must not edit live manual results");
assert.equal(completionBoundary.measuresNativeFrameTiming, false, "inventory summary performance report must not measure native frame timing");
assert.equal(
  completionBoundary.observesRealDeviceResponsiveness,
  false,
  "inventory summary performance report must not observe real-device responsiveness",
);
assert.equal(
  completionBoundary.replacesRealDeviceResponsiveness,
  false,
  "inventory summary performance report must not replace real-device responsiveness evidence",
);
assert.equal(completionBoundary.requiresRealNativeManualEvidence, true, "inventory summary performance report must require native/manual evidence");
assert.equal(completionBoundary.requiresZeroBlockerCompletionAudit, true, "inventory summary performance report must require final audit clearance");

mkdirSync(ARTIFACT_DIR, { recursive: true });
let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  checks,
  checkedSnippetCount: 211,
  completionBoundary,
  limitation:
    "This is a static source-contract verifier for always-visible inventory summary work. It does not measure native frame timing or replace real-device responsiveness observation.",
};
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Inventory summary performance verification passed: ${checks.length} checks.`);
