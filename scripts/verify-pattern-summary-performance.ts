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
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "pattern-summary-performance-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-pattern-summary-performance.ts",
  "scripts/stableGeneratedReport.ts",
  "App.tsx",
  "tests/web-ui.spec.ts",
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
const webTestSource = readText("tests/web-ui.spec.ts");

const assertIncludes = (source: string, snippet: string, label: string) => {
  assert(source.includes(snippet), `${label} is missing snippet: ${snippet}`);
};
const assertExcludes = (source: string, snippet: string, label: string) => {
  assert(!source.includes(snippet), `${label} must not contain snippet: ${snippet}`);
};
const patternDetailContentRenderSource = appSource.slice(appSource.indexOf("accessibilityLabel=\"图纸明细内容\""));
const patternDetailSummaryRenderSource = appSource.slice(appSource.indexOf("<View style={styles.patternDetailSummaryPanel}"));
const summarizePatternsFromMapSource = appSource.slice(
  appSource.indexOf("const summarizePatternsFromMap ="),
  appSource.indexOf("const summarizePatterns ="),
);

const checks: Check[] = [
  {
    id: "inventory-count-map",
    requirement: "Pattern availability summaries build one inventory count map instead of scanning inventory for every bead.",
    evidence: [
      "buildInventoryCountMap uses inventory.reduce<Map<string, number>>",
      "getMappedInventoryCount reads from the map by normalized MARD/COCO key",
      "hasPatternShortageFromMap uses the mapped lookup for bead shortage checks",
    ],
  },
  {
    id: "single-pattern-summary-pass",
    requirement: "Ready, shortage, deducted, and bead-total counts derive each pattern's total and shortage state in one bead pass.",
    evidence: [
      "summarizePatternsFromMap receives a shared inventory map",
      "summarizePatterns wraps the helper for non-render account summaries",
      "summarizePatternTotalsFromMap accumulates bead total and shortage state in one bead loop",
      "summarizePatternsFromMap uses the per-pattern totals helper inside its pattern reduce",
      "summarizePatterns increments ready, shortage, deducted, and beadTotal together",
      "old totalPatternBeads plus hasPatternShortageFromMap double-scan summary path is absent",
    ],
  },
  {
    id: "active-account-summary-reuse",
    requirement: "The always-visible header uses summarizePatterns instead of repeated patternMatchesFilter passes.",
    evidence: [
      "activeInventoryCountMap is memoized once for the active account",
      "activePatternSummary is memoized from summarizePatternsFromMap",
      "active ready, shortage, deducted, and bead totals read from activePatternSummary",
      "old active ready/shortage/deducted filter useMemo snippets are absent",
    ],
  },
  {
    id: "active-pattern-filter-map-reuse",
    requirement: "Pattern filter counts, filtered lists, filtered totals, search labels, combined shortages, shortage previews, and pattern dialogs reuse optimized mapped or single-pass paths.",
    evidence: [
      "patternMatchesFilterFromMap takes the shared inventory map",
      "patternFilterCounts uses summarizePatternFilterCountsFromMap to avoid repeated per-filter bead scans",
      "filteredPatterns, filteredPatternBeadTotal, and patternSearchLabel come from buildFilteredPatternSummary",
      "buildFilteredPatternSummary accumulates each pattern total inside the existing bead loop",
      "combined shortage render summary keeps only counts and the top shortage while typing",
      "combined shortage batch rows are generated through a yielding helper after the button press",
      "selected-pattern detail preparation, deduct dialog preparation, and card previews call mapped shortage helpers",
      "pattern action, rollback, and delete targets reuse activePatternById instead of repeated array find calls",
      "pattern cards reuse memoized card rows for visible pattern ids instead of recomputing summaries, search matches, or deducted summaries in JSX",
      "selected-pattern detail builds summary, shortage, and rows through a yielding helper after busy state is visible",
      "selected-pattern detail renders only a visible row window with show-more and collapse controls",
      "selected-pattern detail show-more control exposes the remaining unmounted color count in its accessibility label",
      "selected-pattern detail window controls share named disabled states",
      "deduct dialog preparation builds visible preview rows, visible shortage rows, and full action shortage rows through a yielding helper after busy state is visible",
      "deduct dialog preparation precomputes preview, shortage, and hidden-row copy before the dialog renders",
      "combined shortage fill builds batch text through a yielding helper after busy state is visible",
      "fill-shortage actions reuse precomputed dialog shortage rows and build batch text through a yielding helper",
      "old activeData.inventory shortage/filter scan snippets are absent from active pattern paths",
    ],
  },
  {
    id: "account-list-summary-reuse",
    requirement: "Visible account cards use memoized summaries for their visible and accessibility summaries.",
    evidence: [
      "visibleAccountCards precomputes one card row per visible account",
      "accountPatternSummary, lowStock, totalBeads, accountSummaryHint, and visible copy read from visibleAccountCards",
      "account visible metadata reads beadTotal, ready, shortage, and deducted from the precomputed card row",
      "delete-account impact summary is computed separately for the selected target",
      "old per-account summarizePatterns and summarizeLowStock calls are absent",
    ],
  },
  {
    id: "behavior-pinned-by-web-tests",
    requirement: "Existing Web UI tests still pin the affected visible account and pattern-count text.",
    evidence: [
      "web tests assert current account overview ready/shortage/deducted counts",
      "web tests assert account card ready/shortage/deducted counts",
      "web tests assert post-deduct account card counts",
      "web tests assert selected-pattern detail row window expansion and collapse with more than the initial visible color count",
    ],
  },
  {
    id: "precomputed-pattern-disabled-states",
    requirement: "Pattern-page search, name-clear, combined-shortage, and window controls share named disabled states instead of rebuilding equivalent conditions in JSX.",
    evidence: [
      "pattern name clear, pattern search clear, combined shortage fill, and pattern window controls expose named disabled state constants",
      "matching Pressable controls reuse the same named state for visual disabled style, disabled prop, text style, and accessibility state",
      "verify-ui-artifacts pins the pattern search disabled state so source-contract coverage catches regressions",
    ],
  },
  {
    id: "synchronous-pattern-window-reset",
    requirement: "Pattern filtering and account switches use the initial visible window during the reset render, avoiding one-frame over-mounting from a previously expanded pattern list.",
    evidence: [
      "patternWindowResetKey includes account, pattern filter, and normalized pattern search terms",
      "appliedPatternWindowResetKey tracks the last committed pattern window reset key",
      "effectiveVisiblePatternCount falls back to patternListInitialVisibleCount until the reset effect commits",
      "visiblePatterns slices by effectiveVisiblePatternCount instead of the stale requested visible count",
    ],
  },
];

assertIncludes(appSource, "const buildInventoryCountMap = (inventory: AccountData['inventory']) =>", "inventory count map");
assertIncludes(appSource, "inventory.reduce<Map<string, number>>", "inventory count map");
assertIncludes(appSource, "if (!map.has(key))", "inventory count map keeps first matching inventory row");
assertIncludes(appSource, "const getMappedInventoryCount = (inventoryMap: Map<string, number>", "mapped inventory lookup");
assertIncludes(appSource, "const hasPatternShortageFromMap = (inventoryMap: Map<string, number>, pattern: Pattern) =>", "mapped shortage check");
assertIncludes(appSource, "const getPatternShortageFromMap = (inventoryMap: Map<string, number>, beads: Pattern['beads']) =>", "mapped shortage rows");
assertIncludes(appSource, "const summarizePatternTotalsFromMap = (pattern: Pattern, inventoryMap: Map<string, number>) =>", "single-pass pattern totals helper");
assertIncludes(appSource, "let beadTotal = 0;", "single-pass pattern totals helper");
assertIncludes(appSource, "let hasShortage = false;", "single-pass pattern totals helper");
assertIncludes(appSource, "for (const bead of pattern.beads) {", "single-pass pattern totals helper");
assertIncludes(appSource, "beadTotal += bead.count;", "single-pass pattern totals helper");
assertIncludes(appSource, "hasShortage ||= getMappedInventoryCount(inventoryMap, bead) < bead.count;", "single-pass pattern totals helper");
assertIncludes(appSource, "return { beadTotal, hasShortage };", "single-pass pattern totals helper");
assertIncludes(appSource, "const summarizePatternsFromMap = (patterns: Pattern[], inventoryMap: Map<string, number>) =>", "pattern summary helper");
assertIncludes(appSource, "const summarizePatterns = (patterns: Pattern[], inventory: AccountData['inventory']) =>", "pattern summary helper");
assertIncludes(appSource, "summarizePatternsFromMap(patterns, buildInventoryCountMap(inventory));", "pattern summary helper");
assertIncludes(appSource, "patterns.reduce(", "pattern summary helper");
assertIncludes(appSource, "const patternTotals = summarizePatternTotalsFromMap(pattern, inventoryMap);", "pattern summary helper");
assertIncludes(appSource, "summary.beadTotal += patternTotals.beadTotal;", "pattern summary helper");
assertIncludes(appSource, "if (patternTotals.hasShortage)", "pattern summary helper");
assertIncludes(appSource, "summary.deducted += 1;", "pattern summary helper");
assertIncludes(appSource, "summary.shortage += 1;", "pattern summary helper");
assertIncludes(appSource, "summary.ready += 1;", "pattern summary helper");
assertExcludes(summarizePatternsFromMapSource, "summary.beadTotal += totalPatternBeads(pattern);", "pattern summary double scan");
assertExcludes(summarizePatternsFromMapSource, "if (hasPatternShortageFromMap(inventoryMap, pattern))", "pattern summary double scan");
assertIncludes(appSource, "const patternMatchesFilterFromMap = (pattern: Pattern, filter: PatternFilter, inventoryMap: Map<string, number>) =>", "mapped pattern filter");
assertIncludes(appSource, "const hasShortage = hasPatternShortageFromMap(inventoryMap, pattern);", "mapped pattern filter");
assertIncludes(appSource, "const summarizePatternFilterCountsFromMap = (patterns: Pattern[], inventoryMap: Map<string, number>) =>", "pattern filter counts helper");
assertIncludes(appSource, "for (const pattern of patterns) {", "pattern filter counts helper");
assertIncludes(appSource, "counts.deducted += 1;", "pattern filter counts helper");
assertIncludes(appSource, "counts.attention += 1;", "pattern filter counts helper");
assertIncludes(appSource, "if (hasPatternShortageFromMap(inventoryMap, pattern))", "pattern filter counts helper");
assertExcludes(appSource, "const patternMatchesFilter = (pattern: Pattern, filter: PatternFilter, inventory: AccountData['inventory'])", "active pattern filter");
assertIncludes(appSource, "const activeInventoryCountMap = useMemo(", "active inventory count map");
assertIncludes(appSource, "() => buildInventoryCountMap(activeData.inventory)", "active inventory count map");
assertIncludes(appSource, "const activePatternSummary = useMemo(", "active pattern summary");
assertIncludes(appSource, "() => summarizePatternsFromMap(activeData.patterns, activeInventoryCountMap)", "active pattern summary");
assertIncludes(appSource, "const activePatternBeadTotal = activePatternSummary.beadTotal;", "active pattern summary");
assertIncludes(appSource, "const activeReadyPatternCount = activePatternSummary.ready;", "active pattern summary");
assertIncludes(appSource, "const activeShortagePatternCount = activePatternSummary.shortage;", "active pattern summary");
assertIncludes(appSource, "const activeDeductedPatternCount = activePatternSummary.deducted;", "active pattern summary");
assertIncludes(appSource, "const activePatternById = useMemo(", "active pattern id map");
assertIncludes(appSource, "const buildPatternById = (patterns: Pattern[]) =>", "active pattern id map");
assertIncludes(appSource, "const map = new Map<string, Pattern>();", "active pattern id map");
assertIncludes(appSource, "for (const pattern of patterns) {", "active pattern id map");
assertIncludes(appSource, "() => buildPatternById(activeData.patterns)", "active pattern id map");
assertIncludes(appSource, "const patternAction = patternActionId ? activePatternById.get(patternActionId) ?? null : null;", "active pattern id map");
assertIncludes(appSource, "const rollbackPatternTarget = rollbackPatternId ? activePatternById.get(rollbackPatternId) ?? null : null;", "active pattern id map");
assertIncludes(appSource, "const deletePatternTarget = deletePatternId ? activePatternById.get(deletePatternId) ?? null : null;", "active pattern id map");
assertExcludes(appSource, "new Map(activeData.patterns.map((pattern) => [pattern.id, pattern]))", "pattern id map intermediate array");
assertExcludes(appSource, "const activeReadyPatternCount = useMemo(\n    () => activeData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'ready'", "active pattern summary");
assertExcludes(appSource, "const activeShortagePatternCount = useMemo(\n    () => activeData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'shortage'", "active pattern summary");
assertExcludes(appSource, "const activeDeductedPatternCount = useMemo(\n    () => activeData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'deducted'", "active pattern summary");
assertIncludes(appSource, "() => summarizePatternFilterCountsFromMap(activeData.patterns, activeInventoryCountMap)", "active pattern filter counts");
assertIncludes(appSource, "const buildFilteredPatternSummary = (", "filtered pattern summary helper");
assertIncludes(appSource, "let patternTotal = 0;", "filtered pattern summary helper");
assertIncludes(appSource, "patternTotal += bead.count;", "filtered pattern summary helper");
assertIncludes(appSource, "total += patternTotal;", "filtered pattern summary helper");
assertIncludes(appSource, "const filteredPatternSummary = useMemo(", "filtered pattern summary");
assertIncludes(appSource, "() => buildFilteredPatternSummary(", "filtered pattern summary");
assertIncludes(appSource, "const filteredPatterns = filteredPatternSummary.patterns;", "filtered pattern summary");
assertIncludes(appSource, "const filteredPatternBeadTotal = filteredPatternSummary.total;", "filtered pattern summary");
assertIncludes(appSource, "const patternSearchLabel = filteredPatternSummary.searchLabel;", "filtered pattern summary");
assertExcludes(appSource, "filtered.push(pattern);\n    total += totalPatternBeads(pattern);", "filtered pattern repeated total scan");
assertIncludes(appSource, "const buildFilteredPatternCombinedShortage = (", "combined shortage helper");
assertIncludes(appSource, "activePatternCount += 1;", "combined shortage helper");
assertIncludes(appSource, "const available = getMappedInventoryCount(inventoryMap, item);", "combined shortage helper");
assertIncludes(appSource, "missingTotal += missing;", "combined shortage helper");
assertIncludes(appSource, "let first: CombinedPatternShortageRow | undefined;", "combined shortage helper");
assertIncludes(appSource, "colorCount += 1;", "combined shortage helper");
assertIncludes(appSource, "if (!first || row.missing > first.missing || (row.missing === first.missing && compareInventoryByMard(row, first) < 0))", "combined shortage helper");
assertIncludes(appSource, "return buildFilteredPatternCombinedShortage(filteredPatterns, activeInventoryCountMap, totalBeads);", "combined shortage helper");
assertIncludes(appSource, "const buildCombinedPatternShortageBatchInputResponsive = async (", "responsive combined shortage helper");
assertIncludes(appSource, "await runBusy('生成筛选缺口', async () =>", "responsive combined shortage action");
assertIncludes(appSource, "const shortageBatch = await buildCombinedPatternShortageBatchInputResponsive(filteredPatterns, activeInventoryCountMap);", "responsive combined shortage action");
assertIncludes(appSource, "setBatchCodes(shortageBatch.batchCodes);", "responsive combined shortage action");
assertIncludes(appSource, "已生成 ${shortageBatch.colorCount} 色、共 ${shortageBatch.shortageTotal} 个缺少拼豆", "responsive combined shortage action");
assertIncludes(appSource, "const trimmedPatternName = patternName.trim();\n  const hasPatternNameInput = Boolean(trimmedPatternName);", "precomputed pattern input");
assertIncludes(appSource, "const isPatternNameClearDisabled = !hasPatternNameInput || isBusy;", "precomputed pattern disabled states");
assertIncludes(appSource, "const isPatternSearchClearDisabled = !hasPatternSearch || isBusy;", "precomputed pattern disabled states");
assertIncludes(appSource, "const patternNameClearActionText = hasPatternNameInput ? '清空' : '无内容';", "empty pattern clear action labels");
assertIncludes(appSource, "const patternSearchClearActionText = hasPatternSearch ? '清空' : '无内容';", "empty pattern clear action labels");
assertExcludes(appSource, "const isPatternNameClearDisabled = !trimmedPatternName || isBusy;", "raw pattern name clear disabled state");
assertExcludes(appSource, "const patternNameClearActionText = trimmedPatternName ? isBusy ? '处理中' : '清空' : '无内容';", "raw pattern name clear action label");
assertIncludes(appSource, "const isFilteredPatternShortageFillDisabled = !filteredPatternCombinedShortage.colorCount || isBusy;", "precomputed pattern disabled states");
assertIncludes(appSource, "const hasHiddenPatternRows = hiddenFilteredPatternCount > 0;", "precomputed pattern window visibility state");
assertIncludes(appSource, "const isPatternListExpanded = visiblePatterns.length > patternListInitialVisibleCount;", "precomputed pattern window visibility state");
assertExcludes(appSource, "const canShowMorePatterns = hiddenFilteredPatternCount > 0;", "raw pattern window visibility state");
assertExcludes(appSource, "const canCollapsePatterns = visiblePatterns.length > patternListInitialVisibleCount;", "raw pattern window visibility state");
assertIncludes(appSource, "const isShowMorePatternsDisabled = isBusy;", "precomputed pattern window disabled states");
assertIncludes(appSource, "const isCollapsePatternsDisabled = isBusy;", "precomputed pattern window disabled states");
assertIncludes(appSource, "const hasCustomPatternListView = patternFilter !== 'all' || hasPatternSearch;", "precomputed pattern window reset state");
assertIncludes(appSource, "const isPatternListViewResetDisabled = !hasCustomPatternListView || isBusy;", "precomputed pattern window reset state");
assertIncludes(appSource, "const patternListViewResetActionText = hasCustomPatternListView ? '恢复全部' : '已全部';", "pattern window reset action labels");
assertExcludes(appSource, "const canResetPatternListView = patternFilter !== 'all' || hasPatternSearch;", "raw pattern window reset state");
assertExcludes(appSource, "const isPatternListViewResetDisabled = !canResetPatternListView || isBusy;", "raw pattern window reset state");
assertIncludes(appSource, "const zoomedPatternBeadTotal = useMemo(", "memoized zoom subtitle totals");
assertIncludes(appSource, "() => zoomedPattern ? totalPatternBeads(zoomedPattern) : 0,", "memoized zoom subtitle totals");
assertIncludes(appSource, "zoomedPatternBeadTotal} 个", "memoized zoom subtitle totals");
assertIncludes(appSource, "const getEffectiveWindowedVisibleCount = (requestedCount: number, initialCount: number, activeKey: string, resetKey: string) =>", "synchronous pattern window reset");
assertIncludes(appSource, "const patternWindowResetKey = [", "synchronous pattern window reset");
assertIncludes(appSource, "const [appliedPatternWindowResetKey, setAppliedPatternWindowResetKey] = useState(patternWindowResetKey);", "synchronous pattern window reset");
assertIncludes(appSource, "setAppliedPatternWindowResetKey(patternWindowResetKey);", "synchronous pattern window reset");
assertIncludes(appSource, "const effectiveVisiblePatternCount = getEffectiveWindowedVisibleCount(", "synchronous pattern window reset");
assertIncludes(appSource, "appliedPatternWindowResetKey,", "synchronous pattern window reset");
assertIncludes(appSource, "patternWindowResetKey,", "synchronous pattern window reset");
assertIncludes(appSource, "() => filteredPatterns.slice(0, effectiveVisiblePatternCount)", "synchronous pattern window reset");
assertExcludes(appSource, "() => filteredPatterns.slice(0, visiblePatternCount)", "stale pattern window reset render");
assertIncludes(appSource, "pressed && !isPatternNameClearDisabled && styles.compactSecondaryButtonPressed", "precomputed pattern disabled states");
assertIncludes(appSource, "disabled={isPatternNameClearDisabled}", "precomputed pattern disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isPatternNameClearDisabled, busy: isBusy }}", "precomputed pattern disabled states");
assertIncludes(appSource, "{patternNameClearActionText}", "empty pattern clear action labels");
assertIncludes(appSource, "pressed && !isPatternSearchClearDisabled && styles.compactSecondaryButtonPressed", "precomputed pattern disabled states");
assertIncludes(appSource, "disabled={isPatternSearchClearDisabled}", "precomputed pattern disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isPatternSearchClearDisabled, busy: isBusy }}", "precomputed pattern disabled states");
assertIncludes(appSource, "{patternSearchClearActionText}", "empty pattern clear action labels");
assertIncludes(appSource, "pressed && !isFilteredPatternShortageFillDisabled && styles.compactSecondaryButtonPressed", "precomputed pattern disabled states");
assertIncludes(appSource, "disabled={isFilteredPatternShortageFillDisabled}", "precomputed pattern disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isFilteredPatternShortageFillDisabled, busy: isBusy }}", "precomputed pattern disabled states");
assertIncludes(appSource, "{hasHiddenPatternRows ? (", "pattern window visibility state");
assertIncludes(appSource, "{isPatternListExpanded ? (", "pattern window visibility state");
assertIncludes(appSource, "pressed && !isShowMorePatternsDisabled && styles.compactSecondaryButtonPressed", "precomputed pattern window disabled states");
assertIncludes(appSource, "disabled={isShowMorePatternsDisabled}", "precomputed pattern window disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isShowMorePatternsDisabled, busy: isBusy }}", "precomputed pattern window disabled states");
assertIncludes(appSource, "const showMorePatternsText = `显示更多 ${Math.min(patternListVisibleBatchSize, hiddenFilteredPatternCount)} 张`;", "pattern window show-more label");
assertIncludes(appSource, "const collapsePatternsText = `收起到 ${patternListInitialVisibleCount} 张`;", "pattern window collapse label");
assertIncludes(appSource, "const showMorePatternsActionText = showMorePatternsText;", "pattern window keeps range action labels");
assertIncludes(appSource, "const collapsePatternsActionText = collapsePatternsText;", "pattern window keeps range action labels");
assertIncludes(appSource, "const showMorePatternsAccessibilityHint = busyListRangeAccessibilityHint('只展开当前图纸列表显示范围，不会修改图纸、库存、待导入图纸名称或当前选中图纸。', '图纸列表');", "pattern window accessibility hints");
assertIncludes(appSource, "const collapsePatternsAccessibilityHint = busyListRangeAccessibilityHint('只收起当前图纸列表显示范围，不会修改图纸、库存、待导入图纸名称或当前选中图纸。', '图纸列表');", "pattern window accessibility hints");
assertIncludes(appSource, "const showMorePatternsBusyAccessibilityLabel = isBusy ? `${showMorePatternsAccessibilityLabel}，处理中` : showMorePatternsAccessibilityLabel;", "pattern window busy accessibility label");
assertIncludes(appSource, "const collapsePatternsBusyAccessibilityLabel = isBusy ? `${collapsePatternsAccessibilityLabel}，处理中` : collapsePatternsAccessibilityLabel;", "pattern window busy accessibility label");
assertIncludes(appSource, "{showMorePatternsActionText}", "pattern window show-more label");
assertIncludes(appSource, "const collapsePatternsAccessibilityLabel = `收起图纸列表，当前显示 ${visiblePatterns.length} 张，收起到 ${patternListInitialVisibleCount} 张`;", "pattern window collapse accessibility label");
assertIncludes(appSource, "{collapsePatternsActionText}", "pattern window collapse label");
assertIncludes(appSource, "pressed && !isCollapsePatternsDisabled && styles.compactSecondaryButtonPressed", "precomputed pattern window disabled states");
assertIncludes(appSource, "disabled={isCollapsePatternsDisabled}", "precomputed pattern window disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isCollapsePatternsDisabled, busy: isBusy }}", "precomputed pattern window disabled states");
assertIncludes(appSource, "accessibilityLabel={showMorePatternsBusyAccessibilityLabel}", "pattern window show-more accessibility label");
assertIncludes(appSource, "accessibilityLabel={collapsePatternsBusyAccessibilityLabel}", "pattern window collapse accessibility label");
assertIncludes(appSource, "accessibilityHint={showMorePatternsAccessibilityHint}", "pattern window accessibility hints");
assertIncludes(appSource, "accessibilityHint={collapsePatternsAccessibilityHint}", "pattern window accessibility hints");
assertIncludes(appSource, "const nextVisibleCount = Math.min(filteredPatterns.length, visiblePatterns.length + patternListVisibleBatchSize);", "pattern window show-more notice");
assertIncludes(appSource, "notifyWindowedListRangeChange('图纸列表已展开', visiblePatterns.length, nextVisibleCount, filteredPatterns.length, '张', '只调整图纸列表显示范围，图纸、库存、待导入图纸名称和当前选中图纸均未改变。');", "pattern window show-more notice");
assertIncludes(appSource, "notifyWindowedListRangeChange('图纸列表已收起', visiblePatterns.length, patternListInitialVisibleCount, filteredPatterns.length, '张', '只调整图纸列表显示范围，图纸、库存、待导入图纸名称和当前选中图纸均未改变。');", "pattern window collapse notice");
assertIncludes(appSource, "isShowMorePatternsDisabled && styles.disabledButtonText", "precomputed pattern window disabled states");
assertIncludes(appSource, "isCollapsePatternsDisabled && styles.disabledButtonText", "precomputed pattern window disabled states");
assertIncludes(webTestSource, "pattern name input can be cleared before import", "web behavior coverage");
assertIncludes(webTestSource, "pattern list search narrows cards by pattern name", "web behavior coverage");
assertIncludes(webTestSource, "combined pattern shortage can be copied into batch inventory input", "web behavior coverage");
assertIncludes(appSource, "const hasLowStockReplenishment = lowStockReplenishTotal > 0;", "precomputed data low-stock state");
assertIncludes(appSource, "const isDataLowStockFillDisabled = !hasLowStockReplenishment || isBusy;", "precomputed data disabled states");
assertIncludes(appSource, "disabled={isDataLowStockFillDisabled}", "precomputed data disabled states");
assertExcludes(appSource, "const isDataLowStockFillDisabled = lowStockReplenishTotal <= 0 || isBusy;", "raw data low-stock disabled state");
assertIncludes(appSource, "const buildPatternDetailDataResponsive = async (", "responsive selected pattern detail helper");
assertIncludes(appSource, "stockText: `库存 ${inventoryCount} · ${missing ? `缺 ${missing}` : '充足'}`,", "precomputed selected pattern detail row copy");
assertIncludes(appSource, "editAccessibilityLabel: `${label} 编辑库存`,", "precomputed selected pattern detail row copy");
assertIncludes(appSource, "editAccessibilityHint: `会关闭图纸明细并切到库存页，把 ${label} 填入单色编辑；当前库存 ${inventoryCount} 个，图纸需 ${bead.count} 个${missing ? `，缺 ${missing} 个` : '，库存充足'}；仅填入单色编辑，库存数量未改变；点应用后才会更新库存。`,", "precomputed selected pattern detail row copy");
assertIncludes(appSource, "const selectedPatternDetail = selectedPatternDetailData?.patternId === selectedPattern?.id ? selectedPatternDetailData : null;", "precomputed selected pattern detail");
assertIncludes(appSource, "const patternDetailUsageText = selectedPatternDetail", "precomputed selected pattern detail summary copy");
assertIncludes(appSource, "const patternDetailStockStatusText = selectedPatternDetail?.shortageCount", "precomputed selected pattern detail summary copy");
assertIncludes(appSource, "const patternDetailAfterRefillText = selectedPatternDetail?.shortageCount", "precomputed selected pattern detail summary copy");
assertIncludes(appSource, "const selectedPatternName = selectedPattern?.name ?? '';", "precomputed selected pattern detail header copy");
assertIncludes(appSource, "const selectedPatternStatusText = selectedPattern", "precomputed selected pattern detail header copy");
assertIncludes(appSource, "const selectedPatternNoteText = selectedPattern?.recognition.note ?? '';", "precomputed selected pattern detail header copy");
assertIncludes(appSource, "const selectedPatternShortageFillLabel = `${selectedPatternName} 从明细填入缺口到批量输入`;", "precomputed selected pattern detail header copy");
assertIncludes(appSource, "const selectedPatternZoomLabel = `${selectedPatternName} 打开全屏`;", "precomputed selected pattern detail header copy");
assertIncludes(appSource, "const patternShortageFillBusyActionText = busy === '生成缺口' ? '生成中' : busy === '整理缺口' ? '整理中' : '处理中';", "precomputed selected pattern detail header copy");
assertIncludes(appSource, "const selectedPatternShortageFillAccessibilityLabel = isBusy ? `${selectedPatternShortageFillLabel}，${patternShortageFillBusyActionText}` : selectedPatternShortageFillLabel;", "precomputed selected pattern detail header copy");
assertIncludes(appSource, "const selectedPatternZoomAccessibilityLabel = isBusy ? `${selectedPatternZoomLabel}，处理中` : selectedPatternZoomLabel;", "precomputed selected pattern detail header copy");
assertIncludes(appSource, "const selectedPatternZoomAccessibilityHint = busyPatternCardActionAccessibilityHint('会打开全屏图纸，可双指缩放或拖动查看细节；不会修改图纸、库存、账号数据或页面草稿。');", "precomputed selected pattern detail header copy");
assertIncludes(appSource, "{patternDetailUsageText}", "selected pattern detail summary UI");
assertIncludes(appSource, "{patternDetailStockStatusText}", "selected pattern detail summary UI");
assertIncludes(appSource, "{patternDetailAfterRefillText}", "selected pattern detail summary UI");
assertIncludes(appSource, "{selectedPatternName}", "selected pattern detail header UI");
assertIncludes(appSource, "{selectedPatternStatusText}", "selected pattern detail header UI");
assertIncludes(appSource, "{selectedPatternNoteText}", "selected pattern detail header UI");
assertIncludes(appSource, "accessibilityLabel={selectedPatternShortageFillAccessibilityLabel}", "selected pattern detail action UI");
assertIncludes(appSource, "accessibilityLabel={selectedPatternZoomAccessibilityLabel}", "selected pattern detail action UI");
assertIncludes(appSource, "accessibilityHint={selectedPatternZoomAccessibilityHint}", "selected pattern detail action UI");
assertIncludes(appSource, "const patternDetailInitialVisibleCount = 24;", "windowed selected pattern detail rows");
assertIncludes(appSource, "const [visiblePatternDetailCount, setVisiblePatternDetailCount] = useState(patternDetailInitialVisibleCount);", "windowed selected pattern detail rows");
assertIncludes(appSource, "const visibleSelectedPatternRows = useMemo(", "windowed selected pattern detail rows");
assertIncludes(appSource, "() => selectedPatternDetail ? selectedPatternDetail.rows.slice(0, visiblePatternDetailCount) : [],", "windowed selected pattern detail rows");
assertIncludes(appSource, "const hiddenSelectedPatternRowCount = selectedPatternDetail", "windowed selected pattern detail rows");
assertIncludes(appSource, "const hasHiddenPatternDetailRows = hiddenSelectedPatternRowCount > 0;", "precomputed pattern detail window visibility state");
assertIncludes(appSource, "const isPatternDetailListExpanded = visibleSelectedPatternRows.length > patternDetailInitialVisibleCount;", "precomputed pattern detail window visibility state");
assertExcludes(appSource, "canShowMorePatternDetailRows", "raw pattern detail window visibility state");
assertExcludes(appSource, "canCollapsePatternDetailRows", "raw pattern detail window visibility state");
assertIncludes(appSource, "const isShowMorePatternDetailRowsDisabled = isBusy;", "windowed selected pattern detail disabled states");
assertIncludes(appSource, "const isCollapsePatternDetailRowsDisabled = isBusy;", "windowed selected pattern detail disabled states");
assertIncludes(appSource, "const showMorePatternDetailActionText = showMorePatternDetailText;", "windowed selected pattern detail keeps range action labels");
assertIncludes(appSource, "const collapsePatternDetailText = `收起到 ${patternDetailInitialVisibleCount} 色`;", "windowed selected pattern detail collapse label");
assertIncludes(appSource, "const collapsePatternDetailActionText = collapsePatternDetailText;", "windowed selected pattern detail keeps range action labels");
assertIncludes(appSource, "const showMorePatternDetailAccessibilityLabel = `显示更多图纸明细，剩余 ${hiddenSelectedPatternRowCount} 色`;", "windowed selected pattern detail accessibility label");
assertIncludes(appSource, "const collapsePatternDetailAccessibilityLabel = `收起图纸明细，当前显示 ${visibleSelectedPatternRows.length} 色，收起到 ${patternDetailInitialVisibleCount} 色`;", "windowed selected pattern detail accessibility label");
assertIncludes(appSource, "const showMorePatternDetailAccessibilityHint = busyListRangeAccessibilityHint('只展开当前图纸明细显示范围，不会修改图纸数据或库存。', '图纸明细');", "windowed selected pattern detail accessibility hints");
assertIncludes(appSource, "const collapsePatternDetailAccessibilityHint = busyListRangeAccessibilityHint('只收起当前图纸明细显示范围，不会修改图纸数据或库存。', '图纸明细');", "windowed selected pattern detail accessibility hints");
assertIncludes(appSource, "const showMorePatternDetailBusyAccessibilityLabel = isBusy ? `${showMorePatternDetailAccessibilityLabel}，处理中` : showMorePatternDetailAccessibilityLabel;", "windowed selected pattern detail busy accessibility label");
assertIncludes(appSource, "const collapsePatternDetailBusyAccessibilityLabel = isBusy ? `${collapsePatternDetailAccessibilityLabel}，处理中` : collapsePatternDetailAccessibilityLabel;", "windowed selected pattern detail busy accessibility label");
assertIncludes(appSource, "{selectedPatternDetail && (hasHiddenPatternDetailRows || isPatternDetailListExpanded) ? (", "pattern detail window visibility state");
assertIncludes(appSource, "{hasHiddenPatternDetailRows ? (", "pattern detail window visibility state");
assertIncludes(appSource, "{isPatternDetailListExpanded ? (", "pattern detail window visibility state");
assertIncludes(appSource, "const showMorePatternDetailRows = () => {", "windowed selected pattern detail rows");
assertIncludes(appSource, "const nextVisibleCount = Math.min(selectedPatternDetail.rows.length, visibleSelectedPatternRows.length + patternDetailVisibleBatchSize);", "windowed selected pattern detail rows");
assertIncludes(appSource, "notifyWindowedListRangeChange('图纸明细已展开', visibleSelectedPatternRows.length, nextVisibleCount, selectedPatternDetail.rows.length, '色', '只调整图纸明细显示范围，图纸数据和库存均未改变。');", "windowed selected pattern detail rows");
assertIncludes(appSource, "const collapsePatternDetailRows = () => {", "windowed selected pattern detail rows");
assertIncludes(appSource, "notifyWindowedListRangeChange('图纸明细已收起', visibleSelectedPatternRows.length, patternDetailInitialVisibleCount, selectedPatternDetail.rows.length, '色', '只调整图纸明细显示范围，图纸数据和库存均未改变。');", "windowed selected pattern detail rows");
assertIncludes(appSource, "onPress={showMorePatternDetailRows}", "windowed selected pattern detail rows");
assertIncludes(appSource, "onPress={collapsePatternDetailRows}", "windowed selected pattern detail rows");
assertIncludes(appSource, "const detailData = await buildPatternDetailDataResponsive(pattern, activeInventoryCountMap, totalBeads);", "responsive selected pattern detail preparation");
assertIncludes(appSource, "await runBusy('准备明细', async () =>", "responsive selected pattern detail preparation");
assertIncludes(appSource, "onPress={() => fillShortageToBatch(selectedPattern, selectedPatternDetail.shortage)}", "selected pattern shortage reuse");
assertIncludes(appSource, "{bead.stockText}", "selected pattern detail row UI");
assertIncludes(appSource, "accessibilityLabel={isBusy ? `${bead.editAccessibilityLabel}，处理中` : bead.editAccessibilityLabel}", "selected pattern detail row UI");
assertIncludes(appSource, "accessibilityHint={busyPatternCardActionAccessibilityHint(bead.editAccessibilityHint)}", "selected pattern detail row UI");
assertIncludes(appSource, "pressed && !isShowMorePatternDetailRowsDisabled && styles.compactSecondaryButtonPressed", "windowed selected pattern detail disabled states");
assertIncludes(appSource, "disabled={isShowMorePatternDetailRowsDisabled}", "windowed selected pattern detail disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isShowMorePatternDetailRowsDisabled, busy: isBusy }}", "windowed selected pattern detail disabled states");
assertIncludes(appSource, "accessibilityLabel={showMorePatternDetailBusyAccessibilityLabel}", "windowed selected pattern detail accessibility label");
assertIncludes(appSource, "accessibilityHint={showMorePatternDetailAccessibilityHint}", "windowed selected pattern detail accessibility hints");
assertIncludes(appSource, "{showMorePatternDetailActionText}", "windowed selected pattern detail show-more label");
assertIncludes(appSource, "isShowMorePatternDetailRowsDisabled && styles.disabledButtonText", "windowed selected pattern detail disabled states");
assertIncludes(appSource, "pressed && !isCollapsePatternDetailRowsDisabled && styles.compactSecondaryButtonPressed", "windowed selected pattern detail disabled states");
assertIncludes(appSource, "disabled={isCollapsePatternDetailRowsDisabled}", "windowed selected pattern detail disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isCollapsePatternDetailRowsDisabled, busy: isBusy }}", "windowed selected pattern detail disabled states");
assertIncludes(appSource, "accessibilityLabel={collapsePatternDetailBusyAccessibilityLabel}", "windowed selected pattern detail accessibility label");
assertIncludes(appSource, "accessibilityHint={collapsePatternDetailAccessibilityHint}", "windowed selected pattern detail accessibility hints");
assertIncludes(appSource, "{collapsePatternDetailActionText}", "windowed selected pattern detail collapse label");
assertIncludes(appSource, "isCollapsePatternDetailRowsDisabled && styles.disabledButtonText", "windowed selected pattern detail disabled states");
assertIncludes(appSource, "const buildPatternActionDialogDataResponsive = async (", "responsive pattern action dialog helper");
assertIncludes(appSource, "const current = getMappedInventoryCount(inventoryMap, bead);", "pattern action dialog helper");
assertIncludes(appSource, "const previewRows: PatternActionPreview['previewRows'] = [];", "pattern action dialog helper");
assertIncludes(appSource, "type PatternShortagePreviewRow = PatternShortageRows[number] & {", "pattern action dialog helper");
assertIncludes(appSource, "shortagePreviewRows: PatternShortagePreviewRow[];", "pattern action dialog helper");
assertIncludes(appSource, "const shortagePreviewRows: PatternShortagePreviewRow[] = [];", "pattern action dialog helper");
assertIncludes(appSource, "if (previewRows.length < patternActionPreviewLimit)", "pattern action dialog helper");
assertIncludes(appSource, "const hiddenRowCount = Math.max(0, sortedBeads.length - previewRows.length);", "pattern action dialog helper");
assertIncludes(appSource, "hiddenRowCount,", "pattern action dialog helper");
assertIncludes(appSource, "if (shortagePreviewRows.length < patternActionShortagePreviewLimit)", "pattern action dialog helper");
assertIncludes(appSource, "const label = displayCode(bead.mard, bead.coco);", "pattern action shortage preview label");
assertIncludes(appSource, "label,", "pattern action shortage preview label");
assertIncludes(appSource, "shortageCount: shortage.length,", "pattern action dialog helper");
assertIncludes(appSource, "const hiddenShortageCount = Math.max(0, shortage.length - shortagePreviewRows.length);", "pattern action dialog helper");
assertIncludes(appSource, "hiddenShortageCount,", "pattern action dialog helper");
assertIncludes(appSource, "const patternActionShortage = patternActionData?.shortage ?? [];", "precomputed pattern action shortage");
assertIncludes(appSource, "const patternActionShortagePreviewRows = patternActionData?.shortagePreviewRows ?? [];", "precomputed pattern action shortage preview");
assertIncludes(appSource, "const patternActionShortageCount = patternActionData?.shortageCount ?? 0;", "precomputed pattern action shortage count");
assertIncludes(appSource, "const patternActionPreview = patternActionData?.preview ?? null;", "precomputed pattern action preview");
assertIncludes(appSource, "await runBusy('准备扣减', async () =>", "responsive pattern action dialog preparation");
assertIncludes(appSource, "const dialogData = await buildPatternActionDialogDataResponsive(pattern, activeInventoryCountMap, totalBeads);", "responsive pattern action dialog preparation");
assertIncludes(appSource, "const buildPatternShortageBatchInputResponsive = async (shortage: PatternShortageRows) =>", "responsive fill-shortage helper");
assertIncludes(appSource, "await runBusy('生成缺口', async () =>", "responsive fill-shortage action");
assertIncludes(appSource, "const { batchCodes, shortageTotal } = await buildPatternShortageBatchInputResponsive(shortage);", "responsive fill-shortage action");
assertIncludes(appSource, "onPress={() => patternAction && fillShortageToBatch(patternAction, patternActionShortage)}", "pattern action shortage reuse");
assertIncludes(appSource, "const summarizePatternCardFromMap = (pattern: Pattern, inventoryMap: Map<string, number>) =>", "lightweight pattern card summary");
assertIncludes(appSource, "const visiblePatternCards = useMemo(() => {", "memoized pattern card rows");
assertIncludes(appSource, "return visiblePatterns.map((pattern) => {", "memoized pattern card rows");
assertIncludes(appSource, "const cardSummary = summarizePatternCardFromMap(pattern, activeInventoryCountMap);", "memoized pattern card rows");
assertIncludes(appSource, "const patternSearchMatchText = hasPatternSearch", "memoized pattern card rows");
assertIncludes(appSource, "const describePatternSearchMatch = (\n  pattern: Pattern,\n  normalizedNameSearch: string,", "normalized pattern search match input");
assertIncludes(appSource, "const hasSearch = Boolean(normalizedNameSearch || normalizedMardSearch || normalizedCocoSearch);\n  if (!hasSearch) {\n    return '';\n  }", "normalized pattern search match guard");
assertIncludes(appSource, "const canInspect = canInspectPattern(pattern);", "memoized pattern card rows");
assertIncludes(appSource, "const canDeduct = canDeductPattern(pattern);", "memoized pattern card rows");
assertIncludes(appSource, "const canRollback = canRollbackPattern(pattern);", "memoized pattern card rows");
assertIncludes(appSource, "const canRerunRecognition = Boolean(pattern.imageUri) && pattern.status !== 'deducted';", "memoized pattern card rows");
assertIncludes(appSource, "const patternUnavailableReasonText = !canInspect && pattern.recognitionStatus === 'success' ? patternUnavailableReason(pattern) : '';", "memoized pattern card unavailable labels");
assertIncludes(appSource, "const patternMissingImageReasonText = canInspect && !pattern.imageUri ? '图纸图片未恢复，仍可查看用量和扣减库存。' : '';", "memoized pattern card unavailable labels");
assertIncludes(appSource, "const patternInspectActionText = canInspect ? '明细' : pattern.recognitionStatus === 'success' ? '无明细' : '待识别';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternZoomActionText = pattern.imageUri ? '放大' : '无图片';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternRerunBusyActionText = busy === '保存识别结果' ? '保存中' : '识别中';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternRerunActionText = isBusy ? patternRerunBusyActionText : pattern.status === 'deducted' ? '已扣减' : pattern.imageUri ? '重识别' : '无图片';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternDeductCardBusyActionText = busy === '准备扣减' ? '准备中' : busy === '计算扣减' ? '计算中' : busy === '保存图纸' ? '保存中' : '处理中';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternRollbackCardBusyActionText = busy === '计算回退' ? '计算中' : busy === '保存图纸' ? '保存中' : '处理中';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternDeductActionText = isBusy ? patternDeductCardBusyActionText : pattern.status === 'deducted' ? '已扣减' : canInspect ? '扣减' : pattern.recognitionStatus === 'success' ? '无用量' : '待识别';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternRollbackActionText = isBusy ? patternRollbackCardBusyActionText : pattern.status === 'deducted' ? '回退' : '无需回退';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternExportBusyActionText =\n        busy === '导出图纸' ? '导出中'\n          : busy === '生成图纸表' ? '生成中'\n            : busy === '准备图纸文件' ? '准备中'\n              : busy === '保存图纸文件' ? '保存中'\n                : busy === '分享图纸文件' ? '分享中'\n                  : '导出';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternExportActionText = isBusy && patternExportBusyLabels.has(busy) ? patternExportBusyActionText : canInspect ? '导出' : pattern.recognitionStatus === 'success' ? '无用量' : '待识别';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternDeleteBusyActionText = busy === '计算删除' ? '计算中' : busy === '保存图纸' ? '保存中' : '处理中';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternDeleteActionText = isBusy ? patternDeleteBusyActionText : '删除';", "memoized pattern card action labels");
assertIncludes(appSource, "const patternInspectAccessibilityLabel = isBusy ? `${pattern.name} 明细，处理中` : canInspect ? `${pattern.name} 明细` : `${pattern.name} 明细，${patternInspectActionText}`;", "memoized pattern card accessibility labels");
assertIncludes(appSource, "const patternCardUsageText = `${pattern.beads.length} 色 / ${cardSummary.beadTotal} 个`;", "memoized pattern card accessibility hint context");
assertIncludes(appSource, "const patternCardStockText = cardSummary.shortageCount\n        ? `缺 ${cardSummary.shortageCount} 色 / ${cardSummary.missingTotal} 个`\n        : '库存充足';", "memoized pattern card accessibility hint context");
assertIncludes(appSource, "const rollbackImpactText = formatRollbackImpactText(getPatternRollbackDeltas(pattern));", "memoized pattern card accessibility hint context");
assertIncludes(appSource, "const busyPatternCardActionAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能操作该图纸。` : hint;", "busy pattern card accessibility hints");
assertIncludes(appSource, "const patternInspectAccessibilityHint = canInspect\n        ? `会打开 ${pattern.name} 明细，查看 ${patternCardUsageText}用量和${patternCardStockText}状态；不会扣减库存、修改图纸、账号数据或页面草稿。`\n        : '识别成功且有用量明细后才能查看图纸明细。';", "memoized pattern card accessibility hints");
assertIncludes(appSource, "const patternZoomAccessibilityLabel = isBusy ? `${pattern.name} 放大，处理中` : pattern.imageUri ? `${pattern.name} 放大` : `${pattern.name} 放大，无图片`;", "memoized pattern card accessibility labels");
assertIncludes(appSource, "const patternZoomAccessibilityHint = pattern.imageUri\n        ? `会打开 ${pattern.name} 全屏图纸，可双指缩放或拖动查看细节；当前 ${patternCardUsageText}用量，${patternCardStockText}；不会修改图纸、库存、账号数据或页面草稿。`\n        : '需要保留图纸图片后才能打开全屏查看。';", "memoized pattern card accessibility hints");
assertIncludes(appSource, "const patternRerunAccessibilityLabel = isBusy ? `${pattern.name} 重新识别，${patternRerunBusyActionText}` : canRerunRecognition ? `${pattern.name} 重新识别` : `${pattern.name} 重新识别，${patternRerunActionText}`;", "memoized pattern card accessibility labels");
assertIncludes(appSource, "const patternDeductAccessibilityLabel = isBusy ? `${pattern.name} 扣减，${patternDeductCardBusyActionText}` : canDeduct ? `${pattern.name} 扣减` : `${pattern.name} 扣减，${patternDeductActionText}`;", "memoized pattern card accessibility labels");
assertIncludes(appSource, "const patternRollbackAccessibilityLabel = isBusy ? `${pattern.name} 回退，${patternRollbackCardBusyActionText}` : canRollback ? `${pattern.name} 回退` : `${pattern.name} 回退，无需回退`;", "memoized pattern card accessibility labels");
assertIncludes(appSource, "const patternExportAccessibilityLabel = isBusy && patternExportBusyLabels.has(busy) ? `${pattern.name} 导出，${patternExportBusyActionText}` : isBusy ? `${pattern.name} 导出，处理中` : canInspect ? `${pattern.name} 导出` : `${pattern.name} 导出，${patternExportActionText}`;", "memoized pattern card accessibility labels");
assertIncludes(appSource, "const patternDeleteAccessibilityLabel = isBusy ? `${pattern.name} 删除，${patternDeleteBusyActionText}` : `${pattern.name} 删除`;", "memoized pattern card accessibility labels");
assertIncludes(appSource, "canInspect,", "memoized pattern card rows");
assertIncludes(appSource, "canDeduct,", "memoized pattern card rows");
assertIncludes(appSource, "canRollback,", "memoized pattern card rows");
assertIncludes(appSource, "canRerunRecognition,", "memoized pattern card rows");
assertIncludes(appSource, "patternInspectActionText,", "memoized pattern card action labels");
assertIncludes(appSource, "patternZoomActionText,", "memoized pattern card action labels");
assertIncludes(appSource, "patternRerunActionText,", "memoized pattern card action labels");
assertIncludes(appSource, "patternDeductActionText,", "memoized pattern card action labels");
assertIncludes(appSource, "patternRollbackActionText,", "memoized pattern card action labels");
assertIncludes(appSource, "patternExportActionText,", "memoized pattern card action labels");
assertIncludes(appSource, "patternDeleteActionText,", "memoized pattern card action labels");
assertIncludes(appSource, "patternInspectAccessibilityLabel,", "memoized pattern card accessibility labels");
assertIncludes(appSource, "patternInspectAccessibilityHint,", "memoized pattern card accessibility hints");
assertIncludes(appSource, "patternZoomAccessibilityLabel,", "memoized pattern card accessibility labels");
assertIncludes(appSource, "patternZoomAccessibilityHint,", "memoized pattern card accessibility hints");
assertIncludes(appSource, "patternRerunAccessibilityLabel,", "memoized pattern card accessibility labels");
assertIncludes(appSource, "patternDeductAccessibilityLabel,", "memoized pattern card accessibility labels");
assertIncludes(appSource, "patternRollbackAccessibilityLabel,", "memoized pattern card accessibility labels");
assertIncludes(appSource, "patternExportAccessibilityLabel,", "memoized pattern card accessibility labels");
assertIncludes(appSource, "patternDeleteAccessibilityLabel,", "memoized pattern card accessibility labels");
assertIncludes(appSource, "patternUnavailableReasonText,", "memoized pattern card unavailable labels");
assertIncludes(appSource, "patternMissingImageReasonText,", "memoized pattern card unavailable labels");
assertIncludes(appSource, "isInspectDisabled: !canInspect || isBusy,", "memoized pattern card rows");
assertIncludes(appSource, "isZoomDisabled: !pattern.imageUri || isBusy,", "memoized pattern card rows");
assertIncludes(appSource, "isRerunRecognitionDisabled: !canRerunRecognition || isBusy,", "memoized pattern card rows");
assertIncludes(appSource, "isDeductDisabled: !canDeduct || isBusy,", "memoized pattern card rows");
assertIncludes(appSource, "isRollbackDisabled: !canRollback || isBusy,", "memoized pattern card rows");
assertIncludes(appSource, "isPatternExportDisabled: !canInspect || isBusy,", "memoized pattern card rows");
assertIncludes(appSource, "isPatternDeleteDisabled: isBusy,", "memoized pattern card rows");
assertIncludes(appSource, "const previewRows: BeadDelta[] = [];", "windowed deducted summary rows");
assertIncludes(appSource, "const insertIndex = previewRows.findIndex((item) => compareInventoryByMard(delta, item) < 0);", "windowed deducted summary rows");
assertIncludes(appSource, "if (previewRows.length > 2)", "windowed deducted summary rows");
assertIncludes(appSource, "const topRows = previewRows.map((delta) =>", "windowed deducted summary rows");
assertIncludes(appSource, "deductedSummaryText: canRollback ? describeDeductedDeltas(pattern.deductedDeltas) : '',", "memoized pattern card rows");
assertIncludes(appSource, "const statusMetaText = `${recognitionStatusLabel(pattern.recognitionStatus)}", "memoized pattern card rows");
assertIncludes(appSource, "const stockStatusText = cardSummary.shortageCount && cardSummary.firstShortage", "memoized pattern card rows");
assertIncludes(appSource, "statusMetaText,", "memoized pattern card rows");
assertIncludes(appSource, "stockStatusText,", "memoized pattern card rows");
assertIncludes(appSource, "}, [\n    activeInventoryCountMap,\n    hasPatternSearch,", "memoized pattern card rows");
assertIncludes(appSource, "busy,\n    isBusy,\n    visiblePatterns,", "memoized pattern card rows");
assertIncludes(appSource, "visiblePatterns,\n  ]);", "memoized pattern card rows");
assertIncludes(appSource, "{visiblePatternCards.map(({", "memoized pattern card row render");
assertIncludes(appSource, "isInspectDisabled,", "memoized pattern card row render");
assertIncludes(appSource, "isZoomDisabled,", "memoized pattern card row render");
assertIncludes(appSource, "isRerunRecognitionDisabled,", "memoized pattern card row render");
assertIncludes(appSource, "isDeductDisabled,", "memoized pattern card row render");
assertIncludes(appSource, "isRollbackDisabled,", "memoized pattern card row render");
assertIncludes(appSource, "isPatternExportDisabled,", "memoized pattern card row render");
assertIncludes(appSource, "isPatternDeleteDisabled,", "memoized pattern card row render");
assertIncludes(appSource, "patternInspectActionText,", "memoized pattern card action render");
assertIncludes(appSource, "patternZoomActionText,", "memoized pattern card action render");
assertIncludes(appSource, "patternRerunActionText,", "memoized pattern card action render");
assertIncludes(appSource, "patternDeductActionText,", "memoized pattern card action render");
assertIncludes(appSource, "patternRollbackActionText,", "memoized pattern card action render");
assertIncludes(appSource, "patternExportActionText,", "memoized pattern card action render");
assertIncludes(appSource, "patternDeleteActionText,", "memoized pattern card action render");
assertIncludes(appSource, "patternInspectAccessibilityLabel,", "memoized pattern card accessibility render");
assertIncludes(appSource, "patternInspectAccessibilityHint,", "memoized pattern card accessibility render");
assertIncludes(appSource, "patternZoomAccessibilityLabel,", "memoized pattern card accessibility render");
assertIncludes(appSource, "patternZoomAccessibilityHint,", "memoized pattern card accessibility render");
assertIncludes(appSource, "patternRerunAccessibilityLabel,", "memoized pattern card accessibility render");
assertIncludes(appSource, "patternDeductAccessibilityLabel,", "memoized pattern card accessibility render");
assertIncludes(appSource, "patternRollbackAccessibilityLabel,", "memoized pattern card accessibility render");
assertIncludes(appSource, "patternExportAccessibilityLabel,", "memoized pattern card accessibility render");
assertIncludes(appSource, "patternDeleteAccessibilityLabel,", "memoized pattern card accessibility render");
assertIncludes(appSource, "deductedSummaryText,", "memoized pattern card row render");
assertIncludes(appSource, "statusMetaText,", "memoized pattern card row render");
assertIncludes(appSource, "stockStatusText,", "memoized pattern card row render");
assertIncludes(appSource, "{deductedSummaryText}", "memoized pattern card row render");
assertIncludes(appSource, "{stockStatusText}", "memoized pattern card row render");
assertIncludes(appSource, "{patternInspectActionText}", "memoized pattern card action render");
assertIncludes(appSource, "{patternZoomActionText}", "memoized pattern card action render");
assertIncludes(appSource, "{patternRerunActionText}", "memoized pattern card action render");
assertIncludes(appSource, "{patternDeductActionText}", "memoized pattern card action render");
assertIncludes(appSource, "{patternRollbackActionText}", "memoized pattern card action render");
assertIncludes(appSource, "{patternExportActionText}", "memoized pattern card action render");
assertIncludes(appSource, "{patternDeleteActionText}", "memoized pattern card action render");
assertIncludes(appSource, "accessibilityLabel={patternInspectAccessibilityLabel}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityHint={busyPatternCardActionAccessibilityHint(patternInspectAccessibilityHint)}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityLabel={patternZoomAccessibilityLabel}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityHint={busyPatternCardActionAccessibilityHint(patternZoomAccessibilityHint)}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityLabel={patternRerunAccessibilityLabel}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityHint={busyPatternCardActionAccessibilityHint(patternRerunAccessibilityHint)}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityLabel={patternDeductAccessibilityLabel}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityHint={busyPatternCardActionAccessibilityHint(patternDeductAccessibilityHint)}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityLabel={patternRollbackAccessibilityLabel}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityHint={busyPatternCardActionAccessibilityHint(patternRollbackAccessibilityHint)}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityLabel={patternExportAccessibilityLabel}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityHint={busyPatternCardActionAccessibilityHint(patternExportAccessibilityHint)}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityLabel={patternDeleteAccessibilityLabel}", "memoized pattern card accessibility render");
assertIncludes(appSource, "accessibilityHint={busyPatternCardActionAccessibilityHint(patternDeleteAccessibilityHint)}", "memoized pattern card accessibility render");
assertExcludes(appSource, "const cardSummary = patternCardSummaries.get(pattern.id);", "old pattern card summary map lookup");
assertExcludes(appSource, "const patternSearchMatchText = hasPatternSearch\n                      ? describePatternSearchMatch(", "inline pattern search match render");
assertExcludes(appSource, "pattern: Pattern,\n  searchTerm: string,\n  normalizedNameSearch: string,", "raw pattern search match hot-path parameter");
assertExcludes(appSource, "if (!searchTerm.trim()) {\n    return '';\n  }", "repeated pattern search trim");
assertExcludes(appSource, "describePatternSearchMatch(\n          pattern,\n          patternSearchTerm,", "raw pattern search match call argument");
assertExcludes(appSource, "patternSearchTerm,\n    isBusy,\n    visiblePatterns,", "raw pattern search memo dependency");
assertExcludes(appSource, "deltas\n    .slice()\n    .sort(compareInventoryByMard)", "full deducted summary sort");
assertExcludes(appSource, "{describeDeductedDeltas(pattern.deductedDeltas)}", "inline deducted summary render");
assertExcludes(appSource, "色 / ${totalPatternBeads(zoomedPattern)} 个", "inline zoom subtitle total scan");
assertExcludes(appSource, "setBatchCodes(filteredPatternCombinedShortage.rows.map((item) => `${item.mard} ${item.coco} ${item.missing}`).join('\\n'));", "synchronous combined shortage action");
assertExcludes(appSource, "const rows: Array<{ mard: string; coco: string; required: number; available: number; missing: number }> = [];\n  let missingTotal = 0;", "combined shortage render rows");
assertExcludes(appSource, "first: rows[0],\n    rows,", "combined shortage render rows");
assertExcludes(appSource, "filteredPatternCombinedShortage.rows.length", "combined shortage render rows");
assertExcludes(appSource, "setBatchCodes(shortage.map((item) => `${item.bead.mard} ${item.bead.coco} ${item.missing}`).join('\\n'));", "synchronous fill-shortage action");
assertExcludes(appSource, "patternMatchesFilter(pattern, 'ready', activeData.inventory)", "active pattern filter counts");
assertExcludes(appSource, "patternMatchesFilter(pattern, patternFilter, activeData.inventory)", "filtered patterns");
assertExcludes(appSource, "const filteredPatterns = useMemo(\n    () => activeData.patterns.filter((pattern) => {", "chained filtered pattern scan");
assertExcludes(appSource, "filteredPatterns.reduce((sum, pattern) => sum + totalPatternBeads(pattern), 0)", "repeated filtered pattern total scan");
assertExcludes(appSource, "filteredPatterns\n    .flatMap((pattern) => pattern.beads)", "repeated pattern search label scan");
assertExcludes(appSource, "const patternAction = activeData.patterns.find((pattern) => pattern.id === patternActionId) ?? null;", "repeated pattern target lookup");
assertExcludes(appSource, "const rollbackPatternTarget = activeData.patterns.find((pattern) => pattern.id === rollbackPatternId) ?? null;", "repeated pattern target lookup");
assertExcludes(appSource, "const deletePatternTarget = activeData.patterns.find((pattern) => pattern.id === deletePatternId) ?? null;", "repeated pattern target lookup");
assertExcludes(appSource, "if (patternMatchesFilterFromMap(pattern, 'ready', activeInventoryCountMap))", "repeated active pattern filter counts");
assertExcludes(appSource, "if (patternMatchesFilterFromMap(pattern, 'shortage', activeInventoryCountMap))", "repeated active pattern filter counts");
assertExcludes(appSource, "if (patternMatchesFilterFromMap(pattern, 'deducted', activeInventoryCountMap))", "repeated active pattern filter counts");
assertExcludes(appSource, "if (patternMatchesFilterFromMap(pattern, 'attention', activeInventoryCountMap))", "repeated active pattern filter counts");
assertExcludes(appSource, "filteredPatterns\n      .filter(canDeductPattern)\n      .forEach((pattern) => {", "chained combined shortage demand scan");
assertExcludes(appSource, "activePatternCount: filteredPatterns.filter(canDeductPattern).length", "repeated combined shortage active count");
assertExcludes(appSource, "getPatternShortage(activeData.inventory, selectedPattern.beads)", "selected pattern summary");
assertExcludes(appSource, "const selectedPatternSummary = useMemo(() => {", "synchronous selected pattern summary");
assertExcludes(appSource, "sortPatternBeadsByMard(selectedPattern.beads).map", "synchronous selected pattern detail rows");
assertExcludes(appSource, "selectedPatternDetail ? selectedPatternDetail.rows.map((bead) =>", "full selected pattern detail rows");
assertExcludes(appSource, "库存 {bead.inventoryCount} · {bead.missing ? `缺 ${bead.missing}` : '充足'}", "render-time selected pattern detail stock text");
assertExcludes(appSource, "accessibilityLabel={`${displayCode(bead.mard, bead.coco)} 编辑库存`}", "render-time selected pattern detail edit label");
assertExcludes(appSource, "{selectedPatternDetail.colorCount} 色 / {selectedPatternDetail.total} 个", "render-time selected pattern detail usage text");
assertExcludes(patternDetailSummaryRenderSource, "缺 ${selectedPatternDetail.shortageCount} 色 / ${selectedPatternDetail.missingTotal} 个", "render-time selected pattern detail stock text");
assertExcludes(patternDetailSummaryRenderSource, "补齐后当前账号库存 {selectedPatternDetail.afterRefillTotal} 个", "render-time selected pattern detail refill text");
assertExcludes(patternDetailContentRenderSource, "{recognitionStatusLabel(selectedPattern.recognitionStatus)}", "render-time selected pattern detail status text");
assertExcludes(patternDetailContentRenderSource, "{selectedPattern.recognitionStatus === 'success' ? ` · ${recognitionMethodLabel(selectedPattern.recognition.method)}` : ''}", "render-time selected pattern detail method text");
assertExcludes(patternDetailContentRenderSource, "{selectedPattern.status === 'deducted' ? '已扣减' : '未扣减'}", "render-time selected pattern detail status text");
assertExcludes(patternDetailContentRenderSource, "{selectedPattern?.recognition.note}", "render-time selected pattern detail note text");
assertExcludes(appSource, "const shortage = canDeduct ? getPatternShortageFromMap(activeInventoryCountMap, pattern.beads) : [];", "synchronous pattern card shortage preview");
assertExcludes(appSource, "getPatternShortage(activeData.inventory, patternAction.beads)", "pattern action shortage");
assertExcludes(appSource, "getInventoryCount(activeData.inventory, item)", "combined shortage");
assertExcludes(appSource, "getInventoryCount(activeData.inventory, bead)", "pattern action preview");
assertExcludes(appSource, "const patternActionShortage = patternAction ? getPatternShortageFromMap(activeInventoryCountMap, patternAction.beads) : [];", "synchronous pattern action shortage");
assertExcludes(appSource, "const patternActionPreview = useMemo(() => {\n    if (!patternAction)", "synchronous pattern action preview");
assertExcludes(appSource, "getPatternShortage(activeData.inventory, pattern.beads)", "pattern card and action shortage");
assertIncludes(appSource, "previewText: `${label} 当前 ${current} · 需 ${bead.count} · 扣后 ${next}`", "pattern action dialog display copy");
assertIncludes(appSource, "shortageText: `${label} 缺 ${missing}`", "pattern action dialog display copy");
assertIncludes(appSource, "shortageSummaryText: `库存不足 ${shortage.length} 种 · 共缺 ${shortageTotal} 个，可强制扣减到 0。`", "pattern action dialog display copy");
assertIncludes(appSource, "afterRefillText: `补齐后当前账号库存 ${totalBeads + shortageTotal} 个。`", "pattern action dialog display copy");
assertIncludes(appSource, "hiddenShortageText: hiddenShortageCount", "pattern action dialog display copy");
assertIncludes(appSource, "hiddenRowText: hiddenRowCount", "pattern action dialog display copy");
assertIncludes(appSource, "summaryText: `将扣减 ${requestedTotal} 个 · 实扣 ${actualDeductTotal} 个 · 扣后库存 ${remainingTotal} 个`", "pattern action dialog display copy");
assertIncludes(appSource, "{patternActionPreview.summaryText}", "pattern action dialog display copy");
assertIncludes(appSource, "{item.previewText}", "pattern action dialog display copy");
assertIncludes(appSource, "{patternActionPreview.hiddenRowText}", "pattern action dialog display copy");
assertIncludes(appSource, "{patternActionShortageSummaryText}", "pattern action dialog display copy");
assertIncludes(appSource, "{patternActionAfterRefillText}", "pattern action dialog display copy");
assertIncludes(appSource, "{item.shortageText}", "pattern action dialog display copy");
assertIncludes(appSource, "{hiddenPatternActionShortageText}", "pattern action dialog display copy");
assertExcludes(appSource, "将扣减 {patternActionPreview.requestedTotal} 个 · 实扣 {patternActionPreview.actualDeductTotal} 个 · 扣后库存 {patternActionPreview.remainingTotal} 个", "render-time pattern action summary text");
assertExcludes(appSource, "{item.label} 当前 {item.current} · 需 {item.required} · 扣后 {item.next}", "render-time pattern action preview row text");
assertExcludes(appSource, "还有 {patternActionPreview.hiddenRowCount} 种颜色未展开，确认后会一并扣减。", "render-time pattern action hidden row text");
assertExcludes(appSource, "库存不足 {patternActionShortageCount} 种 · 共缺 {patternActionShortageTotal} 个，可强制扣减到 0。", "render-time pattern action shortage text");
assertExcludes(appSource, "补齐后当前账号库存 {patternActionAfterRefillTotal} 个。", "render-time pattern action shortage text");
assertExcludes(appSource, "{item.label} 缺 {item.missing}", "render-time pattern action shortage row text");
assertExcludes(appSource, "还有 {hiddenPatternActionShortageCount} 种缺口未展开，补齐缺口按钮会一并填入。", "render-time pattern action hidden shortage text");
assertIncludes(appSource, "const visibleAccountCards = useMemo(() => {", "account list summary");
assertIncludes(appSource, "return visibleAccounts.map(({ account, searchMatchText }) => {", "account list summary");
assertIncludes(appSource, "const accountCardSummary = summarizeAccountCardData(accountData, lowStockTarget);", "account list summary");
assertIncludes(appSource, "const accountSummaryHint = `${accountData.inventory.length} 色，${accountTotalBeads} 个库存", "account list summary");
assertExcludes(appSource, "const rows: PatternActionPreview['rows'] = [];", "full pattern action preview rows");
assertExcludes(appSource, "patternActionPreview.rows.slice(0, patternActionPreviewLimit)", "full pattern action preview rows");
assertExcludes(appSource, "patternActionPreview.rows.length - patternActionPreviewLimit", "full pattern action preview rows");
assertExcludes(appSource, "patternActionShortage.slice(0, patternActionShortagePreviewLimit)", "full pattern action shortage preview rows");
assertExcludes(appSource, "{patternActionShortage.length ? (", "render-time pattern action shortage length");
assertExcludes(appSource, "{displayCode(item.bead.mard, item.bead.coco)} 缺 {item.missing}", "render-time pattern action shortage label");
assertIncludes(appSource, "}, [state, visibleAccounts, lowStockTarget, busy, isBusy]);", "account list summary");
assertIncludes(appSource, "const deleteAccountData = useMemo(() => {\n    if (!state || !deleteAccountTarget) {\n      return undefined;\n    }\n    return state.dataByAccount[deleteAccountTarget.id] ?? emptyAccountData();\n  }, [deleteAccountTarget, state]);", "delete account target summary");
assertIncludes(appSource, "const deleteAccountSummary = useMemo(\n    () => deleteAccountData ? summarizeAccountCardData(deleteAccountData, lowStockTarget) : undefined,\n    [deleteAccountData, lowStockTarget],\n  );", "delete account target summary");
assertIncludes(appSource, "const deleteAccountDataLossText = deleteAccountData && deleteAccountSummary\n    ? formatAccountDeleteDataLossText(deleteAccountData, deleteAccountSummary)\n    : '';", "delete account target summary");
assertExcludes(appSource, "const deleteAccountCard = useMemo(", "delete account target visible-card dependency");
assertExcludes(appSource, "() => deleteAccountId ? visibleAccountCards.find((item) => item.account.id === deleteAccountId) : undefined,", "delete account target visible-card dependency");
assertIncludes(appSource, "{visibleAccountCards.map(({", "account list summary");
assertIncludes(appSource, "accountCardSummary,", "account list summary");
assertIncludes(appSource, "accountTotalBeads,", "account list summary");
assertIncludes(appSource, "accountPatternSummary,", "account list summary");
assertIncludes(appSource, "accountLowStock,", "account list summary");
assertIncludes(appSource, "accountSummaryHint,", "account list summary");
assertIncludes(appSource, "accountPatternMetaText,", "account list summary");
assertIncludes(appSource, "图纸用量 ${accountPatternSummary.beadTotal} 个", "account list summary");
assertIncludes(appSource, "可开工 ${accountPatternSummary.ready} 张，需补货 ${accountPatternSummary.shortage} 张，已扣减 ${accountPatternSummary.deducted} 张", "account accessibility summary");
assertIncludes(appSource, "const accountPatternMetaText = `可开工 ${accountPatternSummary.ready} 张 · 需补货 ${accountPatternSummary.shortage} 张 · 已扣减 ${accountPatternSummary.deducted} 张`;", "account visible summary");
assertIncludes(appSource, "{accountPatternMetaText}", "account visible summary");
assertExcludes(appSource, "const accountPatternSummary = summarizePatterns(accountData.patterns, accountData.inventory);", "account list summary");
assertExcludes(appSource, "const accountLowStock = summarizeLowStock(accountData.inventory, lowStockTarget);", "account list summary");
assertExcludes(appSource, "const accountCardSummary = accountCardSummaries.get(account.id);", "account list summary");
assertExcludes(appSource, "const accountLowStock = accountCardSummary.lowStock;\n              const accountSummaryHint = `${accountData.inventory.length} 色，${accountTotalBeads} 个库存", "account list summary");
assertExcludes(appSource, "state.accounts.forEach((account) => {\n      summaries.set(account.id, summarizeAccountCardData(state.dataByAccount[account.id] ?? emptyAccountData(), lowStockTarget));\n    });", "all account summary precompute");
assertExcludes(appSource, "const accountReadyPatternCount = accountData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'ready'", "account list summary");
assertExcludes(appSource, "const accountShortagePatternCount = accountData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'shortage'", "account list summary");
assertExcludes(appSource, "const accountDeductedPatternCount = accountData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'deducted'", "account list summary");
assertIncludes(webTestSource, 'await expect(headerOverview).toContainText("可开工 0 张 / 需补货 1 张");', "web behavior coverage");
assertIncludes(webTestSource, 'await expect(page.getByText("可开工 0 张 · 需补货 1 张 · 已扣减 0 张", { exact: true })).toBeVisible();', "web behavior coverage");
assertIncludes(webTestSource, 'await expect(page.getByText("可开工 0 张 · 需补货 1 张 · 已扣减 1 张", { exact: true })).toBeVisible();', "web behavior coverage");
assertIncludes(webTestSource, 'await expect(patternDetailControls).toContainText("已显示 24 / 30 色");', "web pattern detail windowing coverage");
assertIncludes(webTestSource, 'await expect(patternDetailControls).toContainText("还有 6 色未挂载");', "web pattern detail windowing coverage");
assertIncludes(webTestSource, 'await expect(page.getByRole("button", { name: "显示更多图纸，剩余 3 张" })).toContainText("显示更多 3 张");', "web pattern windowing coverage");
assertIncludes(webTestSource, 'await showMorePatternDetailButton.click();', "web pattern detail windowing coverage");
assertIncludes(webTestSource, 'await expect(operationNotice(page)).toContainText("图纸明细已展开");', "web pattern detail windowing coverage");
assertIncludes(webTestSource, 'await expect(showMorePatternDetailButton).toHaveAttribute("aria-label", "显示更多图纸明细，剩余 6 色，处理中");', "web pattern detail busy accessibility coverage");
assertIncludes(webTestSource, 'await expect(patternDetailControls).toContainText("已显示 30 / 30 色");', "web pattern detail windowing coverage");
assertIncludes(webTestSource, 'await expect(collapsePatternDetailButton).toContainText("收起到 24 色");', "web pattern detail windowing coverage");
assertIncludes(webTestSource, 'await expect(operationNotice(page)).toContainText("图纸明细已收起");', "web pattern detail windowing coverage");
assertIncludes(webTestSource, 'await expect(collapsePatternDetailButton).toHaveAttribute("aria-label", "收起图纸明细，当前显示 30 色，收起到 24 色，处理中");', "web pattern detail busy accessibility coverage");
assertIncludes(webTestSource, 'await expect(page.getByRole("button", { name: "收起图纸列表，当前显示 13 张，收起到 10 张" })).toContainText("收起到 10 张");', "web pattern windowing coverage");
assertIncludes(webTestSource, 'await expect(operationNotice(page)).toContainText("图纸列表已收起");', "web pattern windowing coverage");
assertIncludes(webTestSource, 'await page.getByLabel("长明细图纸 扣减").dispatchEvent("click");', "web pattern detail busy accessibility coverage");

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
assert.equal(completionBoundary.isCompletionEvidence, false, "pattern summary performance report must not be completion evidence");
assert.equal(completionBoundary.staticSourceContractOnly, true, "pattern summary performance report must identify static source scope");
assert.equal(completionBoundary.executesNativeRuntime, false, "pattern summary performance report must not execute native runtime flows");
assert.equal(completionBoundary.executesNativeManualCases, false, "pattern summary performance report must not execute native/manual cases");
assert.equal(completionBoundary.collectsNativeEvidence, false, "pattern summary performance report must not collect native evidence");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "pattern summary performance report must not create or apply completed candidates",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "pattern summary performance report must not edit live manual results");
assert.equal(completionBoundary.measuresNativeFrameTiming, false, "pattern summary performance report must not measure native frame timing");
assert.equal(
  completionBoundary.observesRealDeviceResponsiveness,
  false,
  "pattern summary performance report must not observe real-device responsiveness",
);
assert.equal(
  completionBoundary.replacesRealDeviceResponsiveness,
  false,
  "pattern summary performance report must not replace real-device responsiveness evidence",
);
assert.equal(completionBoundary.requiresRealNativeManualEvidence, true, "pattern summary performance report must require native/manual evidence");
assert.equal(completionBoundary.requiresZeroBlockerCompletionAudit, true, "pattern summary performance report must require final audit clearance");

mkdirSync(ARTIFACT_DIR, { recursive: true });
let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  checks,
  checkedSnippetCount: 264,
  completionBoundary,
  limitation:
    "This is a static source-contract verifier for always-visible pattern summary work. It does not measure native frame timing or replace real-device responsiveness observation.",
};
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Pattern summary performance verification passed: ${checks.length} checks.`);
