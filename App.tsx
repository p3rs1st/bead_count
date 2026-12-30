import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  StatusBar as NativeStatusBar,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type ImageStyle,
  type KeyboardTypeOptions,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useEffect, useMemo, useRef, useState } from 'react';
import { applyDeltasResponsive, beadKey, buildBeadDelta, buildPatternDeductDeltasResponsive, compareInventoryByMard, compareMardCode, displayCode, getInventoryCount, getPatternShortage, patternRollbackDeltasResponsive, sortPatternBeadsByMard } from './src/lib/inventory';
import { createAccount, createEntityId, createInitialState, emptyAccountData, loadState, saveState } from './src/lib/storage';
import { AccountData, AppState, BeadDelta, Pattern, PatternBead } from './src/lib/types';
import { ALL_PALETTE_COLORS, COLOR_COLLECTIONS, findPaletteColorByCoco, findPaletteColorByMard, normalizeCocoCode, normalizeMardCode } from './src/lib/palette';
import { flushSyncForPlatform } from './src/lib/flushSync';

type Tab = 'inventory' | 'patterns' | 'data' | 'accounts';
type InventoryFilter = 'all' | 'empty' | 'low' | 'enough';
type PatternFilter = 'all' | 'ready' | 'shortage' | 'deducted' | 'attention';
type ColorField = 'mard' | 'coco' | 'queryMard' | 'queryCoco';
type Notice = {
  kind: 'success' | 'error' | 'info';
  title: string;
  message?: string;
} | null;
type BrowserFile = {
  base64: string;
  dataUri: string;
  fileName: string;
  mimeType: string;
};
type PickedAsset = {
  uri?: string;
  base64?: string | null;
  fileName?: string | null;
};
type BatchPreview = {
  deltas: BeadDelta[];
  ignored: number;
  firstIgnoredLine: string;
  invalidSharedAmount: boolean;
  hasMoreLines: boolean;
};
type BatchPreviewImpactRow = BeadDelta & {
  current: number;
  next: number;
  zeroFloorProtected: boolean;
};
type BatchPreviewImpactDisplayRow = BatchPreviewImpactRow & {
  label: string;
  impactText: string;
};
type BatchPreviewPatternImpact = {
  affectedColorCount: number;
  affectedPatternCount: number;
  missingAfterEdit: number;
  resolvedMissing: number;
  text: string;
  patternNamesText: string;
  patternReadinessText: string;
};
type LowStockPreviewRow = AccountData['inventory'][number] & {
  codeLabel: string;
  countText: string;
};

const TABS: { key: Tab; label: string }[] = [
  { key: 'patterns', label: '图纸' },
  { key: 'inventory', label: '库存' },
  { key: 'data', label: '数据' },
  { key: 'accounts', label: '账号' },
];
const TAB_ICONS: Record<Tab, string> = { inventory: '▦', patterns: '◇', data: '⇅', accounts: '◎' };
const PATTERN_FILTERS: { key: PatternFilter; label: string; accessibilityLabel: string; accessibilityHint: string }[] = [
  { key: 'all', label: '全部', accessibilityLabel: '显示全部图纸', accessibilityHint: '只切换图纸列表筛选，不会修改图纸、库存、账号数据或页面草稿。' },
  { key: 'ready', label: '可开工', accessibilityLabel: '显示可开工图纸', accessibilityHint: '只显示当前库存足够制作的图纸，不会扣减库存、修改图纸、账号数据或页面草稿。' },
  { key: 'shortage', label: '需补货', accessibilityLabel: '显示需补货图纸', accessibilityHint: '只显示当前库存不足的图纸，不会填入补货、修改库存、图纸、账号数据或页面草稿。' },
  { key: 'deducted', label: '已扣减', accessibilityLabel: '显示已扣减图纸', accessibilityHint: '只显示已扣减记录，不会回退或再次扣减库存，也不会修改图纸、账号数据或页面草稿。' },
  { key: 'attention', label: '识别异常', accessibilityLabel: '显示识别异常图纸', accessibilityHint: '只显示需要处理的识别状态，不会重新识别、删除图纸、修改库存、账号数据或页面草稿。' },
];
const INVENTORY_FILTERS: { key: InventoryFilter; label: string; accessibilityLabel: string; accessibilityHint: string }[] = [
  { key: 'all', label: '全部', accessibilityLabel: '显示全部库存', accessibilityHint: '只切换库存列表筛选，不会修改库存数量、单色编辑、批量输入或查询草稿。' },
  { key: 'empty', label: '缺货', accessibilityLabel: '显示缺货颜色', accessibilityHint: '只显示数量为 0 的颜色，不会修改库存数量、单色编辑、批量输入或查询草稿。' },
  { key: 'low', label: '低库存', accessibilityLabel: '显示低库存颜色', accessibilityHint: '只显示低于补货目标的颜色，不会填入补货、修改库存数量、单色编辑、批量输入或查询草稿。' },
  { key: 'enough', label: '充足', accessibilityLabel: '显示库存充足颜色', accessibilityHint: '只显示达到补货目标的颜色，不会修改库存数量、单色编辑、批量输入或查询草稿。' },
];

const numericKeyboard: KeyboardTypeOptions = 'numbers-and-punctuation';
const colorCodeKeyboard: KeyboardTypeOptions = 'numbers-and-punctuation';
const positiveIntegerInputMode = 'numeric';
const listSearchInputMode = 'search';
const inputPlaceholderColor = '#7A8794';
const androidStatusBarInset = Platform.OS === 'android' ? NativeStatusBar.currentHeight ?? 0 : 0;
const bottomSafeInset = Platform.OS === 'ios' ? 22 : 10;
const minPatternZoomScale = 1;
const maxPatternZoomScale = 5;
const clampValue = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const defaultLowStockTarget = 10;
const queryPatternDemandPreviewLimit = 2;
const patternActionPreviewLimit = 4;
const patternActionShortagePreviewLimit = 5;
const batchImpactPreviewLimit = 3;
const lowStockPreviewLimit = 6;
const inventoryListInitialVisibleCount = 48;
const inventoryListVisibleBatchSize = 48;
const patternListInitialVisibleCount = 10;
const patternListVisibleBatchSize = 10;
const patternDetailInitialVisibleCount = 24;
const patternDetailVisibleBatchSize = 24;
const accountListInitialVisibleCount = 12;
const accountListVisibleBatchSize = 12;
const inventoryExportBusyLabels = new Set(['导出库存', '生成库存表', '准备库存文件', '保存库存文件', '分享库存文件']);
const patternExportBusyLabels = new Set(['导出图纸', '生成图纸表', '准备图纸文件', '保存图纸文件', '分享图纸文件']);
const backupExportBusyLabels = new Set(['导出数据', '打包备份', '准备备份文件', '保存备份', '分享备份']);
const backupExportPatternProgressLabelPrefix = '打包图纸 ';
const backupImportProgressBusyLabels = new Set(['解析备份', '整理备份', '还原图纸', '保存数据']);
const backupImportRestoreProgressLabel = (restoredCount: number, totalCount: number) => `还原图纸 ${restoredCount}/${totalCount}`;
const appendCompletionFeedbackHint = (text: string) => `${text}完成或失败都会提示。`;
const excelImportBusyLabels = new Set(['选择 Excel', '解析 Excel', '保存 Excel']);
const patternImportBusyLabels = new Set(['选择图纸', '准备图纸', '识别图纸', '保存识别结果']);
const inventoryMutationBusyLabels = new Set(['保存库存', '解析批量输入', '应用批量库存', ...excelImportBusyLabels]);
const batchDraftBusyLabels = new Set(['生成色卡', '整理色卡', '生成查询补货', '整理查询补货', '生成查询缺口', '整理查询缺口', '生成补库存', '整理补货']);
const patternMutationBusyLabels = new Set([...patternImportBusyLabels, '保存图纸', '准备扣减', '计算扣减', '计算回退', '准备明细', '生成缺口', '整理缺口', '生成筛选缺口', '整理筛选缺口', '计算删除']);
const accountMutationBusyLabels = new Set(['保存账号', '检查账号', '整理账号', '整理删除']);
const backupImportBusyLabels = new Set(['选择备份', '解析备份', '整理备份', '保存数据']);
const formatCaughtErrorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const formatBusyFailureRecoveryText = (label: string) => {
  if (inventoryMutationBusyLabels.has(label)) {
    return '已停止本次库存更新，当前页面草稿已保留；保存失败会回滚本次库存变化，库存、图纸、账号列表和当前账号保持原状，可修正后重试。';
  }
  if (batchDraftBusyLabels.has(label)) {
    return '已停止生成批量输入草稿；库存数量、图纸和账号数据均未改变，原输入尽量保留，可检查后重试。';
  }
  if (patternMutationBusyLabels.has(label)) {
    return '已停止本次图纸操作；保存失败会回滚本次图纸或库存变化，已保留可用图纸和页面草稿，可检查后重试。';
  }
  if (inventoryExportBusyLabels.has(label)) {
    return '库存导出已停止，只生成文件的操作未完成；库存、图纸、账号数据和页面草稿均未改变，可重新导出。';
  }
  if (patternExportBusyLabels.has(label)) {
    return '图纸导出已停止，只生成文件的操作未完成；库存、图纸、账号数据和页面草稿均未改变，可重新导出。';
  }
  if (backupExportBusyLabels.has(label) || label.startsWith(backupExportPatternProgressLabelPrefix)) {
    return '完整备份导出已停止，只生成文件的操作未完成；库存、图纸、账号列表、当前账号和页面草稿均未改变，可重新导出。';
  }
  if (backupImportBusyLabels.has(label) || label.startsWith('还原图纸 ')) {
    return '已停止本次备份导入；保存失败会回滚本次合并，当前账号库存、图纸、账号列表和页面草稿保持原状，可检查备份文件后重试。';
  }
  if (accountMutationBusyLabels.has(label)) {
    return '已停止本次账号操作；保存失败会回滚本次账号变化，账号列表、当前账号、库存和图纸保持原状，已保留可继续编辑的输入或确认状态。';
  }
  return '已停止本次操作并清除处理中状态；未确认完成的变更不会继续应用，可检查输入后重试。';
};
const formatBusyFailureMessage = (label: string, error: unknown) => `${formatCaughtErrorMessage(error)}。${formatBusyFailureRecoveryText(label)}`;
const dropdownPanelShadow =
  Platform.OS === 'web'
    ? { boxShadow: '0px 8px 14px rgba(0, 0, 0, 0.18)' }
    : {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.18,
        shadowRadius: 14,
        elevation: 10,
      };
const dialogPanelShadow =
  Platform.OS === 'web'
    ? { boxShadow: '0px 10px 18px rgba(0, 0, 0, 0.20)' }
    : {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.2,
        shadowRadius: 18,
        elevation: 12,
      };

const recognitionStatusLabel = (status: Pattern['recognitionStatus']) => {
  if (status === 'success') {
    return '识别成功';
  }
  if (status === 'failed') {
    return '识别失败';
  }
  if (status === 'recognizing') {
    return '识别中';
  }
  return '未识别';
};

const recognitionMethodLabel = (method?: Pattern['recognition']['method']) => {
  if (method === 'legend-usage') {
    return '色号栏';
  }
  if (method === 'grid-color-count') {
    return '按格取色';
  }
  if (method === 'pixel-color-cluster') {
    return '颜色聚类';
  }
  return '方式待定';
};

const recognitionConfidenceLabel = (confidence: Pattern['recognition']['confidence']) => {
  if (confidence === 'high') {
    return '高可信';
  }
  if (confidence === 'medium') {
    return '中可信';
  }
  return '低可信';
};

const recognitionQualityLabel = (recognition: Pattern['recognition']) =>
  `${recognitionMethodLabel(recognition.method)} · ${recognitionConfidenceLabel(recognition.confidence)}`;

const canInspectPattern = (pattern: Pattern) =>
  pattern.recognitionStatus === 'success' && pattern.beads.length > 0;

const canDeductPattern = (pattern: Pattern) =>
  canInspectPattern(pattern) && pattern.status !== 'deducted';

const canRollbackPattern = (pattern: Pattern) =>
  canInspectPattern(pattern) && pattern.status === 'deducted';

const patternUnavailableReason = (pattern: Pattern) =>
  pattern.recognitionStatus === 'success'
    ? '该图纸还没有识别到可操作的用量。'
    : `该图纸当前为${recognitionStatusLabel(pattern.recognitionStatus)}，请等待识别成功后再操作。`;

const totalMissingBeads = (shortage: ReturnType<typeof getPatternShortage>) =>
  shortage.reduce((sum, item) => sum + item.missing, 0);

type PatternShortageRows = ReturnType<typeof getPatternShortage>;
type PatternShortagePreviewRow = PatternShortageRows[number] & {
  label: string;
  shortageText: string;
};
type PatternActionPreview = {
  previewRows: Array<{
    key: string;
    label: string;
    current: number;
    required: number;
    next: number;
    missing: number;
    previewText: string;
  }>;
  hiddenRowCount: number;
  hiddenRowText: string;
  requestedTotal: number;
  actualDeductTotal: number;
  remainingTotal: number;
  summaryText: string;
};
type PatternActionDialogData = {
  patternId: string;
  shortage: PatternShortageRows;
  shortagePreviewRows: PatternShortagePreviewRow[];
  shortageCount: number;
  shortageTotal: number;
  shortageSummaryText: string;
  afterRefillText: string;
  afterRefillTotal: number;
  hiddenShortageCount: number;
  hiddenShortageText: string;
  preview: PatternActionPreview;
};

const trimEndingPunctuation = (text: string) =>
  text.replace(/[。；;]+$/u, '');

const formatPatternDeductPreviewNotice = (dialogData: PatternActionDialogData) => {
  const stockText = dialogData.shortageCount ? trimEndingPunctuation(dialogData.shortageSummaryText) : '当前库存满足该图纸';
  return `${dialogData.preview.summaryText}；${stockText}`;
};

type PatternDetailData = {
  patternId: string;
  shortage: PatternShortageRows;
  colorCount: number;
  total: number;
  shortageCount: number;
  missingTotal: number;
  afterRefillTotal: number;
  rows: Array<{
    key: string;
    label: string;
    mard: string;
    coco: string;
    colorHex: string;
    count: number;
    inventoryCount: number;
    missing: number;
    stockText: string;
  }>;
};
type CombinedPatternShortageRow = {
  mard: string;
  coco: string;
  required: number;
  available: number;
  missing: number;
};

const totalPatternBeadRows = (beads: Pattern['beads']) =>
  beads.reduce((sum, bead) => sum + bead.count, 0);

const totalPatternBeads = (pattern: Pattern) =>
  totalPatternBeadRows(pattern.beads);

const totalPatternsBeads = (patterns: Pattern[]) =>
  patterns.reduce((sum, pattern) => sum + totalPatternBeads(pattern), 0);

const codeMatchesSearch = (code: string, search: string, normalize: (value: string) => string) =>
  Boolean(search) && normalize(code).includes(search);

const describeDeltaImpact = (deltas: BeadDelta[]) =>
  `${deltas.length} 色、${deltas.reduce((sum, delta) => sum + Math.abs(delta.delta), 0)} 个拼豆`;

const getPatternRollbackDeltas = (pattern: Pattern) =>
  pattern.deductedDeltas?.length ? pattern.deductedDeltas : pattern.beads.map((bead) => ({ ...bead, delta: bead.count }));

const formatRollbackImpactText = (deltas: BeadDelta[]) =>
  `预计恢复 ${describeDeltaImpact(deltas)}`;

const describeDeductedDeltas = (deltas: BeadDelta[] = []) => {
  if (!deltas.length) {
    return '没有记录扣减明细';
  }
  const previewRows: BeadDelta[] = [];
  let total = 0;
  for (const delta of deltas) {
    total += Math.abs(delta.delta);
    const insertIndex = previewRows.findIndex((item) => compareInventoryByMard(delta, item) < 0);
    if (insertIndex === -1) {
      previewRows.push(delta);
    } else {
      previewRows.splice(insertIndex, 0, delta);
    }
    if (previewRows.length > 2) {
      previewRows.pop();
    }
  }
  const topRows = previewRows.map((delta) => `${displayCode(delta.mard, delta.coco)} 扣 ${Math.abs(delta.delta)}`);
  const hiddenCount = Math.max(0, deltas.length - topRows.length);
  const more = hiddenCount ? `，另有 ${hiddenCount} 色已扣` : '';
  return `已扣 ${total} 个 · ${topRows.join('、')}${more}`;
};

const formatWindowedListSummaryText = (visibleCount: number, totalCount: number, hiddenCount: number, unit: string) =>
  `已显示 ${visibleCount} / ${totalCount} ${unit}${hiddenCount ? `，还有 ${hiddenCount} ${unit}未挂载` : ''}`;

const getEffectiveWindowedVisibleCount = (requestedCount: number, initialCount: number, activeKey: string, resetKey: string) =>
  activeKey === resetKey ? requestedCount : initialCount;

const describeAccountData = (data: AccountData) =>
  `${data.inventory.length} 色、${data.inventory.reduce((sum, item) => sum + item.count, 0)} 个拼豆、${data.patterns.length} 张图纸、${totalPatternsBeads(data.patterns)} 个图纸用量`;

const totalInventoryBeads = (inventory: AccountData['inventory']) =>
  inventory.reduce((sum, item) => sum + item.count, 0);

const buildAccountById = (accounts: AppState['accounts'] = []) => {
  const map = new Map<string, AppState['accounts'][number]>();
  for (const account of accounts) {
    map.set(account.id, account);
  }
  return map;
};

const buildPatternById = (patterns: Pattern[]) => {
  const map = new Map<string, Pattern>();
  for (const pattern of patterns) {
    map.set(pattern.id, pattern);
  }
  return map;
};

const buildInventoryCountMap = (inventory: AccountData['inventory']) =>
  inventory.reduce<Map<string, number>>((map, item) => {
    const key = `${normalizeMardCode(item.mard)}::${normalizeCocoCode(item.coco)}`;
    if (!map.has(key)) {
      map.set(key, item.count);
    }
    return map;
  }, new Map());

const getMappedInventoryCount = (inventoryMap: Map<string, number>, bead: Pick<AccountData['inventory'][number], 'mard' | 'coco'>) =>
  inventoryMap.get(`${normalizeMardCode(bead.mard)}::${normalizeCocoCode(bead.coco)}`) ?? 0;

const hasPatternShortageFromMap = (inventoryMap: Map<string, number>, pattern: Pattern) =>
  pattern.beads.some((bead) => getMappedInventoryCount(inventoryMap, bead) < bead.count);

const getPatternShortageFromMap = (inventoryMap: Map<string, number>, beads: Pattern['beads']) =>
  sortPatternBeadsByMard(beads)
    .map((bead) => {
      const available = getMappedInventoryCount(inventoryMap, bead);
      return {
        bead,
        available,
        missing: Math.max(0, bead.count - available),
      };
    })
    .filter((item) => item.missing > 0);

const summarizePatternCardFromMap = (pattern: Pattern, inventoryMap: Map<string, number>) => {
  let beadTotal = 0;
  let shortageCount = 0;
  let missingTotal = 0;
  let firstShortage: { bead: Pattern['beads'][number]; missing: number } | null = null;
  for (const bead of pattern.beads) {
    beadTotal += bead.count;
    const missing = Math.max(0, bead.count - getMappedInventoryCount(inventoryMap, bead));
    if (missing > 0) {
      shortageCount += 1;
      missingTotal += missing;
      if (!firstShortage || compareMardCode(bead.mard, firstShortage.bead.mard) < 0) {
        firstShortage = { bead, missing };
      }
    }
  }
  return { beadTotal, shortageCount, missingTotal, firstShortage };
};

const buildQueryPatternDemand = (
  patterns: Pattern[],
  queryColor: { mard: string; coco: string },
  queryInventoryCount: number,
) => {
  const previewRows: Array<{ id: string; name: string; required: number; missing: number; demandText: string }> = [];
  let totalRequired = 0;
  let patternCount = 0;
  let shortagePatternCount = 0;
  for (const pattern of patterns) {
    if (!canDeductPattern(pattern)) {
      continue;
    }
    const bead = pattern.beads.find((item) =>
      normalizeMardCode(item.mard) === queryColor.mard ||
      normalizeCocoCode(item.coco) === queryColor.coco,
    );
    if (!bead) {
      continue;
    }
    patternCount += 1;
    const missing = Math.max(0, bead.count - queryInventoryCount);
    totalRequired += bead.count;
    if (missing > 0) {
      shortagePatternCount += 1;
    }
    const row = {
      id: pattern.id,
      name: pattern.name,
      required: bead.count,
      missing,
      demandText: `${pattern.name} 需 ${bead.count} 个 · ${missing ? `单张缺 ${missing}` : '单张充足'}`,
    };
    const insertIndex = previewRows.findIndex((item) =>
      missing > item.missing ||
      (missing === item.missing && bead.count > item.required) ||
      (missing === item.missing && bead.count === item.required && pattern.name.localeCompare(item.name) < 0),
    );
    if (insertIndex === -1) {
      previewRows.push(row);
    } else {
      previewRows.splice(insertIndex, 0, row);
    }
    if (previewRows.length > queryPatternDemandPreviewLimit) {
      previewRows.length = queryPatternDemandPreviewLimit;
    }
  }
  const combinedMissing = Math.max(0, totalRequired - queryInventoryCount);
  const hiddenPatternCount = Math.max(0, patternCount - previewRows.length);
  return {
    previewRows,
    patternCount,
    totalRequired,
    demandSummaryText: patternCount
      ? `${patternCount} 张未扣减图纸共需 ${totalRequired} 个`
      : '当前未被未扣减图纸使用',
    combinedMissing,
    shortagePatternCount,
    demandStatusText: combinedMissing
      ? `按全部制作还缺 ${combinedMissing} 个${shortagePatternCount ? ` · ${shortagePatternCount} 张单独制作会缺` : ''}`
      : '按全部制作库存充足',
    hiddenPatternCount,
    hiddenPatternText: hiddenPatternCount
      ? `还有 ${hiddenPatternCount} 张相关图纸未展开，补图纸会按全部需求填入。`
      : '',
  };
};

const buildFilteredPatternCombinedShortage = (
  patterns: Pattern[],
  inventoryMap: Map<string, number>,
  totalBeads: number,
) => {
  const demand = new Map<string, { mard: string; coco: string; required: number }>();
  let activePatternCount = 0;
  for (const pattern of patterns) {
    if (!canDeductPattern(pattern)) {
      continue;
    }
    activePatternCount += 1;
    for (const bead of pattern.beads) {
      const key = `${normalizeMardCode(bead.mard)}::${normalizeCocoCode(bead.coco)}`;
      const current = demand.get(key);
      if (current) {
        current.required += bead.count;
        continue;
      }
      demand.set(key, {
        mard: bead.mard,
        coco: bead.coco,
        required: bead.count,
      });
    }
  }

  let colorCount = 0;
  let missingTotal = 0;
  let first: CombinedPatternShortageRow | undefined;
  for (const item of demand.values()) {
    const available = getMappedInventoryCount(inventoryMap, item);
    const missing = Math.max(0, item.required - available);
    if (missing <= 0) {
      continue;
    }
    const row = {
      ...item,
      available,
      missing,
    };
    colorCount += 1;
    missingTotal += missing;
    if (!first || row.missing > first.missing || (row.missing === first.missing && compareInventoryByMard(row, first) < 0)) {
      first = row;
    }
  }
  return {
    activePatternCount,
    colorCount,
    missingTotal,
    afterRefillTotal: totalBeads + missingTotal,
    first,
  };
};

const buildFilteredPatternSummary = (
  patterns: Pattern[],
  filter: PatternFilter,
  inventoryMap: Map<string, number>,
  searchTerm: string,
  normalizedNameSearch: string,
  normalizedMardSearch: string,
  normalizedCocoSearch: string,
) => {
  const hasSearch = Boolean(normalizedNameSearch || normalizedMardSearch || normalizedCocoSearch);
  const filtered: Pattern[] = [];
  let total = 0;
  let firstCocoMatch = '';
  let firstMardMatch = '';
  for (const pattern of patterns) {
    if (!patternMatchesFilterFromMap(pattern, filter, inventoryMap)) {
      continue;
    }
    const nameMatches = hasSearch && pattern.name.toLowerCase().includes(normalizedNameSearch);
    let patternTotal = 0;
    let beadMatches = false;
    for (const bead of pattern.beads) {
      patternTotal += bead.count;
      const mardMatches = codeMatchesSearch(bead.mard, normalizedMardSearch, normalizeMardCode);
      const cocoMatches = codeMatchesSearch(bead.coco, normalizedCocoSearch, normalizeCocoCode);
      if (cocoMatches && !firstCocoMatch) {
        firstCocoMatch = bead.coco;
      }
      if (mardMatches && !firstMardMatch) {
        firstMardMatch = bead.mard;
      }
      beadMatches ||= mardMatches || cocoMatches;
    }
    if (hasSearch && !nameMatches && !beadMatches) {
      continue;
    }
    filtered.push(pattern);
    total += patternTotal;
  }
  return {
    patterns: filtered,
    total,
    searchLabel: hasSearch ? firstCocoMatch || firstMardMatch || searchTerm : '',
  };
};

const buildPatternActionDialogDataResponsive = async (
  pattern: Pattern,
  inventoryMap: Map<string, number>,
  totalBeads: number,
): Promise<PatternActionDialogData> => {
  const sortedBeads = sortPatternBeadsByMard(pattern.beads);
  const previewRows: PatternActionPreview['previewRows'] = [];
  const shortage: PatternShortageRows = [];
  const shortagePreviewRows: PatternShortagePreviewRow[] = [];
  let requestedTotal = 0;
  let actualDeductTotal = 0;
  let shortageTotal = 0;
  for (let index = 0; index < sortedBeads.length; index += 1) {
    if (index > 0 && index % patternListTaskYieldInterval === 0) {
      await waitForPatternListTaskYield();
    }
    const bead = sortedBeads[index];
    const current = getMappedInventoryCount(inventoryMap, bead);
    const next = Math.max(0, current - bead.count);
    const missing = Math.max(0, bead.count - current);
    if (previewRows.length < patternActionPreviewLimit) {
      const label = displayCode(bead.mard, bead.coco);
      previewRows.push({
        key: bead.key,
        label,
        current,
        required: bead.count,
        next,
        missing,
        previewText: `${label} 当前 ${current} · 需 ${bead.count} · 扣后 ${next}`,
      });
    }
    requestedTotal += bead.count;
    actualDeductTotal += current - next;
    if (missing > 0) {
      const shortageRow = { bead, available: current, missing };
      shortage.push(shortageRow);
      if (shortagePreviewRows.length < patternActionShortagePreviewLimit) {
        const label = displayCode(bead.mard, bead.coco);
        shortagePreviewRows.push({
          ...shortageRow,
          label,
          shortageText: `${label} 缺 ${missing}`,
        });
      }
      shortageTotal += missing;
    }
  }
  await waitForPatternListTaskYield();
  const hiddenRowCount = Math.max(0, sortedBeads.length - previewRows.length);
  const hiddenShortageCount = Math.max(0, shortage.length - shortagePreviewRows.length);
  const remainingTotal = Math.max(0, totalBeads - actualDeductTotal);
  return {
    patternId: pattern.id,
    shortage,
    shortagePreviewRows,
    shortageCount: shortage.length,
    shortageTotal,
    shortageSummaryText: `库存不足 ${shortage.length} 种 · 共缺 ${shortageTotal} 个，可强制扣减到 0。`,
    afterRefillText: `补齐后当前账号库存 ${totalBeads + shortageTotal} 个。`,
    afterRefillTotal: totalBeads + shortageTotal,
    hiddenShortageCount,
    hiddenShortageText: hiddenShortageCount
      ? `还有 ${hiddenShortageCount} 种缺口未展开，补齐缺口按钮会一并填入。`
      : '',
    preview: {
      previewRows,
      hiddenRowCount,
      hiddenRowText: hiddenRowCount
        ? `还有 ${hiddenRowCount} 种颜色未展开，确认后会一并扣减。`
        : '',
      requestedTotal,
      actualDeductTotal,
      remainingTotal,
      summaryText: `将扣减 ${requestedTotal} 个 · 实扣 ${actualDeductTotal} 个 · 扣后库存 ${remainingTotal} 个`,
    },
  };
};

const buildPatternDetailDataResponsive = async (
  pattern: Pattern,
  inventoryMap: Map<string, number>,
  totalBeads: number,
): Promise<PatternDetailData> => {
  const sortedBeads = sortPatternBeadsByMard(pattern.beads);
  const rows: PatternDetailData['rows'] = [];
  const shortage: PatternShortageRows = [];
  let total = 0;
  let missingTotal = 0;
  for (let index = 0; index < sortedBeads.length; index += 1) {
    if (index > 0 && index % patternListTaskYieldInterval === 0) {
      await waitForPatternListTaskYield();
    }
    const bead = sortedBeads[index];
    const inventoryCount = getMappedInventoryCount(inventoryMap, bead);
    const missing = Math.max(0, bead.count - inventoryCount);
    const label = displayCode(bead.mard, bead.coco);
    total += bead.count;
    rows.push({
      key: bead.key,
      label,
      mard: bead.mard,
      coco: bead.coco,
      colorHex: bead.colorHex,
      count: bead.count,
      inventoryCount,
      missing,
      stockText: `库存 ${inventoryCount} · ${missing ? `缺 ${missing}` : '充足'}`,

    });
    if (missing > 0) {
      shortage.push({ bead, available: inventoryCount, missing });
      missingTotal += missing;
    }
  }
  await waitForPatternListTaskYield();
  return {
    patternId: pattern.id,
    shortage,
    colorCount: rows.length,
    total,
    shortageCount: shortage.length,
    missingTotal,
    afterRefillTotal: totalBeads + missingTotal,
    rows: rows.sort((a, b) => Number(b.missing > 0) - Number(a.missing > 0)),
  };
};

const summarizePatternTotalsFromMap = (pattern: Pattern, inventoryMap: Map<string, number>) => {
  let beadTotal = 0;
  let hasShortage = false;
  for (const bead of pattern.beads) {
    beadTotal += bead.count;
    hasShortage ||= getMappedInventoryCount(inventoryMap, bead) < bead.count;
  }
  return { beadTotal, hasShortage };
};

const summarizePatternsFromMap = (patterns: Pattern[], inventoryMap: Map<string, number>) =>
  patterns.reduce(
    (summary, pattern) => {
      const patternTotals = summarizePatternTotalsFromMap(pattern, inventoryMap);
      summary.beadTotal += patternTotals.beadTotal;
      if (pattern.status === 'deducted') {
        summary.deducted += 1;
      }
      if (canDeductPattern(pattern)) {
        if (patternTotals.hasShortage) {
          summary.shortage += 1;
        } else {
          summary.ready += 1;
        }
      }
      return summary;
    },
    { beadTotal: 0, ready: 0, shortage: 0, deducted: 0 },
  );

const summarizePatterns = (patterns: Pattern[], inventory: AccountData['inventory']) =>
  summarizePatternsFromMap(patterns, buildInventoryCountMap(inventory));

const formatSignedCount = (value: number) =>
  `${value >= 0 ? '+' : ''}${value}`;

const isZeroFloorProtectedDelta = (requestedDelta: number, current: number, next: number) =>
  requestedDelta < 0 && next === 0 && next - current !== requestedDelta;

const describePreviewImpact = (requestedDelta: number, current: number, next: number) => {
  const actualDelta = next - current;
  const actualText = actualDelta === requestedDelta ? '' : ` · 实际 ${formatSignedCount(actualDelta)}`;
  const floorText = isZeroFloorProtectedDelta(requestedDelta, current, next) ? ' · 扣到 0' : '';
  return `${formatSignedCount(requestedDelta)}${actualText} → ${next}${floorText}`;
};

const describeZeroFloorProtectedCount = (count: number) =>
  count ? `其中 ${count} 色会扣到 0。` : '';
const formatNamedPatternList = (names: string[], visibleLimit = 3) => {
  const visibleNames = names.slice(0, visibleLimit);
  const hiddenCount = Math.max(0, names.length - visibleNames.length);
  return `${visibleNames.join('、')}${hiddenCount ? ` 等 ${hiddenCount} 张` : ''}`;
};
const sortPatternNames = (names: string[]) =>
  [...names].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'));

const patternMatchesFilterFromMap = (pattern: Pattern, filter: PatternFilter, inventoryMap: Map<string, number>) => {
  if (filter === 'all') {
    return true;
  }
  if (filter === 'deducted') {
    return pattern.status === 'deducted';
  }
  if (filter === 'attention') {
    return pattern.recognitionStatus !== 'success' || pattern.beads.length === 0;
  }
  if (!canDeductPattern(pattern)) {
    return false;
  }
  const hasShortage = hasPatternShortageFromMap(inventoryMap, pattern);
  return filter === 'shortage' ? hasShortage : !hasShortage;
};

const summarizePatternFilterCountsFromMap = (patterns: Pattern[], inventoryMap: Map<string, number>) => {
  const counts: Record<PatternFilter, number> = {
    all: patterns.length,
    ready: 0,
    shortage: 0,
    deducted: 0,
    attention: 0,
  };
  for (const pattern of patterns) {
    if (pattern.status === 'deducted') {
      counts.deducted += 1;
    }
    if (pattern.recognitionStatus !== 'success' || pattern.beads.length === 0) {
      counts.attention += 1;
    }
    if (!canDeductPattern(pattern)) {
      continue;
    }
    if (hasPatternShortageFromMap(inventoryMap, pattern)) {
      counts.shortage += 1;
    } else {
      counts.ready += 1;
    }
  }
  return counts;
};

const inventoryMatchesFilter = (count: number, filter: InventoryFilter, lowStockTarget = defaultLowStockTarget) => {
  if (filter === 'empty') {
    return count <= 0;
  }
  if (filter === 'low') {
    return count > 0 && count <= lowStockTarget;
  }
  if (filter === 'enough') {
    return count > lowStockTarget;
  }
  return true;
};

const summarizeInventory = (inventory: AccountData['inventory'], lowStockTarget: number) => {
  const summary = {
    totalBeads: 0,
    lowStockTotal: 0,
    lowStockReplenishTotal: 0,
    hiddenLowStockCount: 0,
    lowStockSummaryText: '全部充足',
    lowStockReplenishText: '',
    hiddenLowStockText: '',
    lowStockEmptyText: `暂无 ${lowStockTarget} 个及以下的颜色。`,
    lowStockItems: [] as LowStockPreviewRow[],
    lowStockReplenishRows: [] as AccountData['inventory'],
    filterCounts: {
      all: inventory.length,
      empty: 0,
      low: 0,
      enough: 0,
    } as Record<InventoryFilter, number>,
  };

  inventory.forEach((item) => {
    summary.totalBeads += item.count;
    if (inventoryMatchesFilter(item.count, 'empty', lowStockTarget)) {
      summary.filterCounts.empty += 1;
    } else if (inventoryMatchesFilter(item.count, 'low', lowStockTarget)) {
      summary.filterCounts.low += 1;
    } else {
      summary.filterCounts.enough += 1;
    }
    if (item.count <= lowStockTarget) {
      summary.lowStockTotal += 1;
      summary.lowStockReplenishTotal += Math.max(0, lowStockTarget - item.count);
      const lowStockRow = {
        ...item,
        codeLabel: displayCode(item.mard, item.coco),
        countText: item.count < lowStockTarget
          ? `当前 ${item.count} · 需补 ${lowStockTarget - item.count}`
          : `当前 ${item.count} · 阈值内 · 无需补`,
      };
      const insertIndex = summary.lowStockItems.findIndex((current) =>
        lowStockRow.count < current.count || (lowStockRow.count === current.count && compareInventoryByMard(lowStockRow, current) < 0),
      );
      if (insertIndex === -1) {
        summary.lowStockItems.push(lowStockRow);
      } else {
        summary.lowStockItems.splice(insertIndex, 0, lowStockRow);
      }
      if (summary.lowStockItems.length > lowStockPreviewLimit) {
        summary.lowStockItems.length = lowStockPreviewLimit;
      }
      if (item.count < lowStockTarget) {
        summary.lowStockReplenishRows.push(item);
      }
    }
  });

  summary.lowStockReplenishRows = summary.lowStockReplenishRows
    .sort((left, right) => left.count - right.count || compareInventoryByMard(left, right));
  summary.hiddenLowStockCount = Math.max(0, summary.lowStockTotal - summary.lowStockItems.length);
  summary.lowStockSummaryText = summary.lowStockTotal ? `${summary.lowStockTotal} 色 ≤ ${lowStockTarget} 个` : '全部充足';
  summary.lowStockReplenishText = summary.lowStockTotal
    ? summary.lowStockReplenishTotal > 0
      ? `补到 ${lowStockTarget} 个还需 ${summary.lowStockReplenishTotal} 个，补齐后当前账号库存 ${summary.totalBeads + summary.lowStockReplenishTotal} 个。`
      : '预警阈值内颜色均已达到补货目标，无需补货。'
    : '';
  summary.hiddenLowStockText = summary.hiddenLowStockCount
    ? `还有 ${summary.hiddenLowStockCount} 色低库存未展开，补货按钮会一并填入。`
    : '';
  return summary;
};

const buildFilteredInventorySummary = (
  inventory: AccountData['inventory'],
  filter: InventoryFilter,
  lowStockTarget: number,
  normalizedMardSearch: string,
  normalizedCocoSearch: string,
) => {
  const hasSearch = Boolean(normalizedMardSearch || normalizedCocoSearch);
  const items: AccountData['inventory'] = [];
  let total = 0;
  let firstCocoMatch = '';
  let firstMardMatch = '';
  for (const item of inventory) {
    if (!inventoryMatchesFilter(item.count, filter, lowStockTarget)) {
      continue;
    }
    const mardMatches = codeMatchesSearch(item.mard, normalizedMardSearch, normalizeMardCode);
    const cocoMatches = codeMatchesSearch(item.coco, normalizedCocoSearch, normalizeCocoCode);
    if (hasSearch && !mardMatches && !cocoMatches) {
      continue;
    }
    items.push(item);
    total += item.count;
    if (!firstCocoMatch && cocoMatches) {
      firstCocoMatch = item.coco;
    }
    if (!firstMardMatch && mardMatches) {
      firstMardMatch = item.mard;
    }
  }
  return {
    items,
    total,
    searchLabel: hasSearch
      ? firstCocoMatch || firstMardMatch || (normalizedCocoSearch || normalizedMardSearch)
      : '',
  };
};

const summarizeAccountCardData = (data: AccountData, lowStockTarget: number) => {
  const inventoryCountMap = new Map<string, number>();
  const inventorySummary = { totalBeads: 0, lowStockCount: 0, lowStockReplenish: 0 };
  for (const item of data.inventory) {
    inventorySummary.totalBeads += item.count;
    if (item.count <= lowStockTarget) {
      inventorySummary.lowStockCount += 1;
      inventorySummary.lowStockReplenish += Math.max(0, lowStockTarget - item.count);
    }
    const key = `${normalizeMardCode(item.mard)}::${normalizeCocoCode(item.coco)}`;
    if (!inventoryCountMap.has(key)) {
      inventoryCountMap.set(key, item.count);
    }
  }
  const patternSummary = summarizePatternsFromMap(data.patterns, inventoryCountMap);
  return {
    totalBeads: inventorySummary.totalBeads,
    lowStock: {
      count: inventorySummary.lowStockCount,
      replenish: inventorySummary.lowStockReplenish,
    },
    patternSummary,
  };
};

const formatAccountDeleteDataLossText = (
  data: AccountData,
  summary: ReturnType<typeof summarizeAccountCardData>,
) =>
  `将删除 ${data.inventory.length} 色库存、${summary.totalBeads} 个拼豆、${data.patterns.length} 张图纸和 ${summary.patternSummary.beadTotal} 个图纸用量。`;

const formatAccountDeletedDataLossText = (
  data: AccountData,
  summary: ReturnType<typeof summarizeAccountCardData>,
) =>
  `已删除 ${data.inventory.length} 色库存、${summary.totalBeads} 个拼豆、${data.patterns.length} 张图纸和 ${summary.patternSummary.beadTotal} 个图纸用量。`;

const describeAccountSearchMatch = (
  accountName: string,
  accountData: AccountData,
  normalizedNameSearch: string,
  normalizedMardSearch: string,
  normalizedCocoSearch: string,
) => {
  const hasSearch = Boolean(normalizedNameSearch || normalizedMardSearch || normalizedCocoSearch);
  if (!hasSearch) {
    return '';
  }
  const matches: string[] = [];
  if (normalizedNameSearch && accountName.toLowerCase().includes(normalizedNameSearch)) {
    matches.push(`账号名 ${accountName}`);
  }
  const matchedInventory = (normalizedMardSearch || normalizedCocoSearch)
    ? accountData.inventory.find((item) => (
      codeMatchesSearch(item.mard, normalizedMardSearch, normalizeMardCode) ||
      codeMatchesSearch(item.coco, normalizedCocoSearch, normalizeCocoCode)
    ))
    : undefined;
  if (matchedInventory) {
    matches.push(`库存 ${displayCode(matchedInventory.mard, matchedInventory.coco)}`);
  }
  if (matches.length < 2) {
    const matchedPatternName = normalizedNameSearch
      ? accountData.patterns.find((pattern) => pattern.name.toLowerCase().includes(normalizedNameSearch))
      : undefined;
    if (matchedPatternName) {
      matches.push(`图纸 ${matchedPatternName.name}`);
    }
  }
  if (matches.length < 2 && (normalizedMardSearch || normalizedCocoSearch)) {
    for (const pattern of accountData.patterns) {
      const matchedPatternBead = pattern.beads.find((bead) => (
        codeMatchesSearch(bead.mard, normalizedMardSearch, normalizeMardCode) ||
        codeMatchesSearch(bead.coco, normalizedCocoSearch, normalizeCocoCode)
      ));
      if (matchedPatternBead) {
        matches.push(`图纸用色 ${displayCode(matchedPatternBead.mard, matchedPatternBead.coco)} · ${pattern.name}`);
        break;
      }
    }
  }
  return matches.length ? `匹配：${matches.slice(0, 2).join(' · ')}` : '';
};

const buildFilteredAccountRows = (
  state: AppState | null,
  normalizedNameSearch: string,
  normalizedMardSearch: string,
  normalizedCocoSearch: string,
) => {
  if (!state) {
    return [];
  }
  const hasSearch = Boolean(normalizedNameSearch || normalizedMardSearch || normalizedCocoSearch);
  const rows: Array<{ account: AppState['accounts'][number]; searchMatchText: string }> = [];
  for (const account of state.accounts) {
    const accountData = state.dataByAccount[account.id] ?? emptyAccountData();
    const searchMatchText = hasSearch
      ? describeAccountSearchMatch(
        account.name,
        accountData,
        normalizedNameSearch,
        normalizedMardSearch,
        normalizedCocoSearch,
      )
      : '';
    if (hasSearch && !searchMatchText) {
      continue;
    }
    rows.push({ account, searchMatchText });
  }
  return rows;
};

const describePatternSearchMatch = (
  pattern: Pattern,
  normalizedNameSearch: string,
  normalizedMardSearch: string,
  normalizedCocoSearch: string,
) => {
  const hasSearch = Boolean(normalizedNameSearch || normalizedMardSearch || normalizedCocoSearch);
  if (!hasSearch) {
    return '';
  }
  const matches: string[] = [];
  if (normalizedNameSearch && pattern.name.toLowerCase().includes(normalizedNameSearch)) {
    matches.push(`图纸名 ${pattern.name}`);
  }
  const matchedBead = (normalizedMardSearch || normalizedCocoSearch)
    ? pattern.beads.find((bead) => (
      codeMatchesSearch(bead.mard, normalizedMardSearch, normalizeMardCode) ||
      codeMatchesSearch(bead.coco, normalizedCocoSearch, normalizeCocoCode)
    ))
    : undefined;
  if (matchedBead) {
    matches.push(`色号 ${displayCode(matchedBead.mard, matchedBead.coco)}`);
  }
  return matches.length ? `匹配：${matches.slice(0, 2).join(' · ')}` : '';
};

const describeInventorySearchMatch = (
  item: AccountData['inventory'][number],
  normalizedMardSearch: string,
  normalizedCocoSearch: string,
) => {
  const matches: string[] = [];
  const mard = normalizeMardCode(item.mard);
  const coco = normalizeCocoCode(item.coco);
  if (normalizedMardSearch && mard.includes(normalizedMardSearch)) {
    matches.push(`MARD ${mard}`);
  }
  if (normalizedCocoSearch && coco.includes(normalizedCocoSearch)) {
    matches.push(`COCO ${coco}`);
  }
  return matches.length ? `匹配：${matches.join(' · ')}` : '';
};

const looksLikeAmount = (value: string) =>
  /^[-+]?(?:\d+|\d*\.\d+)$/.test(value.trim());

const buildSingleCodeDelta = (code: string, amount: number) => {
  if (findPaletteColorByMard(code)) {
    return buildBeadDelta(code, '', amount);
  }
  if (findPaletteColorByCoco(code)) {
    return buildBeadDelta('', code, amount);
  }
  return null;
};

const parseBatchLine = (line: string, sharedAmount: number | null) => {
  const parts = line.split(/[,\s]+/).filter(Boolean);
  const [first = '', second = '', third = ''] = parts;
  if (!first) {
    return null;
  }
  if (sharedAmount !== null) {
    return !second || looksLikeAmount(second)
      ? buildSingleCodeDelta(first, sharedAmount)
      : buildBeadDelta(first, second, sharedAmount);
  }
  if (!second) {
    return null;
  }
  if (looksLikeAmount(second)) {
    return buildSingleCodeDelta(first, Number(second));
  }
  if (!third) {
    return null;
  }
  return buildBeadDelta(first, second, Number(third));
};

const iterateBatchInputLines = function* (codes: string) {
  let start = 0;
  while (start <= codes.length) {
    const lineEnd = codes.indexOf('\n', start);
    const end = lineEnd === -1 ? codes.length : lineEnd;
    const line = codes.slice(start, end).trim();
    if (line) {
      yield line;
    }
    if (lineEnd === -1) {
      break;
    }
    start = lineEnd + 1;
  }
};
const batchPreviewLineLimit = 300;
const collectBatchPreviewLines = (codes: string) => {
  const previewLines: string[] = [];
  let hasMoreLines = false;
  for (const line of iterateBatchInputLines(codes)) {
    if (previewLines.length < batchPreviewLineLimit) {
      previewLines.push(line);
    } else {
      hasMoreLines = true;
      break;
    }
  }
  return { previewLines, hasMoreLines };
};
const describeBatchDraftInput = (hasCodes: boolean, hasSharedAmount: boolean) => {
  if (hasCodes && hasSharedAmount) {
    return '批量颜色和共享数量草稿';
  }
  if (hasCodes) {
    return '批量颜色草稿';
  }
  if (hasSharedAmount) {
    return '共享数量草稿';
  }
  return '批量输入草稿';
};
const describeSingleEditDraftInput = (hasColor: boolean, hasAmount: boolean) => {
  if (hasColor && hasAmount) {
    return '单色颜色和数量草稿';
  }
  if (hasColor) {
    return '单色颜色草稿';
  }
  if (hasAmount) {
    return '单色数量草稿';
  }
  return '单色编辑草稿';
};
const describeSingleEditInvalidReason = (mard: string, coco: string, amountText: string) => {
  const hasColorInput = Boolean(mard || coco);
  const matchedColor = findPaletteColorByMard(mard) ?? findPaletteColorByCoco(coco);
  if (!hasColorInput) {
    return '请先填写或选择有效的 MARD/COCO 色号。';
  }
  if (!matchedColor) {
    return '当前色号未匹配色卡，请选择有效的 MARD 或 COCO。';
  }
  if (!amountText) {
    return '请填写非 0 整数数量。';
  }
  return '数量需为非 0 整数，不能是小数、0 或文本。';
};
const describeQueryDraftInput = (hasMard: boolean, hasCoco: boolean) => {
  if (hasMard && hasCoco) {
    return '查询 MARD/COCO 草稿';
  }
  if (hasMard) {
    return '查询 MARD 草稿';
  }
  if (hasCoco) {
    return '查询 COCO 草稿';
  }
  return '查询颜色草稿';
};
const describeBatchIgnoredReason = (invalidSharedAmount: boolean) =>
  invalidSharedAmount
    ? '共享数量无效，预览行暂不应用'
    : '色号需匹配色卡，数量需为非 0 整数';
const buildBatchPreview = (codes: string, sharedAmountText: string): BatchPreview => {
  const sharedAmountValue = sharedAmountText.trim();
  const sharedAmount = sharedAmountValue ? Number(sharedAmountValue) : null;
  const { previewLines, hasMoreLines } = collectBatchPreviewLines(codes);
  if (
    sharedAmount !== null &&
    (!Number.isFinite(sharedAmount) || !Number.isInteger(sharedAmount) || sharedAmount === 0)
  ) {
    return {
      deltas: [],
      ignored: previewLines.length,
      firstIgnoredLine: previewLines[0] ?? '',
      invalidSharedAmount: true,
      hasMoreLines,
    };
  }
  return previewLines.reduce<BatchPreview>((preview, line) => {
    const delta = parseBatchLine(line, sharedAmount);
    if (delta) {
      preview.deltas.push(delta);
    } else {
      preview.ignored += 1;
      if (!preview.firstIgnoredLine) {
        preview.firstIgnoredLine = line;
      }
    }
    return preview;
  }, {
    deltas: [],
    ignored: 0,
    firstIgnoredLine: '',
    invalidSharedAmount: false,
    hasMoreLines,
  });
};
const batchApplyParseYieldInterval = 200;
const waitForBatchApplyParseYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const buildBatchPreviewResponsive = async (codes: string, sharedAmountText: string): Promise<BatchPreview> => {
  const sharedAmountValue = sharedAmountText.trim();
  const sharedAmount = sharedAmountValue ? Number(sharedAmountValue) : null;
  if (
    sharedAmount !== null &&
    (!Number.isFinite(sharedAmount) || !Number.isInteger(sharedAmount) || sharedAmount === 0)
  ) {
    let ignored = 0;
    let firstIgnoredLine = '';
    for (const line of iterateBatchInputLines(codes)) {
      if (ignored > 0 && ignored % batchApplyParseYieldInterval === 0) {
        await waitForBatchApplyParseYield();
      }
      ignored += 1;
      if (!firstIgnoredLine) {
        firstIgnoredLine = line;
      }
    }
    await waitForBatchApplyParseYield();
    return {
      deltas: [],
      ignored,
      firstIgnoredLine,
      invalidSharedAmount: true,
      hasMoreLines: false,
    };
  }
  const preview: BatchPreview = {
    deltas: [],
    ignored: 0,
    firstIgnoredLine: '',
    invalidSharedAmount: false,
    hasMoreLines: false,
  };
  let processedLineCount = 0;
  for (const line of iterateBatchInputLines(codes)) {
    if (processedLineCount > 0 && processedLineCount % batchApplyParseYieldInterval === 0) {
      await waitForBatchApplyParseYield();
    }
    const delta = parseBatchLine(line, sharedAmount);
    if (delta) {
      preview.deltas.push(delta);
    } else {
      preview.ignored += 1;
      if (!preview.firstIgnoredLine) {
        preview.firstIgnoredLine = line;
      }
    }
    processedLineCount += 1;
  }
  await waitForBatchApplyParseYield();
  return preview;
};

const hexToRgb = (hex?: string) => {
  const normalized = hex?.replace('#', '') ?? '';
  if (!/^[0-9A-Fa-f]{6}$/.test(normalized)) {
    return null;
  }
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
};

const readableTextColor = (hex?: string) => {
  const rgb = hexToRgb(hex);
  if (!rgb) {
    return '#1C242C';
  }
  const luminance = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
  return luminance > 120 ? '#1C242C' : '#FFFFFF';
};

const uniqueSorted = (values: string[], compare: (a: string, b: string) => number = (a, b) => a.localeCompare(b)) =>
  Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).sort(compare);

const isWeb = Platform.OS === 'web';

const loadFileTools = () => import('./src/lib/files');
const loadPatternStorageTools = () => import('./src/lib/storage');
const loadRecognitionTools = () => import('./src/lib/patternRecognition');
const loadDocumentPicker = () => import('expo-document-picker');
const loadImagePicker = () => import('expo-image-picker');
const fileSelectionMissingAssetMessages: Record<string, string> = {
  'Excel 导入': 'Excel 导入未返回可读取的文件；没有解析或保存增删记录，当前账号库存、图纸、账号数据和页面草稿均未改变，可重新选择 Excel 文件。',
  '图纸导入': '图纸导入未返回可读取的图片；没有新增图纸、识别图片或扣减库存，图纸名称草稿和搜索筛选已保留，可重新选择图片。',
  '完整备份导入': '完整备份导入未返回可读取的备份文件；没有合并库存、图纸或账号数据，当前账号和页面草稿均未改变，可重新选择备份文件。',
};
const formatMissingPickedAssetMessage = (target: string) =>
  fileSelectionMissingAssetMessages[target] ?? `${target}未返回可读取的文件；本次操作已停止，库存、图纸、账号数据和页面草稿均未改变，可重新选择文件。`;
const firstPickedAsset = (assets: PickedAsset[] | null | undefined, target: string): PickedAsset & { uri: string } => {
  const asset = assets?.[0];
  if (!asset?.uri) {
    throw new Error(formatMissingPickedAssetMessage(target));
  }
  return { ...asset, uri: asset.uri };
};
const waitForUiPaint = () =>
  new Promise<void>((resolve) => {
    const resolveAfterPaint = () => setTimeout(resolve, 0);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(resolveAfterPaint));
      return;
    }
    resolveAfterPaint();
  });
const patternListTaskYieldInterval = 200;
const waitForPatternListTaskYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const replacePatternByIdResponsive = async (
  patterns: Pattern[],
  patternId: string,
  updater: (pattern: Pattern) => Pattern,
) => {
  const nextPatterns: Pattern[] = [];
  for (let index = 0; index < patterns.length; index += 1) {
    if (index > 0 && index % patternListTaskYieldInterval === 0) {
      await waitForPatternListTaskYield();
    }
    const pattern = patterns[index];
    nextPatterns.push(pattern.id === patternId ? updater(pattern) : pattern);
  }
  return nextPatterns;
};
const removePatternByIdResponsive = async (patterns: Pattern[], patternId: string) => {
  const nextPatterns: Pattern[] = [];
  for (let index = 0; index < patterns.length; index += 1) {
    if (index > 0 && index % patternListTaskYieldInterval === 0) {
      await waitForPatternListTaskYield();
    }
    const pattern = patterns[index];
    if (pattern.id !== patternId) {
      nextPatterns.push(pattern);
    }
  }
  return nextPatterns;
};
const buildPatternShortageBatchInputResponsive = async (shortage: PatternShortageRows) => {
  const lines: string[] = [];
  let shortageTotal = 0;
  for (let index = 0; index < shortage.length; index += 1) {
    if (index > 0 && index % patternListTaskYieldInterval === 0) {
      await waitForPatternListTaskYield();
    }
    const item = shortage[index];
    lines.push(`${item.bead.mard} ${item.bead.coco} ${item.missing}`);
    shortageTotal += item.missing;
  }
  await waitForPatternListTaskYield();
  return {
    batchCodes: lines.join('\n'),
    shortageTotal,
  };
};
const buildCollectionBatchInputResponsive = async (colors: typeof COLOR_COLLECTIONS[number]['colors']) => {
  const lines: string[] = [];
  for (let index = 0; index < colors.length; index += 1) {
    if (index > 0 && index % patternListTaskYieldInterval === 0) {
      await waitForPatternListTaskYield();
    }
    const item = colors[index];
    lines.push(`${item.mard} ${item.coco}`);
  }
  await waitForPatternListTaskYield();
  return lines.join('\n');
};
const buildLowStockBatchInputResponsive = async (rows: AccountData['inventory'], target: number) => {
  const lines: string[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    if (index > 0 && index % patternListTaskYieldInterval === 0) {
      await waitForPatternListTaskYield();
    }
    const item = rows[index];
    lines.push(`${item.mard} ${item.coco} ${target - item.count}`);
  }
  await waitForPatternListTaskYield();
  return lines.join('\n');
};
const buildCombinedPatternShortageBatchInputResponsive = async (
  patterns: Pattern[],
  inventoryMap: Map<string, number>,
) => {
  const demand = new Map<string, { mard: string; coco: string; required: number }>();
  for (let patternIndex = 0; patternIndex < patterns.length; patternIndex += 1) {
    if (patternIndex > 0 && patternIndex % patternListTaskYieldInterval === 0) {
      await waitForPatternListTaskYield();
    }
    const pattern = patterns[patternIndex];
    if (!canDeductPattern(pattern)) {
      continue;
    }
    for (const bead of pattern.beads) {
      const key = `${normalizeMardCode(bead.mard)}::${normalizeCocoCode(bead.coco)}`;
      const current = demand.get(key);
      if (current) {
        current.required += bead.count;
        continue;
      }
      demand.set(key, {
        mard: bead.mard,
        coco: bead.coco,
        required: bead.count,
      });
    }
  }

  const rows: CombinedPatternShortageRow[] = [];
  let shortageTotal = 0;
  let rowIndex = 0;
  for (const item of demand.values()) {
    if (rowIndex > 0 && rowIndex % patternListTaskYieldInterval === 0) {
      await waitForPatternListTaskYield();
    }
    rowIndex += 1;
    const available = getMappedInventoryCount(inventoryMap, item);
    const missing = Math.max(0, item.required - available);
    if (missing <= 0) {
      continue;
    }
    shortageTotal += missing;
    rows.push({
      ...item,
      available,
      missing,
    });
  }
  rows.sort((left, right) => right.missing - left.missing || compareInventoryByMard(left, right));
  const lines: string[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    if (index > 0 && index % patternListTaskYieldInterval === 0) {
      await waitForPatternListTaskYield();
    }
    const item = rows[index];
    lines.push(`${item.mard} ${item.coco} ${item.missing}`);
  }
  await waitForPatternListTaskYield();
  return {
    batchCodes: lines.join('\n'),
    shortageTotal,
    colorCount: rows.length,
  };
};
const backupImportMergeYieldInterval = 200;
const waitForBackupImportMergeYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const waitForBackupImageRestoreYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const buildImportedInventoryDeltasResponsive = async (inventory: AccountData['inventory']) => {
  const deltas: BeadDelta[] = [];
  let total = 0;
  for (let index = 0; index < inventory.length; index += 1) {
    if (index > 0 && index % backupImportMergeYieldInterval === 0) {
      await waitForBackupImportMergeYield();
    }
    const item = inventory[index];
    deltas.push({ mard: item.mard, coco: item.coco, delta: item.count });
    total += item.count;
  }
  return { deltas, total };
};
const buildAccountDeletePlanResponsive = async (accounts: AppState['accounts'], accountId: string, activeAccountId: string) => {
  const remainingAccounts: AppState['accounts'] = [];
  for (let index = 0; index < accounts.length; index += 1) {
    if (index > 0 && index % backupImportMergeYieldInterval === 0) {
      await waitForBackupImportMergeYield();
    }
    const account = accounts[index];
    if (account.id !== accountId) {
      remainingAccounts.push(account);
    }
  }
  await waitForBackupImportMergeYield();
  const nextActiveAccountId = activeAccountId === accountId
    ? remainingAccounts[0]?.id ?? activeAccountId
    : activeAccountId;
  const nextActiveAccount = remainingAccounts.find((item) => item.id === nextActiveAccountId);
  return { remainingAccounts, nextActiveAccountId, nextActiveAccount };
};
const accountNameExistsResponsive = async (accounts: AppState['accounts'], name: string, excludeAccountId = '') => {
  const normalizedName = name.trim();
  for (let index = 0; index < accounts.length; index += 1) {
    if (index > 0 && index % backupImportMergeYieldInterval === 0) {
      await waitForBackupImportMergeYield();
    }
    const account = accounts[index];
    if (account.id !== excludeAccountId && account.name.trim() === normalizedName) {
      return true;
    }
  }
  await waitForBackupImportMergeYield();
  return false;
};
const accountNameExists = (accounts: AppState['accounts'] | undefined, name: string, excludeAccountId = '') => {
  const normalizedName = name.trim();
  return Boolean(normalizedName && accounts?.some((account) => account.id !== excludeAccountId && account.name.trim() === normalizedName));
};
const describeInventoryDeltaRecordCountResponsive = async (deltas: BeadDelta[]) => {
  const colorKeys = new Set<string>();
  for (let index = 0; index < deltas.length; index += 1) {
    if (index > 0 && index % backupImportMergeYieldInterval === 0) {
      await waitForBackupImportMergeYield();
    }
    const delta = deltas[index];
    colorKeys.add(`${normalizeMardCode(delta.mard)}::${normalizeCocoCode(delta.coco)}`);
  }
  await waitForBackupImportMergeYield();
  const colorCount = colorKeys.size;
  return `${colorCount} 种拼豆${colorCount === deltas.length ? '' : `（${deltas.length} 条记录）`}`;
};
const mergeInventoryDeltasForPreview = (deltas: BeadDelta[]) =>
  deltas.reduce<Map<string, BeadDelta>>((rows, delta) => {
    const key = `${normalizeMardCode(delta.mard)}::${normalizeCocoCode(delta.coco)}`;
    const existing = rows.get(key);
    rows.set(key, {
      ...delta,
      mard: normalizeMardCode(delta.mard),
      coco: normalizeCocoCode(delta.coco),
      delta: (existing?.delta ?? 0) + delta.delta,
    });
    return rows;
  }, new Map());
const buildBatchPatternImpact = (
  patterns: Pattern[],
  inventoryMap: Map<string, number>,
  impactRows: BatchPreviewImpactRow[],
): BatchPreviewPatternImpact => {
  if (!impactRows.length) {
    return {
      affectedColorCount: 0,
      affectedPatternCount: 0,
      missingAfterEdit: 0,
      resolvedMissing: 0,
      text: '',
      patternNamesText: '',
      patternReadinessText: '',
    };
  }
  let affectedColorCount = 0;
  const affectedPatternMap = new Map<string, Pattern>();
  const nextInventoryMap = new Map(inventoryMap);
  let missingAfterEdit = 0;
  let resolvedMissing = 0;
  for (const row of impactRows) {
    nextInventoryMap.set(`${row.mard}::${row.coco}`, row.next);
  }
  for (const row of impactRows) {
    const currentDemand = buildQueryPatternDemand(patterns, row, row.current);
    const nextDemand = buildQueryPatternDemand(patterns, row, row.next);
    if (!currentDemand.patternCount && !nextDemand.patternCount) {
      continue;
    }
    affectedColorCount += 1;
    for (const pattern of patterns) {
      if (!canDeductPattern(pattern)) {
        continue;
      }
      const bead = pattern.beads.find((item) =>
        normalizeMardCode(item.mard) === row.mard ||
        normalizeCocoCode(item.coco) === row.coco,
      );
      if (bead) {
        affectedPatternMap.set(pattern.id, pattern);
      }
    }
    missingAfterEdit += nextDemand.combinedMissing;
    resolvedMissing += Math.max(0, currentDemand.combinedMissing - nextDemand.combinedMissing);
  }
  const affectedPatterns = [...affectedPatternMap.values()];
  const affectedPatternNames = sortPatternNames(affectedPatterns.map((pattern) => pattern.name));
  const affectedPatternCount = affectedPatternNames.length;
  const readyPatternNames: string[] = [];
  const shortagePatternNames: string[] = [];
  for (const pattern of affectedPatterns) {
    if (hasPatternShortageFromMap(nextInventoryMap, pattern)) {
      shortagePatternNames.push(pattern.name);
    } else {
      readyPatternNames.push(pattern.name);
    }
  }
  const patternReadinessParts = [
    readyPatternNames.length ? `可开工：${formatNamedPatternList(sortPatternNames(readyPatternNames))}` : '',
    shortagePatternNames.length ? `仍需补货：${formatNamedPatternList(sortPatternNames(shortagePatternNames))}` : '',
  ].filter(Boolean);
  const text = affectedColorCount
    ? missingAfterEdit
      ? `图纸影响：应用后影响 ${affectedColorCount} 色、${affectedPatternCount} 张未扣减图纸，仍缺 ${missingAfterEdit} 个${resolvedMissing ? `，已减少缺口 ${resolvedMissing} 个` : ''}。`
      : `图纸影响：应用后影响 ${affectedColorCount} 色、${affectedPatternCount} 张未扣减图纸，相关图纸可制作${resolvedMissing ? `，已补齐缺口 ${resolvedMissing} 个` : ''}。`
    : '图纸影响：当前批量草稿未涉及未扣减图纸用色。';
  const patternNamesText = affectedPatternNames.length
    ? `涉及图纸：${formatNamedPatternList(affectedPatternNames)}。`
    : '';
  const patternReadinessText = patternReadinessParts.length
    ? `应用后状态：${patternReadinessParts.join('；')}。`
    : '';
  return {
    affectedColorCount,
    affectedPatternCount,
    missingAfterEdit,
    resolvedMissing,
    text,
    patternNamesText,
    patternReadinessText,
  };
};
const describeZeroFloorProtectedDeltasResponsive = async (
  deltas: BeadDelta[],
  inventoryMap: Map<string, number>,
) => {
  let protectedCount = 0;
  for (const delta of mergeInventoryDeltasForPreview(deltas).values()) {
    const current = getMappedInventoryCount(inventoryMap, delta);
    const next = Math.max(0, current + delta.delta);
    if (isZeroFloorProtectedDelta(delta.delta, current, next)) {
      protectedCount += 1;
    }
  }
  await waitForBackupImportMergeYield();
  return describeZeroFloorProtectedCount(protectedCount);
};
const describeDeltaImpactResponsive = async (deltas: BeadDelta[]) => {
  let total = 0;
  for (let index = 0; index < deltas.length; index += 1) {
    if (index > 0 && index % backupImportMergeYieldInterval === 0) {
      await waitForBackupImportMergeYield();
    }
    total += Math.abs(deltas[index].delta);
  }
  return `${deltas.length} 色、${total} 个拼豆`;
};
const totalInventoryBeadsResponsive = async (inventory: AccountData['inventory']) => {
  let total = 0;
  for (let index = 0; index < inventory.length; index += 1) {
    if (index > 0 && index % backupImportMergeYieldInterval === 0) {
      await waitForBackupImportMergeYield();
    }
    total += inventory[index].count;
  }
  return total;
};
const totalPatternsBeadsResponsive = async (patterns: Pattern[]) => {
  let total = 0;
  let processedRows = 0;
  for (const pattern of patterns) {
    if (processedRows > 0 && processedRows % backupImportMergeYieldInterval === 0) {
      await waitForBackupImportMergeYield();
    }
    processedRows += 1;
    for (const bead of pattern.beads) {
      if (processedRows > 0 && processedRows % backupImportMergeYieldInterval === 0) {
        await waitForBackupImportMergeYield();
      }
      total += bead.count;
      processedRows += 1;
    }
  }
  return total;
};
const summarizeAccountDataResponsive = async (data: AccountData) => {
  const inventoryTotal = await totalInventoryBeadsResponsive(data.inventory);
  const patternTotal = await totalPatternsBeadsResponsive(data.patterns);
  return {
    inventoryTotal,
    patternTotal,
    message: `${data.inventory.length} 色、${inventoryTotal} 个拼豆、${data.patterns.length} 张图纸、${patternTotal} 个图纸用量`,
  };
};
const mergeBackupImportPatternsResponsive = async (restoredPatterns: Pattern[], currentPatterns: Pattern[]) => {
  const mergedPatterns: Pattern[] = [];
  let importedPatternTotal = 0;
  let mergedPatternTotal = 0;
  let processedRows = 0;
  for (const pattern of restoredPatterns) {
    if (processedRows > 0 && processedRows % backupImportMergeYieldInterval === 0) {
      await waitForBackupImportMergeYield();
    }
    mergedPatterns.push(pattern);
    processedRows += 1;
    for (const bead of pattern.beads) {
      if (processedRows > 0 && processedRows % backupImportMergeYieldInterval === 0) {
        await waitForBackupImportMergeYield();
      }
      importedPatternTotal += bead.count;
      mergedPatternTotal += bead.count;
      processedRows += 1;
    }
  }
  for (const pattern of currentPatterns) {
    if (processedRows > 0 && processedRows % backupImportMergeYieldInterval === 0) {
      await waitForBackupImportMergeYield();
    }
    mergedPatterns.push(pattern);
    processedRows += 1;
    for (const bead of pattern.beads) {
      if (processedRows > 0 && processedRows % backupImportMergeYieldInterval === 0) {
        await waitForBackupImportMergeYield();
      }
      mergedPatternTotal += bead.count;
      processedRows += 1;
    }
  }
  return { mergedPatterns, importedPatternTotal, mergedPatternTotal };
};
const getSaveDelayForTesting = () => {
  if (!isWeb || typeof window === 'undefined') {
    return 0;
  }
  const delayMs = Number(window.localStorage.getItem('bead-count/test-save-delay-ms') ?? '0');
  return Number.isFinite(delayMs) && delayMs > 0 ? Math.min(Math.trunc(delayMs), 3000) : 0;
};
const waitForStartupLoadDelayForTesting = async () => {
  if (!isWeb || typeof window === 'undefined') {
    return;
  }
  const delayMs = Number(window.localStorage.getItem('bead-count/test-startup-load-delay-ms') ?? '0');
  const clampedDelay = Number.isFinite(delayMs) && delayMs > 0 ? Math.min(Math.trunc(delayMs), 3000) : 0;
  if (clampedDelay) {
    await new Promise((resolve) => setTimeout(resolve, clampedDelay));
  }
};
const waitForFileStageDelayForTesting = async () => {
  if (!isWeb || typeof window === 'undefined') {
    return;
  }
  const delayMs = Number(window.localStorage.getItem('bead-count/test-file-stage-delay-ms') ?? '0');
  const clampedDelay = Number.isFinite(delayMs) && delayMs > 0 ? Math.min(Math.trunc(delayMs), 3000) : 0;
  if (clampedDelay) {
    await new Promise((resolve) => setTimeout(resolve, clampedDelay));
  }
};
const waitForBrowserImageTaskYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const waitForBusyStageDelayForTesting = async () => {
  if (!isWeb || typeof window === 'undefined') {
    return;
  }
  const delayMs = Number(window.localStorage.getItem('bead-count/test-busy-stage-delay-ms') ?? '0');
  const clampedDelay = Number.isFinite(delayMs) && delayMs > 0 ? Math.min(Math.trunc(delayMs), 3000) : 0;
  if (clampedDelay) {
    await new Promise((resolve) => setTimeout(resolve, clampedDelay));
  }
};

const extensionFromFileName = (fileName: string, fallback = 'jpg') =>
  fileName.split('.').pop()?.split('?')[0]?.replace(/[^a-zA-Z0-9]+/g, '').toLowerCase() || fallback;

const imageMimeFromFileName = (fileName: string) => {
  const extension = extensionFromFileName(fileName);
  if (extension === 'png') {
    return 'image/png';
  }
  if (extension === 'webp') {
    return 'image/webp';
  }
  return 'image/jpeg';
};

const pickBrowserFileAsBase64 = (accept: string) =>
  new Promise<BrowserFile | null>((resolve, reject) => {
    if (typeof document === 'undefined' || typeof FileReader === 'undefined') {
      reject(new Error('当前环境不支持浏览器文件导入'));
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    let settled = false;
    const settle = (value: BrowserFile | null) => {
      if (settled) {
        return;
      }
      settled = true;
      input.remove();
      resolve(value);
    };
    input.addEventListener('cancel', () => settle(null));
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        settle(null);
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => {
        input.remove();
        reject(new Error('读取文件失败'));
      };
      reader.onload = () => {
        const dataUri = String(reader.result ?? '');
        const match = dataUri.match(/^data:(.*?);base64,(.+)$/);
        if (!match) {
          input.remove();
          reject(new Error('文件格式不支持'));
          return;
        }
        settle({
          base64: match[2],
          dataUri,
          fileName: file.name,
          mimeType: match[1] || file.type || 'application/octet-stream',
        });
      };
      reader.readAsDataURL(file);
    });
    input.click();
  });

const browserImageToJpeg = (dataUri: string, targetWidth?: number) =>
  new Promise<{ base64: string; dataUri: string }>((resolve, reject) => {
    const BrowserImage = globalThis.Image;
    if (typeof BrowserImage === 'undefined' || typeof document === 'undefined') {
      reject(new Error('当前环境不支持浏览器图片识别'));
      return;
    }
    const image = new BrowserImage();
    image.onload = async () => {
      const sourceWidth = image.naturalWidth || image.width;
      const sourceHeight = image.naturalHeight || image.height;
      const scale = targetWidth && sourceWidth > targetWidth ? targetWidth / sourceWidth : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) {
        reject(new Error('无法读取图片内容'));
        return;
      }
      await waitForBrowserImageTaskYield();
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      await waitForBrowserImageTaskYield();
      const jpegDataUri = canvas.toDataURL('image/jpeg', 0.95);
      await waitForBrowserImageTaskYield();
      const match = jpegDataUri.match(/^data:image\/jpeg;base64,(.+)$/);
      if (!match) {
        reject(new Error('图片转换失败'));
        return;
      }
      resolve({ base64: match[1], dataUri: jpegDataUri });
    };
    image.onerror = () => reject(new Error('图片加载失败'));
    image.src = dataUri;
  });

const extractBase64DataUri = (uri: string) => {
  const match = uri.match(/^data:(.*?);base64,(.+)$/);
  return match ? { mimeType: match[1] || 'application/octet-stream', base64: match[2] } : null;
};

type ColorCodeInputProps = {
  label: 'mard' | 'coco';
  codeKind: 'mard' | 'coco';
  accessibilityLabel: string;
  accessibilityHint?: string;
  value: string;
  options: Array<{ value: string; searchValue: string; pairedLabel: string }>;
  focused: boolean;
  disabled?: boolean;
  onChangeText: (value: string) => void;
  onFocus: () => void;
  onBlur: () => void;
};

function ColorCodeInput({ label, codeKind, accessibilityLabel, accessibilityHint, value, options, focused, disabled = false, onChangeText, onFocus, onBlur }: ColorCodeInputProps) {
  const isSuggestionOpen = focused && !disabled;
  const handleChangeText = (nextValue: string) => {
    if (!disabled) {
      onFocus();
    }
    onChangeText(nextValue);
  };
  const suggestions = isSuggestionOpen
    ? (() => {
      const trimmedValue = value.trim();
      const searchValue = (codeKind === 'coco' ? normalizeCocoCode(value) : trimmedValue).toLowerCase();
      const rawSearchValue = trimmedValue.toLowerCase();
      return options
        .filter((option) => {
          return !rawSearchValue || option.searchValue.includes(rawSearchValue) || option.searchValue.includes(searchValue);
        })
        .slice(0, 80);
    })()
    : [];
  const selectedSuggestionValue = codeKind === 'coco' ? normalizeCocoCode(value) : normalizeMardCode(value);

  return (
    <View style={styles.comboBox}>
      <TextInput
        style={[styles.input, disabled && styles.disabledInput]}
        placeholder={label}
        placeholderTextColor={inputPlaceholderColor}
        value={value}
        onChangeText={handleChangeText}
        editable={!disabled}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: disabled, busy: disabled }}
        onFocus={disabled ? undefined : onFocus}
        onBlur={onBlur}
        autoCorrect={false}
        autoCapitalize="characters"
        keyboardType={colorCodeKeyboard}
        returnKeyType="search"
        onSubmitEditing={onBlur}
        selectTextOnFocus
      />
      {isSuggestionOpen ? (
        <View style={styles.dropdownPanel}>
          <Text style={styles.dropdownTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {label} 色号
          </Text>
          <TextInput
            style={[styles.dropdownInput, disabled && styles.disabledInput]}
            placeholder={`输入或搜索 ${label}`}
            placeholderTextColor={inputPlaceholderColor}
            value={value}
            onChangeText={handleChangeText}
            editable={!disabled}
            accessibilityLabel={`${accessibilityLabel}搜索`}
            accessibilityHint={accessibilityHint}
            accessibilityState={{ disabled: disabled, busy: disabled }}
            autoCorrect={false}
            autoCapitalize="characters"
            keyboardType={colorCodeKeyboard}
            returnKeyType="search"
            onSubmitEditing={onBlur}
            selectTextOnFocus
          />
          <ScrollView keyboardShouldPersistTaps="handled" style={styles.suggestionMenu}>
            {suggestions.length ? suggestions.map((option) => {
              const selected = option.value === selectedSuggestionValue;
              const suggestionLabel = `${option.value} · ${option.pairedLabel}`;
              return (
                <Pressable
                  key={option.value}
                  style={({ pressed }) => [
                    styles.suggestionItem,
                    selected && styles.suggestionItemSelected,
                    pressed && styles.suggestionItemPressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`${label} 色号 ${option.value}，${option.pairedLabel}${selected ? '，当前输入' : ''}`}
                  accessibilityHint="填入此色号并关闭建议列表；不会改变库存数量。"
                  accessibilityState={{ selected, disabled: false }}
                  onPress={() => {
                    onChangeText(option.value);
                    onBlur();
                  }}
                >
                  <Text
                    style={[styles.suggestionText, selected && styles.suggestionTextSelected]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {suggestionLabel}
                  </Text>
                </Pressable>
              );
            }) : (
              <View style={styles.suggestionItem}>
                <Text style={styles.suggestionMutedText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  无匹配色号，可继续手动输入
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

function PatternFlowButton({ label, caption = label, onPress, disabled, primary }: {
  label: string;
  caption?: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      style={[primary ? styles.primaryButtonWide : styles.secondaryButton, disabled && styles.disabledButton]}
      onPress={onPress}
    >
      <Text style={[primary ? styles.primaryButtonText : styles.secondaryButtonText, disabled && styles.disabledButtonText]}>
        {caption}
      </Text>
    </Pressable>
  );
}

function ZoomableImage({
  uri,
  width,
  height,
  accessibilityLabel,
  rowGuide,
}: {
  uri: string;
  width: number;
  height: number;
  accessibilityLabel: string;
  rowGuide?: { row: number; rows: number; columns: number };
}) {
  const [scale, setScale] = useState(minPatternZoomScale);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const gestureRef = useRef({
    distance: 0,
    scale: minPatternZoomScale,
    offset: { x: 0, y: 0 },
    lastTapAt: 0,
  });
  const maxOffset = (nextScale: number) => ({
    x: Math.max(0, (width * (nextScale - 1)) / 2),
    y: Math.max(0, (height * (nextScale - 1)) / 2),
  });
  const clampOffset = (nextOffset: { x: number; y: number }, nextScale: number) => {
    const bounds = maxOffset(nextScale);
    return {
      x: clampValue(nextOffset.x, -bounds.x, bounds.x),
      y: clampValue(nextOffset.y, -bounds.y, bounds.y),
    };
  };
  const updateScaleAndOffset = (nextScale: number, nextOffset: { x: number; y: number }) => {
    const clampedScale = clampValue(nextScale, minPatternZoomScale, maxPatternZoomScale);
    const clampedOffset = clampedScale === minPatternZoomScale
      ? { x: 0, y: 0 }
      : clampOffset(nextOffset, clampedScale);
    setScale(clampedScale);
    setOffset(clampedOffset);
    gestureRef.current.scale = clampedScale;
    gestureRef.current.offset = clampedOffset;
  };
  const touchDistance = (event: GestureResponderEvent) => {
    const [first, second] = event.nativeEvent.touches;
    if (!first || !second) {
      return 0;
    }
    return Math.hypot(second.pageX - first.pageX, second.pageY - first.pageY);
  };
  const panResponder = useMemo(
    () => PanResponder.create({
      onStartShouldSetPanResponder: (event) =>
        event.nativeEvent.touches.length >= 2 || gestureRef.current.scale > minPatternZoomScale,
      onMoveShouldSetPanResponder: (_event, gestureState) =>
        gestureRef.current.scale > minPatternZoomScale ||
        Math.abs(gestureState.dx) > 4 ||
        Math.abs(gestureState.dy) > 4,
      onPanResponderGrant: (event) => {
        gestureRef.current.distance = touchDistance(event);
        gestureRef.current.scale = scale;
        gestureRef.current.offset = offset;
      },
      onPanResponderMove: (event, gestureState) => {
        const distance = touchDistance(event);
        if (event.nativeEvent.touches.length >= 2 && distance > 0 && gestureRef.current.distance > 0) {
          const nextScale = gestureRef.current.scale * (distance / gestureRef.current.distance);
          updateScaleAndOffset(nextScale, gestureRef.current.offset);
          return;
        }
        if (gestureRef.current.scale > minPatternZoomScale) {
          updateScaleAndOffset(gestureRef.current.scale, {
            x: gestureRef.current.offset.x + gestureState.dx,
            y: gestureRef.current.offset.y + gestureState.dy,
          });
        }
      },
      onPanResponderRelease: () => {
        gestureRef.current.distance = 0;
      },
      onPanResponderTerminate: () => {
        gestureRef.current.distance = 0;
      },
      onPanResponderTerminationRequest: () => false,
    }),
    [height, offset, scale, width],
  );
  const onDoubleTapZoom = () => {
    const now = Date.now();
    if (now - gestureRef.current.lastTapAt > 300) {
      gestureRef.current.lastTapAt = now;
      return;
    }
    gestureRef.current.lastTapAt = 0;
    if (scale > minPatternZoomScale) {
      updateScaleAndOffset(minPatternZoomScale, { x: 0, y: 0 });
      return;
    }
    updateScaleAndOffset(2.25, { x: 0, y: 0 });
  };
  const gridSize = rowGuide && Math.min(width / rowGuide.columns, height / rowGuide.rows);
  const transformedImageLabel =
    `${accessibilityLabel}，缩放 ${scale.toFixed(2)}x，偏移 ${Math.round(offset.x)},${Math.round(offset.y)}`;
  const zoomableImageAccessibilityHint =
    '双击可在放大和原始大小之间切换；双指缩放，放大后拖动查看细节。';

  return (
    <View
      style={[styles.zoomableImageFrame, { width, height }]}
      accessibilityLabel={transformedImageLabel}
      accessibilityHint={zoomableImageAccessibilityHint}
      {...panResponder.panHandlers}
    >
      <Pressable
        style={[styles.zoomableImageContent, { width, height }]}
        onPress={onDoubleTapZoom}
        disabled={false}
        accessibilityRole="button"
        accessibilityState={{ disabled: false }}
        accessibilityLabel={transformedImageLabel}
        accessibilityHint={zoomableImageAccessibilityHint}
      >
        <View style={{ width, height, transform: [{ translateX: offset.x }, { translateY: offset.y }, { scale }] }}>
          <Image
            source={{ uri }}
            style={[styles.zoomableImage, { width, height }]}
            resizeMode="contain"
            accessibilityRole="image"
            accessibilityLabel={transformedImageLabel}
          />
          {rowGuide && gridSize ? (
            <View pointerEvents="none" style={[styles.zoomRowGuide, {
              left: (width - rowGuide.columns * gridSize) / 2,
              top: (height - rowGuide.rows * gridSize) / 2 + (rowGuide.row - 1) * gridSize,
              width: rowGuide.columns * gridSize,
              height: gridSize,
            }]} />
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

function AppContent() {
  const windowSize = useWindowDimensions();
  const [state, setState] = useState<AppState | null>(null);
  const stateRef = useRef<AppState | null>(null);
  const [tab, setTab] = useState<Tab>('patterns');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [singleMard, setSingleMard] = useState('');
  const [singleCoco, setSingleCoco] = useState('');
  const [focusedColorField, setFocusedColorField] = useState<ColorField | null>(null);
  const [singleDelta, setSingleDelta] = useState('');
  const [queryMard, setQueryMard] = useState('');
  const [queryCoco, setQueryCoco] = useState('');
  const [inventoryFilter, setInventoryFilter] = useState<InventoryFilter>('all');
  const [inventorySearch, setInventorySearch] = useState('');
  const [visibleInventoryCount, setVisibleInventoryCount] = useState(inventoryListInitialVisibleCount);
  const [lowStockTargetText, setLowStockTargetText] = useState(String(defaultLowStockTarget));
  const [batchCodes, setBatchCodes] = useState('');
  const [batchDelta, setBatchDelta] = useState('');
  const [patternName, setPatternName] = useState('');
  const [patternFilter, setPatternFilter] = useState<PatternFilter>('all');
  const [patternSearch, setPatternSearch] = useState('');
  const [visiblePatternCount, setVisiblePatternCount] = useState(patternListInitialVisibleCount);
  const [patternError, setPatternError] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountSearch, setAccountSearch] = useState('');
  const [visibleAccountCount, setVisibleAccountCount] = useState(accountListInitialVisibleCount);
  const detailScroll = useRef<ScrollView>(null);
  const [usageEdit, setUsageEdit] = useState<{ original?: PatternBead; mard: string; coco: string; count: string } | null>(null);
  const [usageError, setUsageError] = useState('');
  const workspaceScroll = useRef<ScrollView>(null);
  const [inventoryTool, setInventoryTool] = useState<'single' | 'query' | 'batch' | null>(null);
  const [patternTool, setPatternTool] = useState<'import' | 'photo' | null>(null);
  const [showPatternTools, setShowPatternTools] = useState(false);
  const [expandedPattern, setExpandedPattern] = useState<string | null>(null);
  const [photoGridSize, setPhotoGridSize] = useState(24);
  const [photoStockOnly, setPhotoStockOnly] = useState(false);
  const [selectedPattern, setSelectedPattern] = useState<Pattern | null>(null);
  const [selectedPatternDetailData, setSelectedPatternDetailData] = useState<PatternDetailData | null>(null);
  const [visiblePatternDetailCount, setVisiblePatternDetailCount] = useState(patternDetailInitialVisibleCount);
  const [zoomCanvasSize, setZoomCanvasSize] = useState({ width: 0, height: 0 });
  const [zoomedPattern, setZoomedPattern] = useState<Pattern | null>(null);
  const isFullScreenPattern = Boolean(zoomedPattern);
  useEffect(() => {
    if (isWeb || !isFullScreenPattern) return;
    const tag = createEntityId('bead_count_pattern');
    let closed = false;
    void activateKeepAwakeAsync(tag).then(() => {
      if (closed) return deactivateKeepAwake(tag);
    }).catch(() => {});
    return () => {
      closed = true;
      void deactivateKeepAwake(tag).catch(() => {});
    };
  }, [isFullScreenPattern]);
  const zoomedPatternRef = useRef<Pattern | null>(null);
  const [patternActionId, setPatternActionId] = useState<string | null>(null);
  const [patternActionDialogData, setPatternActionDialogData] = useState<PatternActionDialogData | null>(null);
  const [rollbackPatternId, setRollbackPatternId] = useState<string | null>(null);
  const [deletePatternId, setDeletePatternId] = useState<string | null>(null);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editingAccountName, setEditingAccountName] = useState('');
  const [deleteAccountId, setDeleteAccountId] = useState<string | null>(null);
  const busyRef = useRef('');
  const isBusy = Boolean(busy);
  const noticeAccessibilityHint = notice ? [notice.title, notice.message].filter(Boolean).join('：') : '';
  const noticeCloseActionText = isBusy ? '处理中' : '关闭';
  const noticeCloseAccessibilityLabel = isBusy ? '关闭操作通知，处理中' : '关闭操作通知';
  const noticeCloseAccessibilityHint = isBusy
    ? '当前操作还在处理中，本次点击不会关闭通知、重复执行操作或修改库存、图纸、账号数据和页面草稿；完成或失败都会提示结果。'
    : '只会关闭当前提示，不会修改库存、图纸或账号数据。';
  const isActionBusy = () => Boolean(busyRef.current || busy);
  const resetPatternDetailWindow = () => {
    setVisiblePatternDetailCount(patternDetailInitialVisibleCount);
  };

  const flushNoticeForWeb = (nextNotice: Notice) => {
    flushSyncForPlatform(() => setNotice(nextNotice));
  };
  const notify = (title: string, message?: string, kind: NonNullable<Notice>['kind'] = 'success', syncForWeb = false) => {
    const nextNotice = { kind, title, message };
    if (syncForWeb) {
      flushNoticeForWeb(nextNotice);
      return;
    }
    setNotice(nextNotice);
  };
  const notifyWindowedListRangeChange = (
    title: string,
    previousVisibleCount: number,
    nextVisibleCount: number,
    totalCount: number,
    unitLabel: string,
    unchangedText: string,
  ) => {
    notify(
      title,
      `已从 ${previousVisibleCount} / ${totalCount} ${unitLabel}调整为显示 ${nextVisibleCount} / ${totalCount} ${unitLabel}，${unchangedText}`,
      'info',
    );
  };
  const clearErrorNoticeOnInputChange = () => {
    setNotice((current) => current?.kind === 'error' ? null : current);
  };
  const notifyActionBusy = () => {
    const label = busyRef.current || busy || '当前操作';
    notify(
      '正在处理',
      `${label}进行中，本次点击不会重复执行，也不会修改当前库存、图纸、账号数据或页面草稿；请等待完成或失败提示。`,
      'info',
    );
  };
  const dismissNotice = () => {
    if (isActionBusy()) {
      notifyActionBusy();
      return;
    }
    setNotice(null);
  };
  const isActionBlockedByBusy = () => {
    if (!isActionBusy()) {
      return false;
    }
    notifyActionBusy();
    return true;
  };
  const fileSelectionCancelMessages: Record<string, string> = {
    'Excel 导入': 'Excel 导入未执行；没有解析或保存增删记录，当前账号库存、图纸、账号数据和页面草稿均未改变，可重新选择文件。',
    '图纸导入': '图纸导入未执行；没有新增图纸、识别图片或扣减库存，图纸名称草稿和搜索筛选已保留，可重新选择图片。',
    '完整备份导入': '完整备份导入未执行；没有合并库存、图纸或账号数据，当前账号和页面草稿均未改变，可重新选择备份文件。',
  };
  const notifyFileSelectionCanceled = (target: string) => {
    notify('已取消选择文件', fileSelectionCancelMessages[target] ?? `${target}未执行；库存、图纸、账号数据和页面草稿均未改变，可重新选择文件。`, 'info');
  };
  const notifyPatternImageSelectionStarted = (accountName: string) => {
    notify(
      '图纸选择已开始',
      `正在为 ${accountName} 选择图纸图片；选择完成后会先加入图纸并在后台识别用量，取消选择不会修改库存、图纸或账号数据。`,
      'info',
    );
  };
  const notifyPatternRecognitionStarted = (patternName: string, accountName: string, isRerun = false) => {
    notify(
      isRerun ? '图纸重新识别已开始' : '图纸识别已开始',
      `${patternName} 已开始后台识别；会优先读取色号用量栏，无法可信读取时按格取色统计。识别只统计 ${accountName} 的图纸用量，不会扣减库存；完成或失败都会提示。`,
      'info',
    );
  };
  const notifyExportStarted = (title: string, detail: string) => {
    notify(
      `${title}已开始`,
      `${detail}；导出只生成文件，不会修改库存、图纸或账号数据，完成或失败都会提示。`,
      'info',
    );
  };
  const notifyImportStarted = (title: string, detail: string) => {
    notify(
      `${title}已开始`,
      `${detail}；导入会先解析文件，保存前不会修改库存、图纸或账号数据，完成或失败都会提示。`,
      'info',
    );
  };
  const notifyAccountSaveStarted = (title: string, detail: string) => {
    notify(
      `${title}已开始`,
      `${detail}；正在保存账号数据，保存完成前不要重复操作，完成或失败都会提示。`,
      'info',
    );
  };
  const notifyInventorySaveStarted = (title: string, detail: string, syncForWeb = false) => {
    notify(
      `${title}已开始`,
      `${detail}；正在保存当前账号库存，保存完成前不要重复操作，完成或失败都会提示。`,
      'info',
      syncForWeb,
    );
  };
  const notifyBatchDraftGenerationStarted = (title: string, detail: string) => {
    notify(
      `${title}已开始`,
      `${detail}；只会生成批量输入草稿，不会修改库存、图纸或账号数据，完成或失败都会提示。`,
      'info',
    );
  };
  const formatStartupLoadError = (error: unknown) => error instanceof Error ? error.message : String(error);

  useEffect(() => {
    waitForStartupLoadDelayForTesting().then(() => loadState({
      onRecover: (error) => {
        notify('加载失败', `本地保存的数据无法读取，已恢复为空的默认账号；原存档未继续导入，库存、图纸、账号列表和页面草稿均使用安全初始状态。错误：${formatStartupLoadError(error)}`, 'error');
      },
    })).then(setState).catch((error) => {
      const fallbackState = createInitialState();
      setState(fallbackState);
      void saveState(fallbackState).catch(() => undefined);
      notify('加载失败', `启动读取失败，已在当前页面恢复为空的默认账号；未导入本地存档，库存、图纸、账号列表和页面草稿均使用安全初始状态。错误：${formatStartupLoadError(error)}`, 'error');
    });
  }, []);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const activeAccountId = state?.activeAccountId ?? '';
  const accountById = useMemo(
    () => buildAccountById(state?.accounts),
    [state?.accounts],
  );
  const activeAccount = accountById.get(activeAccountId);
  const activeData = state ? state.dataByAccount[activeAccountId] ?? emptyAccountData() : emptyAccountData();
  const activeInventoryCountMap = useMemo(
    () => buildInventoryCountMap(activeData.inventory),
    [activeData.inventory],
  );
  const trimmedLowStockTargetText = lowStockTargetText.trim();
  const parsedLowStockTarget = Number(trimmedLowStockTargetText);
  const integerLowStockTarget = Math.trunc(parsedLowStockTarget);
  const hasLowStockTargetInput = Boolean(trimmedLowStockTargetText);
  const lowStockTargetInputInvalid =
    hasLowStockTargetInput && (!Number.isFinite(parsedLowStockTarget) || !Number.isInteger(parsedLowStockTarget) || integerLowStockTarget <= 0);
  const lowStockTarget =
    !lowStockTargetInputInvalid && hasLowStockTargetInput
      ? integerLowStockTarget
      : defaultLowStockTarget;
  const hasCustomLowStockTarget = hasLowStockTargetInput && trimmedLowStockTargetText !== String(defaultLowStockTarget);
  const lowStockTargetResetActionText = hasCustomLowStockTarget ? '重置' : '已默认';
  const lowStockTargetDefaultHintText = `补货目标需填写正整数，已按默认 ${defaultLowStockTarget} 个统计；填正整数后才会更新预警和补货建议。`;
  const lowStockTargetEmptyHintText = `未填写补货目标，当前按默认 ${defaultLowStockTarget} 个统计；输入正整数后会立即更新预警和补货建议。`;
  const lowStockTargetHelperText = lowStockTargetInputInvalid ? lowStockTargetDefaultHintText : hasLowStockTargetInput ? '' : lowStockTargetEmptyHintText;
  const lowStockTargetInputAccessibilityHint = lowStockTargetInputInvalid
    ? `${lowStockTargetDefaultHintText} 输入内容不会修改库存数量、单色编辑、查询输入或批量输入。`
    : hasLowStockTargetInput
      ? '只会调整低库存预警和补货建议，不会立即修改库存数量、单色编辑、查询输入或批量输入。'
      : `${lowStockTargetEmptyHintText} 输入内容不会修改库存数量、单色编辑、查询输入或批量输入。`;
  const activeInventorySummary = useMemo(
    () => summarizeInventory(activeData.inventory, lowStockTarget),
    [activeData.inventory, lowStockTarget],
  );
  const totalBeads = activeInventorySummary.totalBeads;
  const lowStockItems = activeInventorySummary.lowStockItems;
  const lowStockTotal = activeInventorySummary.lowStockTotal;
  const hiddenLowStockCount = activeInventorySummary.hiddenLowStockCount;
  const lowStockReplenishTotal = activeInventorySummary.lowStockReplenishTotal;
  const lowStockReplenishRows = activeInventorySummary.lowStockReplenishRows;
  const hasLowStockReplenishment = lowStockReplenishTotal > 0;
  const lowStockSummaryText = activeInventorySummary.lowStockSummaryText;
  const lowStockReplenishText = activeInventorySummary.lowStockReplenishText;
  const hiddenLowStockText = activeInventorySummary.hiddenLowStockText;
  const lowStockEmptyText = activeInventorySummary.lowStockEmptyText;
  const lowStockBatchFillBusyActionText = busy === '生成补库存' ? '生成中' : busy === '整理补货' ? '整理中' : '处理中';
  const lowStockReplenishmentActionText = isBusy ? lowStockBatchFillBusyActionText : hasLowStockReplenishment ? `补到 ${lowStockTarget} 个` : '无需补货';
  const lowStockReplenishmentAccessibilityLabel = isBusy
    ? `填入低库存补货到批量输入，${lowStockBatchFillBusyActionText}`
    : hasLowStockReplenishment
      ? '填入低库存补货到批量输入'
      : '填入低库存补货到批量输入，无需补货';
  const lowStockBatchFillAccessibilityHint = hasLowStockReplenishment
    ? `会把 ${lowStockReplenishRows.length} 色低库存建议补货填入批量输入，补到 ${lowStockTarget} 个共需 ${lowStockReplenishTotal} 个；仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${totalBeads + lowStockReplenishTotal} 个。`
    : '当前没有需要填入批量输入的补货数量，不会修改库存数量。';
  const batchInputOnlyAccessibilityHint = '只会把内容填入批量输入，仅更新批量输入，库存数量未改变；批量应用后才会修改库存。';
  const unavailableBatchInputAccessibilityHint = '当前没有可填入批量输入的数量，不会修改库存或图纸。';
  const inputClearAccessibilityHint = '只会清空当前输入内容，不会修改库存、图纸或账号数据。';
  const inventoryEditInputAccessibilityHint = '输入内容只会更新预览，不会立即修改库存；检查后点应用保存。';
  const colorQueryInputAccessibilityHint = '输入内容只会查询当前库存和未扣减图纸需求，并自动补齐配对色号；不会修改库存数量、单色编辑或批量输入。';
  const busyListRangeAccessibilityHint = (hint: string, target: string) => isBusy ? `${hint}当前正在处理操作，完成前不能调整${target}显示范围。` : hint;
  const busyInputAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能编辑此输入内容。` : hint;
  const busyBatchFillAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能填入或修改批量输入。` : hint;
  const busyPatternCardActionAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能操作该图纸。` : hint;
  const busyAccountActionAccessibilityHint = (hint: string, action: string) => isBusy ? `${hint}当前正在处理操作，完成前不能${action}。` : hint;
  const busyFileActionAccessibilityHint = (hint: string, action: string) => isBusy ? `${hint}当前正在处理操作，完成前不能${action}。` : hint;
  const busyConfirmActionAccessibilityHint = (hint: string, action: string) => isBusy ? `${hint}当前正在处理操作，完成前不能${action}。` : hint;
  const busyDismissAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能关闭或取消此面板。` : hint;
  const busyClearAccessibilityHint = (hint: string, target = '此输入内容') => isBusy ? `${hint}当前正在处理操作，完成前不能清空或重置${target}。` : hint;
  const inventoryFilterCounts = activeInventorySummary.filterCounts;
  const activePatternSummary = useMemo(
    () => summarizePatternsFromMap(activeData.patterns, activeInventoryCountMap),
    [activeData.patterns, activeInventoryCountMap],
  );
  const activePatternBeadTotal = activePatternSummary.beadTotal;
  const activeReadyPatternCount = activePatternSummary.ready;
  const activeShortagePatternCount = activePatternSummary.shortage;
  const activeDeductedPatternCount = activePatternSummary.deducted;
  const activeAccountName = activeAccount?.name ?? '未选择账号';
  const busyStatusText = busy ? `正在处理：${busy}` : '';
  const busyCompletionHintText = busy ? `${activeAccountName} · 其他操作已锁定，完成或失败都会提示；请留在当前页面。` : '';
  const busyProgressAccessibilityLabel = busyStatusText;
  const headerLowStockSummaryText = activeData.inventory.length
    ? lowStockTotal
      ? lowStockReplenishTotal > 0
        ? `低库存 ${lowStockTotal} 色 / 需补 ${lowStockReplenishTotal} 个`
        : `预警 ${lowStockTotal} 色 / 无需补货`
      : '低库存 0 色'
    : '未建库存';
  const headerSummaryPrimary = `${activeAccountName} · ${activeData.inventory.length} 色 · ${totalBeads} 个 · ${headerLowStockSummaryText}`;
  const headerSummaryDetail = `图纸 ${activeData.patterns.length} 张 / ${activePatternBeadTotal} 个 · 可开工 ${activeReadyPatternCount} 张 / 需补货 ${activeShortagePatternCount} 张 / 已扣减 ${activeDeductedPatternCount} 张`;
  const dataSummaryInventoryText = `${activeData.inventory.length} 色 / ${totalBeads} 个`;
  const dataSummaryPatternUsageText = `${activeData.patterns.length} 张 / ${activePatternBeadTotal} 个`;
  const dataSummaryPatternStatusText = `可开工 ${activeReadyPatternCount} 张 / 需补货 ${activeShortagePatternCount} 张`;
  const dataSummaryLowStockText = `${lowStockTotal} 色 / 需补 ${lowStockReplenishTotal} 个`;
  const inventoryTabAccessibilityLabel = `${activeData.inventory.length} 色库存，${totalBeads} 个拼豆，${headerLowStockSummaryText}`;
  const dataImportTargetText = `导入目标：${activeAccountName}`;
  const hasDataImportBackupContent = activeData.inventory.length > 0 || activeData.patterns.length > 0;
  const dataTabAccessibilityLabel = `${activeAccountName} 数据范围，${activeData.inventory.length} 色库存，${totalBeads} 个拼豆，${activeData.patterns.length} 张图纸，${activePatternBeadTotal} 个图纸用量，可导出或导入完整备份`;
  const accountCount = state?.accounts.length ?? 0;
  const accountTabMetaName = activeAccountName.length > 4 ? `${activeAccountName.slice(0, 4)}...` : activeAccountName;
  const accountTabAccessibilityLabel = `当前账号 ${activeAccountName}，共 ${accountCount} 个账号`;
  const dataActionAccountName = accountTabMetaName;
  const dataImportBackupReadinessText = hasDataImportBackupContent
    ? `当前账号已有 ${dataSummaryInventoryText} 库存和 ${dataSummaryPatternUsageText} 图纸用量；导入前先导出完整备份，之后可用备份文件回退。`
    : `当前账号暂无库存或图纸，可直接导入完整备份；导入后仍只合并到 ${activeAccountName}。`;
  const dataImportTargetDetailText = `完整备份会合并到当前账号 ${activeAccountName}，其他账号不会被覆盖；同色库存按数量累加，图纸会新增到列表顶部。`;
  const dataExportChoiceDetailText = `库存 Excel 只导出 ${activeAccountName} 的库存，适合补货核对；完整备份包含该账号库存、图纸记录和图片，用于换机或迁移。`;
  const dataImportFileDetailText = `导入前建议先导出当前账号完整备份，方便回退；请选择本应用导出的备份 ZIP，库存 Excel 增删记录请从库存页导入。`;
  const dataImportResultDetailText = '导入完成或失败都会提示；成功时会显示本次导入和合并后的色数、拼豆、图纸、图纸用量，方便和备份前导出的文件核对。';
  const excelImportTargetHintText = `Excel 增删记录只会应用到当前账号 ${activeAccountName} 的库存；不会影响其它账号或图纸记录。`;
  const tabSummaries: Record<Tab, string> = {
    inventory: inventoryTabAccessibilityLabel,
    patterns: `${activeData.patterns.length} 张图纸，可开工 ${activeReadyPatternCount} 张，需补货 ${activeShortagePatternCount} 张，已扣减 ${activeDeductedPatternCount} 张`,
    data: dataTabAccessibilityLabel,
    accounts: accountTabAccessibilityLabel,
  };
  const tabItems = TABS.map((item) => {
    const summary = tabSummaries[item.key];
    const selected = tab === item.key;
    return {
      ...item,
      selected,
      accessibilityLabel: isBusy
        ? `切换到${item.label}页，${summary}，处理中`
        : `切换到${item.label}页，${summary}`,
      accessibilityHint: isBusy
        ? '当前正在处理操作，完成前不能切换页面。'
        : selected
          ? `${item.label}页当前已打开；切换页面不会修改库存、图纸或账号数据。`
          : `会打开${item.label}页，只切换工作区，不会修改库存、图纸或账号数据。`,
    };
  });
  const inventorySearchTerm = inventorySearch.trim();
  const normalizedInventoryMardSearch = normalizeMardCode(inventorySearchTerm);
  const normalizedInventoryCocoSearch = normalizeCocoCode(inventorySearchTerm);
  const hasInventorySearch = Boolean(normalizedInventoryMardSearch || normalizedInventoryCocoSearch);
  const filteredInventorySummary = useMemo(
    () => buildFilteredInventorySummary(
      activeData.inventory,
      inventoryFilter,
      lowStockTarget,
      normalizedInventoryMardSearch,
      normalizedInventoryCocoSearch,
    ),
    [activeData.inventory, inventoryFilter, lowStockTarget, normalizedInventoryMardSearch, normalizedInventoryCocoSearch],
  );
  const filteredInventory = filteredInventorySummary.items;
  const inventorySearchLabel = filteredInventorySummary.searchLabel;
  const filteredInventoryTotal = filteredInventorySummary.total;
  const inventoryWindowResetKey = [
    activeAccountId,
    inventoryFilter,
    lowStockTarget,
    normalizedInventoryMardSearch,
    normalizedInventoryCocoSearch,
  ].join('|');
  const [appliedInventoryWindowResetKey, setAppliedInventoryWindowResetKey] = useState(inventoryWindowResetKey);
  useEffect(() => {
    setVisibleInventoryCount(inventoryListInitialVisibleCount);
    setAppliedInventoryWindowResetKey(inventoryWindowResetKey);
  }, [inventoryWindowResetKey]);
  const effectiveVisibleInventoryCount = getEffectiveWindowedVisibleCount(
    visibleInventoryCount,
    inventoryListInitialVisibleCount,
    appliedInventoryWindowResetKey,
    inventoryWindowResetKey,
  );
  const visibleInventory = useMemo(
    () => filteredInventory.slice(0, effectiveVisibleInventoryCount),
    [filteredInventory, effectiveVisibleInventoryCount],
  );
  const visibleInventoryCells = useMemo(() => {
    return visibleInventory.map((item) => {
      const paletteColor = findPaletteColorByMard(item.mard) ?? findPaletteColorByCoco(item.coco);
      const backgroundColor = paletteColor?.hex ?? '#FFFFFF';
      const textColor = readableTextColor(backgroundColor);
      const inventorySearchMatchText = hasInventorySearch
        ? describeInventorySearchMatch(item, normalizedInventoryMardSearch, normalizedInventoryCocoSearch)
        : '';
      const codeLabel = displayCode(item.mard, item.coco);
      const mardLabel = normalizeMardCode(item.mard) || '-';
      const cocoLabel = normalizeCocoCode(item.coco) || '-';
      const accessibilityLabel = `${codeLabel} 当前库存 ${item.count}${inventorySearchMatchText ? `，${inventorySearchMatchText}` : ''}，选择编辑`;
      const accessibilityHint = busyInputAccessibilityHint(`会把 ${codeLabel} 填入单色编辑，当前库存 ${item.count} 个；不会立即修改库存，检查数量后点应用保存。`);
      return { item, backgroundColor, textColor, inventorySearchMatchText, codeLabel, mardLabel, cocoLabel, accessibilityLabel, accessibilityHint };
    });
  }, [hasInventorySearch, normalizedInventoryCocoSearch, normalizedInventoryMardSearch, visibleInventory]);
  const hiddenFilteredInventoryCount = Math.max(0, filteredInventory.length - visibleInventory.length);
  const hasHiddenInventoryRows = hiddenFilteredInventoryCount > 0;
  const isInventoryListExpanded = visibleInventory.length > inventoryListInitialVisibleCount;
  const isShowMoreInventoryDisabled = isBusy;
  const isCollapseInventoryDisabled = isBusy;
  const inventoryWindowSummaryText = formatWindowedListSummaryText(
    visibleInventory.length,
    filteredInventory.length,
    hiddenFilteredInventoryCount,
    '色',
  );
  const showMoreInventoryText = `显示更多 ${Math.min(inventoryListVisibleBatchSize, hiddenFilteredInventoryCount)} 色`;
  const collapseInventoryText = `收起到 ${inventoryListInitialVisibleCount} 色`;
  const showMoreInventoryActionText = showMoreInventoryText;
  const collapseInventoryActionText = collapseInventoryText;
  const inventoryFilterActionText = (label: string, count: number) => `${label} ${count}`;
  const hasCustomInventoryListView = inventoryFilter !== 'all' || hasInventorySearch;
  const isInventoryListViewResetDisabled = !hasCustomInventoryListView || isBusy;
  const inventoryListViewResetActionText = hasCustomInventoryListView ? '恢复全部' : '已全部';
  const inventoryListViewResetAccessibilityLabel = hasCustomInventoryListView ? isBusy ? '恢复全部库存筛选和搜索，处理中' : '恢复全部库存筛选和搜索' : '库存已显示全部筛选和搜索';
  const inventoryListViewResetBaseAccessibilityHint = hasCustomInventoryListView
    ? `会清空库存搜索并切回全部筛选，恢复后显示 ${activeData.inventory.length} 色库存；不会修改库存数量、单色编辑、批量输入或查询草稿。`
    : `当前已显示全部库存，共 ${activeData.inventory.length} 色；不会修改库存数量、单色编辑、批量输入或查询草稿。`;
  const inventoryListViewResetAccessibilityHint = hasCustomInventoryListView
    ? busyClearAccessibilityHint(inventoryListViewResetBaseAccessibilityHint, '库存筛选和搜索')
    : inventoryListViewResetBaseAccessibilityHint;
  const inventoryCellStatusText = isBusy ? '处理中' : '';
  const showMoreInventoryAccessibilityLabel = `显示更多库存，剩余 ${hiddenFilteredInventoryCount} 色`;
  const collapseInventoryAccessibilityLabel = `收起库存列表，当前显示 ${visibleInventory.length} 色，收起到 ${inventoryListInitialVisibleCount} 色`;
  const showMoreInventoryAccessibilityHint = busyListRangeAccessibilityHint('只展开当前库存列表显示范围，不会修改库存数量、单色编辑、批量输入或查询草稿。', '库存列表');
  const collapseInventoryAccessibilityHint = busyListRangeAccessibilityHint('只收起当前库存列表显示范围，不会修改库存数量、单色编辑、批量输入或查询草稿。', '库存列表');
  const inventoryFilterAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能切换库存筛选。` : hint;
  const showMoreInventoryBusyAccessibilityLabel = isBusy ? `${showMoreInventoryAccessibilityLabel}，处理中` : showMoreInventoryAccessibilityLabel;
  const collapseInventoryBusyAccessibilityLabel = isBusy ? `${collapseInventoryAccessibilityLabel}，处理中` : collapseInventoryAccessibilityLabel;
  const activeInventoryFilterLabel = INVENTORY_FILTERS.find((filter) => filter.key === inventoryFilter)?.label ?? '全部';
  const inventoryListViewRestoreSourceText = hasCustomInventoryListView
    ? `从“${activeInventoryFilterLabel}”筛选${hasInventorySearch ? `和“${inventorySearchLabel}”搜索` : ''}恢复到全部`
    : '已保持全部库存';
  const inventorySummaryText = activeData.inventory.length
    ? `当前筛选：${activeInventoryFilterLabel}${hasInventorySearch ? ` · 搜索：${inventorySearchLabel}` : ''} · ${filteredInventory.length} 色 · ${filteredInventoryTotal} 个`
    : '还没有库存记录';
  const inventoryEmptyTitleText = activeData.inventory.length
    ? hasInventorySearch
      ? `当前账号 ${activeAccountName} 在“${activeInventoryFilterLabel}”筛选和“${inventorySearchLabel}”搜索下没有库存。`
      : `当前账号 ${activeAccountName} 在“${activeInventoryFilterLabel}”筛选下没有库存。`
    : `${activeAccountName} 还没有库存记录。`;
  const inventoryEmptyActionText = activeData.inventory.length
    ? hasInventorySearch
      ? '可清空搜索或恢复全部库存筛选；不会修改库存数量、单色编辑、批量输入或查询草稿。'
      : '可点“恢复全部”切回全部库存，或用单色/批量增删、Excel 导入补充对应色号；不会修改现有库存数量或页面草稿。'
    : '可用单色增删、批量增删或 Excel 导入建立当前账号库存。';
  const patternFilterCounts = useMemo(
    () => summarizePatternFilterCountsFromMap(activeData.patterns, activeInventoryCountMap),
    [activeData.patterns, activeInventoryCountMap],
  );
  const patternSearchTerm = patternSearch.trim();
  const normalizedPatternNameSearch = patternSearchTerm.toLowerCase();
  const normalizedPatternMardSearch = normalizeMardCode(patternSearchTerm);
  const normalizedPatternCocoSearch = normalizeCocoCode(patternSearchTerm);
  const hasPatternSearch = Boolean(normalizedPatternNameSearch || normalizedPatternMardSearch || normalizedPatternCocoSearch);
  const filteredPatternSummary = useMemo(
    () => buildFilteredPatternSummary(
      activeData.patterns,
      patternFilter,
      activeInventoryCountMap,
      patternSearchTerm,
      normalizedPatternNameSearch,
      normalizedPatternMardSearch,
      normalizedPatternCocoSearch,
    ),
    [
      activeData.patterns,
      activeInventoryCountMap,
      patternFilter,
      patternSearchTerm,
      normalizedPatternNameSearch,
      normalizedPatternMardSearch,
      normalizedPatternCocoSearch,
    ],
  );
  const filteredPatterns = filteredPatternSummary.patterns;
  const filteredPatternBeadTotal = filteredPatternSummary.total;
  const patternWindowResetKey = [
    activeAccountId,
    patternFilter,
    normalizedPatternNameSearch,
    normalizedPatternMardSearch,
    normalizedPatternCocoSearch,
  ].join('|');
  const [appliedPatternWindowResetKey, setAppliedPatternWindowResetKey] = useState(patternWindowResetKey);
  useEffect(() => {
    setVisiblePatternCount(patternListInitialVisibleCount);
    setAppliedPatternWindowResetKey(patternWindowResetKey);
  }, [patternWindowResetKey]);
  const effectiveVisiblePatternCount = getEffectiveWindowedVisibleCount(
    visiblePatternCount,
    patternListInitialVisibleCount,
    appliedPatternWindowResetKey,
    patternWindowResetKey,
  );
  const visiblePatterns = useMemo(
    () => filteredPatterns.slice(0, effectiveVisiblePatternCount),
    [filteredPatterns, effectiveVisiblePatternCount],
  );
  const visiblePatternCards = useMemo(() => {
    return visiblePatterns.map((pattern) => {
      const cardSummary = summarizePatternCardFromMap(pattern, activeInventoryCountMap);
      const patternSearchMatchText = hasPatternSearch
        ? describePatternSearchMatch(
          pattern,
          normalizedPatternNameSearch,
          normalizedPatternMardSearch,
          normalizedPatternCocoSearch,
        )
        : '';
      const statusMetaText = `${recognitionStatusLabel(pattern.recognitionStatus)}${pattern.recognitionStatus === 'success' ? ` · ${recognitionMethodLabel(pattern.recognition.method)}` : ''} · ${pattern.beads.length} 色 · ${pattern.status === 'deducted' ? '已扣减' : '未扣减'}`;
      const patternRecognitionConfidenceText = pattern.recognitionStatus === 'success'
        ? `识别可信度：${recognitionQualityLabel(pattern.recognition)}`
        : '';
      const stockStatusText = cardSummary.shortageCount && cardSummary.firstShortage
        ? `库存不足 ${cardSummary.shortageCount} 种 · 共缺 ${cardSummary.missingTotal} 个 · ${displayCode(cardSummary.firstShortage.bead.mard, cardSummary.firstShortage.bead.coco)} 缺 ${cardSummary.firstShortage.missing}`
        : '库存充足';
      const canInspect = canInspectPattern(pattern);
      const canDeduct = canDeductPattern(pattern);
      const canRollback = canRollbackPattern(pattern);
      const canRerunRecognition = Boolean(pattern.imageUri) && pattern.status !== 'deducted';
      const patternUnavailableReasonText = !canInspect && pattern.recognitionStatus === 'success' ? patternUnavailableReason(pattern) : '';
      const patternMissingImageReasonText = canInspect && !pattern.imageUri ? '图纸图片未恢复，仍可查看用量和扣减库存。' : '';
      const patternFailedRecoveryText = pattern.recognitionStatus === 'failed' ? '请打开「核对用量」手动补齐，或重新识别。' : '';
      const patternDeductedReasonText = canRollback ? '该图纸已扣减库存，可回退；再次扣减或重新识别需先回退。' : '';
      const patternInspectActionText = pattern.recognitionStatus === 'failed' ? '核对用量' : canInspect ? '明细' : pattern.recognitionStatus === 'success' ? '无明细' : '待识别';
      const patternZoomActionText = pattern.imageUri ? '放大' : '无图片';
      const patternRerunBusyActionText = busy === '保存识别结果' ? '保存中' : '识别中';
      const patternRerunActionText = isBusy ? patternRerunBusyActionText : pattern.status === 'deducted' ? '已扣减' : pattern.imageUri ? '重识别' : '无图片';
      const patternDeductCardBusyActionText = busy === '准备扣减' ? '准备中' : busy === '计算扣减' ? '计算中' : busy === '保存图纸' ? '保存中' : '处理中';
      const patternRollbackCardBusyActionText = busy === '计算回退' ? '计算中' : busy === '保存图纸' ? '保存中' : '处理中';
      const patternDeductActionText = isBusy ? patternDeductCardBusyActionText : pattern.status === 'deducted' ? '已扣减' : canInspect ? '扣减' : pattern.recognitionStatus === 'success' ? '无用量' : '待识别';
      const patternRollbackActionText = isBusy ? patternRollbackCardBusyActionText : pattern.status === 'deducted' ? '回退' : '无需回退';
      const patternExportBusyActionText =
        busy === '导出图纸' ? '导出中'
          : busy === '生成图纸表' ? '生成中'
            : busy === '准备图纸文件' ? '准备中'
              : busy === '保存图纸文件' ? '保存中'
                : busy === '分享图纸文件' ? '分享中'
                  : '导出';
      const patternExportActionText = isBusy && patternExportBusyLabels.has(busy) ? patternExportBusyActionText : canInspect ? '导出' : pattern.recognitionStatus === 'success' ? '无用量' : '待识别';
      const patternDeleteBusyActionText = busy === '计算删除' ? '计算中' : busy === '保存图纸' ? '保存中' : '处理中';
      const patternDeleteActionText = isBusy ? patternDeleteBusyActionText : '删除';
      const patternInspectAccessibilityLabel = isBusy ? `${pattern.name} 明细，处理中` : pattern.recognitionStatus === 'failed' ? `${pattern.name} 核对用量` : canInspect ? `${pattern.name} 明细` : `${pattern.name} 明细，${patternInspectActionText}`;
      const patternZoomAccessibilityLabel = isBusy ? `${pattern.name} 放大，处理中` : pattern.imageUri ? `${pattern.name} 放大` : `${pattern.name} 放大，无图片`;
      const patternRerunAccessibilityLabel = isBusy ? `${pattern.name} 重新识别，${patternRerunBusyActionText}` : canRerunRecognition ? `${pattern.name} 重新识别` : `${pattern.name} 重新识别，${patternRerunActionText}`;
      const patternDeductAccessibilityLabel = isBusy ? `${pattern.name} 扣减，${patternDeductCardBusyActionText}` : canDeduct ? `${pattern.name} 扣减` : `${pattern.name} 扣减，${patternDeductActionText}`;
      const patternRollbackAccessibilityLabel = isBusy ? `${pattern.name} 回退，${patternRollbackCardBusyActionText}` : canRollback ? `${pattern.name} 回退` : `${pattern.name} 回退，无需回退`;
      const patternExportAccessibilityLabel = isBusy && patternExportBusyLabels.has(busy) ? `${pattern.name} 导出，${patternExportBusyActionText}` : isBusy ? `${pattern.name} 导出，处理中` : canInspect ? `${pattern.name} 导出` : `${pattern.name} 导出，${patternExportActionText}`;
      const patternDeleteAccessibilityLabel = isBusy ? `${pattern.name} 删除，${patternDeleteBusyActionText}` : `${pattern.name} 删除`;
      const patternCardUsageText = `${pattern.beads.length} 色 / ${cardSummary.beadTotal} 个`;
      const patternCardStockText = cardSummary.shortageCount
        ? `缺 ${cardSummary.shortageCount} 色 / ${cardSummary.missingTotal} 个`
        : '库存充足';
      const rollbackImpactText = formatRollbackImpactText(getPatternRollbackDeltas(pattern));
      const patternInspectAccessibilityHint = canInspect
        ? `会打开 ${pattern.name} 明细，查看 ${patternCardUsageText}用量和${patternCardStockText}状态；不会扣减库存、修改图纸、账号数据或页面草稿。`
        : '识别成功且有用量明细后才能查看图纸明细。';
      const patternZoomAccessibilityHint = pattern.imageUri
        ? `会打开 ${pattern.name} 全屏图纸，可双指缩放或拖动查看细节；当前 ${patternCardUsageText}用量，${patternCardStockText}；不会修改图纸、库存、账号数据或页面草稿。`
        : '需要保留图纸图片后才能打开全屏查看。';
      const patternRerunAccessibilityHint = canRerunRecognition
        ? `会重新识别 ${pattern.name} 的图纸用量，并替换当前 ${patternCardUsageText}结果；不会立即扣减库存，完成或失败都会提示。`
        : pattern.status === 'deducted'
          ? '已扣减图纸需先回退库存后才能重新识别。'
          : '需要保留图纸图片后才能重新识别。';
      const patternExportAccessibilityHint = canInspect
        ? `会导出 ${pattern.name} 的 ${patternCardUsageText}用量明细，不会修改库存、图纸、账号数据或页面草稿；完成或失败都会提示。`
        : '识别成功且有用量明细后才能导出。';
      const patternRollbackAccessibilityHint = canRollback
        ? `会打开 ${pattern.name} 回退确认，并预览${rollbackImpactText}；确认前不会恢复库存、修改图纸状态、账号数据或页面草稿。`
        : '当前图纸未扣减库存，无需回退。';
      const patternDeleteAccessibilityHint = `会先打开 ${pattern.name} 删除确认，将删除 ${patternCardUsageText}图纸用量；确认前图纸仍保留，不会扣减或回退库存，也不会修改账号数据或页面草稿。`;
      const patternDeductAccessibilityHint = canDeduct
        ? `会先打开 ${pattern.name} 扣减预览，核对 ${patternCardUsageText}用量和${patternCardStockText}状态；确认前不会扣减库存、标记图纸已扣减、修改账号数据或页面草稿。`
        : pattern.status === 'deducted'
          ? '该图纸已扣减库存，需先回退后才能再次扣减。'
          : '识别成功且有用量明细后才能扣减库存。';
      return {
        pattern,
        cardSummary,
        canInspect,
        canDeduct,
        canRollback,
        patternZoomActionText,
        patternRerunActionText,
        patternDeductActionText,
        patternRollbackActionText,
        patternExportActionText,
        patternDeleteActionText,
        patternInspectAccessibilityLabel,
        patternZoomAccessibilityLabel,
        patternRerunAccessibilityLabel,
        patternDeductAccessibilityLabel,
        patternRollbackAccessibilityLabel,
        patternExportAccessibilityLabel,
        patternDeleteAccessibilityLabel,
        patternInspectAccessibilityHint,
        patternZoomAccessibilityHint,
        patternRerunAccessibilityHint,
        patternExportAccessibilityHint,
        patternRollbackAccessibilityHint,
        patternDeleteAccessibilityHint,
        patternDeductAccessibilityHint,
        patternUnavailableReasonText,
        patternMissingImageReasonText,
        patternFailedRecoveryText,
        patternDeductedReasonText,
        isInspectDisabled: (!canInspect && pattern.recognitionStatus !== 'failed') || isBusy,
        isZoomDisabled: !pattern.imageUri || isBusy,
        isRerunRecognitionDisabled: !canRerunRecognition || isBusy,
        isDeductDisabled: !canDeduct || isBusy,
        isRollbackDisabled: !canRollback || isBusy,
        isPatternExportDisabled: !canInspect || isBusy,
        isPatternDeleteDisabled: isBusy,
        deductedSummaryText: canRollback ? describeDeductedDeltas(pattern.deductedDeltas) : '',
        patternSearchMatchText,
        statusMetaText,
        patternRecognitionConfidenceText,
        stockStatusText,
      };
    });
  }, [
    activeInventoryCountMap,
    hasPatternSearch,
    normalizedPatternCocoSearch,
    normalizedPatternMardSearch,
    normalizedPatternNameSearch,
    busy,
    isBusy,
    visiblePatterns,
  ]);
  const hiddenFilteredPatternCount = Math.max(0, filteredPatterns.length - visiblePatterns.length);
  const hasHiddenPatternRows = hiddenFilteredPatternCount > 0;
  const isPatternListExpanded = visiblePatterns.length > patternListInitialVisibleCount;
  const isShowMorePatternsDisabled = isBusy;
  const isCollapsePatternsDisabled = isBusy;
  const patternWindowSummaryText = formatWindowedListSummaryText(
    visiblePatterns.length,
    filteredPatterns.length,
    hiddenFilteredPatternCount,
    '张',
  );
  const showMorePatternsText = `显示更多 ${Math.min(patternListVisibleBatchSize, hiddenFilteredPatternCount)} 张`;
  const collapsePatternsText = `收起到 ${patternListInitialVisibleCount} 张`;
  const showMorePatternsActionText = showMorePatternsText;
  const collapsePatternsActionText = collapsePatternsText;
  const patternFilterActionText = (label: string, count: number) => `${label} ${count}`;
  const hasCustomPatternListView = patternFilter !== 'all' || hasPatternSearch;
  const isPatternListViewResetDisabled = !hasCustomPatternListView || isBusy;
  const patternListViewResetActionText = hasCustomPatternListView ? '恢复全部' : '已全部';
  const patternListViewResetAccessibilityLabel = hasCustomPatternListView ? isBusy ? '恢复全部图纸筛选和搜索，处理中' : '恢复全部图纸筛选和搜索' : '图纸已显示全部筛选和搜索';
  const patternListViewResetBaseAccessibilityHint = hasCustomPatternListView
    ? `会清空图纸搜索并切回全部筛选，恢复后显示 ${activeData.patterns.length} 张图纸；不会修改图纸、库存、账号数据或页面草稿。`
    : `当前已显示全部图纸，共 ${activeData.patterns.length} 张；不会修改图纸、库存、账号数据或页面草稿。`;
  const patternListViewResetAccessibilityHint = hasCustomPatternListView
    ? busyClearAccessibilityHint(patternListViewResetBaseAccessibilityHint, '图纸筛选和搜索')
    : patternListViewResetBaseAccessibilityHint;
  const showMorePatternsAccessibilityLabel = `显示更多图纸，剩余 ${hiddenFilteredPatternCount} 张`;
  const collapsePatternsAccessibilityLabel = `收起图纸列表，当前显示 ${visiblePatterns.length} 张，收起到 ${patternListInitialVisibleCount} 张`;
  const showMorePatternsAccessibilityHint = busyListRangeAccessibilityHint('只展开当前图纸列表显示范围，不会修改图纸、库存、待导入图纸名称或当前选中图纸。', '图纸列表');
  const collapsePatternsAccessibilityHint = busyListRangeAccessibilityHint('只收起当前图纸列表显示范围，不会修改图纸、库存、待导入图纸名称或当前选中图纸。', '图纸列表');
  const patternFilterAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能切换图纸筛选。` : hint;
  const showMorePatternsBusyAccessibilityLabel = isBusy ? `${showMorePatternsAccessibilityLabel}，处理中` : showMorePatternsAccessibilityLabel;
  const collapsePatternsBusyAccessibilityLabel = isBusy ? `${collapsePatternsAccessibilityLabel}，处理中` : collapsePatternsAccessibilityLabel;
  const filteredPatternCombinedShortage = useMemo(() => {
    return buildFilteredPatternCombinedShortage(filteredPatterns, activeInventoryCountMap, totalBeads);
  }, [activeInventoryCountMap, filteredPatterns, totalBeads]);
  const activePatternFilterLabel = PATTERN_FILTERS.find((filter) => filter.key === patternFilter)?.label ?? '全部';
  const patternSearchLabel = filteredPatternSummary.searchLabel;
  const patternListViewRestoreSourceText = hasCustomPatternListView
    ? `从“${activePatternFilterLabel}”筛选${hasPatternSearch ? `和“${patternSearchLabel}”搜索` : ''}恢复到全部`
    : '已保持全部图纸';
  const firstFilteredPatternShortage = filteredPatternCombinedShortage.first;
  const patternSummaryText = activeData.patterns.length
    ? [
      `当前筛选：${activePatternFilterLabel}${hasPatternSearch ? ` · 搜索：${patternSearchLabel}` : ''} · ${filteredPatterns.length} 张 · 总用量 ${filteredPatternBeadTotal} 个`,
      filteredPatternCombinedShortage.activePatternCount
        ? firstFilteredPatternShortage
          ? `合并制作缺 ${filteredPatternCombinedShortage.colorCount} 色 / ${filteredPatternCombinedShortage.missingTotal} 个 · ${displayCode(firstFilteredPatternShortage.mard, firstFilteredPatternShortage.coco)} 缺 ${firstFilteredPatternShortage.missing} · 补齐后当前账号库存 ${filteredPatternCombinedShortage.afterRefillTotal} 个`
          : '合并制作库存充足'
        : '当前筛选无可制作图纸',
    ].join(' · ')
    : '还没有图纸记录';
  const patternEmptyTitleText = activeData.patterns.length
    ? hasPatternSearch
      ? `当前账号 ${activeAccountName} 在“${activePatternFilterLabel}”筛选和“${patternSearchLabel}”搜索下没有图纸。`
      : `当前账号 ${activeAccountName} 在“${activePatternFilterLabel}”筛选下没有图纸。`
    : `${activeAccountName} 还没有导入图纸。`;
  const patternEmptyActionText = activeData.patterns.length
    ? hasPatternSearch
      ? '可清空搜索或恢复全部图纸筛选；不会修改图纸、库存、账号数据或页面草稿。'
      : '可点“恢复全部”切回全部图纸，或先选择图片导入新的图纸；不会修改图纸、库存、账号数据或页面草稿。'
    : '可选择图片导入当前账号，识别完成后会显示用量和缺口。';
  const mardOptions = useMemo(
    () => uniqueSorted(ALL_PALETTE_COLORS.map((item) => item.mard), compareMardCode)
      .map((value) => {
        const pairedColor = findPaletteColorByMard(value);
        const pairedCoco = pairedColor?.coco ?? '';
        return {
          value,
          pairedLabel: pairedCoco ? `COCO ${pairedCoco}` : 'COCO 未标注',
          searchValue: `${value} ${pairedCoco}`.toLowerCase(),
        };
      }),
    [],
  );
  const cocoOptions = useMemo(
    () => uniqueSorted(ALL_PALETTE_COLORS.map((item) => item.coco))
      .map((value) => {
        const pairedMard = findPaletteColorByCoco(value)?.mard ?? '';
        return {
          value,
          pairedLabel: `MARD ${pairedMard}`,
          searchValue: `${value} ${pairedMard}`.toLowerCase(),
        };
      }),
    [],
  );

  const closeColorFieldIfFocused = (field: ColorField) => {
    setFocusedColorField((current) => current === field ? null : current);
  };
  const closeColorSuggestionMenu = () => setFocusedColorField(null);
  const updateSingleDeltaInput = (value: string) => {
    clearErrorNoticeOnInputChange();
    setSingleDelta(value);
  };
  const updateBatchCodesInput = (value: string) => {
    clearErrorNoticeOnInputChange();
    setBatchCodes(value);
  };
  const updateBatchDeltaInput = (value: string) => {
    clearErrorNoticeOnInputChange();
    setBatchDelta(value);
  };
  const updateInventorySearchInput = (value: string) => {
    clearErrorNoticeOnInputChange();
    setInventorySearch(value);
  };
  const updateLowStockTargetInput = (value: string) => {
    clearErrorNoticeOnInputChange();
    setLowStockTargetText(value);
  };
  const updatePatternSearchInput = (value: string) => {
    clearErrorNoticeOnInputChange();
    setPatternSearch(value);
  };
  const updateAccountNameInput = (value: string) => {
    clearErrorNoticeOnInputChange();
    setAccountName(value);
  };
  const updateAccountSearchInput = (value: string) => {
    clearErrorNoticeOnInputChange();
    setAccountSearch(value);
  };
  const updateRenameAccountInput = (value: string) => {
    clearErrorNoticeOnInputChange();
    setEditingAccountName(value);
  };
  const switchTab = (nextTab: Tab) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (nextTab === tab) return;
    closeColorSuggestionMenu();
    workspaceScroll.current?.scrollTo({ y: 0, animated: false });
    setNotice(null);
    setTab(nextTab);
  };
  const switchInventoryFilter = (nextFilter: InventoryFilter) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    closeColorSuggestionMenu();
    const nextFilterLabel = INVENTORY_FILTERS.find((filter) => filter.key === nextFilter)?.label ?? '全部';
    const nextFilteredInventory = buildFilteredInventorySummary(
      activeData.inventory,
      nextFilter,
      lowStockTarget,
      normalizedInventoryMardSearch,
      normalizedInventoryCocoSearch,
    );
    const isSameFilter = nextFilter === inventoryFilter;
    setInventoryFilter(nextFilter);
    notify(
      isSameFilter ? '库存筛选已保持' : '库存筛选已切换',
      `${isSameFilter ? '已保持' : '已切到'}“${nextFilterLabel}”，当前${hasInventorySearch ? `搜索 ${nextFilteredInventory.searchLabel} 下` : ''}显示 ${nextFilteredInventory.items.length} 色 / ${nextFilteredInventory.total} 个；只${isSameFilter ? '确认' : '切换'}库存列表视图，库存数量、单色编辑、批量输入和查询草稿均未改变。`,
      'info',
    );
  };
  const switchPatternFilter = (nextFilter: PatternFilter) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    closeColorSuggestionMenu();
    const nextFilterLabel = PATTERN_FILTERS.find((filter) => filter.key === nextFilter)?.label ?? '全部';
    const nextFilteredPatterns = buildFilteredPatternSummary(
      activeData.patterns,
      nextFilter,
      activeInventoryCountMap,
      patternSearchTerm,
      normalizedPatternNameSearch,
      normalizedPatternMardSearch,
      normalizedPatternCocoSearch,
    );
    const isSameFilter = nextFilter === patternFilter;
    setPatternFilter(nextFilter);
    notify(
      isSameFilter ? '图纸筛选已保持' : '图纸筛选已切换',
      `${isSameFilter ? '已保持' : '已切到'}“${nextFilterLabel}”，当前${hasPatternSearch ? `搜索 ${nextFilteredPatterns.searchLabel} 下` : ''}显示 ${nextFilteredPatterns.patterns.length} 张 / 总用量 ${nextFilteredPatterns.total} 个；只${isSameFilter ? '确认' : '切换'}图纸列表视图，没有修改图纸、库存、账号数据或页面草稿。`,
      'info',
    );
  };
  const resetInventoryListView = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    closeColorSuggestionMenu();
    setInventoryFilter('all');
    setInventorySearch('');
    setVisibleInventoryCount(inventoryListInitialVisibleCount);
    notify('库存筛选已恢复', `${inventoryListViewRestoreSourceText}，已显示全部 ${activeData.inventory.length} 色 / ${totalBeads} 个库存并清空搜索；只恢复库存列表视图，库存数量、单色编辑、批量输入和查询草稿均未改变。`, 'info');
  };
  const resetPatternListView = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    closeColorSuggestionMenu();
    setPatternFilter('all');
    setPatternSearch('');
    setVisiblePatternCount(patternListInitialVisibleCount);
    notify('图纸筛选已恢复', `${patternListViewRestoreSourceText}，已显示全部 ${activeData.patterns.length} 张 / 总用量 ${activePatternBeadTotal} 个图纸并清空搜索；只恢复图纸列表视图，图纸、库存、待导入图纸名称和库存输入草稿均未改变。`, 'info');
  };
  const showMoreInventory = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const nextVisibleCount = Math.min(filteredInventory.length, visibleInventory.length + inventoryListVisibleBatchSize);
    setVisibleInventoryCount(nextVisibleCount);
    notifyWindowedListRangeChange('库存列表已展开', visibleInventory.length, nextVisibleCount, filteredInventory.length, '色', '只调整库存列表显示范围，库存数量、单色编辑、批量输入和查询草稿均未改变。');
  };
  const collapseInventoryList = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    setVisibleInventoryCount(inventoryListInitialVisibleCount);
    notifyWindowedListRangeChange('库存列表已收起', visibleInventory.length, inventoryListInitialVisibleCount, filteredInventory.length, '色', '只调整库存列表显示范围，库存数量、单色编辑、批量输入和查询草稿均未改变。');
  };
  const showMorePatterns = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const nextVisibleCount = Math.min(filteredPatterns.length, visiblePatterns.length + patternListVisibleBatchSize);
    setVisiblePatternCount(nextVisibleCount);
    notifyWindowedListRangeChange('图纸列表已展开', visiblePatterns.length, nextVisibleCount, filteredPatterns.length, '张', '只调整图纸列表显示范围，图纸、库存、待导入图纸名称和当前选中图纸均未改变。');
  };
  const collapsePatternList = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    setVisiblePatternCount(patternListInitialVisibleCount);
    notifyWindowedListRangeChange('图纸列表已收起', visiblePatterns.length, patternListInitialVisibleCount, filteredPatterns.length, '张', '只调整图纸列表显示范围，图纸、库存、待导入图纸名称和当前选中图纸均未改变。');
  };
  const showMoreAccounts = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const nextVisibleCount = Math.min(filteredAccounts.length, visibleAccounts.length + accountListVisibleBatchSize);
    setVisibleAccountCount(nextVisibleCount);
    notifyWindowedListRangeChange('账号列表已展开', visibleAccounts.length, nextVisibleCount, filteredAccounts.length, '个账号', '只调整账号列表显示范围，当前账号未切换，账号列表、库存和图纸数据均未改变。');
  };
  const collapseAccountList = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    setVisibleAccountCount(accountListInitialVisibleCount);
    notifyWindowedListRangeChange('账号列表已收起', visibleAccounts.length, accountListInitialVisibleCount, filteredAccounts.length, '个账号', '只调整账号列表显示范围，当前账号未切换，账号列表、库存和图纸数据均未改变。');
  };

  const onSingleMardChange = (value: string) => {
    clearErrorNoticeOnInputChange();
    const trimmedValue = value.trim();
    if (!trimmedValue) {
      setSingleMard('');
      setSingleCoco('');
      return;
    }
    const matchedColor = findPaletteColorByMard(trimmedValue);
    setSingleMard(matchedColor?.mard ?? value);
    setSingleCoco(matchedColor?.coco ?? '');
    if (matchedColor) {
      closeColorFieldIfFocused('mard');
    }
  };

  const onSingleCocoChange = (value: string) => {
    clearErrorNoticeOnInputChange();
    const trimmedValue = value.trim();
    if (!trimmedValue) {
      setSingleCoco('');
      setSingleMard('');
      return;
    }
    const matchedColor = findPaletteColorByCoco(trimmedValue);
    setSingleCoco(matchedColor?.coco ?? value);
    setSingleMard(matchedColor?.mard ?? '');
    if (matchedColor) {
      closeColorFieldIfFocused('coco');
    }
  };

  const onQueryMardChange = (value: string) => {
    clearErrorNoticeOnInputChange();
    const trimmedValue = value.trim();
    if (!trimmedValue) {
      setQueryMard('');
      setQueryCoco('');
      return;
    }
    const matchedColor = findPaletteColorByMard(trimmedValue);
    setQueryMard(matchedColor?.mard ?? value);
    setQueryCoco(matchedColor?.coco ?? '');
    if (matchedColor) {
      closeColorFieldIfFocused('queryMard');
    }
  };

  const onQueryCocoChange = (value: string) => {
    clearErrorNoticeOnInputChange();
    const trimmedValue = value.trim();
    if (!trimmedValue) {
      setQueryCoco('');
      setQueryMard('');
      return;
    }
    const matchedColor = findPaletteColorByCoco(trimmedValue);
    setQueryCoco(matchedColor?.coco ?? value);
    setQueryMard(matchedColor?.mard ?? '');
    if (matchedColor) {
      closeColorFieldIfFocused('queryCoco');
    }
  };

  const queryColor = findPaletteColorByMard(queryMard) ?? findPaletteColorByCoco(queryCoco);
  const trimmedQueryMard = queryMard.trim();
  const trimmedQueryCoco = queryCoco.trim();
  const hasQueryInput = Boolean(trimmedQueryMard || trimmedQueryCoco);
  const activePatternById = useMemo(
    () => buildPatternById(activeData.patterns),
    [activeData.patterns],
  );
  const queryResultLabel = queryColor
    ? `${queryColor.mard} / ${queryColor.coco}`
    : hasQueryInput
      ? '未找到该色号'
      : '请选择或输入 MARD/COCO 色号';
  const queryInputSummary = !queryColor && hasQueryInput
    ? `输入：${[
      trimmedQueryMard ? `MARD ${trimmedQueryMard}` : '',
      trimmedQueryCoco ? `COCO ${trimmedQueryCoco}` : '',
    ].filter(Boolean).join(' · ')}`
    : '';
  const queryInventoryCount = queryColor ? getMappedInventoryCount(activeInventoryCountMap, queryColor) : 0;
  const queryResultCount = queryColor ? String(queryInventoryCount) : '-';
  const queryReplenishAmount = queryColor ? Math.max(0, lowStockTarget - queryInventoryCount) : 0;
  const queryResultStatus = queryColor
    ? queryInventoryCount < lowStockTarget
      ? `低库存 · 建议补到 ${lowStockTarget} 个 · 需补 ${queryReplenishAmount}`
      : queryInventoryCount === lowStockTarget
        ? `已达到补货目标 · 当前 ${queryInventoryCount} 个`
      : '库存充足'
    : hasQueryInput
      ? '无法判断库存状态'
      : '';
  const queryPatternDemand = useMemo(() => {
    if (!queryColor) {
      return null;
    }
    return buildQueryPatternDemand(activeData.patterns, queryColor, queryInventoryCount);
  }, [activeData.patterns, queryColor, queryInventoryCount]);
  const queryMakeReadinessText = queryColor && queryPatternDemand
    ? queryPatternDemand.patternCount
      ? queryPatternDemand.combinedMissing
        ? `制作判断：当前库存 ${queryInventoryCount} 个，未扣减图纸合计需要 ${queryPatternDemand.totalRequired} 个，还缺 ${queryPatternDemand.combinedMissing} 个；补齐后当前账号库存 ${totalBeads + queryPatternDemand.combinedMissing} 个。`
        : `制作判断：当前库存 ${queryInventoryCount} 个，未扣减图纸合计需要 ${queryPatternDemand.totalRequired} 个，库存充足，直接制作无需补该色。`
      : `制作判断：当前库存 ${queryInventoryCount} 个，未扣减图纸没有使用该色；只需按补货目标决定是否补库存。`
    : '';
  const queryReplenishmentChoiceText = queryColor
    ? queryPatternDemand?.combinedMissing
      ? queryReplenishAmount > queryPatternDemand.combinedMissing
        ? `补货选择：补货目标需补 ${queryReplenishAmount} 个，图纸缺口需补 ${queryPatternDemand.combinedMissing} 个；若只做当前未扣减图纸，点“补图纸”更少。`
        : queryReplenishAmount < queryPatternDemand.combinedMissing
          ? `补货选择：补货目标需补 ${queryReplenishAmount} 个，图纸缺口需补 ${queryPatternDemand.combinedMissing} 个；若要做完相关图纸，点“补图纸”。`
          : `补货选择：补货目标和图纸缺口都需补 ${queryReplenishAmount} 个，点“补齐”或“补图纸”都会生成同样数量。`
      : queryReplenishAmount > 0
        ? `补货选择：当前未扣减图纸无需该色，只需按补货目标补 ${queryReplenishAmount} 个可点“补齐”。`
        : '补货选择：补货目标和未扣减图纸都无需补该色。'
    : '';
  const trimmedSingleMard = singleMard.trim();
  const trimmedSingleCoco = singleCoco.trim();
  const trimmedSingleDelta = singleDelta.trim();
  const hasSingleEditColorInput = Boolean(trimmedSingleMard || trimmedSingleCoco);
  const singlePreview = useMemo(() => {
    const delta = buildBeadDelta(trimmedSingleMard, trimmedSingleCoco, trimmedSingleDelta);
    if (!delta || !trimmedSingleDelta) {
      return null;
    }
    const current = getMappedInventoryCount(activeInventoryCountMap, delta);
    const previousTotal = totalBeads;
    const next = Math.max(0, current + delta.delta);
    const patternDemandAfterEdit = buildQueryPatternDemand(activeData.patterns, delta, next);
    const nextInventoryMap = new Map(activeInventoryCountMap);
    nextInventoryMap.set(`${delta.mard}::${delta.coco}`, next);
    const affectedPatterns = activeData.patterns.filter((pattern) =>
      canDeductPattern(pattern) &&
      pattern.beads.some((item) =>
        normalizeMardCode(item.mard) === delta.mard ||
        normalizeCocoCode(item.coco) === delta.coco,
      ),
    );
    const readyPatternNames: string[] = [];
    const shortagePatternNames: string[] = [];
    for (const pattern of affectedPatterns) {
      if (hasPatternShortageFromMap(nextInventoryMap, pattern)) {
        shortagePatternNames.push(pattern.name);
      } else {
        readyPatternNames.push(pattern.name);
      }
    }
    const affectedPatternNames = sortPatternNames(affectedPatterns.map((pattern) => pattern.name));
    const patternNamesText = affectedPatternNames.length
      ? `涉及图纸：${formatNamedPatternList(affectedPatternNames)}。`
      : '';
    const patternReadinessParts = [
      readyPatternNames.length ? `可开工：${formatNamedPatternList(sortPatternNames(readyPatternNames))}` : '',
      shortagePatternNames.length ? `仍需补货：${formatNamedPatternList(sortPatternNames(shortagePatternNames))}` : '',
    ].filter(Boolean);
    const patternReadinessText = patternReadinessParts.length
      ? `应用后状态：${patternReadinessParts.join('；')}。`
      : '';
    const patternImpactText = patternDemandAfterEdit.patternCount
      ? patternDemandAfterEdit.combinedMissing
        ? `图纸影响：应用后该色库存 ${next} 个，未扣减图纸合计需要 ${patternDemandAfterEdit.totalRequired} 个，还缺 ${patternDemandAfterEdit.combinedMissing} 个。`
        : `图纸影响：应用后该色库存 ${next} 个，未扣减图纸合计需要 ${patternDemandAfterEdit.totalRequired} 个，图纸仍可制作。`
      : '图纸影响：未扣减图纸没有使用该色。';
    return {
      code: displayCode(delta.mard, delta.coco),
      current,
      next,
      delta: delta.delta,
      impactText: describePreviewImpact(delta.delta, current, next),
      patternImpactText,
      patternNamesText,
      patternReadinessText,
      previousTotal,
      nextTotal: previousTotal + next - current,
    };
  }, [activeData.patterns, activeInventoryCountMap, trimmedSingleMard, trimmedSingleCoco, trimmedSingleDelta, totalBeads]);
  const hasSingleEditInput = Boolean(hasSingleEditColorInput || trimmedSingleDelta);
  const singleEditDraftInputText = describeSingleEditDraftInput(hasSingleEditColorInput, Boolean(trimmedSingleDelta));
  const singleEditMatchedColor = hasSingleEditColorInput ? findPaletteColorByMard(trimmedSingleMard) ?? findPaletteColorByCoco(trimmedSingleCoco) : null;
  const singleEditInvalidReason = hasSingleEditInput && !singlePreview
    ? describeSingleEditInvalidReason(trimmedSingleMard, trimmedSingleCoco, trimmedSingleDelta)
    : '';
  const patternAction = patternActionId ? activePatternById.get(patternActionId) ?? null : null;
  const patternActionData = patternActionDialogData?.patternId === patternActionId ? patternActionDialogData : null;
  const rollbackPatternTarget = rollbackPatternId ? activePatternById.get(rollbackPatternId) ?? null : null;
  const rollbackPatternImpactText = useMemo(() => {
    if (!rollbackPatternTarget) {
      return "";
    }
    const rollbackImpactText = formatRollbackImpactText(getPatternRollbackDeltas(rollbackPatternTarget));
    return `将恢复该图纸上次实际扣减的库存，${rollbackImpactText}。`;
  }, [rollbackPatternTarget]);
  const rollbackPatternConfirmText = rollbackPatternTarget
    ? `确认回退「${rollbackPatternTarget.name}」？`
    : '';
  const rollbackPatternDialogAccessibilityHint = [rollbackPatternConfirmText, rollbackPatternImpactText].filter(Boolean).join(' ');
  const deletePatternTarget = deletePatternId ? activePatternById.get(deletePatternId) ?? null : null;
  const deletePatternImpactText = useMemo(() => {
    if (!deletePatternTarget) {
      return "";
    }
    return `将删除 ${deletePatternTarget.beads.length} 色图纸用量；库存数量不会扣减或回退，已扣减图纸删除后也不会自动恢复库存。`;
  }, [deletePatternTarget]);
  const deletePatternConfirmText = deletePatternTarget
    ? `确认删除「${deletePatternTarget.name}」？`
    : '';
  const deletePatternDialogAccessibilityHint = [deletePatternConfirmText, deletePatternImpactText].filter(Boolean).join(' ');
  const selectedPatternDetail = selectedPatternDetailData?.patternId === selectedPattern?.id ? selectedPatternDetailData : null;
  const visibleSelectedPatternRows = useMemo(
    () => selectedPatternDetail ? selectedPatternDetail.rows.slice(0, visiblePatternDetailCount) : [],
    [selectedPatternDetail, visiblePatternDetailCount],
  );
  const hiddenSelectedPatternRowCount = selectedPatternDetail
    ? Math.max(0, selectedPatternDetail.rows.length - visibleSelectedPatternRows.length)
    : 0;
  const hasHiddenPatternDetailRows = hiddenSelectedPatternRowCount > 0;
  const isPatternDetailListExpanded = visibleSelectedPatternRows.length > patternDetailInitialVisibleCount;
  const isShowMorePatternDetailRowsDisabled = isBusy;
  const isCollapsePatternDetailRowsDisabled = isBusy;
  const patternDetailWindowSummaryText = selectedPatternDetail
    ? formatWindowedListSummaryText(
      visibleSelectedPatternRows.length,
      selectedPatternDetail.rows.length,
      hiddenSelectedPatternRowCount,
      '色',
    )
    : '';
  const showMorePatternDetailText = `显示更多 ${Math.min(patternDetailVisibleBatchSize, hiddenSelectedPatternRowCount)} 色`;
  const collapsePatternDetailText = `收起到 ${patternDetailInitialVisibleCount} 色`;
  const showMorePatternDetailActionText = showMorePatternDetailText;
  const collapsePatternDetailActionText = collapsePatternDetailText;
  const showMorePatternDetailAccessibilityLabel = `显示更多图纸明细，剩余 ${hiddenSelectedPatternRowCount} 色`;
  const collapsePatternDetailAccessibilityLabel = `收起图纸明细，当前显示 ${visibleSelectedPatternRows.length} 色，收起到 ${patternDetailInitialVisibleCount} 色`;
  const showMorePatternDetailAccessibilityHint = busyListRangeAccessibilityHint('只展开当前图纸明细显示范围，不会修改图纸数据或库存。', '图纸明细');
  const collapsePatternDetailAccessibilityHint = busyListRangeAccessibilityHint('只收起当前图纸明细显示范围，不会修改图纸数据或库存。', '图纸明细');
  const showMorePatternDetailBusyAccessibilityLabel = isBusy ? `${showMorePatternDetailAccessibilityLabel}，处理中` : showMorePatternDetailAccessibilityLabel;
  const collapsePatternDetailBusyAccessibilityLabel = isBusy ? `${collapsePatternDetailAccessibilityLabel}，处理中` : collapsePatternDetailAccessibilityLabel;
  const patternDetailUsageText = selectedPatternDetail
    ? `${selectedPatternDetail.colorCount} 色 / ${selectedPatternDetail.total} 个`
    : '';
  const patternDetailStockStatusText = selectedPattern?.status === 'deducted' ? '已扣减本次用量' : selectedPatternDetail?.shortageCount
    ? `缺 ${selectedPatternDetail.shortageCount} 色 / ${selectedPatternDetail.missingTotal} 个`
    : '库存充足';
  const patternDetailAfterRefillText = selectedPatternDetail?.shortageCount
    ? `补齐后当前账号库存 ${selectedPatternDetail.afterRefillTotal} 个`
    : '';
  const showMorePatternDetailRows = () => {
    if (!selectedPatternDetail || isActionBlockedByBusy()) {
      return;
    }
    const nextVisibleCount = Math.min(selectedPatternDetail.rows.length, visibleSelectedPatternRows.length + patternDetailVisibleBatchSize);
    setVisiblePatternDetailCount(nextVisibleCount);
    notifyWindowedListRangeChange('图纸明细已展开', visibleSelectedPatternRows.length, nextVisibleCount, selectedPatternDetail.rows.length, '色', '只调整图纸明细显示范围，图纸数据和库存均未改变。');
  };
  const collapsePatternDetailRows = () => {
    if (!selectedPatternDetail || isActionBlockedByBusy()) {
      return;
    }
    resetPatternDetailWindow();
    notifyWindowedListRangeChange('图纸明细已收起', visibleSelectedPatternRows.length, patternDetailInitialVisibleCount, selectedPatternDetail.rows.length, '色', '只调整图纸明细显示范围，图纸数据和库存均未改变。');
  };
  const trimmedPatternName = patternName.trim();
  const hasPatternNameInput = Boolean(trimmedPatternName);
  const isPatternNameClearDisabled = !hasPatternNameInput || isBusy;
  const selectedPatternName = selectedPattern?.name ?? '';
  const selectedPatternStatusText = selectedPattern
    ? `${recognitionStatusLabel(selectedPattern.recognitionStatus)}${selectedPattern.recognitionStatus === 'success' ? ` · ${recognitionMethodLabel(selectedPattern.recognition.method)}` : ''} · ${selectedPattern.status === 'deducted' ? '已扣减' : '未扣减'}`
    : '';
  const selectedPatternRecognitionConfidenceText = selectedPattern?.recognitionStatus === 'success'
    ? recognitionQualityLabel(selectedPattern.recognition)
    : '';
  const selectedPatternNoteText = selectedPattern?.recognition.note ?? '';
  const selectedPatternDialogAccessibilityHint = [
    selectedPatternName,
    selectedPatternStatusText,
    selectedPatternRecognitionConfidenceText,
    patternDetailUsageText,
    patternDetailStockStatusText,
    patternDetailAfterRefillText,
  ].filter(Boolean).join('，');
  const selectedPatternShortageFillLabel = `${selectedPatternName} 从明细填入缺口到批量输入`;
  const selectedPatternZoomLabel = `${selectedPatternName} 打开全屏`;
  const patternShortageFillBusyActionText = busy === '生成缺口' ? '生成中' : busy === '整理缺口' ? '整理中' : '处理中';
  const selectedPatternShortageFillAccessibilityLabel = isBusy ? `${selectedPatternShortageFillLabel}，${patternShortageFillBusyActionText}` : selectedPatternShortageFillLabel;
  const selectedPatternShortageFillAccessibilityHint = selectedPatternDetail?.shortageCount
    ? `会把 ${selectedPatternDetail.shortageCount} 色图纸缺口填入批量输入，共缺 ${selectedPatternDetail.missingTotal} 个；仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${selectedPatternDetail.afterRefillTotal} 个。`
    : unavailableBatchInputAccessibilityHint;
  const selectedPatternZoomAccessibilityLabel = isBusy ? `${selectedPatternZoomLabel}，处理中` : selectedPatternZoomLabel;
  const selectedPatternZoomAccessibilityHint = busyPatternCardActionAccessibilityHint('会打开全屏图纸，可双指缩放或拖动查看细节；不会修改图纸、库存、账号数据或页面草稿。');
  const selectedPatternCloseActionText = '关闭';
  const selectedPatternCloseAccessibilityLabel = isBusy ? '关闭图纸明细，处理中' : '关闭图纸明细';
  const selectedPatternCloseAccessibilityHint = busyDismissAccessibilityHint('只会关闭图纸明细并返回图纸列表，不会修改图纸、库存、账号数据或页面草稿。');
  const selectedPatternShortageFillActionText = isBusy ? patternShortageFillBusyActionText : '补齐该图纸缺口';
  const selectedPatternZoomActionText = '打开全屏';
  const zoomedPatternTitleText = zoomedPattern?.name ?? '';
  const zoomedPatternBeadTotal = useMemo(
    () => zoomedPattern ? totalPatternBeads(zoomedPattern) : 0,
    [zoomedPattern],
  );
  const zoomedPatternSubtitleText = useMemo(
    () => zoomedPattern
      ? `${recognitionStatusLabel(zoomedPattern.recognitionStatus)}${zoomedPattern.recognitionStatus === 'success' ? ` · ${recognitionQualityLabel(zoomedPattern.recognition)}` : ''} · ${zoomedPattern.beads.length} 色 / ${zoomedPatternBeadTotal} 个 · ${zoomedPattern.status === 'deducted' ? '已扣减' : '未扣减'}`
      : '',
    [zoomedPattern, zoomedPatternBeadTotal],
  );
  const zoomedPatternModalAccessibilityHint = '双指缩放或拖动查看图纸细节，关闭后返回图纸明细';
  const zoomedPatternCloseActionText = '关闭';
  const zoomedPatternCloseAccessibilityLabel = isBusy ? '关闭全屏图纸，处理中' : '关闭全屏图纸';
  const zoomedPatternCloseAccessibilityHint = busyDismissAccessibilityHint('只会关闭全屏图纸并返回图纸明细，不会修改图纸、库存、账号数据或页面草稿。');
  const patternActionShortage = patternActionData?.shortage ?? [];
  const patternActionShortagePreviewRows = patternActionData?.shortagePreviewRows ?? [];
  const patternActionShortageCount = patternActionData?.shortageCount ?? 0;
  const hiddenPatternActionShortageCount = patternActionData?.hiddenShortageCount ?? 0;
  const patternActionShortageSummaryText = patternActionData?.shortageSummaryText ?? "";
  const patternActionAfterRefillText = patternActionData?.afterRefillText ?? "";
  const hiddenPatternActionShortageText = patternActionData?.hiddenShortageText ?? "";
  const patternActionPreview = patternActionData?.preview ?? null;
  const isPatternShortageFillDisabled = !patternAction || isBusy;
  const isPatternDeductConfirmDisabled = patternActionShortageCount > 0 || !patternAction || isBusy;
  const isPatternForceDeductDisabled = !patternAction || isBusy;
  const patternShortageFillActionText = isBusy ? patternShortageFillBusyActionText : '补齐缺口';
  const patternShortageFillAccessibilityLabel = isBusy ? `填入图纸缺口到批量输入，${patternShortageFillBusyActionText}` : '填入图纸缺口到批量输入';
  const patternShortageFillAccessibilityHint = patternActionShortageCount
    ? `会把 ${patternActionShortageCount} 色图纸缺口填入批量输入，共缺 ${patternActionData?.shortageTotal ?? 0} 个；仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${patternActionData?.afterRefillTotal ?? totalBeads} 个。`
    : unavailableBatchInputAccessibilityHint;
  const patternDeductBusyActionText = busy === '计算扣减' ? '计算中' : '保存中';
  const patternRollbackBusyActionText = busy === '计算回退' ? '计算中' : '保存中';
  const patternDeleteBusyActionText = busy === '计算删除' ? '计算中' : '保存中';
  const patternDeductConfirmActionText = isBusy ? patternDeductBusyActionText : patternActionShortageCount ? '先补缺口' : '数量扣减';
  const patternForceDeductActionText = isBusy ? patternDeductBusyActionText : '数量强制扣减';
  const patternDeductConfirmAccessibilityLabel = isBusy
    ? `确认扣减图纸库存，${patternDeductBusyActionText}`
    : patternActionShortageCount
      ? '确认扣减图纸库存，先补缺口'
      : '确认扣减图纸库存';
  const patternDeductConfirmAccessibilityHint = patternActionShortageCount
    ? '库存不足时普通扣减不可用，可先补齐缺口或使用强制扣减。'
    : busyConfirmActionAccessibilityHint(
      appendCompletionFeedbackHint('会按该图纸用量扣减当前账号库存，并把图纸标记为已扣减。'),
      '重复确认扣减',
    );
  const patternForceDeductAccessibilityLabel = isBusy
    ? `强制扣减图纸库存到零，${patternDeductBusyActionText}`
    : '强制扣减图纸库存到零，数量强制扣减';
  const patternForceDeductAccessibilityHint = busyConfirmActionAccessibilityHint(
    appendCompletionFeedbackHint('库存不足时也会扣减该图纸用量，缺货颜色会扣到零，并把图纸标记为已扣减。'),
    '重复强制扣减',
  );
  const isPatternRollbackConfirmDisabled = !rollbackPatternTarget || isBusy;
  const isPatternDeleteConfirmDisabled = !deletePatternTarget || isBusy;
  const dialogCancelActionText = '取消';
  const patternActionCancelAccessibilityLabel = isBusy ? '取消图纸扣减，处理中' : '取消图纸扣减';
  const patternRollbackCancelAccessibilityLabel = isBusy ? '取消回退图纸，处理中' : '取消回退图纸';
  const patternDeleteCancelAccessibilityLabel = isBusy ? '取消删除图纸，处理中' : '取消删除图纸';
  const accountDeleteCancelAccessibilityLabel = isBusy ? '取消删除账号，处理中' : '取消删除账号';
  const patternActionCancelAccessibilityHint = busyDismissAccessibilityHint('只会关闭扣减确认，图纸保持未扣减；不会扣减库存、修改图纸状态、账号数据或页面草稿。');
  const patternRollbackCancelAccessibilityHint = busyDismissAccessibilityHint('只会关闭回退确认，图纸保持已扣减；不会恢复库存、修改图纸状态、账号数据或页面草稿。');
  const patternDeleteCancelAccessibilityHint = busyDismissAccessibilityHint('只会关闭删除确认，图纸会保留；不会删除图纸、扣减或回退库存，也不会修改账号数据或页面草稿。');
  const accountDeleteCancelAccessibilityHint = busyDismissAccessibilityHint('只会关闭删除确认，不会删除账号、切换账号或修改库存、图纸、账号数据。');
  const patternRollbackConfirmActionText = isBusy ? patternRollbackBusyActionText : '回退';
  const patternDeleteConfirmActionText = isBusy ? patternDeleteBusyActionText : '删除';
  const patternRollbackConfirmAccessibilityLabel = isBusy ? `确认回退图纸库存，${patternRollbackBusyActionText}` : '确认回退图纸库存';
  const patternDeleteConfirmAccessibilityLabel = isBusy ? `确认删除图纸，${patternDeleteBusyActionText}` : '确认删除图纸';
  const patternRollbackConfirmAccessibilityHint = busyConfirmActionAccessibilityHint(
    appendCompletionFeedbackHint(rollbackPatternImpactText || '会恢复该图纸上次实际扣减的库存。'),
    '重复确认回退',
  );
  const patternDeleteConfirmAccessibilityHint = busyConfirmActionAccessibilityHint(
    appendCompletionFeedbackHint(deletePatternImpactText || '会删除图纸记录，库存数量不会扣减或回退，已扣减图纸删除后也不会自动恢复库存。'),
    '重复确认删除图纸',
  );
  const isPatternSearchClearDisabled = !hasPatternSearch || isBusy;
  const patternNameClearActionText = hasPatternNameInput ? '清空' : '无内容';
  const patternSearchClearActionText = hasPatternSearch ? '清空' : '无内容';
  const patternNameClearAccessibilityLabel = hasPatternNameInput ? isBusy ? '清空图纸名称，处理中' : '清空图纸名称' : '图纸名称暂无内容可清空';
  const patternSearchClearAccessibilityLabel = hasPatternSearch ? isBusy ? '清空图纸搜索，处理中' : '清空图纸搜索' : '图纸搜索暂无内容可清空';
  const patternNameInputAccessibilityHint = '输入内容只会作为待导入图纸名称，选择图片并识别后才会新增图纸。';
  const patternSearchInputAccessibilityHint = '按图纸名称、MARD 或 COCO 色号筛选图纸列表，只改变显示结果，不会修改图纸、库存、账号数据或页面草稿。';
  const patternSearchScopeHintText = '可按图纸名称、MARD 或 COCO 色号搜索图纸，并可和全部、充足、缺口、已扣减筛选叠加；不会修改图纸、库存、账号数据或页面草稿。';
  const patternNameClearAccessibilityHint = hasPatternNameInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '图纸名称输入') : '当前没有可清空的图纸名称输入。';
  const patternSearchClearAccessibilityHint = hasPatternSearch ? busyClearAccessibilityHint(inputClearAccessibilityHint, '图纸搜索输入') : '当前没有可清空的图纸搜索输入。';
  const isFilteredPatternShortageFillDisabled = !filteredPatternCombinedShortage.colorCount || isBusy;
  const filteredPatternShortageFillBusyActionText = busy === '生成筛选缺口' ? '生成中' : busy === '整理筛选缺口' ? '整理中' : '处理中';
  const filteredPatternShortageFillText = isBusy
    ? filteredPatternShortageFillBusyActionText
    : filteredPatternCombinedShortage.colorCount
    ? '补齐当前筛选缺口'
    : '当前筛选无需补货';
  const filteredPatternShortageFillAccessibilityLabel = isBusy
    ? `填入当前筛选图纸合并缺口到批量输入，${filteredPatternShortageFillBusyActionText}`
    : filteredPatternCombinedShortage.colorCount
      ? '填入当前筛选图纸合并缺口到批量输入'
      : '填入当前筛选图纸合并缺口到批量输入，当前筛选无需补货';
  const filteredPatternShortageFillAccessibilityHint = filteredPatternCombinedShortage.colorCount
    ? `会把当前筛选 ${filteredPatternCombinedShortage.activePatternCount} 张可制作图纸的合并缺口填入批量输入，共 ${filteredPatternCombinedShortage.colorCount} 色 / ${filteredPatternCombinedShortage.missingTotal} 个；仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${filteredPatternCombinedShortage.afterRefillTotal} 个。`
    : unavailableBatchInputAccessibilityHint;
  const isDataLowStockFillDisabled = !hasLowStockReplenishment || isBusy;
  const isInventoryExportDisabled = isBusy;
  const isBackupExportDisabled = isBusy;
  const isBackupImportDisabled = isBusy;
  const isExcelImportBusy = excelImportBusyLabels.has(busy);
  const isPatternImportBusy = patternImportBusyLabels.has(busy);
  const isInventoryExportBusy = inventoryExportBusyLabels.has(busy);
  const isBackupExportProgressBusy = backupExportBusyLabels.has(busy) || busy.startsWith(backupExportPatternProgressLabelPrefix);
  const isBackupExportBusy = isBackupExportProgressBusy;
  const isBackupImportProgressBusy = backupImportProgressBusyLabels.has(busy) || busy.startsWith('还原图纸 ');
  const isBackupImportBusy = busy === '选择备份' || isBackupImportProgressBusy;
  const excelImportActionText = busy === '选择 Excel' ? '选择中' : isExcelImportBusy ? '导入中' : `Excel 导入到${dataActionAccountName}`;
  const patternImportActionText = busy === '选择图纸' ? '选择中' : busy === '准备图纸' ? '准备中' : busy === '识别图纸' ? '识别中' : busy === '保存识别结果' ? '保存中' : '选择图片并识别';
  const inventoryExportActionText = isInventoryExportBusy ? '导出中' : `导出${dataActionAccountName}库存 Excel`;
  const backupExportActionText = isBackupExportProgressBusy ? '导出中' : `导出${dataActionAccountName}完整备份`;
  const backupImportActionText = busy === '选择备份' ? '选择中' : isBackupImportProgressBusy ? '导入中' : `导入备份到${dataActionAccountName}`;
  const excelImportBusyAccessibilityText = isExcelImportBusy ? excelImportActionText : '处理中';
  const patternImportBusyAccessibilityText = isPatternImportBusy ? patternImportActionText : '处理中';
  const inventoryExportBusyAccessibilityText = isInventoryExportBusy ? inventoryExportActionText : '处理中';
  const backupExportBusyAccessibilityText = isBackupExportBusy ? backupExportActionText : '处理中';
  const backupImportBusyAccessibilityText = isBackupImportBusy ? backupImportActionText : '处理中';
  const excelImportAccessibilityLabel = isBusy ? `导入 Excel 库存增删记录到${activeAccountName}，${excelImportBusyAccessibilityText}` : `导入 Excel 库存增删记录到${activeAccountName}`;
  const patternImportAccessibilityLabel = isBusy ? `选择图纸图片并识别到${activeAccountName}，${patternImportBusyAccessibilityText}` : `选择图纸图片并识别到${activeAccountName}`;
  const inventoryExportAccessibilityLabel = isBusy ? `导出${activeAccountName}库存 Excel，${inventoryExportBusyAccessibilityText}` : `导出${activeAccountName}库存 Excel`;
  const backupExportAccessibilityLabel = isBusy ? `导出${activeAccountName}完整数据备份，${backupExportBusyAccessibilityText}` : `导出${activeAccountName}完整数据备份`;
  const backupImportAccessibilityLabel = isBusy ? `导入完整数据备份到${activeAccountName}，${backupImportBusyAccessibilityText}` : `导入完整数据备份到${activeAccountName}`;
  const excelImportBaseAccessibilityHint = `会打开文件选择器，并把 Excel 增删记录应用到当前账号：${activeAccount?.name ?? '当前账号'}；正数增加、负数扣减，其他账号不会被修改，完成或失败都会提示。`;
  const excelImportAccessibilityHint = busyFileActionAccessibilityHint(excelImportBaseAccessibilityHint, '再次导入 Excel');
  const patternImportBaseAccessibilityHint = `会打开图片选择器，以 ${trimmedPatternName || '图片文件名'} 新增图纸到当前账号：${activeAccount?.name ?? '当前账号'}，并在后台识别用量；不会立即扣减库存，完成或失败都会提示。`;
  const patternImportAccessibilityHint = busyFileActionAccessibilityHint(patternImportBaseAccessibilityHint, '选择或识别新图纸');
  const inventoryExportBaseAccessibilityHint = `会导出 ${activeAccount?.name ?? '当前账号'} 的库存 Excel，适合补货核对；不会修改库存、图纸或账号数据，完成或失败都会提示。`;
  const inventoryExportAccessibilityHint = busyFileActionAccessibilityHint(inventoryExportBaseAccessibilityHint, '再次导出库存');
  const backupExportBaseAccessibilityHint = `会导出 ${activeAccount?.name ?? '当前账号'} 的完整备份，包含库存、图纸记录和图片；不会修改账号数据，完成或失败都会提示。`;
  const backupExportAccessibilityHint = busyFileActionAccessibilityHint(backupExportBaseAccessibilityHint, '再次导出完整备份');
  const backupImportBaseAccessibilityHint = `会打开文件选择器，并把完整备份合并到当前账号：${activeAccount?.name ?? '当前账号'}；其他账号不会被覆盖，同色库存按数量累加，图纸会新增到列表顶部，完成或失败都会提示。`;
  const backupImportAccessibilityHint = busyFileActionAccessibilityHint(backupImportBaseAccessibilityHint, '再次导入完整备份');
  const dataLowStockFillActionText = isBusy ? lowStockBatchFillBusyActionText : hasLowStockReplenishment ? '填入补货' : '无需补货';
  const dataLowStockFillAccessibilityLabel = isBusy
    ? `从数据概览填入低库存补货到批量输入，${lowStockBatchFillBusyActionText}`
    : hasLowStockReplenishment
      ? '从数据概览填入低库存补货到批量输入'
      : '从数据概览填入低库存补货到批量输入，无需补货';
  const deleteAccountTarget = deleteAccountId ? accountById.get(deleteAccountId) ?? null : null;
  const deleteAccountNextActiveName = useMemo(() => {
    if (!state || !deleteAccountTarget || state.accounts.length <= 1) {
      return "";
    }
    const remainingAccounts = state.accounts.filter((account) => account.id !== deleteAccountTarget.id);
    if (state.activeAccountId !== deleteAccountTarget.id) {
      return activeAccountName;
    }
    return remainingAccounts[0]?.name ?? "";
  }, [activeAccountName, deleteAccountTarget, state]);
  const isAccountDeleteConfirmDisabled = !deleteAccountTarget || isBusy;
  const accountDeleteConfirmBusyActionText = busy === '整理删除' ? '整理中' : '保存中';
  const accountDeleteConfirmActionText = isBusy ? accountDeleteConfirmBusyActionText : '删除账号';
  const accountDeleteConfirmAccessibilityLabel = isBusy ? `确认删除账号，${accountDeleteConfirmBusyActionText}` : '确认删除账号';
  const accountSearchTerm = accountSearch.trim();
  const normalizedAccountNameSearch = accountSearchTerm.toLowerCase();
  const normalizedAccountMardSearch = normalizeMardCode(accountSearchTerm);
  const normalizedAccountCocoSearch = normalizeCocoCode(accountSearchTerm);
  const hasAccountSearch = Boolean(normalizedAccountNameSearch || normalizedAccountMardSearch || normalizedAccountCocoSearch);
  const accountSearchRestoreSourceText = hasAccountSearch ? `从“${accountSearchTerm}”搜索恢复到全部` : '已保持全部账号';
  const isAccountSearchClearDisabled = !hasAccountSearch || isBusy;
  const isAccountSearchRestoreDisabled = !hasAccountSearch || isBusy;
  const trimmedAccountName = accountName.trim();
  const trimmedEditingAccountName = editingAccountName.trim();
  const hasAccountNameInput = Boolean(trimmedAccountName);
  const hasEditingAccountNameInput = Boolean(trimmedEditingAccountName);
  const editingAccount = editingAccountId ? accountById.get(editingAccountId) : undefined;
  const isDuplicateAccountNameDraft = accountNameExists(state?.accounts, trimmedAccountName);
  const isRenameAccountNameUnchanged = Boolean(
    editingAccount && trimmedEditingAccountName && editingAccount.name.trim() === trimmedEditingAccountName,
  );
  const isDuplicateRenameAccountNameDraft = accountNameExists(state?.accounts, trimmedEditingAccountName, editingAccountId ?? '');
  const isAccountNameClearDisabled = !hasAccountNameInput || isBusy;
  const accountSearchClearActionText = hasAccountSearch ? '清空' : '无内容';
  const accountSearchRestoreActionText = hasAccountSearch ? '恢复全部' : '已全部';
  const accountNameClearActionText = hasAccountNameInput ? '清空' : '无内容';
  const accountSearchClearAccessibilityLabel = hasAccountSearch ? isBusy ? '清空账号搜索，处理中' : '清空账号搜索' : '账号搜索暂无内容可清空';
  const accountSearchInputAccessibilityHint = '按账号名称、库存色号、图纸名称或图纸用色筛选账号列表，只改变显示结果，不会切换当前账号或修改账号列表、库存、图纸、页面草稿。';
  const accountSearchScopeHintText = '可按账号名称、库存 MARD/COCO 色号、图纸名称或图纸用色搜索，只筛选列表，不会切换当前账号或修改账号列表、库存、图纸、页面草稿。';
  const accountSearchClearAccessibilityHint = hasAccountSearch ? busyClearAccessibilityHint(inputClearAccessibilityHint, '账号搜索输入') : '当前没有可清空的账号搜索输入。';
  const accountSearchRestoreAccessibilityLabel = hasAccountSearch ? isBusy ? '恢复全部账号搜索，处理中' : '恢复全部账号搜索' : '账号已显示全部搜索结果';
  const accountSearchRestoreBaseAccessibilityHint = hasAccountSearch
    ? `会清空账号搜索，恢复后显示 ${state?.accounts.length ?? 0} 个账号；不会切换当前账号或修改账号列表、库存、图纸数据。`
    : `当前已显示全部账号，共 ${state?.accounts.length ?? 0} 个；不会切换当前账号或修改账号列表、库存、图纸数据。`;
  const accountSearchRestoreAccessibilityHint = hasAccountSearch
    ? busyClearAccessibilityHint(accountSearchRestoreBaseAccessibilityHint, '账号搜索')
    : accountSearchRestoreBaseAccessibilityHint;
  const accountNameInputAccessibilityHint = isDuplicateAccountNameDraft
    ? `已存在名为“${trimmedAccountName}”的账号，请换一个名称；当前草稿不会新增账号、切换账号或修改库存、图纸。`
    : '输入内容只会作为待创建账号名称，点击创建并切换后才会新增账号。';
  const accountNameClearAccessibilityLabel = hasAccountNameInput ? isBusy ? '清空新账号名称，处理中' : '清空新账号名称' : '新账号名称暂无内容可清空';
  const accountNameClearAccessibilityHint = hasAccountNameInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '新账号名称输入') : '当前没有可清空的新账号名称输入。';
  const isAccountCreateDisabled = !hasAccountNameInput || isDuplicateAccountNameDraft || isBusy;
  const accountCreateBusyActionText = busy === '检查账号' ? '检查中' : '保存中';
  const accountCreateActionText = isBusy ? accountCreateBusyActionText : isDuplicateAccountNameDraft ? '名称重复' : hasAccountNameInput ? '创建并切换' : '待名称';
  const accountCreateAccessibilityLabel = isBusy
    ? `创建账号并切换，${accountCreateBusyActionText}`
    : isDuplicateAccountNameDraft
      ? '创建账号并切换，名称重复'
      : hasAccountNameInput
      ? '创建账号并切换'
      : '创建账号并切换，待名称';
  const filteredAccounts = useMemo(
    () => buildFilteredAccountRows(
      state,
      normalizedAccountNameSearch,
      normalizedAccountMardSearch,
      normalizedAccountCocoSearch,
    ),
    [state, normalizedAccountNameSearch, normalizedAccountMardSearch, normalizedAccountCocoSearch],
  );
  const accountWindowResetKey = [
    activeAccountId,
    normalizedAccountNameSearch,
    normalizedAccountMardSearch,
    normalizedAccountCocoSearch,
  ].join('|');
  const [appliedAccountWindowResetKey, setAppliedAccountWindowResetKey] = useState(accountWindowResetKey);
  useEffect(() => {
    setVisibleAccountCount(accountListInitialVisibleCount);
    setAppliedAccountWindowResetKey(accountWindowResetKey);
  }, [accountWindowResetKey]);
  const effectiveVisibleAccountCount = getEffectiveWindowedVisibleCount(
    visibleAccountCount,
    accountListInitialVisibleCount,
    appliedAccountWindowResetKey,
    accountWindowResetKey,
  );
  const visibleAccounts = useMemo(
    () => filteredAccounts.slice(0, effectiveVisibleAccountCount),
    [filteredAccounts, effectiveVisibleAccountCount],
  );
  const hiddenFilteredAccountCount = Math.max(0, filteredAccounts.length - visibleAccounts.length);
  const hasHiddenAccountRows = hiddenFilteredAccountCount > 0;
  const isAccountListExpanded = visibleAccounts.length > accountListInitialVisibleCount;
  const isShowMoreAccountsDisabled = isBusy;
  const isCollapseAccountsDisabled = isBusy;
  const visibleAccountCards = useMemo(() => {
    if (!state) {
      return [];
    }
    const isOnlyAccount = state.accounts.length <= 1;
    return visibleAccounts.map(({ account, searchMatchText }) => {
      const accountData = state.dataByAccount[account.id] ?? emptyAccountData();
      const accountCardSummary = summarizeAccountCardData(accountData, lowStockTarget);
      const accountTotalBeads = accountCardSummary.totalBeads;
      const accountPatternSummary = accountCardSummary.patternSummary;
      const accountLowStock = accountCardSummary.lowStock;
      const accountLowStockSummaryHintText = accountLowStock.count
        ? accountLowStock.replenish > 0
          ? `，低库存 ${accountLowStock.count} 色，需补货 ${accountLowStock.replenish} 个`
          : `，预警 ${accountLowStock.count} 色，无需补货`
        : '';
      const accountSummaryHint = `${accountData.inventory.length} 色，${accountTotalBeads} 个库存，${accountData.patterns.length} 张图纸${accountData.patterns.length ? `，图纸用量 ${accountPatternSummary.beadTotal} 个，可开工 ${accountPatternSummary.ready} 张，需补货 ${accountPatternSummary.shortage} 张，已扣减 ${accountPatternSummary.deducted} 张` : ''}${accountLowStockSummaryHintText}`;
      const isActiveAccount = account.id === state.activeAccountId;
      const accountMainBaseAccessibilityLabel = isActiveAccount ? `${account.name} 当前账号，重新选择` : `${account.name} 切换账号`;
      const accountMainBaseAccessibilityHint = isActiveAccount
        ? `会重新整理 ${account.name} 的账号摘要；该账号包含 ${accountSummaryHint}；不会切换账号或修改库存、图纸，完成或失败都会提示。`
        : `会切换到 ${account.name}；该账号包含 ${accountSummaryHint}；不会合并或修改任何账号数据，完成或失败都会提示。`;
      const accountMainAccessibilityHint = busyAccountActionAccessibilityHint(
        accountMainBaseAccessibilityHint,
        isActiveAccount ? '重新整理账号摘要' : '切换账号',
      );
      const accountMetaText = `${accountData.inventory.length} 色 · ${accountTotalBeads} 个 · ${accountData.patterns.length} 张图纸${accountData.patterns.length ? ` · 图纸用量 ${accountPatternSummary.beadTotal} 个` : ''}`;
      const accountPatternMetaText = `可开工 ${accountPatternSummary.ready} 张 · 需补货 ${accountPatternSummary.shortage} 张 · 已扣减 ${accountPatternSummary.deducted} 张`;
      const accountLowStockText = accountLowStock.count
        ? accountLowStock.replenish > 0
          ? `低库存 ${accountLowStock.count} 色 · 补到 ${lowStockTarget} 个还需 ${accountLowStock.replenish} 个`
          : `预警 ${accountLowStock.count} 色 · 无需补货`
        : '';
      const accountLowStockFillText = isBusy ? lowStockBatchFillBusyActionText : accountLowStock.replenish > 0 ? '补货' : '无需补货';
      const isAccountMainDisabled = isBusy;
      const accountMainBusyActionText = busy === '整理账号' ? '整理中' : busy === '保存账号' ? '保存中' : '处理中';
      const accountMainStatusText = isBusy ? accountMainBusyActionText : isActiveAccount ? '当前' : '';
      const accountMainAccessibilityLabel = `${accountMainBaseAccessibilityLabel}${isBusy ? `，${accountMainBusyActionText}` : ''}，${accountSummaryHint}`;
      const isAccountLowStockFillDisabled = accountLowStock.replenish <= 0 || isBusy;
      const accountLowStockFillAccessibilityLabel = isBusy
        ? `${account.name} 从账号卡片填入低库存补货到批量输入，${lowStockBatchFillBusyActionText}`
        : accountLowStock.replenish > 0
          ? `${account.name} 从账号卡片填入低库存补货到批量输入`
          : `${account.name} 从账号卡片填入低库存补货到批量输入，无需补货`;
      const accountLowStockFillAccessibilityHint = accountLowStock.replenish > 0
        ? `会从 ${account.name} 账号卡片把 ${accountLowStock.count} 色低库存建议补货填入批量输入，补到 ${lowStockTarget} 个共需 ${accountLowStock.replenish} 个；仅更新批量输入，库存数量未改变；批量应用后该账号库存 ${accountTotalBeads + accountLowStock.replenish} 个。`
        : '当前账号卡片没有需要填入批量输入的补货数量，不会修改库存数量。';
      const isAccountRenameDisabled = isBusy;
      const isAccountDeleteDisabled = isOnlyAccount || isBusy;
      const accountRenameBusyActionText = busy === '检查账号' ? '检查中' : busy === '保存账号' ? '保存中' : '处理中';
      const accountRenameActionText = isBusy ? accountRenameBusyActionText : '重命名';
      const accountDeleteBusyActionText = busy === '整理删除' ? '整理中' : busy === '保存账号' ? '保存中' : '处理中';
      const accountDeleteActionText = isBusy ? accountDeleteBusyActionText : isOnlyAccount ? '需保留' : '删除';
      const accountRenameAccessibilityLabel = isBusy ? `${account.name} 重命名，${accountRenameBusyActionText}` : `${account.name} 重命名`;
      const accountRenameAccessibilityHint = busyAccountActionAccessibilityHint(
        `会进入 ${account.name} 的重命名编辑；该账号包含 ${accountSummaryHint}；保存前不会修改账号名称、库存或图纸，也不会切换账号或影响账号数据。`,
        '进入账号重命名',
      );
      const accountDeleteAccessibilityLabel = isBusy
        ? `${account.name} 删除，${accountDeleteBusyActionText}`
        : isOnlyAccount
          ? `${account.name} 删除，需保留`
          : `${account.name} 删除`;
      const accountDeleteBaseAccessibilityHint = isOnlyAccount
        ? '至少保留一个账号，当前账号不能删除。'
        : `会先打开 ${account.name} 删除确认；该账号包含 ${accountSummaryHint}；确认前不会删除账号、切换账号或修改库存、图纸、账号数据。`;
      const accountDeleteAccessibilityHint = busyAccountActionAccessibilityHint(accountDeleteBaseAccessibilityHint, '打开账号删除确认');
      return {
        account,
        accountData,
        accountCardSummary,
        accountTotalBeads,
        accountPatternSummary,
        accountLowStock,
        accountSummaryHint,
        accountMainAccessibilityLabel,
        accountMainAccessibilityHint,
        accountMetaText,
        accountPatternMetaText,
        accountLowStockText,
        accountLowStockFillText,
        accountLowStockFillAccessibilityLabel,
        accountLowStockFillAccessibilityHint,
        accountMainStatusText,
        searchMatchText,
        isActiveAccount,
        isOnlyAccount,
        isAccountMainDisabled,
        isAccountLowStockFillDisabled,
        isAccountRenameDisabled,
        isAccountDeleteDisabled,
        accountRenameActionText,
        accountDeleteActionText,
        accountRenameAccessibilityLabel,
        accountRenameAccessibilityHint,
        accountDeleteAccessibilityLabel,
        accountDeleteAccessibilityHint,
      };
    });
  }, [state, visibleAccounts, lowStockTarget, busy, isBusy]);
  const deleteAccountData = useMemo(() => {
    if (!state || !deleteAccountTarget) {
      return undefined;
    }
    return state.dataByAccount[deleteAccountTarget.id] ?? emptyAccountData();
  }, [deleteAccountTarget, state]);
  const deleteAccountSummary = useMemo(
    () => deleteAccountData ? summarizeAccountCardData(deleteAccountData, lowStockTarget) : undefined,
    [deleteAccountData, lowStockTarget],
  );
  const deleteAccountSwitchText = deleteAccountTarget && deleteAccountNextActiveName
    ? state?.activeAccountId === deleteAccountTarget.id
      ? `删除后会切换到 ${deleteAccountNextActiveName}。`
      : `当前账号仍为 ${deleteAccountNextActiveName}。`
    : '';
  const deleteAccountDataLossText = deleteAccountData && deleteAccountSummary
    ? formatAccountDeleteDataLossText(deleteAccountData, deleteAccountSummary)
    : '';
  const deleteAccountImpactText = deleteAccountDataLossText
    ? [deleteAccountDataLossText, deleteAccountSwitchText].filter(Boolean).join(' ')
    : '';
  const deleteAccountConfirmText = deleteAccountTarget
    ? `确认删除「${deleteAccountTarget.name}」？该账号的库存和图纸记录会一并删除。`
    : '';
  const deleteAccountDialogAccessibilityHint = [deleteAccountConfirmText, deleteAccountImpactText].filter(Boolean).join(' ');
  const accountDeleteConfirmAccessibilityHint = busyConfirmActionAccessibilityHint(
    appendCompletionFeedbackHint(deleteAccountImpactText || '会删除该账号的库存和图纸记录。'),
    '重复确认删除账号',
  );
  const accountSummaryText = state
    ? hasAccountSearch
      ? `当前搜索：${accountSearchTerm} · ${filteredAccounts.length} / ${state.accounts.length} 个账号`
      : `共 ${state.accounts.length} 个账号`
    : '';
  const accountEmptyTitleText = `当前搜索“${accountSearchTerm}”下没有账号。`;
  const accountEmptyActionText = '可点“恢复全部”清空账号搜索，或换一个账号名称、库存色号、图纸名称或图纸用色关键词；不会切换当前账号或修改账号列表、库存、图纸、页面草稿。';
  const accountWindowSummaryText = formatWindowedListSummaryText(
    visibleAccounts.length,
    filteredAccounts.length,
    hiddenFilteredAccountCount,
    '个账号',
  );
  const showMoreAccountsText = `显示更多 ${Math.min(accountListVisibleBatchSize, hiddenFilteredAccountCount)} 个`;
  const collapseAccountsText = `收起到 ${accountListInitialVisibleCount} 个`;
  const showMoreAccountsActionText = showMoreAccountsText;
  const collapseAccountsActionText = collapseAccountsText;
  const showMoreAccountsAccessibilityLabel = `显示更多账号，剩余 ${hiddenFilteredAccountCount} 个`;
  const collapseAccountsAccessibilityLabel = `收起账号列表，当前显示 ${visibleAccounts.length} 个，收起到 ${accountListInitialVisibleCount} 个`;
  const showMoreAccountsAccessibilityHint = busyListRangeAccessibilityHint('只展开当前账号列表显示范围，不会切换当前账号、重命名、删除账号或修改库存、图纸数据。', '账号列表');
  const collapseAccountsAccessibilityHint = busyListRangeAccessibilityHint('只收起当前账号列表显示范围，不会切换当前账号、重命名、删除账号或修改库存、图纸数据。', '账号列表');
  const showMoreAccountsBusyAccessibilityLabel = isBusy ? `${showMoreAccountsAccessibilityLabel}，处理中` : showMoreAccountsAccessibilityLabel;
  const collapseAccountsBusyAccessibilityLabel = isBusy ? `${collapseAccountsAccessibilityLabel}，处理中` : collapseAccountsAccessibilityLabel;

  const updateActiveData = async (updater: (data: AccountData) => AccountData) => {
    const current = stateRef.current;
    if (!current) {
      return;
    }
    const next: AppState = {
      ...current,
      dataByAccount: {
        ...current.dataByAccount,
        [current.activeAccountId]: updater(current.dataByAccount[current.activeAccountId] ?? emptyAccountData()),
      },
    };
    stateRef.current = next;
    setState(next);
    const saveDelay = getSaveDelayForTesting();
    try {
      if (saveDelay) {
        await new Promise((resolve) => setTimeout(resolve, saveDelay));
      }
      await saveState(next);
    } catch (error) {
      stateRef.current = current;
      setState(current);
      throw error;
    }
  };

  const updateState = async (updater: (current: AppState) => AppState) => {
    const current = stateRef.current;
    if (!current) {
      return;
    }
    const next = updater(current);
    stateRef.current = next;
    setState(next);
    const saveDelay = getSaveDelayForTesting();
    try {
      if (saveDelay) {
        await new Promise((resolve) => setTimeout(resolve, saveDelay));
      }
      await saveState(next);
    } catch (error) {
      stateRef.current = current;
      setState(current);
      throw error;
    }
  };

  const replaceAccountPatternsAndSave = async (accountId: string, patterns: Pattern[]) => {
    await updateState((current) => {
      const accountData = current.dataByAccount[accountId] ?? emptyAccountData();
      return {
        ...current,
        dataByAccount: {
          ...current.dataByAccount,
          [accountId]: {
            ...accountData,
            patterns,
          },
        },
      };
    });
  };

  const replaceAccountPatternsLocally = (accountId: string, patterns: Pattern[]) => {
    const current = stateRef.current;
    if (!current) {
      return;
    }
    const accountData = current.dataByAccount[accountId] ?? emptyAccountData();
    stateRef.current = {
      ...current,
      dataByAccount: {
        ...current.dataByAccount,
        [accountId]: {
          ...accountData,
          patterns,
        },
      },
    };
    setState(stateRef.current);
  };

  const runBusy = async (label: string, action: () => Promise<void>, success?: Notice) => {
    if (busyRef.current) {
      notifyActionBusy();
      return false;
    }
    try {
      setNotice(null);
      busyRef.current = label;
      setBusy(label);
      await waitForUiPaint();
      await waitForBusyStageDelayForTesting();
      await action();
      if (success) {
        notify(success.title, success.message, success.kind);
      }
      return true;
    } catch (error) {
      const currentBusyLabel = busyRef.current || label;
      notify(currentBusyLabel, formatBusyFailureMessage(currentBusyLabel, error), 'error');
      return false;
    } finally {
      busyRef.current = '';
      setBusy('');
    }
  };

  const setBusyStage = async (
    label: string,
    options: { delay?: 'busy' | 'file'; afterSet?: () => void } = {},
  ) => {
    busyRef.current = label;
    setBusy(label);
    options.afterSet?.();
    await waitForUiPaint();
    if (options.delay === 'file') {
      await waitForFileStageDelayForTesting();
      return;
    }
    await waitForBusyStageDelayForTesting();
  };

  const applyInventoryDeltas = async (deltas: BeadDelta[], title = '库存已更新', detail?: string) => {
    if (!deltas.length) {
      notify(
        '没有可导入的记录',
        detail ? `请填写 MARD 或 COCO，并填写非 0 整数数量。${detail}` : '请填写 MARD 或 COCO，并填写非 0 整数数量。',
        'error',
      );
      return;
    }
    const currentData = stateRef.current?.dataByAccount[stateRef.current.activeAccountId] ?? emptyAccountData();
    const nextInventory = await applyDeltasResponsive(currentData.inventory, deltas);
    const previousTotal = await totalInventoryBeadsResponsive(currentData.inventory);
    const nextTotal = await totalInventoryBeadsResponsive(nextInventory);
    const zeroFloorDetail = await describeZeroFloorProtectedDeltasResponsive(
      deltas,
      buildInventoryCountMap(currentData.inventory),
    );
    await updateActiveData((data) => ({
      ...data,
      inventory: nextInventory,
    }));
    const totalDelta = nextTotal - previousTotal;
    const recordCountText = await describeInventoryDeltaRecordCountResponsive(deltas);
    const completionScopeText = '只更新当前账号库存；不会修改图纸、账号列表或切换当前账号。';
    notify(title, `已处理 ${recordCountText}，库存总数 ${previousTotal} → ${nextTotal}（${formatSignedCount(totalDelta)}）。${detail ?? ''}${zeroFloorDetail}${completionScopeText}`);
  };

  const onSingleApply = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const delta = buildBeadDelta(trimmedSingleMard, trimmedSingleCoco, trimmedSingleDelta);
    if (!delta) {
      notify('无法操作', `${describeSingleEditInvalidReason(trimmedSingleMard, trimmedSingleCoco, trimmedSingleDelta)}已保留单色编辑草稿，可直接修正后重试；库存数量未改变。`, 'error');
      return;
    }
    const saved = await runBusy('保存库存', async () => {
      notifyInventorySaveStarted('单色库存保存', `将应用 ${displayCode(delta.mard, delta.coco)} 的库存变化 ${formatSignedCount(delta.delta)}`);
      await applyInventoryDeltas([delta]);
    });
    if (saved) {
      setSingleDelta('');
    }
  };

  const clearSingleEditInput = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const clearNoticeDetail = singlePreview
      ? `已清空${singleEditDraftInputText}，已丢弃 ${singlePreview.code} 的有效草稿变化 ${singlePreview.impactText}，原本会使库存总数 ${singlePreview.previousTotal} → ${singlePreview.nextTotal}；只清空单色编辑输入，库存、图纸、查询输入和批量输入均未改变。`
      : `已清空${singleEditDraftInputText}，原草稿没有可应用的有效颜色或数量；只清空单色编辑输入，库存、图纸、查询输入和批量输入均未改变。`;
    setSingleMard('');
    setSingleCoco('');
    closeColorSuggestionMenu();
    setSingleDelta('');
    notify('单色编辑已清空', clearNoticeDetail, 'info');
  };

  const trimmedBatchCodes = batchCodes.trim();
  const trimmedBatchDelta = batchDelta.trim();
  const batchPreview = useMemo(() => {
    const preview = buildBatchPreview(batchCodes, trimmedBatchDelta);
    const mergedDeltas = mergeInventoryDeltasForPreview(preview.deltas);
    const allImpactRows: BatchPreviewImpactRow[] = [];
    const impactPreviewRows: BatchPreviewImpactRow[] = [];
    let count = 0;
    let totalDelta = 0;
    let actualTotalDelta = 0;
    let hiddenImpactDelta = 0;
    let hiddenActualImpactDelta = 0;
    let zeroFloorProtectedCount = 0;
    let hiddenZeroFloorProtectedCount = 0;
    for (const delta of mergedDeltas.values()) {
      if (delta.delta === 0) {
        continue;
      }
      const current = getMappedInventoryCount(activeInventoryCountMap, delta);
      const next = Math.max(0, current + delta.delta);
      const row = {
        ...delta,
        current,
        next,
        zeroFloorProtected: isZeroFloorProtectedDelta(delta.delta, current, next),
      };
      const actualDelta = row.next - row.current;
      count += 1;
      totalDelta += row.delta;
      actualTotalDelta += actualDelta;
      allImpactRows.push(row);
      if (row.zeroFloorProtected) {
        zeroFloorProtectedCount += 1;
      }
      const insertIndex = impactPreviewRows.findIndex((item) => compareInventoryByMard(row, item) < 0);
      if (insertIndex === -1) {
        impactPreviewRows.push(row);
      } else {
        impactPreviewRows.splice(insertIndex, 0, row);
      }
      if (impactPreviewRows.length > batchImpactPreviewLimit) {
        const hiddenRow = impactPreviewRows.pop();
        if (hiddenRow) {
          hiddenImpactDelta += hiddenRow.delta;
          hiddenActualImpactDelta += hiddenRow.next - hiddenRow.current;
          if (hiddenRow.zeroFloorProtected) {
            hiddenZeroFloorProtectedCount += 1;
          }
        }
      }
    }
    const previousTotal = totalBeads;
    const impactPreviewDisplayRows: BatchPreviewImpactDisplayRow[] = impactPreviewRows.map((item) => ({
      ...item,
      label: displayCode(item.mard, item.coco),
      impactText: describePreviewImpact(item.delta, item.current, item.next),
    }));
    const hiddenImpactCount = Math.max(0, count - impactPreviewRows.length);
    const hiddenImpactSummaryText = hiddenImpactCount
      ? `还有 ${hiddenImpactCount} 种将在应用后更新，合计 ${formatSignedCount(hiddenImpactDelta)}${hiddenActualImpactDelta === hiddenImpactDelta ? '' : ` · 实际 ${formatSignedCount(hiddenActualImpactDelta)}`}${hiddenZeroFloorProtectedCount ? ` · ${hiddenZeroFloorProtectedCount} 色扣到 0` : ''}`
      : '';
    const zeroFloorSummaryText = describeZeroFloorProtectedCount(zeroFloorProtectedCount);
    const patternImpact = preview.invalidSharedAmount
      ? {
        affectedColorCount: 0,
        affectedPatternCount: 0,
        missingAfterEdit: 0,
        resolvedMissing: 0,
        text: '',
        patternNamesText: '',
        patternReadinessText: '',
      }
      : buildBatchPatternImpact(activeData.patterns, activeInventoryCountMap, allImpactRows);
    const batchParseSummaryText = trimmedBatchDelta
      ? preview.invalidSharedAmount
        ? `解析方式：共享数量 ${trimmedBatchDelta} 需为非 0 整数。`
        : `解析方式：共享数量 ${trimmedBatchDelta} 会应用到每一行；行内数量会被忽略。`
      : '解析方式：使用每行数量；未填写、非整数或 0 数量的行会被忽略。';
    return {
      ...preview,
      impactPreviewRows,
      impactPreviewDisplayRows,
      hiddenImpactCount,
      hiddenImpactDelta,
      hiddenActualImpactDelta,
      hiddenImpactSummaryText,
      zeroFloorProtectedCount,
      hiddenZeroFloorProtectedCount,
      zeroFloorSummaryText,
      patternImpact,
      count,
      totalDelta,
      actualTotalDelta,
      previousTotal,
      nextTotal: previousTotal + actualTotalDelta,
      batchParseSummaryText,
    };
  }, [activeData.patterns, activeInventoryCountMap, batchCodes, trimmedBatchDelta, totalBeads]);
  const hasBatchInput = Boolean(trimmedBatchCodes || trimmedBatchDelta);
  const batchDraftInputText = describeBatchDraftInput(Boolean(trimmedBatchCodes), Boolean(trimmedBatchDelta));
  const isSingleApplyBlockedByValidation = !hasSingleEditInput || Boolean(singleEditInvalidReason);
  const isSingleApplyDisabled = isSingleApplyBlockedByValidation || isBusy;
  const isSingleClearDisabled = !hasSingleEditInput || isBusy;
  const isQueryEditDisabled = !queryColor || isBusy;
  const isQueryReplenishDisabled = !queryColor || queryReplenishAmount <= 0 || isBusy;
  const isQueryPatternDemandFillDisabled = !queryColor || !queryPatternDemand?.combinedMissing || isBusy;
  const isQueryClearDisabled = !hasQueryInput || isBusy;
  const queryEditActionText = queryColor ? '编辑' : '待查询';
  const queryReplenishBusyActionText = busy === '生成查询补货' ? '生成中' : busy === '整理查询补货' ? '整理中' : '处理中';
  const queryPatternDemandFillBusyActionText = busy === '生成查询缺口' ? '生成中' : busy === '整理查询缺口' ? '整理中' : '处理中';
  const queryReplenishFillText = !queryColor ? '待查询' : queryReplenishAmount <= 0 ? '无需补货' : isBusy ? queryReplenishBusyActionText : '补齐';
  const queryPatternDemandFillText = !queryColor ? '待查询' : !queryPatternDemand?.combinedMissing ? '无需补图纸' : isBusy ? queryPatternDemandFillBusyActionText : '补图纸';
  const queryEditAccessibilityLabel = queryColor ? isBusy ? '编辑查询颜色，处理中' : '编辑查询颜色' : '编辑查询颜色，待查询';
  const queryEditAccessibilityHint = queryColor
    ? busyInputAccessibilityHint(`会把 ${displayCode(queryColor.mard, queryColor.coco)} 填入单色编辑，当前库存 ${queryInventoryCount} 个；不会立即修改库存，检查数量后点应用保存。`)
    : '先查询到有效 MARD 或 COCO 色号后才能编辑。';
  const queryReplenishAccessibilityLabel = !queryColor ? '补齐查询颜色，待查询' : queryReplenishAmount <= 0 ? '补齐查询颜色，无需补货' : isBusy ? `补齐查询颜色，${queryReplenishBusyActionText}` : '补齐查询颜色';
  const queryPatternDemandFillAccessibilityLabel = !queryColor ? '填入查询颜色图纸缺口到批量输入，待查询' : !queryPatternDemand?.combinedMissing ? '填入查询颜色图纸缺口到批量输入，无需补图纸' : isBusy ? `填入查询颜色图纸缺口到批量输入，${queryPatternDemandFillBusyActionText}` : '填入查询颜色图纸缺口到批量输入';
  const queryReplenishAccessibilityHint = queryColor && queryReplenishAmount > 0
    ? `会把 ${displayCode(queryColor.mard, queryColor.coco)} 需补 ${queryReplenishAmount} 个填入批量输入，仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${totalBeads + queryReplenishAmount} 个。`
    : unavailableBatchInputAccessibilityHint;
  const queryPatternDemandFillAccessibilityHint = queryColor && queryPatternDemand?.combinedMissing
    ? `会把 ${displayCode(queryColor.mard, queryColor.coco)} 当前未扣减图纸缺口 ${queryPatternDemand.combinedMissing} 个填入批量输入，仅更新批量输入，库存数量未改变；批量应用后当前账号库存 ${totalBeads + queryPatternDemand.combinedMissing} 个。`
    : unavailableBatchInputAccessibilityHint;
  const colorQueryScopeHintText = '输入任一色号，查看库存和图纸缺口。';
  const queryActionHintText = !queryColor
    ? hasQueryInput
      ? '未匹配到色号，编辑和补货需先选择有效 MARD/COCO；本次查询不会修改库存、图纸、账号、单色编辑或批量输入。'
      : '输入 MARD 或 COCO 后，可查看库存、补货和图纸缺口。'
    : [
      queryReplenishAmount <= 0 ? '库存已达到补货目标，无需补货，库存数量未改变。' : '',
      queryPatternDemand?.combinedMissing ? '' : '当前未扣减图纸无需补该颜色，库存和图纸未改变。',
    ].filter(Boolean).join(' ');
  const queryResultAccessibilityHint = queryColor
    ? [
      `${queryResultLabel} 当前库存 ${queryResultCount} 个`,
      queryResultStatus,
      queryMakeReadinessText,
      queryReplenishmentChoiceText,
      queryPatternDemand?.demandSummaryText,
      queryPatternDemand?.demandStatusText,
      '查询结果只读，不会立即修改库存、图纸、账号数据、单色编辑或批量输入。',
    ].filter(Boolean).join('，')
    : hasQueryInput
      ? `${queryInputSummary || '当前输入未匹配色号'}，无法判断库存或图纸需求；不会修改库存、图纸、账号数据、单色编辑或批量输入。`
      : '输入 MARD 或 COCO 后会显示当前库存和图纸需求；查询本身不会修改库存、图纸、账号数据、单色编辑或批量输入。';
  const queryClearActionText = hasQueryInput ? '清空' : '无内容';
  const queryClearAccessibilityLabel = hasQueryInput ? isBusy ? '清空查询颜色，处理中' : '清空查询颜色' : '查询颜色暂无内容可清空';
  const queryClearAccessibilityHint = hasQueryInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '查询输入') : '当前没有可清空的查询输入。';
  const collectionFillBusyActionText = busy === '生成色卡' ? '生成中' : busy === '整理色卡' ? '整理中' : '处理中';
  const collectionFillActionText = (label: string) => isBusy ? collectionFillBusyActionText : label;
  const collectionFillAccessibilityLabel = (label: string) => isBusy ? `填入${label}到批量输入，${collectionFillBusyActionText}` : `填入${label}到批量输入`;
  const collectionFillAccessibilityHint = (label: string, colorCount: number) => `会把 ${label} 的 ${colorCount} 种颜色填入批量输入，共享数量会清空；仅更新批量输入，库存数量未改变；批量应用后才会修改库存。`;
  const isBatchApplyBlockedByValidation = !hasBatchInput || batchPreview.invalidSharedAmount || (!batchPreview.count && !batchPreview.hasMoreLines);
  const isBatchApplyDisabled = isBatchApplyBlockedByValidation || isBusy;
  const isBatchResetDisabled = !hasBatchInput || isBusy;
  const batchPreviewScopeText = batchPreview.hasMoreLines ? '预览窗口内 ' : '';
  const batchPreviewTotalEffectText = batchPreview.hasMoreLines ? '预览内会使' : '原本会使';
  const batchHiddenReplacementText = batchPreview.hasMoreLines ? '后续行未预览但已一并替换。' : '';
  const batchHiddenResetText = batchPreview.hasMoreLines ? '后续行未预览但已一并清空。' : '';
  const batchIgnoredReasonText = describeBatchIgnoredReason(batchPreview.invalidSharedAmount);
  const batchReplacementIgnoredText = batchPreview.ignored
    ? `同时丢弃 ${batchPreview.ignored} 行无效草稿（${batchIgnoredReasonText}）${batchPreview.firstIgnoredLine ? `，首行：${batchPreview.firstIgnoredLine}` : ''}。`
    : '';
  const batchReplacementNoticeText = hasBatchInput
    ? batchPreview.count
      ? `已替换原有${batchDraftInputText}：${batchPreviewScopeText}${batchPreview.count} 种有效草稿，${batchPreviewTotalEffectText}库存总数 ${batchPreview.previousTotal} → ${batchPreview.nextTotal}（${formatSignedCount(batchPreview.actualTotalDelta)}）。${batchReplacementIgnoredText}${batchHiddenReplacementText}`
      : `已替换原有${batchDraftInputText}，${batchPreview.hasMoreLines ? '预览窗口内' : '原草稿'}没有可应用的有效颜色或数量。${batchReplacementIgnoredText}${batchHiddenReplacementText}`
    : '';
  const appendBatchReplacementNotice = (message: string) => `${message}${batchReplacementNoticeText}`;
  const batchPrefillNoInventoryChangeText = '仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。';
  const singleApplyBusyActionText = busy === '保存库存' ? '保存中' : '处理中';
  const singleApplyIdleActionText = !hasSingleEditInput
    ? '待输入'
    : singleEditInvalidReason
      ? !hasSingleEditColorInput
        ? '选色号'
        : !singleEditMatchedColor
          ? '修正色号'
          : !trimmedSingleDelta ? '填数量' : '修正数量'
      : '应用';
  const singleApplyActionText = isBusy && hasSingleEditInput ? singleApplyBusyActionText : singleApplyIdleActionText;
  const singleApplyAccessibilityLabel = hasSingleEditInput
    ? isBusy
      ? `应用单色库存，${singleApplyBusyActionText}`
      : singleEditInvalidReason ? `应用单色库存，${singleApplyIdleActionText}` : '应用单色库存'
    : '应用单色库存，待输入';
  const singleApplyAccessibilityHint = !hasSingleEditInput
    ? '填写 MARD 或 COCO，并填写非 0 整数数量后才能应用。'
    : singleEditInvalidReason
      ? `${singleEditInvalidReason}已保留单色编辑草稿，可修正内容或清空输入，库存数量未改变。`
      : busyConfirmActionAccessibilityHint(
      appendCompletionFeedbackHint('会按当前单色编辑数量更新库存，库存不会扣到负数。'),
      '重复应用单色库存',
    );
  const singleClearActionText = hasSingleEditInput ? '清空' : '无内容';
  const singleClearAccessibilityLabel = hasSingleEditInput ? isBusy ? '清空单色编辑，处理中' : '清空单色编辑' : '单色编辑暂无内容可清空';
  const singleClearAccessibilityHint = hasSingleEditInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '单色编辑输入') : '当前没有可清空的单色编辑输入。';
  const accountCreateBaseAccessibilityHint = isDuplicateAccountNameDraft
    ? `已存在名为“${trimmedAccountName}”的账号，请换一个名称；已保留待创建名称草稿，没有新增账号、切换当前账号或修改库存、图纸。`
    : hasAccountNameInput
      ? appendCompletionFeedbackHint('会新增一个空账号并立即切换到该账号，新账号初始为 0 色库存、0 张图纸；现有账号库存和图纸不会被修改。')
      : '输入账号名称后才能创建并切换。';
  const accountCreateAccessibilityHint = busyAccountActionAccessibilityHint(accountCreateBaseAccessibilityHint, '创建或切换账号');
  const batchApplyBusyActionText = busy === '解析批量输入' ? '解析中' : busy === '应用批量库存' ? '应用中' : '处理中';
  const batchApplyIdleActionText = batchPreview.invalidSharedAmount
    ? '修正数量'
    : !batchPreview.count && !batchPreview.hasMoreLines
      ? '无有效记录'
      : batchPreview.hasMoreLines ? '完整解析并应用' : '批量应用';
  const batchApplyActionText = hasBatchInput ? isBusy ? batchApplyBusyActionText : batchApplyIdleActionText : '待输入';
  const batchApplyAccessibilityLabel = hasBatchInput
    ? isBusy
      ? `应用批量库存，${batchApplyBusyActionText}`
      : batchPreview.invalidSharedAmount
        ? '应用批量库存，共享数量无效'
        : !batchPreview.count && !batchPreview.hasMoreLines ? '应用批量库存，无有效记录' : '应用批量库存'
    : '应用批量库存，待输入';
  const batchApplyAccessibilityHint = hasBatchInput
    ? batchPreview.invalidSharedAmount
      ? '共享数量需填写非 0 整数；已保留批量输入草稿，可修正数量或重置输入，库存数量未改变。'
      : !batchPreview.count && !batchPreview.hasMoreLines
        ? '当前没有可应用的有效颜色或数量；已保留批量输入草稿，可修正内容或重置输入，库存数量未改变。'
        : busyConfirmActionAccessibilityHint(
          appendCompletionFeedbackHint('会完整解析批量输入并更新库存，库存不会扣到负数。'),
          '重复应用批量库存',
        )
    : '填写批量颜色或共享数量后才能应用。';
  const batchResetActionText = hasBatchInput ? '重置' : '无内容';
  const batchResetAccessibilityLabel = hasBatchInput ? isBusy ? '重置批量输入，处理中' : '重置批量输入' : '批量输入暂无内容可重置';
  const batchResetAccessibilityHint = hasBatchInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '批量输入') : '当前没有可重置的批量输入。';
  const isLowStockReplenishmentDisabled = !hasLowStockReplenishment || isBusy;
  const isLowStockTargetResetDisabled = !hasCustomLowStockTarget || isBusy;
  const lowStockTargetResetAccessibilityLabel = hasCustomLowStockTarget
    ? isBusy
      ? lowStockTargetInputInvalid ? '重置无效补货目标，处理中' : '重置补货目标，处理中'
      : lowStockTargetInputInvalid ? '重置无效补货目标' : '重置补货目标'
    : '补货目标已是默认值';
  const lowStockTargetResetBaseAccessibilityHint = hasCustomLowStockTarget
    ? lowStockTargetInputInvalid
      ? `会清除无效补货目标输入，并恢复为默认 ${defaultLowStockTarget} 个统计；不会修改库存数量、单色编辑、查询输入或批量输入。`
      : `只会把补货目标恢复为默认 ${defaultLowStockTarget} 个，不会修改库存数量、单色编辑、查询输入或批量输入。`
    : `当前补货目标已经是默认 ${defaultLowStockTarget} 个，不会修改库存数量、单色编辑、查询输入或批量输入。`;
  const lowStockTargetResetAccessibilityHint = hasCustomLowStockTarget
    ? busyClearAccessibilityHint(lowStockTargetResetBaseAccessibilityHint, '补货目标')
    : lowStockTargetResetBaseAccessibilityHint;
  const isInventorySearchClearDisabled = !hasInventorySearch || isBusy;
  const inventorySearchClearActionText = hasInventorySearch ? '清空' : '无内容';
  const inventorySearchClearAccessibilityLabel = hasInventorySearch ? isBusy ? '清空库存搜索，处理中' : '清空库存搜索' : '库存搜索暂无内容可清空';
  const inventorySearchInputAccessibilityHint = '按 MARD 或 COCO 色号筛选当前库存列表，只改变显示结果，不会修改库存数量、单色编辑、批量输入或查询草稿。';
  const inventorySearchScopeHintText = '可按 MARD 或 COCO 色号搜索当前库存，并可和缺货、低库存、充足筛选叠加；只筛选列表，不会修改库存数量、单色编辑、批量输入或查询草稿。';
  const inventorySearchClearAccessibilityHint = hasInventorySearch ? busyClearAccessibilityHint(inputClearAccessibilityHint, '库存搜索输入') : '当前没有可清空的库存搜索输入。';

  const onBatchApply = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (isBatchApplyBlockedByValidation) {
      const invalidSharedAmountDetail = batchPreview.invalidSharedAmount ? '共享数量需填写非 0 整数。' : '';
      const ignoredReasonDetail = describeBatchIgnoredReason(batchPreview.invalidSharedAmount);
      const ignoredDetail = batchPreview.ignored
        ? `已忽略 ${batchPreview.ignored} 行（${ignoredReasonDetail}）${batchPreview.firstIgnoredLine ? `，首行：${batchPreview.firstIgnoredLine}` : ''}。`
        : '';
      notify(
        '无法操作',
        `${invalidSharedAmountDetail}${ignoredDetail}请填写 MARD 或 COCO，并填写非 0 整数数量。已保留批量输入草稿，可直接修正或重置；库存数量未改变。`,
        'error',
      );
      return;
    }
    await runBusy(
      '保存库存',
      async () => {
        await setBusyStage('解析批量输入', {
          afterSet: () => notifyInventorySaveStarted('批量库存保存', '正在完整解析批量输入，解析完成后会保存当前账号库存', true),
        });
        const preview = await buildBatchPreviewResponsive(batchCodes, batchDelta);
        const invalidSharedAmountDetail = preview.invalidSharedAmount ? '共享数量需填写非 0 整数。' : '';
        const ignoredReasonDetail = describeBatchIgnoredReason(preview.invalidSharedAmount);
        const ignoredDetail = preview.ignored
          ? `已忽略 ${preview.ignored} 行（${ignoredReasonDetail}）${preview.firstIgnoredLine ? `，首行：${preview.firstIgnoredLine}` : ''}。`
          : '';
        await setBusyStage('应用批量库存');
        if (!preview.deltas.length) {
          await applyInventoryDeltas(preview.deltas, '批量库存已更新', `${invalidSharedAmountDetail}${ignoredDetail}已保留批量输入草稿，可直接修正后重试；库存数量未改变。`);
          return;
        }
        const recordCountText = await describeInventoryDeltaRecordCountResponsive(preview.deltas);
        notifyInventorySaveStarted('批量库存保存', `已完成完整解析，将应用 ${recordCountText} 的批量库存变化`);
        await applyInventoryDeltas(preview.deltas, '批量库存已更新', `${invalidSharedAmountDetail}${ignoredDetail}`);
        setBatchCodes('');
        setBatchDelta('');
      },
    );
  };

  const resetBatchInput = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const resetNoticeDetail = batchPreview.count
      ? `已清空${batchDraftInputText}，已丢弃 ${batchPreviewScopeText}${batchPreview.count} 种有效草稿，${batchPreviewTotalEffectText}库存总数 ${batchPreview.previousTotal} → ${batchPreview.nextTotal}（${formatSignedCount(batchPreview.actualTotalDelta)}）；${batchHiddenResetText}只清空批量输入，库存、图纸、单色编辑和查询输入均未改变。`
      : `已清空${batchDraftInputText}，${batchPreview.hasMoreLines ? '预览窗口内' : '原草稿'}没有可应用的有效颜色或数量；${batchHiddenResetText}只清空批量输入，库存、图纸、单色编辑和查询输入均未改变。`;
    closeColorSuggestionMenu();
    setBatchCodes('');
    setBatchDelta('');
    notify('批量输入已重置', resetNoticeDetail, 'info');
  };

  const clearInventorySearch = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const nextFilteredInventory = buildFilteredInventorySummary(
      activeData.inventory,
      inventoryFilter,
      lowStockTarget,
      '',
      '',
    );
    setInventorySearch('');
    notify(
      '库存搜索已清空',
      hasInventorySearch
        ? `已清空“${inventorySearchLabel}”搜索，原先匹配 ${filteredInventory.length} 色 / ${filteredInventoryTotal} 个；已恢复当前“${activeInventoryFilterLabel}”筛选，显示 ${nextFilteredInventory.items.length} 色 / ${nextFilteredInventory.total} 个；只清空库存搜索，库存数量、单色编辑、批量输入和查询草稿均未改变。`
        : `已恢复当前“${activeInventoryFilterLabel}”筛选，显示 ${nextFilteredInventory.items.length} 色 / ${nextFilteredInventory.total} 个；只清空库存搜索，库存数量、单色编辑、批量输入和查询草稿均未改变。`,
      'info',
    );
  };

  const clearPatternSearch = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const nextFilteredPatterns = buildFilteredPatternSummary(
      activeData.patterns,
      patternFilter,
      activeInventoryCountMap,
      '',
      '',
      '',
      '',
    );
    setPatternSearch('');
    notify(
      '图纸搜索已清空',
      hasPatternSearch
        ? `已清空“${patternSearchLabel}”搜索，原先匹配 ${filteredPatterns.length} 张 / 总用量 ${filteredPatternBeadTotal} 个；已恢复当前“${activePatternFilterLabel}”筛选，显示 ${nextFilteredPatterns.patterns.length} 张 / 总用量 ${nextFilteredPatterns.total} 个；只清空图纸搜索，图纸、库存、待导入图纸名称和库存输入草稿均未改变。`
        : `已恢复当前“${activePatternFilterLabel}”筛选，显示 ${nextFilteredPatterns.patterns.length} 张 / 总用量 ${nextFilteredPatterns.total} 个；只清空图纸搜索，图纸、库存、待导入图纸名称和库存输入草稿均未改变。`,
      'info',
    );
  };

  const clearAccountSearch = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    setAccountSearch('');
    notify(
      '账号搜索已清空',
      hasAccountSearch
        ? `已清空“${accountSearchTerm}”搜索，原先匹配 ${filteredAccounts.length} / ${state?.accounts.length ?? 0} 个账号；已恢复全部 ${state?.accounts.length ?? 0} 个账号；只清空账号搜索，账号列表数据、当前账号库存和新账号名称草稿均未改变。`
        : `已恢复全部 ${state?.accounts.length ?? 0} 个账号；只清空账号搜索，账号列表数据、当前账号库存和新账号名称草稿均未改变。`,
      'info',
    );
  };

  const restoreAccountSearch = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    closeColorSuggestionMenu();
    setAccountSearch('');
    setVisibleAccountCount(accountListInitialVisibleCount);
    notify('账号搜索已恢复', `${accountSearchRestoreSourceText}，已显示全部 ${state?.accounts.length ?? 0} 个账号；只恢复账号搜索视图，账号列表数据、当前账号库存和新账号名称草稿均未改变。`, 'info');
  };

  const resetTransientInputs = () => {
    setSingleMard('');
    setSingleCoco('');
    setFocusedColorField(null);
    setSingleDelta('');
    setQueryMard('');
    setQueryCoco('');
    setBatchCodes('');
    setBatchDelta('');
    setPatternName('');
    setInventoryFilter('all');
    setInventorySearch('');
    setPatternFilter('all');
    setPatternSearch('');
    setPatternError('');
    setAccountName('');
    setAccountSearch('');
    setSelectedPattern(null);
    setSelectedPatternDetailData(null);
    resetPatternDetailWindow();
    zoomedPatternRef.current = null;
    setZoomedPattern(null);
    setPatternActionId(null);
    setPatternActionDialogData(null);
    setRollbackPatternId(null);
    setDeletePatternId(null);
    setDeleteAccountId(null);
    setEditingAccountId(null);
    setEditingAccountName('');
  };

  const fillCollectionToBatch = async (collectionId: typeof COLOR_COLLECTIONS[number]['id']) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const collection = COLOR_COLLECTIONS.find((item) => item.id === collectionId);
    if (!collection) {
      notify('无法填入色卡', '没有找到对应的色卡集合，请重新选择；未写入批量输入，库存数量、单色编辑草稿、查询输入和页面筛选均未改变。', 'error');
      return;
    }
    await runBusy('生成色卡', async () => {
      notifyBatchDraftGenerationStarted('色卡填入', `${collection.label} 的 ${collection.colors.length} 种颜色正在生成批量输入草稿`);
      await setBusyStage('整理色卡');
      const batchCodes = await buildCollectionBatchInputResponsive(collection.colors);
      closeColorSuggestionMenu();
      setInventoryTool('batch');
      workspaceScroll.current?.scrollTo({ y: 0, animated: true });
      setBatchCodes(batchCodes);
      setBatchDelta('');
      notify('已填入色卡', appendBatchReplacementNotice(`${collection.label} · ${collection.colors.length} 种颜色已加入批量输入，共享数量已清空。${batchPrefillNoInventoryChangeText}`), 'info');
    });
  };

  const selectInventoryItemForEdit = (mard: string, coco: string) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const normalizedMard = normalizeMardCode(mard);
    const normalizedCoco = normalizeCocoCode(coco);
    const previousSingleEditColor = (trimmedSingleMard || trimmedSingleCoco)
      ? (() => {
        const previousColor = findPaletteColorByMard(trimmedSingleMard) ?? findPaletteColorByCoco(trimmedSingleCoco);
        if (previousColor) {
          return displayCode(previousColor.mard, previousColor.coco);
        }
        return [
          trimmedSingleMard ? `MARD ${trimmedSingleMard}` : '',
          trimmedSingleCoco ? `COCO ${trimmedSingleCoco}` : '',
        ].filter(Boolean).join(' / ');
      })()
      : '';
    const replacementText = previousSingleEditColor && previousSingleEditColor !== displayCode(normalizedMard, normalizedCoco)
      ? `已替换原单色编辑 ${previousSingleEditColor}。`
      : '';
    closeColorSuggestionMenu();
    setInventoryTool('single');
    workspaceScroll.current?.scrollTo({ y: 0, animated: true });
    setSingleMard(normalizedMard);
    setSingleCoco(normalizedCoco);
    setQueryMard(normalizedMard);
    setQueryCoco(normalizedCoco);
    const singleDeltaReuseText = trimmedSingleDelta ? `将沿用当前数量 ${trimmedSingleDelta}。` : '';
    notify('已选择颜色', `${displayCode(mard, coco)} · 当前库存 ${getMappedInventoryCount(activeInventoryCountMap, { mard, coco })} 个。${replacementText}仅填入单色编辑，库存数量未改变；点应用后才会更新库存。${singleDeltaReuseText}`, 'info');
  };

  const showPatternDetail = async (pattern: Pattern, inventoryMap = activeInventoryCountMap, inventoryTotal = totalBeads) => {
    const detail = await buildPatternDetailDataResponsive(pattern, inventoryMap, inventoryTotal);
    setUsageEdit(null);
    setUsageError('');
    resetPatternDetailWindow();
    setSelectedPatternDetailData(detail);
    setSelectedPattern(pattern);
    return detail;
  };

  const openUsageEditor = (original?: PatternBead) => {
    setUsageError('');
    setUsageEdit({ original, mard: original?.mard ?? '', coco: original?.coco ?? '', count: original ? String(original.count) : '' });
    detailScroll.current?.scrollTo({ y: 0, animated: true });
  };

  const savePatternUsage = async (pattern: Pattern, confirmReview = false) => {
    const latest = activePatternById.get(pattern.id);
    if (isActionBlockedByBusy() || !latest || latest.status === 'deducted') return;
    let next = latest;
    if (confirmReview) {
      if (!latest.beads.length || !latest.beads.every((bead) => findPaletteColorByMard(bead.mard) || findPaletteColorByCoco(bead.coco))) {
        setUsageError('请先补齐用量，并为每一行选择有效色号。');
        return;
      }
      next = { ...latest, recognitionStatus: 'success', recognition: { ...latest.recognition, note: '图纸用量已人工核对。' } };
    } else if (usageEdit) {
      const { original, mard, coco, count: rawCount } = usageEdit;
      const color = mard.trim() ? findPaletteColorByMard(mard) : findPaletteColorByCoco(coco);
      const count = Number(rawCount);
      if (!color || !/^\d+$/.test(rawCount.trim()) || !Number.isSafeInteger(count) || count <= 0) {
        setUsageError('请输入有效的 MARD 或 COCO 色号和正整数数量。');
        return;
      }
      const key = beadKey(color.mard, color.coco);
      const beads = latest.beads.filter((bead) => bead.key !== original?.key);
      const sameColor = beads.filter((bead) => beadKey(bead.mard, bead.coco) === key);
      const mergedCount = sameColor.reduce((total, bead) => total + bead.count, count);
      if (!Number.isSafeInteger(mergedCount)) {
        setUsageError('该颜色的合计数量过大。');
        return;
      }
      const replacements = { ...latest.colorReplacements };
      if (original && (original.mard !== color.mard || original.coco !== color.coco)) {
        const from = original.mard || original.coco;
        const to = color.mard || color.coco;
        for (const source of Object.keys(replacements)) {
          if (replacements[source] === from) replacements[source] = to;
        }
        if (from) replacements[from] = to;
        for (const source of Object.keys(replacements)) {
          if (source === replacements[source]) delete replacements[source];
        }
      }
      next = {
        ...latest,
        beads: [...beads.filter((bead) => beadKey(bead.mard, bead.coco) !== key), { key, mard: color.mard, coco: color.coco, count: mergedCount, colorHex: color.hex ?? '#D8DDE6' }],
        colorReplacements: replacements,
      };
    }
    const saved = await runBusy('保存图纸', async () => {
      await updateActiveData((data) => ({ ...data, patterns: data.patterns.map((item) => item.id === next.id ? next : item) }));
      await showPatternDetail(next);
    });
    if (!saved) setUsageError('用量保存失败，请重试。');
  };

  const suggestedReplacements = (() => {
    const original = usageEdit?.original;
    if (!original) return [];
    const rgb = (hex: string) => [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
    const sourceRgb = rgb(original.colorHex);
    const distance = (hex?: string) => !hex ? Infinity : rgb(hex).reduce((sum, channel, index) => sum + (channel - sourceRgb[index]) ** 2, 0);
    const required = Number(usageEdit.count);
    return ALL_PALETTE_COLORS.filter((color) => {
      if (color.mard === original.mard) return false;
      const alreadyUsed = selectedPattern?.beads.filter((bead) => bead.mard === color.mard).reduce((sum, bead) => sum + bead.count, 0) ?? 0;
      return getMappedInventoryCount(activeInventoryCountMap, color) >= required + alreadyUsed;
    }).sort((a, b) => distance(a.hex) - distance(b.hex)).slice(0, 3);
  })();

  const selectQueryColorForEdit = () => {
    if (!queryColor) {
      notify('无法编辑颜色', '请先选择或输入有效的 MARD/COCO 色号；已保留查询输入、单色编辑草稿和批量输入，库存数量未改变。', 'error');
      return;
    }
    selectInventoryItemForEdit(queryColor.mard, queryColor.coco);
  };

  const fillQueryColorToBatch = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (!queryColor) {
      notify('无法补齐颜色', '请先选择或输入有效的 MARD/COCO 色号；已保留查询输入、单色编辑草稿和批量输入，库存数量未改变。', 'error');
      return;
    }
    if (queryReplenishAmount <= 0) {
      notify('库存已充足', `${displayCode(queryColor.mard, queryColor.coco)} 当前不需要补货，未写入批量输入，库存数量、单色编辑草稿和查询输入均未改变。`, 'info');
      return;
    }
    await runBusy('生成查询补货', async () => {
      notifyBatchDraftGenerationStarted('查询颜色补货生成', `${displayCode(queryColor.mard, queryColor.coco)} 的补货数量正在整理到批量输入`);
      await setBusyStage('整理查询补货');
      closeColorSuggestionMenu();
      setInventoryTool('batch');
      workspaceScroll.current?.scrollTo({ y: 0, animated: true });
      setBatchCodes(`${queryColor.mard} ${queryColor.coco} ${queryReplenishAmount}`);
      setBatchDelta('');
      notify('已填入查询颜色', appendBatchReplacementNotice(`${displayCode(queryColor.mard, queryColor.coco)} 需补 ${queryReplenishAmount} 个。${batchPrefillNoInventoryChangeText} 批量应用后当前账号库存 ${totalBeads + queryReplenishAmount} 个。`), 'info');
    });
  };

  const fillQueryPatternDemandToBatch = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (!queryColor) {
      notify('无法补齐图纸缺口', '请先选择或输入有效的 MARD/COCO 色号；已保留查询输入、单色编辑草稿和批量输入，库存与图纸均未改变。', 'error');
      return;
    }
    const combinedMissing = queryPatternDemand?.combinedMissing ?? 0;
    if (combinedMissing <= 0) {
      notify('图纸缺口已充足', `${displayCode(queryColor.mard, queryColor.coco)} 当前未扣减图纸不需要补货，未写入批量输入，库存、图纸和页面草稿均未改变。`, 'info');
      return;
    }
    await runBusy('生成查询缺口', async () => {
      notifyBatchDraftGenerationStarted('查询颜色图纸缺口生成', `${displayCode(queryColor.mard, queryColor.coco)} 的未扣减图纸缺口正在整理到批量输入`);
      await setBusyStage('整理查询缺口');
      closeColorSuggestionMenu();
      setInventoryTool('batch');
      workspaceScroll.current?.scrollTo({ y: 0, animated: true });
      setBatchCodes(`${queryColor.mard} ${queryColor.coco} ${combinedMissing}`);
      setBatchDelta('');
      notify('已填入图纸缺口', appendBatchReplacementNotice(`${displayCode(queryColor.mard, queryColor.coco)} 按当前未扣减图纸还缺 ${combinedMissing} 个。${batchPrefillNoInventoryChangeText} 批量应用后当前账号库存 ${totalBeads + combinedMissing} 个。`), 'info');
    });
  };

  const clearQueryColor = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const discardedQueryText = queryColor
      ? displayCode(queryColor.mard, queryColor.coco)
      : [
        trimmedQueryMard ? `MARD ${trimmedQueryMard}` : '',
        trimmedQueryCoco ? `COCO ${trimmedQueryCoco}` : '',
      ].filter(Boolean).join(' / ');
    const queryDraftInputText = describeQueryDraftInput(Boolean(trimmedQueryMard), Boolean(trimmedQueryCoco));
    const queryClearContextText = queryColor
      ? `清空前库存 ${queryInventoryCount} 个；${queryReplenishAmount > 0 ? `按补货目标 ${lowStockTarget} 个需补 ${queryReplenishAmount} 个` : '已达到补货目标，无需补货'}；${queryPatternDemand?.combinedMissing ? `未扣减图纸缺口 ${queryPatternDemand.combinedMissing} 个` : '未扣减图纸无需补该颜色'}。`
      : '';
    setQueryMard('');
    setQueryCoco('');
    closeColorSuggestionMenu();
    notify(
      '查询颜色已清空',
      discardedQueryText
        ? queryColor
          ? `已清空${queryDraftInputText}，已丢弃“${discardedQueryText}”；${queryClearContextText}只清空查询输入；库存、图纸、单色编辑和批量输入均未改变。`
          : `已清空${queryDraftInputText}，已丢弃“${discardedQueryText}”；原草稿未匹配色卡，只清空查询输入；库存、图纸、单色编辑和批量输入均未改变。`
        : `已清空${queryDraftInputText}，库存数量未改变。`,
      'info',
    );
  };

  const resetLowStockTargetInput = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const defaultInventorySummary = summarizeInventory(activeData.inventory, defaultLowStockTarget);
    const resetPrefix = lowStockTargetInputInvalid
      ? `已清除无效补货目标“${trimmedLowStockTargetText}”，恢复默认 ${defaultLowStockTarget} 个`
      : `已恢复默认 ${defaultLowStockTarget} 个`;
    const resetStatsText = lowStockTargetInputInvalid
      ? `无效输入期间已按默认 ${defaultLowStockTarget} 个统计，清除后低库存统计保持 ${defaultInventorySummary.lowStockTotal} 色 / 需补 ${defaultInventorySummary.lowStockReplenishTotal} 个`
      : `低库存统计从 ${lowStockTotal} 色 / 需补 ${lowStockReplenishTotal} 个调整为 ${defaultInventorySummary.lowStockTotal} 色 / 需补 ${defaultInventorySummary.lowStockReplenishTotal} 个`;
    setLowStockTargetText(String(defaultLowStockTarget));
    notify(
      '补货目标已重置',
      `${resetPrefix}，只调整补货目标；${resetStatsText}；库存数量、单色编辑、查询输入和批量输入均未改变。`,
      'info',
    );
  };

  const fillLowStockToBatch = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const lowStockRows = lowStockReplenishRows;
    if (!lowStockRows.length) {
      notify('库存已充足', `没有低于 ${lowStockTarget} 个的颜色，库存数量未改变。`, 'info');
      return;
    }
    await runBusy('生成补库存', async () => {
      notifyBatchDraftGenerationStarted('低库存补货生成', `${lowStockRows.length} 种低库存颜色正在按补货目标 ${lowStockTarget} 个整理到批量输入`);
      await setBusyStage('整理补货');
      const batchCodes = await buildLowStockBatchInputResponsive(lowStockRows, lowStockTarget);
      closeColorSuggestionMenu();
      setInventoryTool('batch');
      workspaceScroll.current?.scrollTo({ y: 0, animated: true });
      setBatchCodes(batchCodes);
      setBatchDelta('');
      setTab('inventory');
      notify('已生成补库存记录', appendBatchReplacementNotice(`已填入 ${lowStockRows.length} 种低库存颜色，补到 ${lowStockTarget} 个共需 ${lowStockReplenishTotal} 个。${batchPrefillNoInventoryChangeText} 批量应用后当前账号库存 ${totalBeads + lowStockReplenishTotal} 个。`), 'info');
    });
  };

  const onImportExcel = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    await runBusy('选择 Excel', async () => {
      const { parseExcelDeltas, parseExcelDeltasBase64Responsive } = await loadFileTools();
      const deltas = isWeb
        ? await (async () => {
          const browserFile = await pickBrowserFileAsBase64('.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv');
          if (!browserFile) {
            notifyFileSelectionCanceled('Excel 导入');
            return null;
          }
          await setBusyStage('解析 Excel', {
            delay: 'file',
            afterSet: () => notifyImportStarted('Excel 导入', `${activeAccountName} 的库存增删记录已开始解析，只会应用到当前账号库存`),
          });
          return parseExcelDeltasBase64Responsive(browserFile.base64);
        })()
        : await (async () => {
          const DocumentPicker = await loadDocumentPicker();
          const file = await DocumentPicker.getDocumentAsync({
            type: [
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/vnd.ms-excel',
              'text/csv',
              '*/*',
            ],
            copyToCacheDirectory: true,
          });
          if (file.canceled) {
            notifyFileSelectionCanceled('Excel 导入');
            return null;
          }
          await setBusyStage('解析 Excel', {
            delay: 'file',
            afterSet: () => notifyImportStarted('Excel 导入', `${activeAccountName} 的库存增删记录已开始解析，只会应用到当前账号库存`),
          });
          return parseExcelDeltas(firstPickedAsset(file.assets, 'Excel 导入').uri);
        })();
      if (!deltas) {
        return;
      }
      await setBusyStage('保存 Excel', { delay: 'file' });
      await applyInventoryDeltas(deltas, 'Excel 已导入');
    });
  };

  const onGeneratePhotoPattern = async () => {
    if (isActionBlockedByBusy()) return;
    await runBusy('生成图纸', async () => {
      const stockColors = photoStockOnly ? activeData.inventory.filter((item) => item.count > 0).map((item) => item.mard) : undefined;
      const { generatePhotoPattern, generatePhotoPatternFromUri } = await loadRecognitionTools();
      let generated: Awaited<ReturnType<typeof generatePhotoPattern>>;
      let name = trimmedPatternName;
      if (isWeb) {
        const file = await pickBrowserFileAsBase64('image/*');
        if (!file) return;
        const jpeg = await browserImageToJpeg(file.dataUri, 720);
        generated = await generatePhotoPattern(jpeg.base64, photoGridSize, stockColors);
        name ||= file.fileName;
      } else {
        const ImagePicker = await loadImagePicker();
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', allowsEditing: true, quality: 1 });
        if (result.canceled) return;
        const asset = firstPickedAsset(result.assets, '照片转图纸');
        generated = await generatePhotoPatternFromUri(asset.uri, photoGridSize, stockColors);
        name ||= asset.fileName ?? '';
      }
      const imageUri = isWeb ? `data:image/jpeg;base64,${generated.base64}`
        : await (await loadPatternStorageTools()).writePatternImageBase64('photo-grid.jpg', generated.base64);
      const pattern: Pattern = {
        id: createEntityId('pattern'),
        name: name || '照片图纸',
        imageUri,
        importedAt: new Date().toISOString(),
        beads: generated.beads,
        gridRows: generated.rows,
        gridColumns: generated.columns,
        status: 'available',
        recognitionStatus: 'success',
        recognition: { confidence: 'high', method: 'grid-color-count', note: generated.note },
      };
      await updateActiveData((data) => ({ ...data, patterns: [pattern, ...data.patterns] }));
      setPatternName('');
      setPatternTool(null);
      await showPatternDetail(pattern);
    });
  };

  const onImportPattern = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    setPatternError('');
    let importedPatternId = '';
    let importedPatternAccountId = '';
    await runBusy('选择图纸', async () => {
      try {
        notifyPatternImageSelectionStarted(activeAccountName);
        await waitForUiPaint();
        let imageUri = '';
        let assetFileName = '';
        let recognitionBase64 = '';
        let recognitionBodyBase64 = '';
        let recognitionImageUri = '';
        if (isWeb) {
          const browserFile = await pickBrowserFileAsBase64('image/*');
          if (!browserFile) {
            notifyFileSelectionCanceled('图纸导入');
            return;
          }
          await setBusyStage('准备图纸', { delay: 'file' });
          const jpegImage = browserFile.mimeType === 'image/jpeg'
            ? { base64: browserFile.base64, dataUri: browserFile.dataUri }
            : await browserImageToJpeg(browserFile.dataUri);
          imageUri = jpegImage.dataUri;
          assetFileName = browserFile.fileName;
          recognitionBase64 = jpegImage.base64;
          if (browserFile.mimeType !== 'image/jpeg') {
            recognitionBodyBase64 = (await browserImageToJpeg(browserFile.dataUri, 720)).base64;
          }
        } else {
          const ImagePicker = await loadImagePicker();
          const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: 'images',
            allowsEditing: false,
            base64: true,
            quality: 1,
          });
          if (result.canceled) {
            notifyFileSelectionCanceled('图纸导入');
            return;
          }
          await setBusyStage('准备图纸', { delay: 'file' });
          const asset = firstPickedAsset(result.assets, '图纸导入');
          const { copyPatternImage } = await loadPatternStorageTools();
          const ext = extensionFromFileName(asset.uri, 'jpg');
          imageUri = await copyPatternImage(asset.uri, ext);
          recognitionImageUri = imageUri;
          assetFileName = asset.fileName ?? '';
        }
        const accountId = state?.activeAccountId;
        if (!accountId) {
          notify('无法导入图纸', '当前没有可用账号，请先创建或切换账号；未新增图纸、未识别图片，也没有修改库存、账号列表或页面草稿。', 'error');
          return;
        }
        importedPatternAccountId = accountId;
        const patternId = createEntityId('pattern');
        importedPatternId = patternId;
        const patternDisplayName = trimmedPatternName || assetFileName || `图纸 ${activeData.patterns.length + 1}`;
        const pendingPattern: Pattern = {
          id: patternId,
          name: patternDisplayName,
          imageUri,
          importedAt: new Date().toISOString(),
          beads: [],
          status: 'available',
          recognitionStatus: 'recognizing',
          recognition: {
            confidence: 'low',
            note: '图纸已加入管理，正在识别色号用量。',
          },
        };
        await updateActiveData((data) => ({
          ...data,
          patterns: [pendingPattern, ...data.patterns],
        }));
        setPatternName('');
        await setBusyStage('识别图纸', { delay: 'file' });
        notifyPatternRecognitionStarted(patternDisplayName, activeAccountName);
        const { recognizePatternImage, recognizePatternImageBase64 } = await loadRecognitionTools();
        const recognition = recognitionBase64
          ? await recognizePatternImageBase64(recognitionBase64, recognitionBodyBase64 || recognitionBase64, 'review')
          : await recognizePatternImage(recognitionImageUri || imageUri, 'review');
        const recognitionMethod = recognitionMethodLabel(recognition.method);
        const recognizedBeadTotal = totalPatternBeadRows(recognition.beads);
        await setBusyStage('保存识别结果', { delay: 'file' });
        const currentAccountData = stateRef.current?.dataByAccount[accountId] ?? emptyAccountData();
        const recognized: Pattern = {
          ...pendingPattern,
          beads: recognition.beads,
          recognitionStatus: recognition.requiresReview || recognition.confidence === 'low' ? 'failed' : 'success',
          recognition: { method: recognition.method, confidence: recognition.confidence, note: recognition.note },
        };
        const autoDeduct = stateRef.current?.autoDeductOnImport === true &&
          recognition.method === 'legend-usage' && recognition.confidence === 'high' &&
          canDeductPattern(recognized) && !getPatternShortage(currentAccountData.inventory, recognized.beads).length;
        const deductedDeltas = autoDeduct
          ? await buildPatternDeductDeltasResponsive(recognized, currentAccountData.inventory, false)
          : undefined;
        const saved: Pattern = deductedDeltas ? { ...recognized, status: 'deducted', deductedDeltas } : recognized;
        const inventory = deductedDeltas
          ? await applyDeltasResponsive(currentAccountData.inventory, deductedDeltas)
          : currentAccountData.inventory;
        const nextPatterns = await replacePatternByIdResponsive(currentAccountData.patterns, patternId, () => saved);
        await updateState((current) => ({
          ...current,
          dataByAccount: { ...current.dataByAccount, [accountId]: { inventory, patterns: nextPatterns } },
        }));
        importedPatternId = '';
        setPatternTool(null);
        const counts = buildInventoryCountMap(inventory);
        await showPatternDetail(saved, counts, inventory.reduce((sum, item) => sum + item.count, 0));
        if (deductedDeltas || recognized.recognitionStatus === 'failed') {
          notify(deductedDeltas ? '已自动扣减库存' : '请核对图纸用量', recognition.note, deductedDeltas ? 'success' : 'info');
          return;
        }
        notify(`${patternDisplayName} 识别成功`, `识别方式：${recognitionMethod} · 可信度：${recognitionConfidenceLabel(recognition.confidence)} · 识别到 ${recognition.beads.length} 种颜色、${recognizedBeadTotal} 个图纸用量；仅保存图纸识别结果，不会扣减库存、切换账号或修改其他图纸。`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setPatternError(message);
        notify('图纸识别失败', `${message}。未扣减库存、未切换账号或修改其他图纸；如果图纸已加入列表，会保留为识别失败并可重新识别或删除。`, 'error');
        if (importedPatternId && importedPatternAccountId) {
          const currentData = stateRef.current?.dataByAccount[importedPatternAccountId] ?? emptyAccountData();
          const nextPatterns = await replacePatternByIdResponsive(currentData.patterns, importedPatternId, (item) => ({
            ...item,
            recognitionStatus: 'failed',
            recognition: {
              ...item.recognition,
              note: `${item.name} 识别失败。${message}`,
            },
          }));
          try {
            await replaceAccountPatternsAndSave(importedPatternAccountId, nextPatterns);
            const failed = nextPatterns.find((item) => item.id === importedPatternId);
            if (failed) await showPatternDetail(failed);
          } catch (saveError) {
            replaceAccountPatternsLocally(importedPatternAccountId, nextPatterns);
            const saveMessage = saveError instanceof Error ? saveError.message : String(saveError);
            notify('图纸识别失败', `${message}。已把当前页面中的图纸标记为识别失败，可重新识别或删除；失败状态暂未保存到本地存档：${saveMessage}。`, 'error');
          }
        }
      }
    });
  };
  const updatePatternNameInput = (value: string) => {
    clearErrorNoticeOnInputChange();
    setPatternName(value);
    if (patternError) {
      setPatternError('');
    }
  };

  const clearPatternNameInput = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const discardedPatternName = trimmedPatternName;
    setPatternName('');
    if (patternError) {
      setPatternError('');
    }
    notify(
      '图纸名称已清空',
      discardedPatternName
        ? `已清空待导入图纸名称，已丢弃“${discardedPatternName}”草稿；只清空待导入图纸名称，图纸列表、图纸搜索筛选、库存和库存输入草稿均未改变。`
        : '已清空待导入图纸名称；只清空待导入图纸名称，图纸列表、图纸搜索筛选、库存和库存输入草稿均未改变。',
      'info',
    );
  };

  const deductPattern = async (pattern: Pattern, force: boolean, startMaking = false) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const latest = activePatternById.get(pattern.id);
    if (!latest || !canDeductPattern(latest)) {
      notify(
        '无法扣减图纸',
        pattern.status === 'deducted' ? '该图纸已经扣减过，可先回退后再重新扣减。' : patternUnavailableReason(pattern),
        'error',
      );
      return;
    }
    pattern = latest;
    const shortage = getPatternShortageFromMap(activeInventoryCountMap, pattern.beads);
    if (shortage.length && !force) {
      notify('需要确认缺口', `当前缺少 ${shortage.length} 种拼豆；已保留库存、图纸状态、账号数据和页面草稿不变，请补齐缺口或使用强制扣减。`, 'info');
      return;
    }
    const saved = await runBusy('保存图纸', async () => {
      await setBusyStage('计算扣减');
      let deductedDeltas: BeadDelta[] = [];
      const currentData = stateRef.current?.dataByAccount[stateRef.current.activeAccountId] ?? emptyAccountData();
      deductedDeltas = await buildPatternDeductDeltasResponsive(pattern, currentData.inventory, force);
      const nextInventory = await applyDeltasResponsive(currentData.inventory, deductedDeltas);
      const nextPatterns = await replacePatternByIdResponsive(currentData.patterns, pattern.id, (item) => ({
        ...item,
        status: 'deducted',
        deductedDeltas,
      }));
      await setBusyStage('保存图纸');
      await updateActiveData((data) => {
        return {
          inventory: nextInventory,
          patterns: nextPatterns,
        };
      });
      setSelectedPattern(null);
      setSelectedPatternDetailData(null);
      resetPatternDetailWindow();
      setPatternActionId(null);
      setPatternActionDialogData(null);
      const deductSummary = await describeDeltaImpactResponsive(deductedDeltas);
      if (startMaking && pattern.imageUri) {
        const started: Pattern = { ...pattern, status: 'deducted', deductedDeltas };
        zoomedPatternRef.current = started;
        setZoomedPattern(started);
      }
      notify(force ? '已强制扣减' : '已扣减', `已扣减 ${deductSummary}；仅扣减当前账号库存并将「${pattern.name}」标记为已扣减，没有切换账号、修改其他图纸或页面草稿。`);
    });
    if (startMaking && !saved) setUsageError('扣减失败，请重试。');
  };

  const onPatternUsePress = async (pattern: Pattern) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (!canDeductPattern(pattern)) {
      notify(
        '无法扣减图纸',
        pattern.status === 'deducted' ? '该图纸已经扣减过，可先回退后再重新扣减。' : patternUnavailableReason(pattern),
        'error',
      );
      return;
    }
    await runBusy('准备扣减', async () => {
      const dialogData = await buildPatternActionDialogDataResponsive(pattern, activeInventoryCountMap, totalBeads);
      setPatternActionDialogData(dialogData);
      setPatternActionId(pattern.id);
      notify('图纸扣减待确认', `${pattern.name} 已进入扣减预览，${formatPatternDeductPreviewNotice(dialogData)}；确认前不会扣减库存、标记图纸已扣减、修改账号数据或页面草稿。`, 'info');
    });
  };

  const requestRollbackPattern = (pattern: Pattern) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (!canRollbackPattern(pattern)) {
      notify(
        '无法回退图纸',
        canInspectPattern(pattern) ? '该图纸尚未扣减，无需回退。' : patternUnavailableReason(pattern),
        'error',
      );
      return;
    }
    const rollbackPreviewSummary = formatRollbackImpactText(getPatternRollbackDeltas(pattern));
    setRollbackPatternId(pattern.id);
    notify('图纸回退待确认', `${pattern.name} 已进入回退确认，${rollbackPreviewSummary}；确认前不会恢复库存、修改图纸状态、账号数据或页面草稿。`, 'info');
  };

  const rollbackPattern = async (pattern: Pattern) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (!canRollbackPattern(pattern)) {
      notify(
        '无法回退图纸',
        canInspectPattern(pattern) ? '该图纸尚未扣减，无需回退。' : patternUnavailableReason(pattern),
        'error',
      );
      return;
    }
    await runBusy('保存图纸', async () => {
      await setBusyStage('计算回退');
      const rollbackDeltas = await patternRollbackDeltasResponsive(pattern);
      const currentData = stateRef.current?.dataByAccount[stateRef.current.activeAccountId] ?? emptyAccountData();
      const nextInventory = await applyDeltasResponsive(currentData.inventory, rollbackDeltas);
      const nextPatterns = await replacePatternByIdResponsive(currentData.patterns, pattern.id, (item) => ({
        ...item,
        status: 'available',
        deductedDeltas: undefined,
      }));
      await setBusyStage('保存图纸');
      await updateActiveData((data) => ({
        inventory: nextInventory,
        patterns: nextPatterns,
      }));
      setPatternActionId(null);
      setPatternActionDialogData(null);
      setRollbackPatternId(null);
      const rollbackSummary = await describeDeltaImpactResponsive(rollbackDeltas);
      notify('已回退图纸', `已回退 ${rollbackSummary}；仅恢复当前账号库存并将「${pattern.name}」恢复为未扣减，没有切换账号、修改其他图纸或页面草稿。`);
    });
  };

  const closeRollbackPatternDialog = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const patternName = rollbackPatternTarget?.name;
    setRollbackPatternId(null);
    if (patternName) {
      notify('图纸回退已取消', `${patternName} 保持已扣减，已关闭回退确认；没有恢复库存、修改图纸状态、账号数据或页面草稿。`, 'info');
    }
  };

  const fillShortageToBatch = async (pattern: Pattern, precomputedShortage?: PatternShortageRows) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const shortage = precomputedShortage ?? getPatternShortageFromMap(activeInventoryCountMap, pattern.beads);
    if (!shortage.length) {
      notify('库存已充足', '当前库存满足该图纸，未写入批量输入，库存、图纸状态、账号数据和页面草稿均未改变。', 'info');
      return;
    }
    await runBusy('生成缺口', async () => {
      notifyBatchDraftGenerationStarted('图纸缺口生成', `${pattern.name} 的 ${shortage.length} 种缺口正在整理到批量输入`);
      await setBusyStage('整理缺口');
      const { batchCodes, shortageTotal } = await buildPatternShortageBatchInputResponsive(shortage);
      setInventoryTool('batch');
      workspaceScroll.current?.scrollTo({ y: 0, animated: true });
      setBatchCodes(batchCodes);
      setBatchDelta('');
      setPatternActionId(null);
      setPatternActionDialogData(null);
      setSelectedPattern(null);
      setSelectedPatternDetailData(null);
      setTab('inventory');
      notify('已填入缺口', appendBatchReplacementNotice(`${pattern.name} · 已生成 ${shortage.length} 种、共 ${shortageTotal} 个缺少拼豆的批量补库存记录。${batchPrefillNoInventoryChangeText} 批量应用后当前账号库存 ${totalBeads + shortageTotal} 个。`), 'info');
    });
  };

  const fillFilteredPatternShortageToBatch = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (!filteredPatternCombinedShortage.colorCount) {
      notify('合并制作库存充足', '当前筛选下没有需要补齐的合并缺口，未写入批量输入，库存、图纸状态、账号数据和页面草稿均未改变。', 'info');
      return;
    }
    await runBusy('生成筛选缺口', async () => {
      notifyBatchDraftGenerationStarted('筛选图纸缺口生成', `${filteredPatternCombinedShortage.activePatternCount} 张可制作图纸的合并缺口正在整理到批量输入`);
      await setBusyStage('整理筛选缺口');
      const shortageBatch = await buildCombinedPatternShortageBatchInputResponsive(filteredPatterns, activeInventoryCountMap);
      if (!shortageBatch.colorCount) {
        notify('合并制作库存充足', '当前筛选下没有需要补齐的合并缺口，未写入批量输入，库存、图纸状态、账号数据和页面草稿均未改变。', 'info');
        return;
      }
      setInventoryTool('batch');
      workspaceScroll.current?.scrollTo({ y: 0, animated: true });
      setBatchCodes(shortageBatch.batchCodes);
      setBatchDelta('');
      setTab('inventory');
      notify(
        '已填入筛选缺口',
        appendBatchReplacementNotice(`${activePatternFilterLabel}${hasPatternSearch ? ` · ${patternSearchLabel}` : ''} · ${filteredPatternCombinedShortage.activePatternCount} 张可制作图纸，已生成 ${shortageBatch.colorCount} 色、共 ${shortageBatch.shortageTotal} 个缺少拼豆的批量补库存记录。${batchPrefillNoInventoryChangeText} 批量应用后当前账号库存 ${totalBeads + shortageBatch.shortageTotal} 个。`),
        'info',
      );
    });
  };

  const recognizeStoredPatternImage = async (imageUri: string, mode: 'review' | 'grid') => {
    const { recognizePatternImage, recognizePatternImageBase64 } = await loadRecognitionTools();
    if (!isWeb) {
      return recognizePatternImage(imageUri, mode);
    }
    const dataUri = extractBase64DataUri(imageUri);
    if (dataUri && /^image\/jpe?g$/i.test(dataUri.mimeType)) {
      return recognizePatternImageBase64(dataUri.base64, dataUri.base64, mode);
    }
    const jpegImage = await browserImageToJpeg(imageUri);
    const bodyImage = await browserImageToJpeg(imageUri, 720);
    return recognizePatternImageBase64(jpegImage.base64, bodyImage.base64, mode);
  };

  const rerunPatternRecognition = async (pattern: Pattern, mode: 'review' | 'grid' = 'review') => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (!pattern.imageUri) {
      notify('无法重新识别图纸', '该图纸没有可用图片，请重新导入图片；未重新识别图片，也没有修改图纸、库存、账号数据或页面草稿。', 'error');
      return;
    }
    const patternImageUri = pattern.imageUri;
    if (pattern.status === 'deducted') {
      notify('无法重新识别图纸', '该图纸已经扣减过，请先回退库存后再重新识别；未重新识别图片，也没有修改图纸、库存、账号数据或页面草稿。', 'error');
      return;
    }
    const accountId = state?.activeAccountId;
    if (!accountId) {
      notify('无法重新识别图纸', '当前没有可用账号，请先创建或切换账号；未重新识别图片，也没有修改图纸、库存、账号列表或页面草稿。', 'error');
      return;
    }
    await runBusy('识别图纸', async () => {
      let markedRecognizing = false;
      try {
        const currentAccountData = stateRef.current?.dataByAccount[accountId] ?? emptyAccountData();
        const recognizingPatterns = await replacePatternByIdResponsive(currentAccountData.patterns, pattern.id, (item) => ({
          ...item,
          recognitionStatus: 'recognizing',
          recognition: {
            ...item.recognition,
            confidence: 'low',
            note: '正在重新识别色号用量，原结果会在失败时保留。',
          },
        }));
        replaceAccountPatternsLocally(accountId, recognizingPatterns);
        markedRecognizing = true;
        await waitForUiPaint();
        notifyPatternRecognitionStarted(pattern.name, activeAccountName, true);
        await waitForFileStageDelayForTesting();
        const recognition = await recognizeStoredPatternImage(patternImageUri, mode);
        const recognitionMethod = recognitionMethodLabel(recognition.method);
        const recognizedBeadTotal = totalPatternBeadRows(recognition.beads);
        await setBusyStage('保存识别结果', { delay: 'file' });
        const latestAccountData = stateRef.current?.dataByAccount[accountId] ?? emptyAccountData();
        const successPatterns = await replacePatternByIdResponsive(latestAccountData.patterns, pattern.id, (item) => ({
          ...item,
          beads: recognition.beads,
          recognitionStatus: recognition.requiresReview || recognition.confidence === 'low' ? 'failed' : 'success',
          colorReplacements: undefined,
          recognition: {
            method: recognition.method,
            confidence: recognition.confidence,
            note: `${item.name} 重新识别成功。${recognition.note}`,
          },
        }));
        await replaceAccountPatternsAndSave(accountId, successPatterns);
        if (selectedPattern?.id === pattern.id) {
          const current = successPatterns.find((item) => item.id === pattern.id);
          if (current) await showPatternDetail(current);
        }
        if (recognition.requiresReview || recognition.confidence === 'low') {
          notify('请核对图纸用量', recognition.note, 'info');
          return;
        }
        notify(`${pattern.name} 重新识别成功`, `识别方式：${recognitionMethod} · 可信度：${recognitionConfidenceLabel(recognition.confidence)} · 识别到 ${recognition.beads.length} 种颜色、${recognizedBeadTotal} 个图纸用量；仅替换当前图纸识别结果，不会扣减库存、切换账号或修改其他图纸。`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setPatternError(message);
        notify('图纸重新识别失败', `${message}。已保留「${pattern.name}」原有识别结果和库存数量，可检查图片后再次点重识别。`, 'error');
        if (markedRecognizing) {
          const currentAccountData = stateRef.current?.dataByAccount[accountId] ?? emptyAccountData();
          const restoredPatterns = await replacePatternByIdResponsive(currentAccountData.patterns, pattern.id, () => pattern);
          replaceAccountPatternsLocally(accountId, restoredPatterns);
        }
      }
    });
  };

  const openSelectedPattern = async (pattern: Pattern) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (!canInspectPattern(pattern) && pattern.recognitionStatus !== 'failed') {
      notify('无法查看图纸', patternUnavailableReason(pattern), 'error');
      return;
    }
    await runBusy('准备明细', async () => {
      const detailData = await showPatternDetail(pattern);
      notify(
        '图纸明细已打开',
        `${pattern.name} 已进入明细查看，识别可信度：${recognitionQualityLabel(pattern.recognition)}，共 ${detailData.colorCount} 色 / ${detailData.total} 个${detailData.shortageCount ? `，当前缺 ${detailData.shortageCount} 色 / ${detailData.missingTotal} 个` : '，当前库存充足'}；没有修改图纸、库存、账号数据或页面草稿。`,
        'info',
      );
    });
  };

  const closeSelectedPattern = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const patternName = selectedPattern?.name;
    setSelectedPattern(null);
    setSelectedPatternDetailData(null);
    resetPatternDetailWindow();
    if (patternName) {
      notify('图纸明细已关闭', `${patternName} 仅关闭查看，没有修改图纸、库存、账号数据或页面草稿。`, 'info');
    }
  };

  const openZoomedPattern = (pattern: Pattern) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (!pattern.imageUri) {
      notify('无法放大图纸', '该图纸没有可预览图片；未打开全屏查看，也没有修改图纸、库存、账号数据或页面草稿。', 'error');
      return;
    }
    zoomedPatternRef.current = pattern;
    setZoomedPattern(pattern);
    notify('全屏图纸已打开', `${pattern.name} 已进入全屏查看，识别可信度：${recognitionQualityLabel(pattern.recognition)}；可双指缩放或拖动查看细节；没有修改图纸、库存、账号数据或页面草稿。`, 'info');
  };

  const moveMakingRow = async (offset: number) => {
    const pattern = zoomedPatternRef.current;
    if (!pattern || isActionBlockedByBusy()) return;
    const row = clampValue((pattern.makingRow ?? 1) + offset, 1, pattern.gridRows ?? 9999);
    if (row === (pattern.makingRow ?? 1)) return;
    await runBusy('保存图纸', async () => {
      const next = { ...pattern, makingRow: row };
      await updateActiveData((data) => ({
        ...data,
        patterns: data.patterns.map((item) => item.id === pattern.id ? { ...item, makingRow: row } : item),
      }));
      zoomedPatternRef.current = next;
      setZoomedPattern(next);
      setSelectedPattern((current) => current?.id === next.id ? { ...current, makingRow: row } : current);
    });
  };

  const closeZoomedPattern = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const pattern = zoomedPatternRef.current;
    if (!pattern) {
      return;
    }
    zoomedPatternRef.current = null;
    setZoomedPattern(null);
    notify('全屏图纸已关闭', `${pattern.name} 仅关闭全屏查看，没有修改图纸、库存、账号数据或页面草稿。`, 'info');
  };

  const closePatternActionDialog = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const patternName = patternAction?.name;
    setPatternActionId(null);
    setPatternActionDialogData(null);
    if (patternName) {
      notify('图纸扣减已取消', `${patternName} 保持未扣减，已关闭扣减确认；没有扣减库存、修改图纸状态、账号数据或页面草稿。`, 'info');
    }
  };

  const confirmDeletePattern = async (pattern: Pattern) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    await runBusy('保存图纸', async () => {
      await setBusyStage('计算删除');
      const currentData = stateRef.current?.dataByAccount[stateRef.current.activeAccountId] ?? emptyAccountData();
      const nextPatterns = await removePatternByIdResponsive(currentData.patterns, pattern.id);
      const patternTotal = await totalPatternsBeadsResponsive([pattern]);
      await setBusyStage('保存图纸');
      await updateActiveData((data) => ({
        ...data,
        patterns: nextPatterns,
      }));
      setDeletePatternId(null);
      setPatternActionId((current) => current === pattern.id ? null : current);
      setSelectedPattern((current) => {
        if (current?.id === pattern.id) {
          setSelectedPatternDetailData(null);
          resetPatternDetailWindow();
          return null;
        }
        return current;
      });
      setZoomedPattern((current) => current?.id === pattern.id ? null : current);
      notify('图纸已删除', `${pattern.name} · 已删除 ${pattern.beads.length} 色、${patternTotal} 个图纸用量；没有扣减或回退库存，也没有修改账号数据或页面草稿。`);
    });
  };

  const requestDeletePattern = (pattern: Pattern) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const patternTotal = totalPatternBeads(pattern);
    setDeletePatternId(pattern.id);
    notify('图纸删除待确认', `${pattern.name} 已进入删除确认，将删除 ${pattern.beads.length} 色、${patternTotal} 个图纸用量；确认前图纸仍保留，不会扣减或回退库存，也不会修改账号数据或页面草稿。`, 'info');
  };

  const closeDeletePatternDialog = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const patternName = deletePatternTarget?.name;
    setDeletePatternId(null);
    if (patternName) {
      notify('图纸删除已取消', `${patternName} 已保留，已关闭删除确认；没有删除图纸、扣减或回退库存，也没有修改账号数据或页面草稿。`, 'info');
    }
  };

  const onExportBackup = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    if (!activeAccount) {
      notify('无法导出备份', '当前没有可用账号，请先创建或切换账号；未生成或分享备份文件，也没有修改库存、图纸、账号列表或页面草稿。', 'error');
      return;
    }
    await runBusy(
      '导出数据',
      async () => {
        notifyExportStarted('完整备份导出', `${activeAccount.name} 的完整备份已开始生成，包含库存、图纸记录和图片`);
        const { buildBackupZip } = await loadFileTools();
        await buildBackupZip(activeAccount, activeData, (label) => setBusyStage(label, { delay: 'file' }));
        const exportSummary = await summarizeAccountDataResponsive(activeData);
        notify('导出完整数据备份完成', `已导出 ${exportSummary.message}；只生成备份文件，没有修改库存、图纸、账号列表、当前账号或页面草稿。`);
      },
    );
  };

  const onExportInventory = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    await runBusy(
      '导出库存',
      async () => {
        notifyExportStarted('库存导出', `${activeAccountName} 的库存 Excel 已开始生成，包含 ${activeData.inventory.length} 色、${totalBeads} 个拼豆`);
        const { exportInventoryExcel } = await loadFileTools();
        await exportInventoryExcel(activeData, activeAccount ?? { id: activeAccountId || 'account', name: activeAccountName }, (label) => setBusyStage(label, { delay: 'file' }));
      },
      {
        kind: 'success',
        title: '导出库存 Excel 完成',
        message: `已导出 ${activeData.inventory.length} 色、${totalBeads} 个拼豆；只生成库存 Excel 文件，没有修改库存、图纸、账号数据或页面草稿。`,
      },
    );
  };

  const onExportPattern = async (pattern: Pattern) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    await runBusy(
      '导出图纸',
      async () => {
        notifyExportStarted('图纸导出', `${pattern.name} 的图纸 Excel 已开始生成，包含 ${pattern.beads.length} 色用量`);
        const { exportPatternExcel } = await loadFileTools();
        await exportPatternExcel(pattern, (label) => setBusyStage(label, { delay: 'file' }));
        const patternTotal = await totalPatternsBeadsResponsive([pattern]);
        notify('导出图纸 Excel 完成', `${pattern.name} · ${pattern.beads.length} 色、${patternTotal} 个图纸用量；只生成图纸 Excel 文件，没有修改库存、图纸、账号数据或页面草稿。`);
      },
    );
  };

  const onImportBackup = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    await runBusy('选择备份', async () => {
      const { parseBackupZip, parseBackupZipBase64, sanitizeImportedDataResponsive } = await loadFileTools();
      let parsedBackup: Awaited<ReturnType<typeof parseBackupZipBase64>> | null = null;
      if (isWeb) {
        const backupFile = await pickBrowserFileAsBase64('.zip,application/zip,application/x-zip-compressed');
        if (!backupFile) {
          notifyFileSelectionCanceled('完整备份导入');
          return;
        }
        await setBusyStage('解析备份', {
          delay: 'file',
          afterSet: () => notifyImportStarted('完整备份导入', `${activeAccountName} 的完整备份已开始解析，只会合并到当前账号`),
        });
        parsedBackup = await parseBackupZipBase64(backupFile.base64);
      } else {
        const DocumentPicker = await loadDocumentPicker();
        const file = await (async () => {
          return DocumentPicker.getDocumentAsync({
            type: ['application/zip', 'application/x-zip-compressed', '*/*'],
            copyToCacheDirectory: true,
          });
        })();
        if (file.canceled) {
          notifyFileSelectionCanceled('完整备份导入');
          return;
        }
        await setBusyStage('解析备份', {
          delay: 'file',
          afterSet: () => notifyImportStarted('完整备份导入', `${activeAccountName} 的完整备份已开始解析，只会合并到当前账号`),
        });
        parsedBackup = await parseBackupZip(firstPickedAsset(file.assets, '完整备份导入').uri);
      }
      if (!parsedBackup) {
        return;
      }
      const { manifest, zip } = parsedBackup;
      await setBusyStage('整理备份', { delay: 'file' });
      const imported = await sanitizeImportedDataResponsive(manifest.data);
      const restoredPatterns: Pattern[] = [];
      let skippedPatternImageCount = 0;
      const importedPatternCount = imported.patterns.length;
      const updateBackupImportRestoreProgress = async (restoredCount: number) => {
        if (!importedPatternCount) {
          return;
        }
        const progressLabel = backupImportRestoreProgressLabel(restoredCount, importedPatternCount);
        busyRef.current = progressLabel;
        setBusy(progressLabel);
        await waitForUiPaint();
      };
      if (imported.patterns.length) {
        await updateBackupImportRestoreProgress(0);
        await waitForFileStageDelayForTesting();
      }
      for (const pattern of imported.patterns) {
        const restoredPatternId = createEntityId('pattern');
        const rawZipPath = manifest.patternImages?.[pattern.id];
        const zipPath = typeof rawZipPath === 'string' && rawZipPath.trim().length > 0 ? rawZipPath : '';
        if (!zipPath) {
          const dataUriImage = pattern.imageUri?.startsWith('data:') ? pattern.imageUri : undefined;
          if (!dataUriImage && pattern.imageUri) {
            skippedPatternImageCount += 1;
          }
          restoredPatterns.push({ ...pattern, id: restoredPatternId, imageUri: dataUriImage });
          await updateBackupImportRestoreProgress(restoredPatterns.length);
          await waitForFileStageDelayForTesting();
          continue;
        }
        await waitForBackupImageRestoreYield();
        const base64 = await zip.file(zipPath)?.async('base64');
        await waitForBackupImageRestoreYield();
        if (!base64) {
          skippedPatternImageCount += 1;
          restoredPatterns.push({ ...pattern, id: restoredPatternId, imageUri: undefined });
          await updateBackupImportRestoreProgress(restoredPatterns.length);
          await waitForFileStageDelayForTesting();
          continue;
        }
        const fileName = zipPath.split('/').pop() || `${pattern.id}.jpg`;
        try {
          const imageUri = isWeb
            ? await (async () => {
              await waitForBackupImageRestoreYield();
              const dataUri = `data:${imageMimeFromFileName(fileName)};base64,${base64}`;
              await waitForBackupImageRestoreYield();
              return dataUri;
            })()
            : await (async () => {
              await waitForBackupImageRestoreYield();
              const { writePatternImageBase64 } = await loadPatternStorageTools();
              const imagePath = await writePatternImageBase64(fileName, base64);
              await waitForBackupImageRestoreYield();
              return imagePath;
            })();
          restoredPatterns.push({ ...pattern, id: restoredPatternId, imageUri });
        } catch {
          skippedPatternImageCount += 1;
          restoredPatterns.push({ ...pattern, id: restoredPatternId, imageUri: undefined });
        }
        await updateBackupImportRestoreProgress(restoredPatterns.length);
        await waitForFileStageDelayForTesting();
      }
      await setBusyStage('保存数据', { delay: 'file' });
      let mergedInventory: AccountData['inventory'] = [];
      let mergedPatterns: Pattern[] = [];
      const currentData = stateRef.current?.dataByAccount[stateRef.current.activeAccountId] ?? emptyAccountData();
      const { deltas: importedInventoryDeltas, total: importedInventoryTotal } =
        await buildImportedInventoryDeltasResponsive(imported.inventory);
      const nextInventory = await applyDeltasResponsive(currentData.inventory, importedInventoryDeltas);
      const patternMerge = await mergeBackupImportPatternsResponsive(restoredPatterns, currentData.patterns);
      await updateActiveData((data) => ({
        inventory: mergedInventory = nextInventory,
        patterns: mergedPatterns = patternMerge.mergedPatterns,
      }));
      const mergedInventoryTotal = await totalInventoryBeadsResponsive(mergedInventory);
      const importedPatternTotal = patternMerge.importedPatternTotal;
      const backupImportSummary = `导入 ${imported.inventory.length} 色、${importedInventoryTotal} 个拼豆、${restoredPatterns.length} 张图纸、${importedPatternTotal} 个图纸用量。`;
      const backupImportTargetName = activeAccount?.name ?? '当前账号';
      const backupImportMergedSummary = `已合并到 ${backupImportTargetName}，当前账号共 ${mergedInventory.length} 色、${mergedInventoryTotal} 个拼豆、${mergedPatterns.length} 张图纸、${patternMerge.mergedPatternTotal} 个图纸用量。`;
      const backupImportDetail = skippedPatternImageCount
        ? `${backupImportSummary}${backupImportMergedSummary}${skippedPatternImageCount} 张图纸图片未恢复，可重新导入图片。`
        : `${backupImportSummary}${backupImportMergedSummary}`;
      notify('数据已导入', backupImportDetail);
    });
  };

  const addAccount = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const nextName = trimmedAccountName;
    if (!nextName) {
      notify('无法创建账号', '账号名称不能为空；没有新增账号、切换当前账号或修改库存、图纸、账号搜索结果和页面草稿。', 'error');
      return;
    }
    if (accountNameExists(stateRef.current?.accounts, nextName)) {
      notify('无法创建账号', `已存在名为“${nextName}”的账号；已保留待创建名称草稿，没有新增账号、切换当前账号或修改库存、图纸、账号搜索结果。`, 'error');
      return;
    }
    await runBusy('保存账号', async () => {
      await setBusyStage('检查账号');
      if (await accountNameExistsResponsive(stateRef.current?.accounts ?? [], nextName)) {
        notify('无法创建账号', `已存在名为“${nextName}”的账号；已保留待创建名称草稿，没有新增账号、切换当前账号或修改库存、图纸、账号搜索结果。`, 'error');
        return;
      }
      const account = createAccount(nextName);
      await setBusyStage('保存账号');
      notifyAccountSaveStarted('账号创建', `${account.name} 将创建为空账号并切换为当前工作账号，会清空当前页面草稿但不会复制、合并或修改其他账号库存、图纸数据`);
      await updateState((current) => ({
        activeAccountId: account.id,
        accounts: [...current.accounts, account],
        dataByAccount: {
          ...current.dataByAccount,
          [account.id]: emptyAccountData(),
        },
      }));
      setAccountName('');
      resetTransientInputs();
      setTab('inventory');
      notify('账号已创建', `${account.name} · ${describeAccountData(emptyAccountData())}；已切换为当前工作账号并清空页面草稿，没有复制、合并或修改其他账号库存、图纸数据。`);
    });
  };

  const clearAccountNameInput = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const discardedAccountName = trimmedAccountName;
    setAccountName('');
    notify(
      '新账号名称已清空',
      discardedAccountName
        ? `已清空待创建账号名称，已丢弃“${discardedAccountName}”草稿；只清空新账号名称，账号列表、账号搜索结果、当前账号库存和库存输入草稿均未改变。`
        : '已清空待创建账号名称；只清空新账号名称，账号列表、账号搜索结果、当前账号库存和库存输入草稿均未改变。',
      'info',
    );
  };

  const switchAccount = async (accountId: string) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const current = stateRef.current;
    if (!current) {
      notify('无法切换账号', '账号数据尚未加载完成，请稍后再试；没有切换账号、修改库存、图纸、账号搜索结果或页面草稿。', 'error');
      return;
    }
    if (current.activeAccountId === accountId) {
      const currentAccount = current.accounts.find((item) => item.id === accountId);
      const currentData = current.dataByAccount[accountId] ?? emptyAccountData();
      await runBusy('整理账号', async () => {
        const accountSummary = await summarizeAccountDataResponsive(currentData);
        notify('已在当前账号', `${currentAccount?.name ?? '当前账号'} · ${accountSummary.message}；没有切换账号或修改库存、图纸、账号搜索结果和页面草稿。`, 'info');
      });
      return;
    }
    const account = current.accounts.find((item) => item.id === accountId);
    if (!account) {
      notify('无法切换账号', '目标账号不存在，请刷新账号列表后重试；没有切换账号、修改库存、图纸、账号搜索结果或页面草稿。', 'error');
      return;
    }
    const targetData = current.dataByAccount[accountId] ?? emptyAccountData();
    await runBusy('保存账号', async () => {
      notifyAccountSaveStarted('账号切换', `将切换到 ${account.name}，切换会清空当前页面草稿但不会合并或修改任何账号库存、图纸数据`);
      await updateState((current) => ({ ...current, activeAccountId: accountId }));
      resetTransientInputs();
      const accountSummary = await summarizeAccountDataResponsive(targetData);
      notify('账号已切换', `${account.name} · ${accountSummary.message}；已切换当前工作账号并清空页面草稿，没有合并或修改任何账号库存、图纸数据。`);
    });
  };

  const startRenameAccount = (accountId: string, name: string) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    setEditingAccountId(accountId);
    setEditingAccountName(name);
    notify('账号重命名待保存', `${name} 已进入重命名编辑；保存前不会修改账号名称、库存、图纸、当前账号或账号搜索结果。`, 'info');
  };

  const cancelRenameAccount = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const accountName = stateRef.current?.accounts.find((item) => item.id === editingAccountId)?.name;
    const discardedRenameName = trimmedEditingAccountName && trimmedEditingAccountName !== accountName
      ? trimmedEditingAccountName
      : '';
    setEditingAccountId(null);
    setEditingAccountName('');
    if (accountName) {
      notify(
        '账号重命名已取消',
        discardedRenameName
          ? `${accountName} 已保留，已丢弃“${discardedRenameName}”重命名草稿；只放弃本次重命名草稿，账号名称、库存、图纸、当前账号和账号搜索结果均未改变。`
          : `${accountName} 已保留，已关闭重命名编辑；账号名称、库存、图纸、当前账号和账号搜索结果均未改变。`,
        'info',
      );
    }
  };

  const clearRenameAccountInput = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const discardedRenameName = trimmedEditingAccountName;
    setEditingAccountName('');
    notify(
      '重命名账号名称已清空',
      discardedRenameName
        ? `已清空待重命名账号名称，已丢弃“${discardedRenameName}”草稿；只清空重命名输入，账号列表、账号搜索结果、当前账号库存和库存输入草稿均未改变。`
        : '已清空待重命名账号名称；只清空重命名输入，账号列表、账号搜索结果、当前账号库存和库存输入草稿均未改变。',
      'info',
    );
  };

  const saveRenameAccount = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const current = stateRef.current;
    const accountId = editingAccountId;
    const nextName = trimmedEditingAccountName;
    if (!current || !accountId) {
      notify('无法重命名', '当前没有正在编辑的账号，请重新选择；没有修改账号名称、库存、图纸、当前账号、账号搜索结果或页面草稿。', 'error');
      return;
    }
    if (!nextName) {
      notify('无法重命名', '账号名称不能为空；已保留当前重命名输入，账号名称、库存、图纸、当前账号和账号搜索结果均未改变。', 'error');
      return;
    }
    const account = current.accounts.find((item) => item.id === accountId);
    if (!account) {
      cancelRenameAccount();
      notify('无法重命名', '目标账号不存在，请刷新账号列表后重试；已退出失效的重命名编辑，没有修改账号名称、库存、图纸、当前账号或账号搜索结果。', 'error');
      return;
    }
    if (account.name.trim() === nextName) {
      notify('账号名称未改变', `${account.name} 输入名称与当前名称一致；已保留重命名编辑，可继续修改或取消，账号名称、库存、图纸、当前账号和账号搜索结果均未改变。`, 'info');
      return;
    }
    if (accountNameExists(stateRef.current?.accounts, nextName, accountId)) {
      notify('无法重命名', `已存在名为“${nextName}”的账号；已保留当前重命名草稿，${account.name} 原账号名称、库存、图纸、当前账号和账号搜索结果均未改变。`, 'error');
      return;
    }
    await runBusy('保存账号', async () => {
      await setBusyStage('检查账号');
      if (await accountNameExistsResponsive(stateRef.current?.accounts ?? [], nextName, accountId)) {
        notify('无法重命名', `已存在名为“${nextName}”的账号；已保留当前重命名草稿，${account.name} 原账号名称、库存、图纸、当前账号和账号搜索结果均未改变。`, 'error');
        return;
      }
      await setBusyStage('保存账号');
      notifyAccountSaveStarted('账号重命名', `${account.name} 将保存为 ${nextName}，只会修改账号名称；不会切换当前账号、修改库存、图纸或账号搜索结果`);
      await updateState((current) => ({
        ...current,
        accounts: current.accounts.map((item) =>
          item.id === accountId ? { ...item, name: nextName } : item,
        ),
      }));
      setEditingAccountId(null);
      setEditingAccountName('');
      notify('账号已重命名', `${account.name} → ${nextName}；仅账号名称已更新，库存、图纸、当前账号和账号搜索结果均未改变。`);
    });
  };

  const requestDeleteAccount = (accountId: string) => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const current = stateRef.current;
    if (!current) {
      notify('无法删除账号', '账号数据尚未加载完成，请稍后再试；没有删除账号、切换账号或修改库存、图纸、账号数据。', 'error');
      return;
    }
    if (current.accounts.length <= 1) {
      notify('无法删除账号', '至少需要保留一个账号；没有删除账号、切换账号或修改库存、图纸、账号数据。', 'error');
      return;
    }
    const account = current.accounts.find((item) => item.id === accountId);
    if (!account) {
      notify('无法删除账号', '目标账号不存在，请刷新账号列表后重试；没有删除账号、切换账号或修改库存、图纸、账号数据。', 'error');
      return;
    }
    const accountData = current.dataByAccount[account.id] ?? emptyAccountData();
    const accountSummary = summarizeAccountCardData(accountData, lowStockTarget);
    const deleteImpactText = formatAccountDeleteDataLossText(accountData, accountSummary);
    setDeleteAccountId(accountId);
    notify('账号删除待确认', `${account.name} 已进入删除确认，${deleteImpactText}确认前不会删除账号、切换账号或修改库存、图纸、账号数据。`, 'info');
  };

  const confirmDeleteAccount = async () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const current = stateRef.current;
    const account = deleteAccountTarget;
    if (!current || !account) {
      setDeleteAccountId(null);
      notify('无法删除账号', '目标账号不存在，请刷新账号列表后重试；已关闭失效的删除确认，没有删除账号、切换账号或修改库存、图纸、账号数据。', 'error');
      return;
    }
    if (current.accounts.length <= 1) {
      setDeleteAccountId(null);
      notify('无法删除账号', '至少需要保留一个账号；已关闭删除确认，没有删除账号、切换账号或修改库存、图纸、账号数据。', 'error');
      return;
    }
    await runBusy('整理删除', async () => {
      await setBusyStage('整理删除');
      const { remainingAccounts, nextActiveAccountId, nextActiveAccount } =
        await buildAccountDeletePlanResponsive(current.accounts, account.id, current.activeAccountId);
      const accountData = current.dataByAccount[account.id] ?? emptyAccountData();
      const accountSummary = summarizeAccountCardData(accountData, lowStockTarget);
      const deletedDataLossText = formatAccountDeletedDataLossText(accountData, accountSummary);
      const deleteCompletionText = current.activeAccountId === account.id && nextActiveAccount
        ? `${deletedDataLossText} 已切换到 ${nextActiveAccount.name}。`
        : deletedDataLossText;
      await setBusyStage('保存账号');
      notifyAccountSaveStarted('账号删除', `${account.name} 将被删除，${deleteAccountDataLossText}`);
      const nextDataByAccount = { ...current.dataByAccount };
      delete nextDataByAccount[account.id];
      const nextState = {
        ...current,
        activeAccountId: nextActiveAccountId,
        accounts: remainingAccounts,
        dataByAccount: nextDataByAccount,
      };
      const saveDelay = getSaveDelayForTesting();
      if (saveDelay) {
        await new Promise((resolve) => setTimeout(resolve, saveDelay));
      }
      await saveState(nextState);
      stateRef.current = nextState;
      setState(nextState);
      if (editingAccountId === account.id) {
        setEditingAccountId(null);
        setEditingAccountName('');
      }
      if (current.activeAccountId === account.id) {
        resetTransientInputs();
      }
      setDeleteAccountId(null);
      notify('账号已删除', `${account.name} · ${deleteCompletionText}`);
    });
  };

  const closeDeleteAccountDialog = () => {
    if (isActionBlockedByBusy()) {
      return;
    }
    const accountName = deleteAccountTarget?.name;
    setDeleteAccountId(null);
    if (accountName) {
      notify('账号删除已取消', `${accountName} 已保留，已关闭删除确认；没有删除账号、切换账号或修改库存、图纸、账号数据。`, 'info');
    }
  };

  if (!state) {
    return (
      <SafeAreaView
        style={styles.loading}
        accessibilityLabel="正在加载本地库存"
        accessibilityHint="加载完成后进入库存工作台"
        accessibilityRole="progressbar"
        accessibilityLiveRegion="polite"
      >
        <ActivityIndicator size="large" color="#0F766E" accessibilityLabel="启动加载进度指示器" />
        <Text style={styles.loadingText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
          正在加载本地库存
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" />
      <NativeStatusBar backgroundColor="#FFF8EE" translucent={false} barStyle="dark-content" />
      <View style={[styles.header, styles.workspaceHeader]}>
        <View style={styles.headerTitleGroup} accessibilityLabel="当前账号总览">
          <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {tab === 'patterns' ? '我的图纸' : tab === 'inventory' ? '拼豆库存' : tab === 'data' ? '数据与备份' : '账号管理'}
          </Text>
          <Text style={styles.workspaceAccount} numberOfLines={1}>
            {tab === 'patterns' ? `${activeData.patterns.length} 张图纸 · ${activeReadyPatternCount} 张可开拼` : activeAccountName}
          </Text>
        </View>
        {!busy ? (
          <View style={styles.beadMark} accessible={false}>
            {['#D98168', '#F4BA92', '#BCD0B7', '#9E4231'].map((color) => (
              <View key={color} style={[styles.beadMarkDot, { backgroundColor: color }]} />
            ))}
          </View>
        ) : null}
        {busy ? (
          <View
            accessibilityLabel={busyProgressAccessibilityLabel}
            accessibilityHint={busyCompletionHintText}
            accessibilityLiveRegion="polite"
            accessibilityRole="progressbar"
            style={styles.busyPill}
          >
            <ActivityIndicator size="small" color="#0F766E" accessibilityLabel="处理进度指示器" />
            <View style={styles.busyTextGroup}>
              <Text style={styles.busy} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {busyStatusText}
              </Text>
              <Text style={styles.busyHint} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {busyCompletionHintText}
              </Text>
            </View>
          </View>
        ) : null}
      </View>
      {notice ? (
        <View
          style={[
            styles.noticeBar,
            notice.kind === 'error' ? styles.noticeBarError : notice.kind === 'info' ? styles.noticeBarInfo : styles.noticeBarSuccess,
          ]}
          accessibilityLabel="操作通知"
          accessibilityHint={noticeAccessibilityHint}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          <View style={styles.noticeContent}>
            <Text style={styles.noticeTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{notice.title}</Text>
            {notice.message ? (
              <Text style={styles.noticeMessage} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                {notice.message}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.noticeCloseButton,
              pressed && !isBusy && styles.compactSecondaryButtonPressed,
              isBusy && styles.disabledButton,
            ]}
            accessibilityLabel={noticeCloseAccessibilityLabel}
            accessibilityHint={noticeCloseAccessibilityHint}
            accessibilityState={{ disabled: isBusy, busy: isBusy }}
            onPress={dismissNotice}
          >
            <Text
              style={[styles.noticeCloseText, isBusy && styles.disabledButtonText]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {noticeCloseActionText}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        ref={workspaceScroll}
        style={styles.content}
        contentContainerStyle={styles.contentInner}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
        {tab === 'inventory' ? (
          <View style={styles.workspaceSummary} accessibilityLabel={`${headerSummaryPrimary}，${headerSummaryDetail}`}>
            <View style={styles.summaryTitleGroup}>
              <Text style={styles.workspaceSummaryTitle}>库存总览</Text>
              <Text style={styles.workspaceSummaryHint}>{headerLowStockSummaryText}</Text>
            </View>
            <View style={styles.workspaceMetrics}>
              <View style={styles.workspaceMetric}>
                <Text style={styles.workspaceValue}>{totalBeads.toLocaleString()}</Text>
                <Text style={styles.workspaceUnit}>颗拼豆</Text>
              </View>
              <View style={styles.workspaceMetric}>
                <Text style={styles.workspaceValue}>{activeData.inventory.length}</Text>
                <Text style={styles.workspaceUnit}>种颜色</Text>
              </View>
            </View>
          </View>
        ) : null}
        {tab === 'inventory' ? (
          <View style={styles.section}>
            <View style={styles.inventoryToolBar}>
              {([
                ['single', '单色增删'],
                ['query', '查询用量'],
                ['batch', '批量 / Excel'],
              ] as const).map(([tool, label]) => (
                <PatternFlowButton key={tool}
                  label={inventoryTool === tool ? `收起${label}` : label}
                  primary={inventoryTool === tool}
                  disabled={isBusy}
                  onPress={() => setInventoryTool(inventoryTool === tool ? null : tool)}
                />
              ))}
            </View>
            {inventoryTool === 'single' ? (
              <View style={[styles.section, styles.surfaceCard]}>
                <Text style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  单色增删
                </Text>
                <View style={[styles.row, styles.comboRow]}>
                  <ColorCodeInput
                    label="mard"
                    codeKind="mard"
                    accessibilityLabel="单色 MARD 色号"
                    accessibilityHint={busyInputAccessibilityHint(inventoryEditInputAccessibilityHint)}
                    value={singleMard}
                    options={mardOptions}
                    focused={focusedColorField === 'mard'}
                    disabled={isBusy}
                    onChangeText={onSingleMardChange}
                    onFocus={() => setFocusedColorField('mard')}
                    onBlur={() => setTimeout(() => setFocusedColorField((current) => current === 'mard' ? null : current), 120)}
                  />
                  <ColorCodeInput
                    label="coco"
                    codeKind="coco"
                    accessibilityLabel="单色 COCO 色号"
                    accessibilityHint={busyInputAccessibilityHint(inventoryEditInputAccessibilityHint)}
                    value={singleCoco}
                    options={cocoOptions}
                    focused={focusedColorField === 'coco'}
                    disabled={isBusy}
                    onChangeText={onSingleCocoChange}
                    onFocus={() => setFocusedColorField('coco')}
                    onBlur={() => setTimeout(() => setFocusedColorField((current) => current === 'coco' ? null : current), 120)}
                  />
                </View>
                <View style={styles.row}>
                  <TextInput
                    style={[styles.input, styles.singleAmountInput, isBusy && styles.disabledInput]}
                    placeholder="数量，负数为删"
                    placeholderTextColor={inputPlaceholderColor}
                    value={singleDelta}
                    onChangeText={updateSingleDeltaInput}
                    editable={!isBusy}
                    onFocus={closeColorSuggestionMenu}
                    accessibilityLabel="单色增删数量"
                    accessibilityHint={busyInputAccessibilityHint(inventoryEditInputAccessibilityHint)}
                    accessibilityState={{ disabled: isBusy, busy: isBusy }}
                    keyboardType={numericKeyboard}
                    returnKeyType="done"
                    onSubmitEditing={onSingleApply}
                    selectTextOnFocus
                  />
                  <Pressable
                    style={({ pressed }) => [
                      styles.primaryButton,
                      pressed && !isSingleApplyDisabled && styles.primaryButtonPressed,
                      isSingleApplyDisabled && styles.disabledButton,
                    ]}
                    disabled={isSingleApplyDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={singleApplyAccessibilityLabel}
                    accessibilityHint={singleApplyAccessibilityHint}
                    accessibilityState={{ disabled: isSingleApplyDisabled, busy: isBusy }}
                    onPress={onSingleApply}
                  >
                    <Text
                      style={[styles.primaryButtonText, isSingleApplyDisabled && styles.disabledButtonText]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {singleApplyActionText}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [
                      styles.compactSecondaryButton,
                      pressed && !isSingleClearDisabled && styles.compactSecondaryButtonPressed,
                      isSingleClearDisabled && styles.disabledButton,
                    ]}
                    disabled={isSingleClearDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={singleClearAccessibilityLabel}
                    accessibilityHint={singleClearAccessibilityHint}
                    accessibilityState={{ disabled: isSingleClearDisabled, busy: isBusy }}
                    onPress={clearSingleEditInput}
                  >
                    <Text
                      style={[styles.compactSecondaryButtonText, isSingleClearDisabled && styles.disabledButtonText]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {singleClearActionText}
                    </Text>
                  </Pressable>
                </View>
                {singlePreview ? (
                  <View style={styles.batchPreviewCard} accessibilityLabel="单色预览" accessibilityLiveRegion="polite">
                    <Text style={styles.batchPreviewLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      单色预览
                    </Text>
                    <Text style={styles.batchPreviewText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                      {singlePreview.code} · 当前 {singlePreview.current} · 变化 {singlePreview.impactText}
                    </Text>
                    <Text style={styles.batchPreviewSummary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      库存总数 {singlePreview.previousTotal} → {singlePreview.nextTotal}
                    </Text>
                    <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                      {singlePreview.patternImpactText}
                    </Text>
                    {singlePreview.patternNamesText ? (
                      <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {singlePreview.patternNamesText}
                      </Text>
                    ) : null}
                    {singlePreview.patternReadinessText ? (
                      <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {singlePreview.patternReadinessText}
                      </Text>
                    ) : null}
                  </View>
                ) : null}

              </View>
            ) : null}
            {inventoryTool === 'query' ? (
              <View style={[styles.section, styles.surfaceCard]}>
                <Text style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  查询颜色数量
                </Text>
                <View style={[styles.row, styles.comboRow]}>
                  <ColorCodeInput
                    label="mard"
                    codeKind="mard"
                    accessibilityLabel="查询 MARD 色号"
                    accessibilityHint={busyInputAccessibilityHint(colorQueryInputAccessibilityHint)}
                    value={queryMard}
                    options={mardOptions}
                    focused={focusedColorField === 'queryMard'}
                    disabled={isBusy}
                    onChangeText={onQueryMardChange}
                    onFocus={() => setFocusedColorField('queryMard')}
                    onBlur={() => setTimeout(() => setFocusedColorField((current) => current === 'queryMard' ? null : current), 120)}
                  />
                  <ColorCodeInput
                    label="coco"
                    codeKind="coco"
                    accessibilityLabel="查询 COCO 色号"
                    accessibilityHint={busyInputAccessibilityHint(colorQueryInputAccessibilityHint)}
                    value={queryCoco}
                    options={cocoOptions}
                    focused={focusedColorField === 'queryCoco'}
                    disabled={isBusy}
                    onChangeText={onQueryCocoChange}
                    onFocus={() => setFocusedColorField('queryCoco')}
                    onBlur={() => setTimeout(() => setFocusedColorField((current) => current === 'queryCoco' ? null : current), 120)}
                  />
                </View>
                <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {colorQueryScopeHintText}
                </Text>
                <View
                  style={styles.queryResultCard}
                  accessibilityLabel="查询颜色结果"
                  accessibilityHint={queryResultAccessibilityHint}
                  accessibilityLiveRegion="polite"
                >
                  <View style={styles.queryResultTopRow}>
                    <View style={styles.queryResultBody}>
                      <Text style={styles.queryResultLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{queryResultLabel}</Text>
                      {queryInputSummary ? <Text style={styles.queryInputSummaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{queryInputSummary}</Text> : null}
                      {queryResultStatus ? (
                        <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                          {queryResultStatus}
                        </Text>
                      ) : null}
                      {queryMakeReadinessText ? (
                        <Text style={styles.queryMakeReadinessText} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.75}>
                          {queryMakeReadinessText}
                        </Text>
                      ) : null}
                      {queryReplenishmentChoiceText ? (
                        <Text style={styles.queryActionHintText} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.75}>
                          {queryReplenishmentChoiceText}
                        </Text>
                      ) : null}
                      {queryActionHintText ? (
                        <Text
                          style={styles.queryActionHintText}
                          accessibilityLabel="查询颜色操作提示"
                          numberOfLines={2}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                        >
                          {queryActionHintText}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={styles.queryResultCount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{queryResultCount}</Text>
                  </View>
                  <View style={styles.queryResultActions}>
                    <Pressable
                      style={({ pressed }) => [
                        styles.compactSecondaryButton,
                        pressed && !isQueryEditDisabled && styles.compactSecondaryButtonPressed,
                        isQueryEditDisabled && styles.disabledButton,
                      ]}
                      disabled={isQueryEditDisabled}
                      accessibilityRole="button"
                      accessibilityLabel={queryEditAccessibilityLabel}
                      accessibilityHint={queryEditAccessibilityHint}
                      accessibilityState={{ disabled: isQueryEditDisabled, busy: isBusy }}
                      onPress={selectQueryColorForEdit}
                    >
                      <Text
                        style={[styles.compactSecondaryButtonText, isQueryEditDisabled && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {queryEditActionText}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [
                        styles.compactSecondaryButton,
                        pressed && !isQueryReplenishDisabled && styles.compactSecondaryButtonPressed,
                        isQueryReplenishDisabled && styles.disabledButton,
                      ]}
                      disabled={isQueryReplenishDisabled}
                      accessibilityRole="button"
                      accessibilityLabel={queryReplenishAccessibilityLabel}
                      accessibilityHint={busyBatchFillAccessibilityHint(queryReplenishAccessibilityHint)}
                      accessibilityState={{ disabled: isQueryReplenishDisabled, busy: isBusy }}
                      onPress={fillQueryColorToBatch}
                    >
                      <Text
                        style={[styles.compactSecondaryButtonText, isQueryReplenishDisabled && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {queryReplenishFillText}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [
                        styles.compactSecondaryButton,
                        pressed && !isQueryPatternDemandFillDisabled && styles.compactSecondaryButtonPressed,
                        isQueryPatternDemandFillDisabled && styles.disabledButton,
                      ]}
                      disabled={isQueryPatternDemandFillDisabled}
                      accessibilityRole="button"
                      accessibilityLabel={queryPatternDemandFillAccessibilityLabel}
                      accessibilityHint={busyBatchFillAccessibilityHint(queryPatternDemandFillAccessibilityHint)}
                      accessibilityState={{ disabled: isQueryPatternDemandFillDisabled, busy: isBusy }}
                      onPress={fillQueryPatternDemandToBatch}
                    >
                      <Text
                        style={[styles.compactSecondaryButtonText, isQueryPatternDemandFillDisabled && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {queryPatternDemandFillText}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [
                        styles.compactSecondaryButton,
                        pressed && !isQueryClearDisabled && styles.compactSecondaryButtonPressed,
                        isQueryClearDisabled && styles.disabledButton,
                      ]}
                      disabled={isQueryClearDisabled}
                      accessibilityRole="button"
                      accessibilityLabel={queryClearAccessibilityLabel}
                      accessibilityHint={queryClearAccessibilityHint}
                      accessibilityState={{ disabled: isQueryClearDisabled, busy: isBusy }}
                      onPress={clearQueryColor}
                    >
                      <Text
                        style={[styles.compactSecondaryButtonText, isQueryClearDisabled && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {queryClearActionText}
                      </Text>
                    </Pressable>
                  </View>
                  {queryPatternDemand ? (
                    <View style={styles.queryPatternDemandPanel} accessibilityLabel="查询颜色图纸需求">
                      <Text style={styles.queryPatternDemandLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                        图纸需求
                      </Text>
                      <Text style={styles.queryPatternDemandText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {queryPatternDemand.demandSummaryText}
                      </Text>
                      {queryPatternDemand.patternCount ? (
                        <>
                          <Text
                            style={queryPatternDemand.combinedMissing ? styles.queryPatternDemandWarningText : styles.queryPatternDemandOkText}
                            numberOfLines={2}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                          >
                            {queryPatternDemand.demandStatusText}
                          </Text>
                          {queryPatternDemand.previewRows.map((item) => (
                            <Text
                              key={item.id}
                              style={styles.queryPatternDemandMeta}
                              numberOfLines={2}
                              adjustsFontSizeToFit
                              minimumFontScale={0.75}
                            >
                              {item.demandText}
                            </Text>
                          ))}
                          {queryPatternDemand.hiddenPatternCount ? (
                            <Text style={styles.queryPatternDemandMoreText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                              {queryPatternDemand.hiddenPatternText}
                            </Text>
                          ) : null}
                        </>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              </View>
            ) : null}
            {inventoryTool === 'batch' ? (
              <View style={[styles.section, styles.surfaceCard]}>
                <Text style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  批量增删
                </Text>
                <ScrollView
                  horizontal
                  keyboardShouldPersistTaps="handled"
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.collectionChips}
                >
                  {COLOR_COLLECTIONS.map((collection) => (
                    <Pressable
                      key={collection.id}
                      style={({ pressed }) => [
                        styles.collectionChip,
                        pressed && !isBusy && styles.collectionChipPressed,
                        isBusy && styles.disabledButton,
                      ]}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel={collectionFillAccessibilityLabel(collection.label)}
                      accessibilityHint={busyBatchFillAccessibilityHint(collectionFillAccessibilityHint(collection.label, collection.colors.length))}
                      accessibilityState={{ disabled: isBusy, busy: isBusy }}
                      onPress={() => fillCollectionToBatch(collection.id)}
                    >
                      <Text
                        style={[styles.collectionChipText, isBusy && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {collectionFillActionText(collection.label)}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <Text
                  style={styles.note}
                  accessibilityLabel="批量增删格式说明"
                  numberOfLines={2}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  每行填写 MARD、COCO 和非 0 整数数量，也可只填一个色号；共享数量留空时使用每行数量，填写后会套用到每行并忽略行内数量。
                </Text>
                <TextInput
                  style={[styles.textarea, isBusy && styles.disabledInput]}
                  placeholder={'每行一种颜色，例如：\nA01 C01\nA02,C02\nF2 5\nC02 -2\nA03 C03 5'}
                  placeholderTextColor={inputPlaceholderColor}
                  value={batchCodes}
                  onChangeText={updateBatchCodesInput}
                  editable={!isBusy}
                  onFocus={closeColorSuggestionMenu}
                  accessibilityLabel="批量增删颜色列表"
                  accessibilityHint={busyInputAccessibilityHint(inventoryEditInputAccessibilityHint)}
                  accessibilityState={{ disabled: isBusy, busy: isBusy }}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  multiline
                  returnKeyType="done"
                  scrollEnabled
                />
                {hasBatchInput ? (
                  <View style={styles.batchPreviewCard} accessibilityLabel="批量预览" accessibilityLiveRegion="polite">
                    <Text style={styles.batchPreviewLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      批量预览
                    </Text>
                    <Text style={styles.batchPreviewText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                      {batchPreview.invalidSharedAmount
                        ? '共享数量需填写非 0 整数'
                        : batchPreview.count
                        ? `将处理 ${batchPreview.count} 种，合计 ${formatSignedCount(batchPreview.totalDelta)}${batchPreview.actualTotalDelta === batchPreview.totalDelta ? '' : ` · 实际 ${formatSignedCount(batchPreview.actualTotalDelta)}`}`
                        : batchPreview.hasMoreLines
                        ? '当前预览窗口没有有效记录'
                        : '没有可处理的有效颜色或数量'}
                    </Text>
                    <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                      {batchPreview.batchParseSummaryText}
                    </Text>
                    {batchPreview.zeroFloorSummaryText ? (
                      <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {batchPreview.zeroFloorSummaryText}
                      </Text>
                    ) : null}
                    {batchPreview.ignored ? (
                      <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                        已忽略 {batchPreview.ignored} 行（{batchIgnoredReasonText}）{batchPreview.firstIgnoredLine ? ` · ${batchPreview.firstIgnoredLine}` : ''}
                      </Text>
                    ) : null}
                    {batchPreview.hasMoreLines ? (
                      <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                        预览仅统计前 {batchPreviewLineLimit} 行，后续行会在应用时完整解析。
                      </Text>
                    ) : null}
                    {batchPreview.count ? (
                      <Text style={styles.batchPreviewSummary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                        库存总数 {batchPreview.previousTotal} → {batchPreview.nextTotal}
                      </Text>
                    ) : null}
                    {batchPreview.patternImpact.text ? (
                      <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {batchPreview.patternImpact.text}
                      </Text>
                    ) : null}
                    {batchPreview.patternImpact.patternNamesText ? (
                      <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {batchPreview.patternImpact.patternNamesText}
                      </Text>
                    ) : null}
                    {batchPreview.patternImpact.patternReadinessText ? (
                      <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {batchPreview.patternImpact.patternReadinessText}
                      </Text>
                    ) : null}
                    {batchPreview.impactPreviewRows.length ? (
                      <View style={styles.batchPreviewImpactList} accessibilityLabel="批量库存影响明细">
                        {batchPreview.impactPreviewDisplayRows.map((item) => (
                          <Text key={`${item.mard}-${item.coco}`} style={styles.batchPreviewImpactText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                            {item.label} 当前 {item.current} · {item.impactText}
                          </Text>
                        ))}
                        {batchPreview.hiddenImpactCount ? (
                          <Text style={styles.batchPreviewImpactMore} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                            {batchPreview.hiddenImpactSummaryText}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                ) : null}
                <View style={styles.row}>
                  <TextInput
                    style={[styles.input, isBusy && styles.disabledInput]}
                    placeholder="每种同增删数量，可留空用每行数量"
                    placeholderTextColor={inputPlaceholderColor}
                    value={batchDelta}
                    onChangeText={updateBatchDeltaInput}
                    editable={!isBusy}
                    onFocus={closeColorSuggestionMenu}
                    accessibilityLabel="批量同增删数量"
                    accessibilityHint={busyInputAccessibilityHint(inventoryEditInputAccessibilityHint)}
                    accessibilityState={{ disabled: isBusy, busy: isBusy }}
                    keyboardType={numericKeyboard}
                    returnKeyType="done"
                    onSubmitEditing={onBatchApply}
                    selectTextOnFocus
                  />
                  <Pressable
                    style={({ pressed }) => [
                      styles.primaryButton,
                      pressed && !isBatchApplyDisabled && styles.primaryButtonPressed,
                      isBatchApplyDisabled && styles.disabledButton,
                    ]}
                    disabled={isBatchApplyDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={batchApplyAccessibilityLabel}
                    accessibilityHint={batchApplyAccessibilityHint}
                    accessibilityState={{ disabled: isBatchApplyDisabled, busy: isBusy }}
                    onPress={onBatchApply}
                  >
                    <Text
                      style={[styles.primaryButtonText, isBatchApplyDisabled && styles.disabledButtonText]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {batchApplyActionText}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [
                      styles.compactSecondaryButton,
                      pressed && !isBatchResetDisabled && styles.compactSecondaryButtonPressed,
                      isBatchResetDisabled && styles.disabledButton,
                    ]}
                    disabled={isBatchResetDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={batchResetAccessibilityLabel}
                    accessibilityHint={batchResetAccessibilityHint}
                    accessibilityState={{ disabled: isBatchResetDisabled, busy: isBusy }}
                    onPress={resetBatchInput}
                  >
                    <Text
                      style={[styles.compactSecondaryButtonText, isBatchResetDisabled && styles.disabledButtonText]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {batchResetActionText}
                    </Text>
                  </Pressable>
                </View>
                <Pressable
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    pressed && !isBusy && styles.compactSecondaryButtonPressed,
                    isBusy && styles.disabledButton,
                  ]}
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityLabel={excelImportAccessibilityLabel}
                  accessibilityHint={excelImportAccessibilityHint}
                  accessibilityState={{ disabled: isBusy, busy: isBusy }}
                  onPress={onImportExcel}
                >
                  <Text
                    style={[styles.secondaryButtonText, isBusy && styles.disabledButtonText]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {excelImportActionText}
                  </Text>
                </Pressable>
                <Text
                  style={styles.note}
                  accessibilityLabel="Excel导入格式说明"
                  numberOfLines={2}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  Excel 列：mard / coco / 数量；正数增加库存，负数扣减库存。
                </Text>
                <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {excelImportTargetHintText}
                </Text>
              </View>
            ) : null}
            <Text style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              当前库存
            </Text>
            {activeData.inventory.length ? (
              <ScrollView
                horizontal
                keyboardShouldPersistTaps="handled"
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.collectionChips}
                accessibilityLabel="库存筛选"
              >
                {INVENTORY_FILTERS.map((filter) => {
                  const selected = inventoryFilter === filter.key;
                  return (
                    <Pressable
                      key={filter.key}
                      style={({ pressed }) => [
                        styles.collectionChip,
                        selected && styles.collectionChipActive,
                        pressed && !isBusy && styles.collectionChipPressed,
                        isBusy && styles.disabledButton,
                      ]}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel={filter.accessibilityLabel}
                      accessibilityHint={inventoryFilterAccessibilityHint(filter.accessibilityHint)}
                      accessibilityState={{ selected, disabled: isBusy, busy: isBusy }}
                      onPress={() => switchInventoryFilter(filter.key)}
                    >
                      <Text
                        style={[styles.collectionChipText, selected && styles.collectionChipActiveText, isBusy && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {inventoryFilterActionText(filter.label, inventoryFilterCounts[filter.key])}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
            {activeData.inventory.length ? (
              <View style={styles.row}>
                <TextInput
                  style={[styles.input, styles.inventorySearchInput, isBusy && styles.disabledInput]}
                  placeholder="搜索库存色号"
                  placeholderTextColor={inputPlaceholderColor}
                  value={inventorySearch}
                  onChangeText={updateInventorySearchInput}
                  editable={!isBusy}
                  onFocus={closeColorSuggestionMenu}
                  accessibilityLabel="搜索库存色号"
                  accessibilityHint={busyInputAccessibilityHint(inventorySearchInputAccessibilityHint)}
                  accessibilityState={{ disabled: isBusy, busy: isBusy }}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  inputMode={listSearchInputMode}
                  returnKeyType="search"
                  onSubmitEditing={Keyboard.dismiss}
                  selectTextOnFocus
                />
                <Pressable
                  style={({ pressed }) => [
                    styles.compactSecondaryButton,
                    pressed && !isInventorySearchClearDisabled && styles.compactSecondaryButtonPressed,
                    isInventorySearchClearDisabled && styles.disabledButton,
                  ]}
                  disabled={isInventorySearchClearDisabled}
                  accessibilityRole="button"
                  accessibilityLabel={inventorySearchClearAccessibilityLabel}
                  accessibilityHint={inventorySearchClearAccessibilityHint}
                  accessibilityState={{ disabled: isInventorySearchClearDisabled, busy: isBusy }}
                  onPress={clearInventorySearch}
                >
                  <Text
                    style={[styles.compactSecondaryButtonText, isInventorySearchClearDisabled && styles.disabledButtonText]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {inventorySearchClearActionText}
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {activeData.inventory.length ? (
              <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                {inventorySearchScopeHintText}
              </Text>
            ) : null}
            <View style={styles.summaryActionRow}>
              <Text
                style={styles.inventorySummaryText}
                accessibilityLabel="当前库存筛选摘要"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {inventorySummaryText}
              </Text>
              {activeData.inventory.length ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.compactSecondaryButton,
                    pressed && !isInventoryListViewResetDisabled && styles.compactSecondaryButtonPressed,
                    isInventoryListViewResetDisabled && styles.disabledButton,
                  ]}
                  disabled={isInventoryListViewResetDisabled}
                  accessibilityRole="button"
                  accessibilityLabel={inventoryListViewResetAccessibilityLabel}
                  accessibilityHint={inventoryListViewResetAccessibilityHint}
                  accessibilityState={{ disabled: isInventoryListViewResetDisabled, busy: isBusy }}
                  onPress={resetInventoryListView}
                >
                  <Text
                    style={[styles.compactSecondaryButtonText, isInventoryListViewResetDisabled && styles.disabledButtonText]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {inventoryListViewResetActionText}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            {filteredInventory.length ? (
              <View style={styles.windowedListWrap}>
                <View style={styles.inventoryGrid} accessibilityLabel="当前库存列表">
                  {visibleInventoryCells.map(({ item, backgroundColor, textColor, inventorySearchMatchText, mardLabel, cocoLabel, accessibilityLabel, accessibilityHint }) => (
                    <Pressable
                      key={item.id}
                      style={({ pressed }) => [
                        styles.inventoryCell,
                        pressed && !isBusy && styles.inventoryCellPressed,
                        isBusy && styles.disabledButton,
                        { backgroundColor },
                      ]}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel={accessibilityLabel}
                      accessibilityHint={accessibilityHint}
                      accessibilityState={{ disabled: isBusy, busy: isBusy }}
                      onPress={() => selectInventoryItemForEdit(item.mard, item.coco)}
                    >
                      <Text style={[styles.inventoryCodeText, { color: textColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {mardLabel}
                      </Text>
                      <Text style={[styles.inventoryCodeText, { color: textColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {cocoLabel}
                      </Text>
                      <Text style={[styles.inventoryCountText, { color: textColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {item.count}
                      </Text>
                      {inventorySearchMatchText ? (
                        <Text
                          style={[styles.inventorySearchMatchText, { color: textColor }]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.65}
                        >
                          {inventorySearchMatchText}
                        </Text>
                      ) : null}
                      {inventoryCellStatusText ? (
                        <Text style={[styles.inventoryCellStatusText, { color: textColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                          {inventoryCellStatusText}
                        </Text>
                      ) : null}
                    </Pressable>
                  ))}
                </View>
                <View style={styles.windowedListControls} accessibilityLabel="当前库存列表显示控制">
                  <Text style={styles.windowedListSummaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {inventoryWindowSummaryText}
                  </Text>
                  <View style={styles.windowedListButtons}>
                    {hasHiddenInventoryRows ? (
                      <Pressable
                        style={({ pressed }) => [
                          styles.compactSecondaryButton,
                          pressed && !isShowMoreInventoryDisabled && styles.compactSecondaryButtonPressed,
                          isShowMoreInventoryDisabled && styles.disabledButton,
                        ]}
                        disabled={isShowMoreInventoryDisabled}
                        accessibilityRole="button"
                        accessibilityLabel={showMoreInventoryBusyAccessibilityLabel}
                        accessibilityHint={showMoreInventoryAccessibilityHint}
                        accessibilityState={{ disabled: isShowMoreInventoryDisabled, busy: isBusy }}
                        onPress={showMoreInventory}
                      >
                        <Text
                          style={[styles.compactSecondaryButtonText, isShowMoreInventoryDisabled && styles.disabledButtonText]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                        >
                          {showMoreInventoryActionText}
                        </Text>
                      </Pressable>
                    ) : null}
                    {isInventoryListExpanded ? (
                      <Pressable
                        style={({ pressed }) => [
                          styles.compactSecondaryButton,
                          pressed && !isCollapseInventoryDisabled && styles.compactSecondaryButtonPressed,
                          isCollapseInventoryDisabled && styles.disabledButton,
                        ]}
                        disabled={isCollapseInventoryDisabled}
                        accessibilityRole="button"
                        accessibilityLabel={collapseInventoryBusyAccessibilityLabel}
                        accessibilityHint={collapseInventoryAccessibilityHint}
                        accessibilityState={{ disabled: isCollapseInventoryDisabled, busy: isBusy }}
                        onPress={collapseInventoryList}
                      >
                        <Text
                          style={[styles.compactSecondaryButtonText, isCollapseInventoryDisabled && styles.disabledButtonText]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                        >
                          {collapseInventoryActionText}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.emptyStatePanel} accessibilityLabel="库存空结果提示">
                <Text style={styles.emptyText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {inventoryEmptyTitleText}
                </Text>
                <Text style={styles.emptyActionText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {inventoryEmptyActionText}
                </Text>
                {activeData.inventory.length && hasCustomInventoryListView ? (
                  <Pressable
                    style={({ pressed }) => [
                      styles.emptyStateActionButton,
                      pressed && !isInventoryListViewResetDisabled && styles.compactSecondaryButtonPressed,
                      isInventoryListViewResetDisabled && styles.disabledButton,
                    ]}
                    disabled={isInventoryListViewResetDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={inventoryListViewResetAccessibilityLabel}
                    accessibilityHint={inventoryListViewResetAccessibilityHint}
                    accessibilityState={{ disabled: isInventoryListViewResetDisabled, busy: isBusy }}
                    onPress={resetInventoryListView}
                  >
                    <Text
                      style={[styles.emptyStateActionButtonText, isInventoryListViewResetDisabled && styles.disabledButtonText]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {inventoryListViewResetActionText}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            )}
            {activeData.inventory.length ? (
              <View style={styles.lowStockPanel} accessibilityLabel="低库存预警" accessibilityLiveRegion="polite">
                <View style={styles.lowStockHeaderRow}>
                  <Text style={styles.lowStockTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    低库存预警
                  </Text>
                  <Text style={styles.lowStockSummary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {lowStockSummaryText}
                  </Text>
                </View>
                <View style={styles.lowStockTargetRow}>
                  <Text style={styles.lowStockTargetLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    补货目标
                  </Text>
                  <TextInput
                    style={[styles.lowStockTargetInput, isBusy && styles.disabledInput]}
                    placeholder="目标"
                    placeholderTextColor={inputPlaceholderColor}
                    value={lowStockTargetText}
                    onChangeText={updateLowStockTargetInput}
                    editable={!isBusy}
                    onFocus={closeColorSuggestionMenu}
                    accessibilityLabel="低库存补货目标"
                    accessibilityHint={busyInputAccessibilityHint(lowStockTargetInputAccessibilityHint)}
                    accessibilityState={{ disabled: isBusy, busy: isBusy }}
                    keyboardType={numericKeyboard}
                    inputMode={positiveIntegerInputMode}
                    returnKeyType="done"
                    onSubmitEditing={Keyboard.dismiss}
                    selectTextOnFocus
                  />
                  <Pressable
                    style={({ pressed }) => [
                      styles.compactSecondaryButton,
                      pressed && !isLowStockTargetResetDisabled && styles.compactSecondaryButtonPressed,
                      isLowStockTargetResetDisabled && styles.disabledButton,
                    ]}
                    disabled={isLowStockTargetResetDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={lowStockTargetResetAccessibilityLabel}
                    accessibilityHint={lowStockTargetResetAccessibilityHint}
                    accessibilityState={{ disabled: isLowStockTargetResetDisabled, busy: isBusy }}
                    onPress={resetLowStockTargetInput}
                  >
                    <Text
                      style={[styles.compactSecondaryButtonText, isLowStockTargetResetDisabled && styles.disabledButtonText]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {lowStockTargetResetActionText}
                    </Text>
                  </Pressable>
                </View>
                {lowStockTargetHelperText ? (
                  <Text style={styles.lowStockTargetHint} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {lowStockTargetHelperText}
                  </Text>
                ) : null}
                {lowStockTotal ? (
                  <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {lowStockReplenishText}
                  </Text>
                ) : null}
                {lowStockItems.length ? (
                  <>
                    <View style={styles.lowStockList}>
                      {lowStockItems.map((item) => (
                        <View key={item.id} style={styles.lowStockItem}>
                          <Text style={styles.lowStockCode} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                            {item.codeLabel}
                          </Text>
                          <Text style={styles.lowStockCount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                            {item.countText}
                          </Text>
                        </View>
                      ))}
                    </View>
                    {hiddenLowStockCount ? (
                      <Text style={styles.lowStockMoreText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {hiddenLowStockText}
                      </Text>
                    ) : null}
                    <Pressable
                      style={({ pressed }) => [
                        styles.secondaryButton,
                        pressed && !isLowStockReplenishmentDisabled && styles.compactSecondaryButtonPressed,
                        isLowStockReplenishmentDisabled && styles.disabledButton,
                      ]}
                      disabled={isLowStockReplenishmentDisabled}
                      accessibilityRole="button"
                      accessibilityLabel={lowStockReplenishmentAccessibilityLabel}
                      accessibilityHint={busyBatchFillAccessibilityHint(lowStockBatchFillAccessibilityHint)}
                      accessibilityState={{ disabled: isLowStockReplenishmentDisabled, busy: isBusy }}
                      onPress={fillLowStockToBatch}
                    >
                      <Text
                        style={[styles.secondaryButtonText, isLowStockReplenishmentDisabled && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {lowStockReplenishmentActionText}
                      </Text>
                    </Pressable>
                  </>
                ) : (
                  <Text style={styles.lowStockOkText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>{lowStockEmptyText}</Text>
                )}
              </View>
            ) : null}

          </View>
        ) : null}

        {tab === 'patterns' ? (
          <View style={styles.section}>
            {patternTool === 'import' ? (
              <View style={[styles.section, styles.surfaceCard]}>
                <Text style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  导入图纸
                </Text>
                <View style={styles.row}>
                  <TextInput
                    style={[styles.inputFull, styles.patternNameInput, isBusy && styles.disabledInput]}
                    placeholder="图纸名称"
                    placeholderTextColor={inputPlaceholderColor}
                    value={patternName}
                    onChangeText={updatePatternNameInput}
                    editable={!isBusy}
                    onFocus={closeColorSuggestionMenu}
                    accessibilityLabel="图纸名称"
                    accessibilityHint={busyInputAccessibilityHint(patternNameInputAccessibilityHint)}
                    accessibilityState={{ disabled: isBusy, busy: isBusy }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={Keyboard.dismiss}
                    selectTextOnFocus
                  />
                  <Pressable
                    style={({ pressed }) => [
                      styles.compactSecondaryButton,
                      pressed && !isPatternNameClearDisabled && styles.compactSecondaryButtonPressed,
                      isPatternNameClearDisabled && styles.disabledButton,
                    ]}
                    disabled={isPatternNameClearDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={patternNameClearAccessibilityLabel}
                    accessibilityHint={patternNameClearAccessibilityHint}
                    accessibilityState={{ disabled: isPatternNameClearDisabled, busy: isBusy }}
                    onPress={clearPatternNameInput}
                  >
                    <Text
                      style={[styles.compactSecondaryButtonText, isPatternNameClearDisabled && styles.disabledButtonText]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {patternNameClearActionText}
                    </Text>
                  </Pressable>
                </View>
                <Text style={styles.note} accessibilityLabel="图纸导入流程说明">
                  有用量表就读色号和数量，无用量表时按格统计。
                </Text>
                <Pressable
                  style={({ pressed }) => [
                    styles.primaryButtonWide,
                    pressed && !isBusy && styles.primaryButtonPressed,
                    isBusy && styles.disabledButton,
                  ]}
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityLabel={patternImportAccessibilityLabel}
                  accessibilityHint={patternImportAccessibilityHint}
                  accessibilityState={{ disabled: isBusy, busy: isBusy }}
                  onPress={onImportPattern}
                >
                  <Text
                    style={[styles.primaryButtonText, isBusy && styles.disabledButtonText]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {patternImportActionText}
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {patternTool === 'photo' ? (
              <View style={[styles.section, styles.photoPatternPanel]}>
                <Text style={styles.sectionTitle}>照片转图纸</Text>
                <TextInput
                  style={[styles.inputFull, isBusy && styles.disabledInput]}
                  placeholder="图纸名称"
                  placeholderTextColor={inputPlaceholderColor}
                  accessibilityLabel="照片图纸名称"
                  value={patternName}
                  onChangeText={updatePatternNameInput}
                  editable={!isBusy}
                  returnKeyType="done"
                  onSubmitEditing={Keyboard.dismiss}
                />
                <Text style={styles.note}>选一张照片，自动生成最多 12 色的拼豆网格。格数按最长边计算。</Text>
                <View style={[styles.row, { flexWrap: 'wrap' }]}>
                  {[16, 24, 32].map((size) => (
                    <PatternFlowButton key={size} label={`${size} 格${size === photoGridSize ? ' ✓' : ''}`}
                      disabled={isBusy} onPress={() => setPhotoGridSize(size)} />
                  ))}
                  <PatternFlowButton label={photoStockOnly ? '仅库存色 ✓' : '使用全部色卡'}
                    disabled={isBusy} onPress={() => setPhotoStockOnly(!photoStockOnly)} />
                </View>
                <PatternFlowButton label="选照片生成图纸" disabled={isBusy} onPress={() => { void onGeneratePhotoPattern(); }} />
              </View>
            ) : null}
            {patternError ? (
              <View style={styles.errorPanel}>
                <Text style={styles.errorText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {patternError}
                </Text>
              </View>
            ) : null}
            {activeData.patterns.length ? (
              <ScrollView
                horizontal
                keyboardShouldPersistTaps="handled"
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.collectionChips}
                accessibilityLabel="图纸筛选"
              >
                {PATTERN_FILTERS.map((filter) => {
                  const selected = patternFilter === filter.key;
                  return (
                    <Pressable
                      key={filter.key}
                      style={({ pressed }) => [
                        styles.collectionChip,
                        selected && styles.collectionChipActive,
                        pressed && !isBusy && styles.collectionChipPressed,
                        isBusy && styles.disabledButton,
                      ]}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel={filter.accessibilityLabel}
                      accessibilityHint={patternFilterAccessibilityHint(filter.accessibilityHint)}
                      accessibilityState={{ selected, disabled: isBusy, busy: isBusy }}
                      onPress={() => switchPatternFilter(filter.key)}
                    >
                      <Text
                        style={[styles.collectionChipText, selected && styles.collectionChipActiveText, isBusy && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {patternFilterActionText(filter.label, patternFilterCounts[filter.key])}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
            {filteredPatterns.length ? (
              <View style={styles.windowedListWrap}>
                <View style={styles.patternList} accessibilityLabel="当前图纸列表">
                  {visiblePatternCards.map(({
                    pattern,
                    cardSummary,
                    canInspect,
                    canDeduct,
                    canRollback,
                    isInspectDisabled,
                    isZoomDisabled,
                    isRerunRecognitionDisabled,
                    isDeductDisabled,
                    isRollbackDisabled,
                    isPatternExportDisabled,
                    isPatternDeleteDisabled,
                    patternZoomActionText,
                    patternRerunActionText,
                    patternDeductActionText,
                    patternRollbackActionText,
                    patternExportActionText,
                    patternDeleteActionText,
                    patternInspectAccessibilityLabel,
                    patternZoomAccessibilityLabel,
                    patternRerunAccessibilityLabel,
                    patternDeductAccessibilityLabel,
                    patternRollbackAccessibilityLabel,
                    patternExportAccessibilityLabel,
                    patternDeleteAccessibilityLabel,
                    patternInspectAccessibilityHint,
                    patternZoomAccessibilityHint,
                    patternRerunAccessibilityHint,
                    patternExportAccessibilityHint,
                    patternRollbackAccessibilityHint,
                    patternDeleteAccessibilityHint,
                    patternDeductAccessibilityHint,
                    patternUnavailableReasonText,
                    patternMissingImageReasonText,
                    patternFailedRecoveryText,
                    patternDeductedReasonText,
                    deductedSummaryText,
                    patternSearchMatchText,
                    statusMetaText,
                    patternRecognitionConfidenceText,
                    stockStatusText,
                  }, index) => {
                    const expanded = expandedPattern === pattern.id;
                    const featured = index === 0;
                    const shortage = cardSummary.firstShortage;
                    const status = pattern.status === 'deducted' ? '已扣库存'
                      : pattern.recognitionStatus === 'failed' ? '待核对'
                        : !canInspect ? recognitionStatusLabel(pattern.recognitionStatus)
                          : shortage
                            ? `缺 ${shortage.bead.mard || shortage.bead.coco} · ${shortage.missing} 颗${cardSummary.shortageCount > 1 ? `等 ${cardSummary.shortageCount} 色` : ''}`
                            : '可开拼';
                    return (
                      <View key={pattern.id} style={[styles.patternCard, featured && styles.featuredCard, expanded && styles.patternCardExpanded]}>
                        <View style={[styles.galleryCover, featured && styles.featuredCover]}>
                          {pattern.imageUri ? (
                            <Image
                              source={{ uri: pattern.imageUri }}
                              style={styles.patternImage as ImageStyle}
                              resizeMode="contain"
                              accessibilityRole="image"
                              accessibilityLabel={`${pattern.name} 图纸预览图片`}
                            />
                          ) : (
                            <Text style={styles.note}>暂无预览</Text>
                          )}
                          <Text style={[styles.galleryStatus, shortage && canDeduct && styles.galleryStatusWarning]} numberOfLines={1}>{status}</Text>
                        </View>
                        <View style={[styles.galleryCaption, featured && styles.featuredCaption]}>
                          <View style={styles.galleryName}>
                            <Text style={featured ? styles.featuredTitle : styles.itemTitle} numberOfLines={1}>{pattern.name}</Text>
                            <Text style={styles.note}>{pattern.beads.length} 色 · {cardSummary.beadTotal} 颗</Text>
                          </View>
                          <Pressable
                            style={[styles.galleryOpen, (isInspectDisabled && isZoomDisabled) && styles.disabledButton]}
                            accessibilityRole="button"
                            accessibilityLabel={isInspectDisabled && !isZoomDisabled ? patternZoomAccessibilityLabel : patternInspectAccessibilityLabel}
                            disabled={isInspectDisabled && isZoomDisabled}
                            onPress={() => isInspectDisabled ? openZoomedPattern(pattern) : void openSelectedPattern(pattern)}
                          >
                            <Text style={[styles.galleryOpenText, isInspectDisabled && isZoomDisabled && styles.disabledButtonText]} numberOfLines={1}>
                              {isInspectDisabled ? (isZoomDisabled ? '待识别' : '查看原图') : pattern.recognitionStatus === 'failed' || shortage && canDeduct ? '核对用量' : '查看图纸'}
                            </Text>
                          </Pressable>
                        </View>
                        <Pressable
                          style={styles.galleryMore}
                          accessibilityRole="button"
                          accessibilityLabel={`${pattern.name} 更多操作`}
                          accessibilityState={{ expanded }}
                          disabled={isBusy}
                          onPress={() => setExpandedPattern(expanded ? null : pattern.id)}
                        >
                          <Text style={styles.note}>{expanded ? '收起操作' : '更多操作  ···'}</Text>
                        </Pressable>
                        {expanded ? (
                          <View style={styles.patternBody}>
                            <Text style={styles.itemTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{pattern.name}</Text>
                            <Text style={styles.itemMeta} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{statusMetaText}</Text>
                            {patternRecognitionConfidenceText ? (
                              <Text style={styles.itemMeta} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{patternRecognitionConfidenceText}</Text>
                            ) : null}
                            {patternSearchMatchText ? (
                              <Text style={styles.patternSearchMatchText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                                {patternSearchMatchText}
                              </Text>
                            ) : null}
                            {canInspect ? (
                              <Text style={styles.itemMeta} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                                总用量 {cardSummary.beadTotal} 个
                              </Text>
                            ) : null}
                            {canDeduct ? (
                              <Text
                                style={cardSummary.shortageCount ? styles.patternStockWarningText : styles.patternStockOkText}
                                numberOfLines={2}
                                adjustsFontSizeToFit
                                minimumFontScale={0.75}
                              >
                                {stockStatusText}
                              </Text>
                            ) : null}
                            {canRollback ? (
                              <Text
                                style={styles.patternDeductedSummaryText}
                                accessibilityLabel={`${pattern.name} 已扣影响摘要`}
                                numberOfLines={2}
                                adjustsFontSizeToFit
                                minimumFontScale={0.75}
                              >
                                {deductedSummaryText}
                              </Text>
                            ) : null}
                            {patternDeductedReasonText ? (
                              <Text
                                style={styles.patternUnavailableText}
                                accessibilityLabel={`${pattern.name} 已扣操作提示`}
                                numberOfLines={2}
                                adjustsFontSizeToFit
                                minimumFontScale={0.75}
                              >
                                {patternDeductedReasonText}
                              </Text>
                            ) : null}
                            {patternUnavailableReasonText ? (
                              <Text style={styles.patternUnavailableText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                                {patternUnavailableReasonText}
                              </Text>
                            ) : null}
                            {patternMissingImageReasonText ? (
                              <Text style={styles.patternUnavailableText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                                {patternMissingImageReasonText}
                              </Text>
                            ) : null}
                            {pattern.recognitionStatus === 'recognizing' ? (
                              <Text
                                style={styles.patternProgressText}
                                accessibilityLabel={`${pattern.name} 正在识别色号用量`}
                                accessibilityLiveRegion="polite"
                                numberOfLines={2}
                                adjustsFontSizeToFit
                                minimumFontScale={0.75}
                              >
                                正在识别色号用量，完成或失败都会提示。
                              </Text>
                            ) : null}
                            {pattern.recognitionStatus === 'failed' ? (
                              <Text style={styles.patternErrorText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>{pattern.recognition.note}</Text>
                            ) : null}
                            {patternFailedRecoveryText ? (
                              <Text style={styles.patternUnavailableText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                                {patternFailedRecoveryText}
                              </Text>
                            ) : null}
                            <View style={styles.patternActions}>
                              <Pressable
                                style={({ pressed }) => [
                                  styles.smallButton,
                                  styles.patternActionButton,
                                  pressed && !isZoomDisabled && styles.smallButtonPressed,
                                  isZoomDisabled && styles.disabledButton,
                                ]}
                                disabled={isZoomDisabled}
                                accessibilityRole="button"
                                accessibilityState={{ disabled: isZoomDisabled, busy: isBusy }}
                                accessibilityLabel={isInspectDisabled && !isZoomDisabled ? `${pattern.name} 全屏预览` : patternZoomAccessibilityLabel}
                                accessibilityHint={busyPatternCardActionAccessibilityHint(patternZoomAccessibilityHint)}
                                onPress={() => openZoomedPattern(pattern)}
                              >
                                <Text
                                  style={[styles.smallButtonText, isZoomDisabled && styles.disabledButtonText]}
                                  numberOfLines={1}
                                  adjustsFontSizeToFit
                                  minimumFontScale={0.75}
                                >
                                  {patternZoomActionText}
                                </Text>
                              </Pressable>
                              <Pressable
                                style={({ pressed }) => [
                                  styles.smallButton,
                                  styles.patternActionButton,
                                  pressed && !isRerunRecognitionDisabled && styles.smallButtonPressed,
                                  isRerunRecognitionDisabled && styles.disabledButton,
                                ]}
                                disabled={isRerunRecognitionDisabled}
                                accessibilityRole="button"
                                accessibilityState={{ disabled: isRerunRecognitionDisabled, busy: isBusy }}
                                accessibilityLabel={patternRerunAccessibilityLabel}
                                accessibilityHint={busyPatternCardActionAccessibilityHint(patternRerunAccessibilityHint)}
                                onPress={() => rerunPatternRecognition(pattern)}
                              >
                                <Text
                                  style={[styles.smallButtonText, isRerunRecognitionDisabled && styles.disabledButtonText]}
                                  numberOfLines={1}
                                  adjustsFontSizeToFit
                                  minimumFontScale={0.75}
                                >
                                  {patternRerunActionText}
                                </Text>
                              </Pressable>
                              <Pressable
                                style={({ pressed }) => [
                                  styles.smallButton,
                                  styles.patternActionButton,
                                  pressed && !isDeductDisabled && styles.smallButtonPressed,
                                  isDeductDisabled && styles.disabledButton,
                                ]}
                                disabled={isDeductDisabled}
                                accessibilityRole="button"
                                accessibilityState={{ disabled: isDeductDisabled, busy: isBusy }}
                                accessibilityLabel={patternDeductAccessibilityLabel}
                                accessibilityHint={busyPatternCardActionAccessibilityHint(patternDeductAccessibilityHint)}
                                onPress={() => onPatternUsePress(pattern)}
                              >
                                <Text
                                  style={[styles.smallButtonText, isDeductDisabled && styles.disabledButtonText]}
                                  numberOfLines={1}
                                  adjustsFontSizeToFit
                                  minimumFontScale={0.75}
                                >
                                  {patternDeductActionText}
                                </Text>
                              </Pressable>
                              <Pressable
                                style={({ pressed }) => [
                                  styles.smallButton,
                                  styles.patternActionButton,
                                  pressed && !isRollbackDisabled && styles.smallButtonPressed,
                                  isRollbackDisabled && styles.disabledButton,
                                ]}
                                disabled={isRollbackDisabled}
                                accessibilityRole="button"
                                accessibilityState={{ disabled: isRollbackDisabled, busy: isBusy }}
                                accessibilityLabel={patternRollbackAccessibilityLabel}
                                accessibilityHint={busyPatternCardActionAccessibilityHint(patternRollbackAccessibilityHint)}
                                onPress={() => requestRollbackPattern(pattern)}
                              >
                                <Text
                                  style={[styles.smallButtonText, isRollbackDisabled && styles.disabledButtonText]}
                                  numberOfLines={1}
                                  adjustsFontSizeToFit
                                  minimumFontScale={0.75}
                                >
                                  {patternRollbackActionText}
                                </Text>
                              </Pressable>
                              <Pressable
                                style={({ pressed }) => [
                                  styles.smallButton,
                                  styles.patternActionButton,
                                  pressed && !isPatternExportDisabled && styles.smallButtonPressed,
                                  isPatternExportDisabled && styles.disabledButton,
                                ]}
                                disabled={isPatternExportDisabled}
                                accessibilityRole="button"
                                accessibilityState={{ disabled: isPatternExportDisabled, busy: isBusy }}
                                accessibilityLabel={patternExportAccessibilityLabel}
                                accessibilityHint={busyPatternCardActionAccessibilityHint(patternExportAccessibilityHint)}
                                onPress={() => onExportPattern(pattern)}
                              >
                                <Text
                                  style={[styles.smallButtonText, isPatternExportDisabled && styles.disabledButtonText]}
                                  numberOfLines={1}
                                  adjustsFontSizeToFit
                                  minimumFontScale={0.75}
                                >
                                  {patternExportActionText}
                                </Text>
                              </Pressable>
                              <Pressable
                                style={({ pressed }) => [
                                  styles.dangerSmallButton,
                                  styles.patternActionButton,
                                  pressed && !isPatternDeleteDisabled && styles.dangerSmallButtonPressed,
                                  isPatternDeleteDisabled && styles.disabledButton,
                                ]}
                                disabled={isPatternDeleteDisabled}
                                accessibilityRole="button"
                                accessibilityState={{ disabled: isPatternDeleteDisabled, busy: isBusy }}
                                accessibilityLabel={patternDeleteAccessibilityLabel}
                                accessibilityHint={busyPatternCardActionAccessibilityHint(patternDeleteAccessibilityHint)}
                                onPress={() => requestDeletePattern(pattern)}
                              >
                                <Text
                                  style={[styles.dangerSmallButtonText, isPatternDeleteDisabled && styles.disabledButtonText]}
                                  numberOfLines={1}
                                  adjustsFontSizeToFit
                                  minimumFontScale={0.75}
                                >
                                  {patternDeleteActionText}
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
                <View style={styles.windowedListControls} accessibilityLabel="当前图纸列表显示控制">
                  <Text style={styles.windowedListSummaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {patternWindowSummaryText}
                  </Text>
                  <View style={styles.windowedListButtons}>
                    {hasHiddenPatternRows ? (
                      <Pressable
                        style={({ pressed }) => [
                          styles.compactSecondaryButton,
                          pressed && !isShowMorePatternsDisabled && styles.compactSecondaryButtonPressed,
                          isShowMorePatternsDisabled && styles.disabledButton,
                        ]}
                        disabled={isShowMorePatternsDisabled}
                        accessibilityRole="button"
                        accessibilityLabel={showMorePatternsBusyAccessibilityLabel}
                        accessibilityHint={showMorePatternsAccessibilityHint}
                        accessibilityState={{ disabled: isShowMorePatternsDisabled, busy: isBusy }}
                        onPress={showMorePatterns}
                      >
                        <Text
                          style={[styles.compactSecondaryButtonText, isShowMorePatternsDisabled && styles.disabledButtonText]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                        >
                          {showMorePatternsActionText}
                        </Text>
                      </Pressable>
                    ) : null}
                    {isPatternListExpanded ? (
                      <Pressable
                        style={({ pressed }) => [
                          styles.compactSecondaryButton,
                          pressed && !isCollapsePatternsDisabled && styles.compactSecondaryButtonPressed,
                          isCollapsePatternsDisabled && styles.disabledButton,
                        ]}
                        disabled={isCollapsePatternsDisabled}
                        accessibilityRole="button"
                        accessibilityLabel={collapsePatternsBusyAccessibilityLabel}
                        accessibilityHint={collapsePatternsAccessibilityHint}
                        accessibilityState={{ disabled: isCollapsePatternsDisabled, busy: isBusy }}
                        onPress={collapsePatternList}
                      >
                        <Text
                          style={[styles.compactSecondaryButtonText, isCollapsePatternsDisabled && styles.disabledButtonText]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                        >
                          {collapsePatternsActionText}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.emptyStatePanel} accessibilityLabel="图纸空结果提示">
                <Text style={styles.emptyText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {patternEmptyTitleText}
                </Text>
                <Text style={styles.emptyActionText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {patternEmptyActionText}
                </Text>
                {activeData.patterns.length && hasCustomPatternListView ? (
                  <Pressable
                    style={({ pressed }) => [
                      styles.emptyStateActionButton,
                      pressed && !isPatternListViewResetDisabled && styles.compactSecondaryButtonPressed,
                      isPatternListViewResetDisabled && styles.disabledButton,
                    ]}
                    disabled={isPatternListViewResetDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={patternListViewResetAccessibilityLabel}
                    accessibilityHint={patternListViewResetAccessibilityHint}
                    accessibilityState={{ disabled: isPatternListViewResetDisabled, busy: isBusy }}
                    onPress={resetPatternListView}
                  >
                    <Text
                      style={[styles.emptyStateActionButtonText, isPatternListViewResetDisabled && styles.disabledButtonText]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {patternListViewResetActionText}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            )}
            <Pressable
              style={styles.galleryToolsToggle}
              onPress={() => setShowPatternTools((open) => !open)}
              disabled={isBusy}
              accessibilityRole="button"
              accessibilityState={{ expanded: showPatternTools }}
            >
              <Text style={styles.itemTitle}>搜索与扣库设置</Text>
              <Text style={styles.galleryDisclosure}>{showPatternTools ? '−' : '＋'}</Text>
            </Pressable>
            {showPatternTools ? (
              <View style={[styles.section, styles.surfaceCard]}>
                {activeData.patterns.length ? (
                  <View style={styles.row}>
                    <TextInput
                      style={[styles.input, styles.inventorySearchInput, isBusy && styles.disabledInput]}
                      placeholder="搜索图纸或色号"
                      placeholderTextColor={inputPlaceholderColor}
                      value={patternSearch}
                      onChangeText={updatePatternSearchInput}
                      editable={!isBusy}
                      onFocus={closeColorSuggestionMenu}
                      accessibilityLabel="搜索图纸或色号"
                      accessibilityHint={busyInputAccessibilityHint(patternSearchInputAccessibilityHint)}
                      accessibilityState={{ disabled: isBusy, busy: isBusy }}
                      autoCapitalize="none"
                      autoCorrect={false}
                      inputMode={listSearchInputMode}
                      returnKeyType="search"
                      onSubmitEditing={Keyboard.dismiss}
                      selectTextOnFocus
                    />
                    <Pressable
                      style={({ pressed }) => [
                        styles.compactSecondaryButton,
                        pressed && !isPatternSearchClearDisabled && styles.compactSecondaryButtonPressed,
                        isPatternSearchClearDisabled && styles.disabledButton,
                      ]}
                      disabled={isPatternSearchClearDisabled}
                      accessibilityRole="button"
                      accessibilityLabel={patternSearchClearAccessibilityLabel}
                      accessibilityHint={patternSearchClearAccessibilityHint}
                      accessibilityState={{ disabled: isPatternSearchClearDisabled, busy: isBusy }}
                      onPress={clearPatternSearch}
                    >
                      <Text
                        style={[styles.compactSecondaryButtonText, isPatternSearchClearDisabled && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {patternSearchClearActionText}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
                {activeData.patterns.length ? (
                  <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {patternSearchScopeHintText}
                  </Text>
                ) : null}
                <View style={styles.summaryActionRow}>
                  <Text
                    style={styles.inventorySummaryText}
                    accessibilityLabel="当前图纸筛选摘要"
                    numberOfLines={2}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {patternSummaryText}
                  </Text>
                  {activeData.patterns.length ? (
                    <Pressable
                      style={({ pressed }) => [
                        styles.compactSecondaryButton,
                        pressed && !isPatternListViewResetDisabled && styles.compactSecondaryButtonPressed,
                        isPatternListViewResetDisabled && styles.disabledButton,
                      ]}
                      disabled={isPatternListViewResetDisabled}
                      accessibilityRole="button"
                      accessibilityLabel={patternListViewResetAccessibilityLabel}
                      accessibilityHint={patternListViewResetAccessibilityHint}
                      accessibilityState={{ disabled: isPatternListViewResetDisabled, busy: isBusy }}
                      onPress={resetPatternListView}
                    >
                      <Text
                        style={[styles.compactSecondaryButtonText, isPatternListViewResetDisabled && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {patternListViewResetActionText}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                {activeData.patterns.length ? (
                  <Pressable
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      pressed && !isFilteredPatternShortageFillDisabled && styles.compactSecondaryButtonPressed,
                      isFilteredPatternShortageFillDisabled && styles.disabledButton,
                    ]}
                    disabled={isFilteredPatternShortageFillDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={filteredPatternShortageFillAccessibilityLabel}
                    accessibilityHint={busyBatchFillAccessibilityHint(filteredPatternShortageFillAccessibilityHint)}
                    accessibilityState={{ disabled: isFilteredPatternShortageFillDisabled, busy: isBusy }}
                    onPress={fillFilteredPatternShortageToBatch}
                  >
                    <Text
                      style={[styles.secondaryButtonText, isFilteredPatternShortageFillDisabled && styles.disabledButtonText]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {filteredPatternShortageFillText}
                    </Text>
                  </Pressable>
                ) : null}
                <PatternFlowButton
                  label={state?.autoDeductOnImport === true ? '扣库设置：导入后自动扣减' : '扣库设置：开始拼时扣减'}
                  disabled={isBusy}
                  onPress={() => { void runBusy('保存数据', async () => {
                    await updateState((current) => ({ ...current, autoDeductOnImport: current.autoDeductOnImport !== true }));
                  }); }}
                />
                {state?.autoDeductOnImport === true ? (
                  <Text style={styles.note}>色号用量表识别完整且库存够用时自动扣减，其余情况进入核对。</Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {tab === 'data' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              导入导出
            </Text>
            <View style={styles.dataSummaryPanel} accessibilityLabel="导入导出账号概览">
              <View>
                <Text style={styles.batchPreviewLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  当前账号
                </Text>
                <Text style={styles.dataSummaryTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{activeAccountName}</Text>
              </View>
              <View style={styles.dataSummaryGrid}>
                <View style={styles.dataSummaryItem}>
                  <Text style={styles.dataSummaryLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    库存规模
                  </Text>
                  <Text style={styles.dataSummaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {dataSummaryInventoryText}
                  </Text>
                </View>
                <View style={styles.dataSummaryItem}>
                  <Text style={styles.dataSummaryLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    图纸用量
                  </Text>
                  <Text style={styles.dataSummaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {dataSummaryPatternUsageText}
                  </Text>
                </View>
                <View style={styles.dataSummaryItem}>
                  <Text style={styles.dataSummaryLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    图纸状态
                  </Text>
                  <Text style={styles.dataSummaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {dataSummaryPatternStatusText}
                  </Text>
                </View>
                <View style={styles.dataSummaryItem}>
                  <Text style={styles.dataSummaryLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    低库存
                  </Text>
                  <Text style={styles.dataSummaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {dataSummaryLowStockText}
                  </Text>
                  <Pressable
                    style={({ pressed }) => [
                      styles.compactSecondaryButton,
                      pressed && !isDataLowStockFillDisabled && styles.compactSecondaryButtonPressed,
                      isDataLowStockFillDisabled && styles.disabledButton,
                    ]}
                    disabled={isDataLowStockFillDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={dataLowStockFillAccessibilityLabel}
                    accessibilityHint={busyBatchFillAccessibilityHint(lowStockBatchFillAccessibilityHint)}
                    accessibilityState={{ disabled: isDataLowStockFillDisabled, busy: isBusy }}
                    onPress={fillLowStockToBatch}
                  >
                    <Text
                      style={[
                        styles.compactSecondaryButtonText,
                        isDataLowStockFillDisabled && styles.disabledButtonText,
                      ]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {dataLowStockFillActionText}
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.secondaryButton,
                pressed && !isInventoryExportDisabled && styles.compactSecondaryButtonPressed,
                isInventoryExportDisabled && styles.disabledButton,
              ]}
              disabled={isInventoryExportDisabled}
              accessibilityRole="button"
              accessibilityLabel={inventoryExportAccessibilityLabel}
              accessibilityHint={inventoryExportAccessibilityHint}
              accessibilityState={{ disabled: isInventoryExportDisabled, busy: isBusy }}
              onPress={onExportInventory}
            >
              <Text
                style={[styles.secondaryButtonText, isInventoryExportDisabled && styles.disabledButtonText]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {inventoryExportActionText}
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.secondaryButton,
                pressed && !isBackupExportDisabled && styles.compactSecondaryButtonPressed,
                isBackupExportDisabled && styles.disabledButton,
              ]}
              disabled={isBackupExportDisabled}
              accessibilityRole="button"
              accessibilityLabel={backupExportAccessibilityLabel}
              accessibilityHint={backupExportAccessibilityHint}
              accessibilityState={{ disabled: isBackupExportDisabled, busy: isBusy }}
              onPress={onExportBackup}
            >
              <Text
                style={[styles.secondaryButtonText, isBackupExportDisabled && styles.disabledButtonText]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {backupExportActionText}
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.secondaryButton,
                pressed && !isBackupImportDisabled && styles.compactSecondaryButtonPressed,
                isBackupImportDisabled && styles.disabledButton,
              ]}
              disabled={isBackupImportDisabled}
              accessibilityRole="button"
              accessibilityLabel={backupImportAccessibilityLabel}
              accessibilityHint={backupImportAccessibilityHint}
              accessibilityState={{ disabled: isBackupImportDisabled, busy: isBusy }}
              onPress={onImportBackup}
            >
              <Text
                style={[styles.secondaryButtonText, isBackupImportDisabled && styles.disabledButtonText]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {backupImportActionText}
              </Text>
            </Pressable>
            <View style={[styles.section, styles.surfaceCard]}>
              <View style={styles.dataTransferHint} accessibilityLabel="完整备份导入目标提示">
                <Text style={styles.dataTransferHintTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {dataImportTargetText}
                </Text>
                <Text style={styles.dataTransferHintText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {dataImportTargetDetailText}
                </Text>
              </View>
              <View style={styles.dataTransferHint} accessibilityLabel="导出文件用途说明">
                <Text style={styles.dataTransferHintTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  导出选择
                </Text>
                <Text style={styles.dataTransferHintText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {dataExportChoiceDetailText}
                </Text>
              </View>
              <View style={styles.dataTransferHint} accessibilityLabel="完整备份导入文件说明">
                <Text style={styles.dataTransferHintTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  导入文件
                </Text>
                <Text style={styles.dataTransferHintText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {dataImportFileDetailText}
                </Text>
              </View>
              <View style={styles.dataTransferSafetyHint} accessibilityLabel="完整备份导入前核对">
                <Text style={styles.dataTransferSafetyTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  导入前核对
                </Text>
                <Text style={styles.dataTransferSafetyText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {dataImportBackupReadinessText}
                </Text>
              </View>
            </View>
            <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
              {dataImportResultDetailText}
            </Text>
          </View>
        ) : null}

        {tab === 'accounts' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              账号切换
            </Text>
            <View style={styles.row}>
              <TextInput
                style={[styles.input, styles.inventorySearchInput, isBusy && styles.disabledInput]}
                placeholder="搜索账号、库存或图纸用色"
                placeholderTextColor={inputPlaceholderColor}
                value={accountSearch}
                onChangeText={updateAccountSearchInput}
                editable={!isBusy}
                onFocus={closeColorSuggestionMenu}
                accessibilityLabel="搜索账号、库存或图纸用色"
                accessibilityHint={busyInputAccessibilityHint(accountSearchInputAccessibilityHint)}
                accessibilityState={{ disabled: isBusy, busy: isBusy }}
                autoCapitalize="none"
                autoCorrect={false}
                inputMode={listSearchInputMode}
                returnKeyType="search"
                onSubmitEditing={Keyboard.dismiss}
                selectTextOnFocus
              />
              <Pressable
                style={({ pressed }) => [
                  styles.compactSecondaryButton,
                  pressed && !isAccountSearchClearDisabled && styles.compactSecondaryButtonPressed,
                  isAccountSearchClearDisabled && styles.disabledButton,
                ]}
                disabled={isAccountSearchClearDisabled}
                accessibilityRole="button"
                accessibilityLabel={accountSearchClearAccessibilityLabel}
                accessibilityHint={accountSearchClearAccessibilityHint}
                accessibilityState={{ disabled: isAccountSearchClearDisabled, busy: isBusy }}
                onPress={clearAccountSearch}
              >
                <Text
                  style={[styles.compactSecondaryButtonText, isAccountSearchClearDisabled && styles.disabledButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {accountSearchClearActionText}
                </Text>
              </Pressable>
            </View>
            <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
              {accountSearchScopeHintText}
            </Text>
            <View style={styles.summaryActionRow}>
              <Text
                style={styles.inventorySummaryText}
                accessibilityLabel="当前账号搜索摘要"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {accountSummaryText}
              </Text>
              <Pressable
                style={({ pressed }) => [
                  styles.compactSecondaryButton,
                  pressed && !isAccountSearchRestoreDisabled && styles.compactSecondaryButtonPressed,
                  isAccountSearchRestoreDisabled && styles.disabledButton,
                ]}
                disabled={isAccountSearchRestoreDisabled}
                accessibilityRole="button"
                accessibilityLabel={accountSearchRestoreAccessibilityLabel}
                accessibilityHint={accountSearchRestoreAccessibilityHint}
                accessibilityState={{ disabled: isAccountSearchRestoreDisabled, busy: isBusy }}
                onPress={restoreAccountSearch}
              >
                <Text
                  style={[styles.compactSecondaryButtonText, isAccountSearchRestoreDisabled && styles.disabledButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {accountSearchRestoreActionText}
                </Text>
              </Pressable>
            </View>
            {filteredAccounts.length ? (
              <View style={styles.windowedListWrap}>
                <View style={styles.accountList} accessibilityLabel="当前账号列表">
                  {visibleAccountCards.map(({
              account,
              accountData,
              accountTotalBeads,
              accountPatternSummary,
              accountLowStock,
              accountSummaryHint,
              accountMainAccessibilityLabel,
              accountMainAccessibilityHint,
              accountMetaText,
              accountPatternMetaText,
              accountLowStockText,
              accountLowStockFillText,
              accountLowStockFillAccessibilityLabel,
              accountLowStockFillAccessibilityHint,
              accountMainStatusText,
              searchMatchText: accountSearchMatchText,
              isActiveAccount,
              isOnlyAccount,
              isAccountMainDisabled,
              isAccountLowStockFillDisabled,
              isAccountRenameDisabled,
              isAccountDeleteDisabled,
              accountRenameActionText,
              accountDeleteActionText,
              accountRenameAccessibilityLabel,
              accountRenameAccessibilityHint,
              accountDeleteAccessibilityLabel,
              accountDeleteAccessibilityHint,
            }) => {
              const isEditing = editingAccountId === account.id;
              const isRenameClearDisabled = !hasEditingAccountNameInput || isBusy;
              const isRenameSaveBlockedByValidation = !hasEditingAccountNameInput || isRenameAccountNameUnchanged || isDuplicateRenameAccountNameDraft;
              const isRenameSaveDisabled = isRenameSaveBlockedByValidation || isBusy;
              const renameClearActionText = hasEditingAccountNameInput ? '清空' : '无内容';
              const renameClearAccessibilityLabel = hasEditingAccountNameInput ? isBusy ? '清空重命名账号名称，处理中' : '清空重命名账号名称' : '重命名账号名称暂无内容可清空';
              const renameClearAccessibilityHint = hasEditingAccountNameInput ? busyClearAccessibilityHint(inputClearAccessibilityHint, '重命名账号名称输入') : '当前没有可清空的重命名账号名称输入。';
              const renameInputAccessibilityHint = isDuplicateRenameAccountNameDraft
                ? `已存在名为“${trimmedEditingAccountName}”的账号，请换一个名称；当前草稿不会修改账号名称、切换账号或修改库存、图纸。`
                : isRenameAccountNameUnchanged
                  ? '当前名称没有变化，账号名称、库存、图纸和当前账号都不会被修改。'
                  : '输入内容只会作为待保存账号名称，点击保存后才会修改账号名称。';
              const renameCancelActionText = '取消';
              const renameCancelAccessibilityLabel = isBusy ? '取消重命名账号，处理中' : '取消重命名账号';
              const renameCancelAccessibilityHint = busyDismissAccessibilityHint('只会退出重命名编辑；不会保存账号名称、切换账号或修改库存、图纸、账号数据。');
              const renameSaveBusyActionText = busy === '检查账号' ? '检查中' : '保存中';
              const renameSaveActionText = isBusy
                ? renameSaveBusyActionText
                : isDuplicateRenameAccountNameDraft
                  ? '名称重复'
                  : isRenameAccountNameUnchanged
                    ? '未改名'
                    : hasEditingAccountNameInput ? '保存' : '待名称';
              const renameSaveAccessibilityLabel = isBusy
                ? `保存重命名账号，${renameSaveBusyActionText}`
                : isDuplicateRenameAccountNameDraft
                  ? '保存重命名账号，名称重复'
                  : isRenameAccountNameUnchanged
                    ? '保存重命名账号，未改名'
                    : hasEditingAccountNameInput
                  ? '保存重命名账号'
                  : '保存重命名账号，待名称';
              const renameSaveAccessibilityHint = isDuplicateRenameAccountNameDraft
                ? `已存在名为“${trimmedEditingAccountName}”的账号，请换一个名称；已保留当前重命名草稿，账号名称、库存、图纸和当前账号均未改变。`
                : isRenameAccountNameUnchanged
                  ? '新名称与当前账号名称一致；可继续编辑或取消，账号名称、库存、图纸和当前账号均未改变。'
                  : hasEditingAccountNameInput
                    ? busyConfirmActionAccessibilityHint(
                      appendCompletionFeedbackHint('只会保存这个账号名称；不会切换账号，除账号名称外不会修改库存、图纸或账号数据。'),
                      '重复保存账号名称',
                    )
                    : '输入新的账号名称后才能保存。';
              return (
                <View
                  key={account.id}
                  style={[styles.accountCard, isActiveAccount && styles.accountRowActive]}
                >
                  {isEditing ? (
                    <View style={styles.accountEditArea}>
                      <View style={styles.row}>
                        <TextInput
                          style={[styles.inputFull, styles.accountRenameInput, isBusy && styles.disabledInput]}
                          placeholder="账号名称"
                          placeholderTextColor={inputPlaceholderColor}
                          value={editingAccountName}
                          onChangeText={updateRenameAccountInput}
                          editable={!isBusy}
                          onFocus={closeColorSuggestionMenu}
                          accessibilityLabel="重命名账号名称"
                          accessibilityHint={busyInputAccessibilityHint(renameInputAccessibilityHint)}
                          accessibilityState={{ disabled: isBusy, busy: isBusy }}
                          autoCapitalize="none"
                          autoCorrect={false}
                          returnKeyType="done"
                          onSubmitEditing={saveRenameAccount}
                          selectTextOnFocus
                          autoFocus
                        />
                        <Pressable
                          style={({ pressed }) => [
                            styles.compactSecondaryButton,
                            pressed && !isRenameClearDisabled && styles.compactSecondaryButtonPressed,
                            isRenameClearDisabled && styles.disabledButton,
                          ]}
                          disabled={isRenameClearDisabled}
                          accessibilityRole="button"
                          accessibilityLabel={renameClearAccessibilityLabel}
                          accessibilityHint={renameClearAccessibilityHint}
                          accessibilityState={{ disabled: isRenameClearDisabled, busy: isBusy }}
                          onPress={clearRenameAccountInput}
                        >
                          <Text
                            style={[styles.compactSecondaryButtonText, isRenameClearDisabled && styles.disabledButtonText]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                          >
                            {renameClearActionText}
                          </Text>
                        </Pressable>
                      </View>
                      <View style={styles.accountActions}>
                        <Pressable
                          style={({ pressed }) => [
                            styles.compactSecondaryButton,
                            pressed && !isBusy && styles.compactSecondaryButtonPressed,
                            isBusy && styles.disabledButton,
                          ]}
                          disabled={isBusy}
                          accessibilityRole="button"
                          accessibilityLabel={renameCancelAccessibilityLabel}
                          accessibilityHint={renameCancelAccessibilityHint}
                          accessibilityState={{ disabled: isBusy, busy: isBusy }}
                          onPress={cancelRenameAccount}
                        >
                          <Text
                            style={[styles.compactSecondaryButtonText, isBusy && styles.disabledButtonText]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                          >
                            {renameCancelActionText}
                          </Text>
                        </Pressable>
                        <Pressable
                          style={({ pressed }) => [
                            styles.primaryButton,
                            pressed && !isRenameSaveDisabled && styles.primaryButtonPressed,
                            isRenameSaveDisabled && styles.disabledButton,
                          ]}
                          disabled={isRenameSaveDisabled}
                          accessibilityRole="button"
                          accessibilityLabel={renameSaveAccessibilityLabel}
                          accessibilityHint={renameSaveAccessibilityHint}
                          accessibilityState={{ disabled: isRenameSaveDisabled, busy: isBusy }}
                          onPress={saveRenameAccount}
                        >
                          <Text
                            style={[styles.primaryButtonText, isRenameSaveDisabled && styles.disabledButtonText]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                          >
                            {renameSaveActionText}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : (
                    <>
                      <Pressable
                        style={({ pressed }) => [
                          styles.accountMain,
                          pressed && !isAccountMainDisabled && styles.accountMainPressed,
                          isAccountMainDisabled && styles.disabledButton,
                        ]}
                        accessibilityLabel={accountMainAccessibilityLabel}
                        accessibilityHint={accountMainAccessibilityHint}
                        disabled={isAccountMainDisabled}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isActiveAccount, disabled: isAccountMainDisabled, busy: isBusy }}
                        aria-selected={isActiveAccount}
                        onPress={() => switchAccount(account.id)}
                      >
                        <View style={styles.accountTitleRow}>
                          <Text style={[styles.itemTitle, isAccountMainDisabled && styles.disabledButtonText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                            {account.name}
                          </Text>
                          {accountMainStatusText ? (
                            <Text
                              style={[styles.activeBadge, isAccountMainDisabled && styles.disabledButtonText]}
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.75}
                            >
                              {accountMainStatusText}
                            </Text>
                          ) : null}
                        </View>
                        <Text style={[styles.itemMeta, isAccountMainDisabled && styles.disabledButtonText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                          {accountMetaText}
                        </Text>
                        {accountData.patterns.length ? (
                          <Text style={[styles.itemMeta, isAccountMainDisabled && styles.disabledButtonText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                            {accountPatternMetaText}
                          </Text>
                        ) : null}
                        {accountSearchMatchText ? (
                          <Text
                            style={[styles.accountSearchMatchText, isAccountMainDisabled && styles.disabledButtonText]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                          >
                            {accountSearchMatchText}
                          </Text>
                        ) : null}
                        {accountLowStock.count ? (
                          <Text
                            style={[styles.accountStockAlert, isAccountMainDisabled && styles.disabledButtonText]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                          >
                            {accountLowStockText}
                          </Text>
                        ) : null}
                        {isOnlyAccount ? (
                          <Text
                            style={[styles.accountGuardText, isAccountMainDisabled && styles.disabledButtonText]}
                            numberOfLines={2}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                          >
                            至少保留一个账号，当前账号不能删除。
                          </Text>
                        ) : null}
                      </Pressable>
                      <View style={styles.accountActions}>
                        {isActiveAccount && accountLowStock.count ? (
                          <Pressable
                            style={({ pressed }) => [
                              styles.smallButton,
                              pressed && !isAccountLowStockFillDisabled && styles.smallButtonPressed,
                              isAccountLowStockFillDisabled && styles.disabledButton,
                            ]}
                            accessibilityLabel={accountLowStockFillAccessibilityLabel}
                            accessibilityHint={busyBatchFillAccessibilityHint(accountLowStockFillAccessibilityHint)}
                            disabled={isAccountLowStockFillDisabled}
                            accessibilityRole="button"
                            accessibilityState={{ disabled: isAccountLowStockFillDisabled, busy: isBusy }}
                            onPress={fillLowStockToBatch}
                          >
                            <Text
                              style={[styles.smallButtonText, isAccountLowStockFillDisabled && styles.disabledButtonText]}
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.75}
                            >
                              {accountLowStockFillText}
                            </Text>
                          </Pressable>
                        ) : null}
                        <Pressable
                          style={({ pressed }) => [
                            styles.smallButton,
                            pressed && !isAccountRenameDisabled && styles.smallButtonPressed,
                            isAccountRenameDisabled && styles.disabledButton,
                          ]}
                          accessibilityLabel={accountRenameAccessibilityLabel}
                          accessibilityHint={accountRenameAccessibilityHint}
                          disabled={isAccountRenameDisabled}
                          accessibilityRole="button"
                          accessibilityState={{ disabled: isAccountRenameDisabled, busy: isBusy }}
                          onPress={() => startRenameAccount(account.id, account.name)}
                        >
                          <Text
                            style={[styles.smallButtonText, isAccountRenameDisabled && styles.disabledButtonText]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                          >
                            {accountRenameActionText}
                          </Text>
                        </Pressable>
                        <Pressable
                          style={({ pressed }) => [
                            styles.dangerSmallButton,
                            pressed && !isAccountDeleteDisabled && styles.dangerSmallButtonPressed,
                            isAccountDeleteDisabled && styles.disabledButton,
                          ]}
                          accessibilityLabel={accountDeleteAccessibilityLabel}
                          accessibilityHint={accountDeleteAccessibilityHint}
                          disabled={isAccountDeleteDisabled}
                          accessibilityRole="button"
                          accessibilityState={{ disabled: isAccountDeleteDisabled, busy: isBusy }}
                          onPress={() => requestDeleteAccount(account.id)}
                        >
                          <Text
                            style={[styles.dangerSmallButtonText, isAccountDeleteDisabled && styles.disabledButtonText]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                          >
                            {accountDeleteActionText}
                          </Text>
                        </Pressable>
                      </View>
                    </>
                  )}
                </View>
              );
                  })}
                </View>
                <View style={styles.windowedListControls} accessibilityLabel="当前账号列表显示控制">
                  <Text style={styles.windowedListSummaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {accountWindowSummaryText}
                  </Text>
                  <View style={styles.windowedListButtons}>
                    {hasHiddenAccountRows ? (
                      <Pressable
                        style={({ pressed }) => [
                          styles.compactSecondaryButton,
                          pressed && !isShowMoreAccountsDisabled && styles.compactSecondaryButtonPressed,
                          isShowMoreAccountsDisabled && styles.disabledButton,
                        ]}
                        disabled={isShowMoreAccountsDisabled}
                        accessibilityRole="button"
                        accessibilityLabel={showMoreAccountsBusyAccessibilityLabel}
                        accessibilityHint={showMoreAccountsAccessibilityHint}
                        accessibilityState={{ disabled: isShowMoreAccountsDisabled, busy: isBusy }}
                        onPress={showMoreAccounts}
                      >
                        <Text
                          style={[styles.compactSecondaryButtonText, isShowMoreAccountsDisabled && styles.disabledButtonText]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                        >
                          {showMoreAccountsActionText}
                        </Text>
                      </Pressable>
                    ) : null}
                    {isAccountListExpanded ? (
                      <Pressable
                        style={({ pressed }) => [
                          styles.compactSecondaryButton,
                          pressed && !isCollapseAccountsDisabled && styles.compactSecondaryButtonPressed,
                          isCollapseAccountsDisabled && styles.disabledButton,
                        ]}
                        disabled={isCollapseAccountsDisabled}
                        accessibilityRole="button"
                        accessibilityLabel={collapseAccountsBusyAccessibilityLabel}
                        accessibilityHint={collapseAccountsAccessibilityHint}
                        accessibilityState={{ disabled: isCollapseAccountsDisabled, busy: isBusy }}
                        onPress={collapseAccountList}
                      >
                        <Text
                          style={[styles.compactSecondaryButtonText, isCollapseAccountsDisabled && styles.disabledButtonText]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                        >
                          {collapseAccountsActionText}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.emptyStatePanel} accessibilityLabel="账号空结果提示">
                <Text style={styles.emptyText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {accountEmptyTitleText}
                </Text>
                <Text style={styles.emptyActionText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {accountEmptyActionText}
                </Text>
                <Pressable
                  style={({ pressed }) => [
                    styles.emptyStateActionButton,
                    pressed && !isAccountSearchRestoreDisabled && styles.compactSecondaryButtonPressed,
                    isAccountSearchRestoreDisabled && styles.disabledButton,
                  ]}
                  disabled={isAccountSearchRestoreDisabled}
                  accessibilityRole="button"
                  accessibilityLabel={accountSearchRestoreAccessibilityLabel}
                  accessibilityHint={accountSearchRestoreAccessibilityHint}
                  accessibilityState={{ disabled: isAccountSearchRestoreDisabled, busy: isBusy }}
                  onPress={restoreAccountSearch}
                >
                  <Text
                    style={[styles.emptyStateActionButtonText, isAccountSearchRestoreDisabled && styles.disabledButtonText]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {accountSearchRestoreActionText}
                  </Text>
                </Pressable>
              </View>
            )}
            <View style={styles.row}>
              <TextInput
                style={[styles.inputFull, styles.accountNameInput, isBusy && styles.disabledInput]}
                placeholder="新账号名称"
                placeholderTextColor={inputPlaceholderColor}
                value={accountName}
                onChangeText={updateAccountNameInput}
                editable={!isBusy}
                onFocus={closeColorSuggestionMenu}
                accessibilityLabel="新账号名称"
                accessibilityHint={busyInputAccessibilityHint(accountNameInputAccessibilityHint)}
                accessibilityState={{ disabled: isBusy, busy: isBusy }}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={addAccount}
                selectTextOnFocus
              />
              <Pressable
                style={({ pressed }) => [
                  styles.compactSecondaryButton,
                  pressed && !isAccountNameClearDisabled && styles.compactSecondaryButtonPressed,
                  isAccountNameClearDisabled && styles.disabledButton,
                ]}
                disabled={isAccountNameClearDisabled}
                accessibilityRole="button"
                accessibilityLabel={accountNameClearAccessibilityLabel}
                accessibilityHint={accountNameClearAccessibilityHint}
                accessibilityState={{ disabled: isAccountNameClearDisabled, busy: isBusy }}
                onPress={clearAccountNameInput}
              >
                <Text
                  style={[styles.compactSecondaryButtonText, isAccountNameClearDisabled && styles.disabledButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {accountNameClearActionText}
                </Text>
              </Pressable>
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.primaryButtonWide,
                pressed && !isAccountCreateDisabled && styles.primaryButtonPressed,
                isAccountCreateDisabled && styles.disabledButton,
              ]}
              disabled={isAccountCreateDisabled}
              accessibilityRole="button"
              accessibilityLabel={accountCreateAccessibilityLabel}
              accessibilityHint={accountCreateAccessibilityHint}
              accessibilityState={{ disabled: isAccountCreateDisabled, busy: isBusy }}
              onPress={addAccount}
            >
              <Text
                style={[styles.primaryButtonText, isAccountCreateDisabled && styles.disabledButtonText]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {accountCreateActionText}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      {tab === 'patterns' ? (
        <View style={styles.galleryQuickActions}>
          <PatternFlowButton label={patternTool === 'import' ? '收起导入' : '＋ 导入图纸'} primary disabled={isBusy}
            onPress={() => {
              setPatternTool(patternTool === 'import' ? null : 'import');
              workspaceScroll.current?.scrollTo({ y: 0, animated: true });
            }} />
          <PatternFlowButton label={patternTool === 'photo' ? '收起照片选项' : '照片转图纸'} disabled={isBusy}
            onPress={() => {
              setPatternTool(patternTool === 'photo' ? null : 'photo');
              workspaceScroll.current?.scrollTo({ y: 0, animated: true });
            }} />
        </View>
      ) : null}

      <View style={styles.tabs}>
        {tabItems.map((item) => (
          <Pressable
            key={item.key}
            style={({ pressed }) => [
              styles.tab,
              item.selected && styles.tabActive,
              pressed && !isBusy && (item.selected ? styles.tabActivePressed : styles.tabPressed),
              isBusy && styles.disabledButton,
            ]}
            disabled={isBusy}
            accessibilityRole="button"
            accessibilityLabel={item.accessibilityLabel}
            accessibilityHint={item.accessibilityHint}
            accessibilityState={{ selected: item.selected, disabled: isBusy, busy: isBusy }}
            onPress={() => switchTab(item.key)}
          >
            <Text accessible={false} style={[styles.tabIcon, item.selected && styles.tabTextActive]}>{TAB_ICONS[item.key]}</Text>
            <Text
              style={[styles.tabText, item.selected && styles.tabTextActive, isBusy && styles.disabledButtonText]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <Modal visible={Boolean(selectedPattern)} animationType="slide" onRequestClose={closeSelectedPattern}>
        <SafeAreaView
          style={styles.modal}
          accessibilityLabel="图纸明细对话框"
          accessibilityHint={selectedPatternDialogAccessibilityHint}
          accessibilityViewIsModal
        >
          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{selectedPatternName}</Text>
            <Pressable
              style={({ pressed }) => [
                styles.smallButton,
                pressed && !isBusy && styles.smallButtonPressed,
                isBusy && styles.disabledButton,
              ]}
              disabled={isBusy}
              accessibilityRole="button"
              accessibilityState={{ disabled: isBusy, busy: isBusy }}
              accessibilityLabel={selectedPatternCloseAccessibilityLabel}
              accessibilityHint={selectedPatternCloseAccessibilityHint}
              onPress={closeSelectedPattern}
            >
              <Text
                style={[styles.smallButtonText, isBusy && styles.disabledButtonText]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {selectedPatternCloseActionText}
              </Text>
            </Pressable>
          </View>
          <ScrollView
            style={styles.content}
            contentContainerStyle={styles.contentInner}
            ref={detailScroll}
            accessibilityLabel="图纸明细内容"
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
          >
            {selectedPattern ? (
              <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                {selectedPatternStatusText}
              </Text>
            ) : null}
            {selectedPattern?.status === 'deducted' && selectedPattern.imageUri ? (
              <PatternFlowButton label="继续全屏看图" primary disabled={isBusy} onPress={() => openZoomedPattern(selectedPattern)} />
            ) : null}
            {selectedPattern && canDeductPattern(selectedPattern) && !usageEdit ? (
              <PatternFlowButton
                label={selectedPatternDetail?.shortageCount ? '先补货或换色' : '开始拼 · 扣减库存'}
                primary
                disabled={isBusy || Boolean(selectedPatternDetail?.shortageCount)}
                onPress={() => { void deductPattern(selectedPattern, false, true); }}
              />
            ) : null}
            {selectedPattern?.status === 'available' ? (
              <View style={styles.section}>
                {usageEdit ? (
                  <>
                    <Text style={styles.sectionTitle}>{usageEdit.original ? `调整 ${usageEdit.original.mard || usageEdit.original.coco} 用量或换色` : '添加图纸用色'}</Text>
                    {suggestedReplacements.length ? (
                      <>
                        <Text style={styles.itemMeta}>相近且库存足够的颜色</Text>
                        <View style={styles.row}>
                          {suggestedReplacements.map((color) => (
                            <PatternFlowButton key={color.mard} label={color.mard} disabled={isBusy}
                              onPress={() => setUsageEdit({ ...usageEdit, mard: color.mard, coco: color.coco })} />
                          ))}
                        </View>
                      </>
                    ) : null}
                    <View style={styles.row}>
                      <TextInput style={[styles.input, styles.patternUsageInput]} placeholder="MARD 色号" accessibilityLabel="图纸 MARD 色号"
                        value={usageEdit.mard} autoCapitalize="characters" autoCorrect={false} editable={!isBusy}
                        onChangeText={(mard) => setUsageEdit({ ...usageEdit, mard, coco: findPaletteColorByMard(mard)?.coco ?? '' })} />
                      <TextInput style={[styles.input, styles.patternUsageInput]} placeholder="COCO 色号" accessibilityLabel="图纸 COCO 色号"
                        value={usageEdit.coco} autoCapitalize="characters" autoCorrect={false} editable={!isBusy}
                        onChangeText={(coco) => setUsageEdit({ ...usageEdit, coco, mard: findPaletteColorByCoco(coco)?.mard ?? '' })} />
                      <TextInput style={[styles.input, styles.patternUsageInput]} placeholder="数量" accessibilityLabel="图纸用量"
                        value={usageEdit.count} keyboardType="number-pad" editable={!isBusy}
                        onChangeText={(count) => setUsageEdit({ ...usageEdit, count })} />
                    </View>
                    <View style={styles.row}>
                      <PatternFlowButton label="保存用量" disabled={isBusy} onPress={() => { void savePatternUsage(selectedPattern); }} />
                      <PatternFlowButton label="取消编辑" disabled={isBusy} onPress={() => { setUsageEdit(null); setUsageError(''); }} />
                    </View>
                  </>
                ) : (
                  <View style={[styles.row, { flexWrap: 'wrap' }]}>
                    <PatternFlowButton label="添加用色" disabled={isBusy} onPress={() => openUsageEditor()} />
                    {selectedPattern.recognitionStatus === 'failed' ? (
                      <>
                        <PatternFlowButton label="确认图纸用量" disabled={isBusy || !selectedPattern.beads.length}
                          onPress={() => { void savePatternUsage(selectedPattern, true); }} />
                        {selectedPattern.imageUri ? (
                          <PatternFlowButton label="改为按格识别" disabled={isBusy}
                            onPress={() => { void rerunPatternRecognition(selectedPattern, 'grid'); }} />
                        ) : null}
                      </>
                    ) : null}
                  </View>
                )}
                {usageError ? <Text accessibilityLiveRegion="polite" style={styles.patternErrorText}>{usageError}</Text> : null}
              </View>
            ) : null}
            {selectedPattern && Object.keys(selectedPattern.colorReplacements ?? {}).length ? (
              <Text style={styles.note}>换色：{Object.entries(selectedPattern.colorReplacements ?? {}).map(([from, to]) => `${from} → ${to}`).join('、')}</Text>
            ) : null}
            {selectedPatternDetail ? (
              <View style={styles.patternDetailSummaryWrap}>
                <View style={styles.patternDetailSummaryPanel} accessibilityLabel="图纸明细用量摘要">
                  <View style={styles.dataSummaryItem}>
                    <Text style={styles.dataSummaryLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      总用量
                    </Text>
                    <Text style={styles.dataSummaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      {patternDetailUsageText}
                    </Text>
                  </View>
                  <View style={styles.dataSummaryItem}>
                    <Text style={styles.dataSummaryLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      库存状态
                    </Text>
                    <Text
                      style={selectedPatternDetail.shortageCount ? styles.patternDetailSummaryWarningValue : styles.patternDetailSummaryOkValue}
                      numberOfLines={2}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {patternDetailStockStatusText}
                    </Text>
                    {selectedPatternDetail.shortageCount ? (
                      <Text style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {patternDetailAfterRefillText}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.dataSummaryItem}>
                    <Text style={styles.dataSummaryLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      识别可信度
                    </Text>
                    <Text style={styles.dataSummaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      {selectedPatternRecognitionConfidenceText}
                    </Text>
                  </View>
                </View>
                {selectedPatternDetail.shortageCount && selectedPattern?.status === 'available' ? (
                  <Pressable
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      pressed && !isBusy && styles.compactSecondaryButtonPressed,
                      isBusy && styles.disabledButton,
                    ]}
                    disabled={isBusy}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: isBusy, busy: isBusy }}
                    accessibilityLabel={selectedPatternShortageFillAccessibilityLabel}
                    accessibilityHint={busyBatchFillAccessibilityHint(selectedPatternShortageFillAccessibilityHint)}
                    onPress={() => fillShortageToBatch(selectedPattern, selectedPatternDetail.shortage)}
                  >
                    <Text
                      style={[styles.secondaryButtonText, isBusy && styles.disabledButtonText]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {selectedPatternShortageFillActionText}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
              {selectedPatternNoteText}
            </Text>
            {selectedPatternDetail ? visibleSelectedPatternRows.map((bead) => (
                <View key={`${bead.key}_${bead.count}`} style={styles.listItem}>
                  <View style={styles.colorName}>
                    <View style={[styles.swatch, { backgroundColor: bead.colorHex }]} />
                    <View style={styles.detailColorTextGroup}>
                      <Text style={styles.itemTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{bead.label}</Text>
                      <Text
                        style={bead.missing ? styles.detailStockWarningText : styles.detailStockText}
                        numberOfLines={2}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {bead.stockText}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.detailRowActions}>
                    <Text style={styles.count} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{bead.count}</Text>
                    {selectedPattern?.status === 'available' ? (
                      <PatternFlowButton label={`改色 / 改量 · ${bead.mard || bead.coco}`} caption="编辑用色" disabled={isBusy}
                        onPress={() => openUsageEditor(selectedPattern.beads.find((item) => item.key === bead.key))} />
                    ) : null}
                  </View>
                </View>
              )) : null}
            {selectedPatternDetail && (hasHiddenPatternDetailRows || isPatternDetailListExpanded) ? (
              <View style={styles.windowedListControls} accessibilityLabel="图纸明细显示控制">
                <Text style={styles.windowedListSummaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {patternDetailWindowSummaryText}
                </Text>
                <View style={styles.windowedListButtons}>
                  {hasHiddenPatternDetailRows ? (
                    <Pressable
                      style={({ pressed }) => [
                        styles.compactSecondaryButton,
                        pressed && !isShowMorePatternDetailRowsDisabled && styles.compactSecondaryButtonPressed,
                        isShowMorePatternDetailRowsDisabled && styles.disabledButton,
                      ]}
                      disabled={isShowMorePatternDetailRowsDisabled}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: isShowMorePatternDetailRowsDisabled, busy: isBusy }}
                      accessibilityLabel={showMorePatternDetailBusyAccessibilityLabel}
                      accessibilityHint={showMorePatternDetailAccessibilityHint}
                      onPress={showMorePatternDetailRows}
                    >
                      <Text
                        style={[styles.compactSecondaryButtonText, isShowMorePatternDetailRowsDisabled && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {showMorePatternDetailActionText}
                      </Text>
                    </Pressable>
                  ) : null}
                  {isPatternDetailListExpanded ? (
                    <Pressable
                      style={({ pressed }) => [
                        styles.compactSecondaryButton,
                        pressed && !isCollapsePatternDetailRowsDisabled && styles.compactSecondaryButtonPressed,
                        isCollapsePatternDetailRowsDisabled && styles.disabledButton,
                      ]}
                      disabled={isCollapsePatternDetailRowsDisabled}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: isCollapsePatternDetailRowsDisabled, busy: isBusy }}
                      accessibilityLabel={collapsePatternDetailBusyAccessibilityLabel}
                      accessibilityHint={collapsePatternDetailAccessibilityHint}
                      onPress={collapsePatternDetailRows}
                    >
                      <Text
                        style={[styles.compactSecondaryButtonText, isCollapsePatternDetailRowsDisabled && styles.disabledButtonText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {collapsePatternDetailActionText}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}
            {selectedPattern?.imageUri ? (
              <View style={styles.detailImageWrap}>
                <ZoomableImage
                  uri={selectedPattern.imageUri}
                  width={Math.max(280, windowSize.width - 32)}
                  height={260}
                  accessibilityLabel={`${selectedPattern.name} 图纸明细图片`}
                />
                <Pressable
                  style={({ pressed }) => [
                    styles.imageHintButton,
                    pressed && !isBusy && styles.compactSecondaryButtonPressed,
                    isBusy && styles.disabledButton,
                  ]}
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isBusy, busy: isBusy }}
                  accessibilityLabel={selectedPatternZoomAccessibilityLabel}
                  accessibilityHint={selectedPatternZoomAccessibilityHint}
                  onPress={() => openZoomedPattern(selectedPattern)}
                >
                  <Text
                    style={[styles.imageHint, isBusy && styles.disabledButtonText]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {selectedPatternZoomActionText}
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {selectedPattern && !selectedPattern.beads.length ? (
              <Text style={styles.emptyText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                还没有识别到图纸用量。
              </Text>
            ) : null}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      <Modal visible={Boolean(patternAction)} transparent animationType="fade" onRequestClose={closePatternActionDialog}>
        <View style={styles.dialogBackdrop}>
          <View style={[styles.dialogPanel, styles.patternActionDialogPanel]} accessibilityLabel="图纸扣减对话框" accessibilityViewIsModal>
            <Text style={styles.dialogTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>扣减图纸库存</Text>
            <Text style={styles.dialogBody} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.75}>{patternAction?.name}</Text>
            {patternActionPreview ? (
              <View style={[styles.deductPreviewPanel, styles.patternActionPreviewPanel]} accessibilityLabel="图纸扣减预览">
                <Text style={styles.deductPreviewTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {patternActionPreview.summaryText}
                </Text>
                <Text style={styles.deductPreviewText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  确认后会更新库存，并将图纸标记为已扣减。
                </Text>
                {patternActionPreview.previewRows.map((item) => (
                  <Text
                    key={item.key}
                    style={item.missing ? styles.deductPreviewWarningText : styles.deductPreviewText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {item.previewText}
                  </Text>
                ))}
                {patternActionPreview.hiddenRowCount ? (
                  <Text style={styles.deductPreviewText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {patternActionPreview.hiddenRowText}
                  </Text>
                ) : null}
              </View>
            ) : null}
            {patternActionShortageCount ? (
              <View style={[styles.shortagePanel, styles.patternActionShortagePanel]}>
                <Text style={styles.warningText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {patternActionShortageSummaryText}
                </Text>
                <Text style={styles.shortageText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {patternActionAfterRefillText}
                </Text>
                {patternActionShortagePreviewRows.map((item) => (
                  <Text key={item.bead.key} style={styles.shortageText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {item.shortageText}
                  </Text>
                ))}
                {hiddenPatternActionShortageCount ? (
                  <Text style={styles.shortageMoreText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {hiddenPatternActionShortageText}
                  </Text>
                ) : null}
              </View>
            ) : (
              <Text style={styles.note} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                当前库存满足该图纸，库存数量未改变。
              </Text>
            )}
            <View style={[styles.dialogActions, styles.patternActionDialogActions]}>
              <Pressable
                style={({ pressed }) => [
                  styles.compactSecondaryButton,
                  styles.patternActionDialogButton,
                  pressed && !isBusy && styles.compactSecondaryButtonPressed,
                  isBusy && styles.disabledButton,
                ]}
                disabled={isBusy}
                accessibilityRole="button"
                accessibilityLabel={patternActionCancelAccessibilityLabel}
                accessibilityHint={patternActionCancelAccessibilityHint}
                accessibilityState={{ disabled: isBusy, busy: isBusy }}
                onPress={closePatternActionDialog}
              >
                <Text
                  style={[styles.compactSecondaryButtonText, isBusy && styles.disabledButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {dialogCancelActionText}
                </Text>
              </Pressable>
              {patternActionShortageCount ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    styles.patternActionDialogButton,
                    pressed && !isPatternShortageFillDisabled && styles.compactSecondaryButtonPressed,
                    isPatternShortageFillDisabled && styles.disabledButton,
                  ]}
                  disabled={isPatternShortageFillDisabled}
                  accessibilityRole="button"
                  accessibilityLabel={patternShortageFillAccessibilityLabel}
                  accessibilityHint={busyBatchFillAccessibilityHint(patternShortageFillAccessibilityHint)}
                  accessibilityState={{ disabled: isPatternShortageFillDisabled, busy: isBusy }}
                  onPress={() => patternAction && fillShortageToBatch(patternAction, patternActionShortage)}
                >
                  <Text
                    style={[styles.secondaryButtonText, isPatternShortageFillDisabled && styles.disabledButtonText]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {patternShortageFillActionText}
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                style={({ pressed }) => [
                  styles.primaryButton,
                  styles.patternActionDialogButton,
                  pressed && !isPatternDeductConfirmDisabled && styles.primaryButtonPressed,
                  isPatternDeductConfirmDisabled && styles.disabledButton,
                ]}
                disabled={isPatternDeductConfirmDisabled}
                accessibilityRole="button"
                accessibilityLabel={patternDeductConfirmAccessibilityLabel}
                accessibilityHint={patternDeductConfirmAccessibilityHint}
                accessibilityState={{ disabled: isPatternDeductConfirmDisabled, busy: isBusy }}
                onPress={() => patternAction && deductPattern(patternAction, false)}
              >
                <Text
                  style={[styles.primaryButtonText, isPatternDeductConfirmDisabled && styles.disabledButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {patternDeductConfirmActionText}
                </Text>
              </Pressable>
              {patternActionShortageCount ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.dangerButton,
                    styles.patternActionDialogButton,
                    pressed && !isPatternForceDeductDisabled && styles.dangerButtonPressed,
                    isPatternForceDeductDisabled && styles.disabledButton,
                  ]}
                  disabled={isPatternForceDeductDisabled}
                  accessibilityRole="button"
                  accessibilityLabel={patternForceDeductAccessibilityLabel}
                  accessibilityHint={patternForceDeductAccessibilityHint}
                  accessibilityState={{ disabled: isPatternForceDeductDisabled, busy: isBusy }}
                  onPress={() => patternAction && deductPattern(patternAction, true)}
                >
                  <Text
                    style={[styles.dangerButtonText, isPatternForceDeductDisabled && styles.disabledButtonText]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {patternForceDeductActionText}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(rollbackPatternTarget)} transparent animationType="fade" onRequestClose={closeRollbackPatternDialog}>
        <View style={styles.dialogBackdrop}>
          <View
            style={styles.dialogPanel}
            accessibilityLabel="回退图纸确认对话框"
            accessibilityHint={rollbackPatternDialogAccessibilityHint}
            accessibilityViewIsModal
          >
            <Text style={styles.dialogTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>回退图纸库存</Text>
            <Text style={styles.dialogBody} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.75}>{rollbackPatternConfirmText}</Text>
            {rollbackPatternImpactText ? (
              <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                {rollbackPatternImpactText}
              </Text>
            ) : null}
            <View style={styles.dialogActions}>
              <Pressable
                style={({ pressed }) => [
                  styles.compactSecondaryButton,
                  pressed && !isBusy && styles.compactSecondaryButtonPressed,
                  isBusy && styles.disabledButton,
                ]}
                disabled={isBusy}
                accessibilityRole="button"
                accessibilityLabel={patternRollbackCancelAccessibilityLabel}
                accessibilityHint={patternRollbackCancelAccessibilityHint}
                accessibilityState={{ disabled: isBusy, busy: isBusy }}
                onPress={closeRollbackPatternDialog}
              >
                <Text
                  style={[styles.compactSecondaryButtonText, isBusy && styles.disabledButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {dialogCancelActionText}
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && !isPatternRollbackConfirmDisabled && styles.primaryButtonPressed,
                  isPatternRollbackConfirmDisabled && styles.disabledButton,
                ]}
                accessibilityLabel={patternRollbackConfirmAccessibilityLabel}
                accessibilityHint={patternRollbackConfirmAccessibilityHint}
                disabled={isPatternRollbackConfirmDisabled}
                accessibilityRole="button"
                accessibilityState={{ disabled: isPatternRollbackConfirmDisabled, busy: isBusy }}
                onPress={() => rollbackPatternTarget && rollbackPattern(rollbackPatternTarget)}
              >
                <Text
                  style={[styles.primaryButtonText, isPatternRollbackConfirmDisabled && styles.disabledButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {patternRollbackConfirmActionText}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(deletePatternTarget)} transparent animationType="fade" onRequestClose={closeDeletePatternDialog}>
        <View style={styles.dialogBackdrop}>
          <View
            style={styles.dialogPanel}
            accessibilityLabel="删除图纸确认对话框"
            accessibilityHint={deletePatternDialogAccessibilityHint}
            accessibilityViewIsModal
          >
            <Text style={styles.dialogTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>删除图纸</Text>
            <Text style={styles.dialogBody} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.75}>{deletePatternConfirmText}</Text>
            {deletePatternImpactText ? (
              <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                {deletePatternImpactText}
              </Text>
            ) : null}
            <View style={styles.dialogActions}>
              <Pressable
                style={({ pressed }) => [
                  styles.compactSecondaryButton,
                  pressed && !isBusy && styles.compactSecondaryButtonPressed,
                  isBusy && styles.disabledButton,
                ]}
                disabled={isBusy}
                accessibilityRole="button"
                accessibilityLabel={patternDeleteCancelAccessibilityLabel}
                accessibilityHint={patternDeleteCancelAccessibilityHint}
                accessibilityState={{ disabled: isBusy, busy: isBusy }}
                onPress={closeDeletePatternDialog}
              >
                <Text
                  style={[styles.compactSecondaryButtonText, isBusy && styles.disabledButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {dialogCancelActionText}
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.dangerButton,
                  pressed && !isPatternDeleteConfirmDisabled && styles.dangerButtonPressed,
                  isPatternDeleteConfirmDisabled && styles.disabledButton,
                ]}
                accessibilityLabel={patternDeleteConfirmAccessibilityLabel}
                accessibilityHint={patternDeleteConfirmAccessibilityHint}
                disabled={isPatternDeleteConfirmDisabled}
                accessibilityRole="button"
                accessibilityState={{ disabled: isPatternDeleteConfirmDisabled, busy: isBusy }}
                onPress={() => deletePatternTarget && confirmDeletePattern(deletePatternTarget)}
              >
                <Text
                  style={[styles.dangerButtonText, isPatternDeleteConfirmDisabled && styles.disabledButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {patternDeleteConfirmActionText}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(deleteAccountTarget)} transparent animationType="fade" onRequestClose={closeDeleteAccountDialog}>
        <View style={styles.dialogBackdrop}>
          <View
            style={styles.dialogPanel}
            accessibilityLabel="删除账号确认对话框"
            accessibilityHint={deleteAccountDialogAccessibilityHint}
            accessibilityViewIsModal
          >
            <Text style={styles.dialogTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>删除账号</Text>
            <Text style={styles.dialogBody} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.75}>{deleteAccountConfirmText}</Text>
            {deleteAccountImpactText ? (
              <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                {deleteAccountImpactText}
              </Text>
            ) : null}
            <View style={styles.dialogActions}>
              <Pressable
                style={({ pressed }) => [
                  styles.compactSecondaryButton,
                  pressed && !isBusy && styles.compactSecondaryButtonPressed,
                  isBusy && styles.disabledButton,
                ]}
                disabled={isBusy}
                accessibilityRole="button"
                accessibilityLabel={accountDeleteCancelAccessibilityLabel}
                accessibilityHint={accountDeleteCancelAccessibilityHint}
                accessibilityState={{ disabled: isBusy, busy: isBusy }}
                onPress={closeDeleteAccountDialog}
              >
                <Text
                  style={[styles.compactSecondaryButtonText, isBusy && styles.disabledButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {dialogCancelActionText}
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.dangerButton,
                  pressed && !isAccountDeleteConfirmDisabled && styles.dangerButtonPressed,
                  isAccountDeleteConfirmDisabled && styles.disabledButton,
                ]}
                accessibilityLabel={accountDeleteConfirmAccessibilityLabel}
                accessibilityHint={accountDeleteConfirmAccessibilityHint}
                disabled={isAccountDeleteConfirmDisabled}
                accessibilityRole="button"
                accessibilityState={{ disabled: isAccountDeleteConfirmDisabled, busy: isBusy }}
                onPress={confirmDeleteAccount}
              >
                <Text
                  style={[styles.dangerButtonText, isAccountDeleteConfirmDisabled && styles.disabledButtonText]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {accountDeleteConfirmActionText}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(zoomedPattern)} animationType="fade" onRequestClose={closeZoomedPattern}>
        <SafeAreaView
          style={styles.zoomModal}
          accessibilityLabel="全屏图纸对话框"
          accessibilityHint={zoomedPatternModalAccessibilityHint}
          accessibilityViewIsModal
        >
          <View style={styles.zoomHeader}>
            <View style={styles.zoomTitleGroup}>
              <Text style={styles.zoomTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{zoomedPatternTitleText}</Text>
              {zoomedPattern ? (
                <Text style={styles.zoomSubtitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {zoomedPatternSubtitleText}
                </Text>
              ) : null}
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.smallButton,
                styles.zoomCloseButton,
                pressed && !isBusy && styles.smallButtonPressed,
                isBusy && styles.disabledButton,
              ]}
              disabled={isBusy}
              hitSlop={{ top: 18, right: 18, bottom: 18, left: 18 }}
              accessibilityRole="button"
              accessibilityState={{ disabled: isBusy, busy: isBusy }}
              accessibilityLabel={zoomedPatternCloseAccessibilityLabel}
              accessibilityHint={zoomedPatternCloseAccessibilityHint}
              onPress={closeZoomedPattern}
            >
              <Text
                style={[styles.smallButtonText, isBusy && styles.disabledButtonText]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {zoomedPatternCloseActionText}
              </Text>
            </Pressable>
          </View>
          {zoomedPattern && Object.keys(zoomedPattern.colorReplacements ?? {}).length ? (
            <ScrollView horizontal style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 8 }}>
              <Text style={styles.zoomSubtitle}>
                换色：{Object.entries(zoomedPattern.colorReplacements ?? {}).map(([from, to]) => `${from} → ${to}`).join('、')}
              </Text>
            </ScrollView>
          ) : null}
          <View style={styles.zoomCanvas}
            onLayout={({ nativeEvent: { layout } }) => setZoomCanvasSize({ width: layout.width, height: layout.height })}>
            {zoomedPattern?.imageUri && zoomCanvasSize.width > 0 && zoomCanvasSize.height > 0 ? (
              <ZoomableImage
                uri={zoomedPattern.imageUri}
                width={zoomCanvasSize.width}
                height={zoomCanvasSize.height}
                accessibilityLabel={`${zoomedPattern.name} 全屏图纸图片`}
                rowGuide={zoomedPattern.gridRows && zoomedPattern.gridColumns ? {
                  row: zoomedPattern.makingRow ?? 1, rows: zoomedPattern.gridRows, columns: zoomedPattern.gridColumns,
                } : undefined}
              />
            ) : null}
          </View>
          {zoomedPattern?.beads.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.zoomPalette}
              contentContainerStyle={styles.zoomPaletteContent} accessibilityLabel="本图用色">
              {zoomedPattern.beads.map((bead) => (
                <View key={bead.key} style={styles.zoomColor}>
                  <View style={[styles.zoomSwatch, { backgroundColor: bead.colorHex }]} />
                  <Text style={styles.zoomSubtitle}>{bead.mard || bead.coco} · {bead.count}</Text>
                </View>
              ))}
            </ScrollView>
          ) : null}
          {zoomedPattern ? (
            <View style={styles.zoomProgress} accessibilityLabel="制作行进度">
              <PatternFlowButton label="上一行" disabled={isBusy || (zoomedPattern.makingRow ?? 1) <= 1}
                onPress={() => { void moveMakingRow(-1); }} />
              <Text style={styles.zoomSubtitle}>第 {zoomedPattern.makingRow ?? 1}{zoomedPattern.gridRows ? ` / ${zoomedPattern.gridRows}` : ''} 行</Text>
              <PatternFlowButton label="下一行" primary disabled={isBusy || (zoomedPattern.makingRow ?? 1) >= (zoomedPattern.gridRows ?? 9999)}
                onPress={() => { void moveMakingRow(1); }} />
            </View>
          ) : null}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider style={styles.safeAreaProvider}>
      <AppContent />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeAreaProvider: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: '#FFF8EE',
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: '#FFF8EE',
  },
  loadingText: {
    color: '#263238',
    fontSize: 16,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 12 + androidStatusBarInset,
    paddingBottom: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFCF7',
    borderBottomColor: '#ECDBCF',
    borderBottomWidth: 1,
  },
  workspaceHeader: {
    backgroundColor: '#FFF8EE',
    borderBottomWidth: 0,
    paddingBottom: 2,
  },
  workspaceAccount: {
    color: '#72594F',
    fontSize: 12,
    marginTop: 4,
  },
  beadMark: {
    width: 37,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 3,
    transform: [{ rotate: '12deg' }],
  },
  beadMarkDot: {
    width: 16,
    height: 16,
    borderRadius: 5,
  },
  workspaceSummary: {
    backgroundColor: '#F5E4D7',
    borderRadius: 24,
    padding: 17,
    gap: 12,
    marginBottom: 14,
  },
  summaryTitleGroup: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  workspaceSummaryTitle: {
    color: '#4D3127',
    fontSize: 16,
    fontWeight: '700',
  },
  workspaceSummaryHint: {
    color: '#843626',
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: '#FFF9F2',
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  workspaceMetrics: {
    flexDirection: 'row',
    gap: 10,
  },
  workspaceMetric: {
    flex: 1,
    minWidth: 0,
  },
  workspaceValue: {
    color: '#4D3127',
    fontSize: 29,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  workspaceUnit: {
    color: '#72594F',
    fontSize: 12,
  },
  surfaceCard: {
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#ECDBCF',
    backgroundColor: '#FFFCF7',
  },
  tabIcon: {
    color: '#72594F',
    fontSize: 20,
    lineHeight: 24,
  },
  headerTitleGroup: {
    flex: 1,
    minWidth: 0,
    paddingRight: 12,
  },
  title: {
    flexShrink: 1,
    color: '#3D2822',
    fontFamily: Platform.select({ android: 'serif', ios: 'Georgia', default: 'Georgia, Noto Serif CJK SC, serif' }),
    fontSize: 29,
    fontWeight: '700',
  },
  busyPill: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#B7DFC8',
    backgroundColor: '#ECF8F0',
    paddingHorizontal: 10,
  },
  busyTextGroup: {
    flexShrink: 1,
    minWidth: 0,
  },
  busy: {
    color: '#406752',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 17,
  },
  busyHint: {
    color: '#406752',
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 14,
  },
  noticeBar: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  noticeBarSuccess: {
    borderBottomColor: '#B7DFC8',
    backgroundColor: '#ECF8F0',
  },
  noticeBarError: {
    borderBottomColor: '#F2B8B5',
    backgroundColor: '#FFF4F3',
  },
  noticeBarInfo: {
    borderBottomColor: '#B8D5F5',
    backgroundColor: '#EFF7FF',
  },
  noticeContent: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  noticeTitle: {
    flexShrink: 1,
    color: '#3D2822',
    fontSize: 14,
    fontWeight: '700',
  },
  noticeMessage: {
    flexShrink: 1,
    color: '#705448',
    fontSize: 12,
    lineHeight: 17,
  },
  noticeCloseButton: {
    flexShrink: 0,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E1CABC',
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 10,
  },
  noticeCloseText: {
    color: '#263238',
    fontSize: 13,
    fontWeight: '700',
  },
  content: {
    flex: 1,
  },
  contentInner: {
    padding: 16,
    paddingBottom: 28,
  },
  section: {
    gap: 12,
  },
  patternUsageInput: {
    minWidth: 0,
    width: 0,
    paddingHorizontal: 8,
  },
  photoPatternPanel: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E7D2C3',
    backgroundColor: '#FFFCF7',
  },
  sectionTitle: {
    color: '#3D2822',
    fontSize: 17,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  comboRow: {
    alignItems: 'flex-start',
  },
  comboBox: {
    flex: 1,
    zIndex: 40,
  },
  dropdownPanel: {
    ...dropdownPanelShadow,
    maxHeight: 420,
    marginTop: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#B9C2CC',
    backgroundColor: '#FFFCF7',
    padding: 12,
    zIndex: 41,
  },
  dropdownTitle: {
    color: '#3D2822',
    fontSize: 15,
    fontWeight: '700',
  },
  dropdownInput: {
    minHeight: 44,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#E7D2C3',
    borderRadius: 14,
    paddingHorizontal: 12,
    backgroundColor: '#FFFCF7',
    color: '#3D2822',
  },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#E7D2C3',
    borderRadius: 14,
    paddingHorizontal: 12,
    backgroundColor: '#FFFCF7',
    color: '#3D2822',
  },
  inventorySearchInput: {
    minWidth: 180,
  },
  suggestionMenu: {
    marginTop: 6,
    maxHeight: 300,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#B9C2CC',
    backgroundColor: '#FFFCF7',
    overflow: 'hidden',
    zIndex: 42,
  },
  suggestionItem: {
    minHeight: 44,
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#EDF1F5',
    paddingHorizontal: 12,
    zIndex: 43,
  },
  suggestionItemSelected: {
    backgroundColor: '#F4DCCF',
  },
  suggestionItemPressed: {
    backgroundColor: '#F8E9DC',
  },
  suggestionText: {
    color: '#3D2822',
    fontSize: 14,
    fontWeight: '600',
  },
  suggestionTextSelected: {
    color: '#843626',
    fontWeight: '800',
  },
  suggestionMutedText: {
    color: '#7A8794',
    fontSize: 14,
  },
  collectionChips: {
    gap: 8,
    paddingRight: 12,
  },
  collectionChip: {
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E1CABC',
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 12,
  },
  collectionChipActive: {
    borderColor: '#A9432F',
    backgroundColor: '#F4DCCF',
  },
  collectionChipPressed: {
    borderColor: '#A9432F',
    backgroundColor: '#F8E9DC',
  },
  collectionChipText: {
    flexShrink: 1,
    color: '#263238',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  collectionChipActiveText: {
    color: '#843626',
  },
  lowStockPanel: {
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4C15B',
    backgroundColor: '#FFF9E8',
    padding: 12,
  },
  lowStockHeaderRow: {
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  lowStockTitle: {
    color: '#3D2822',
    fontSize: 15,
    fontWeight: '800',
  },
  lowStockSummary: {
    color: '#7A4B00',
    fontSize: 13,
    fontWeight: '700',
  },
  lowStockTargetRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  lowStockTargetLabel: {
    color: '#705448',
    fontSize: 13,
    fontWeight: '700',
  },
  lowStockTargetInput: {
    width: 96,
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#E7D2C3',
    borderRadius: 14,
    backgroundColor: '#FFFCF7',
    color: '#3D2822',
    fontSize: 15,
    fontWeight: '800',
    paddingHorizontal: 10,
    textAlign: 'right',
  },
  lowStockTargetHint: {
    color: '#8A4F00',
    fontSize: 12,
    lineHeight: 17,
  },
  lowStockList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  lowStockItem: {
    minWidth: 172,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EDCF7C',
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 10,
  },
  lowStockCode: {
    flex: 1,
    color: '#263238',
    fontSize: 13,
    fontWeight: '700',
  },
  lowStockCount: {
    minWidth: 86,
    textAlign: 'right',
    color: '#8A4B00',
    fontSize: 13,
    fontWeight: '800',
  },
  lowStockMoreText: {
    color: '#6F5D00',
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  lowStockOkText: {
    color: '#705448',
    fontSize: 13,
    lineHeight: 18,
  },
  inputFull: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#E7D2C3',
    borderRadius: 14,
    paddingHorizontal: 12,
    backgroundColor: '#FFFCF7',
    color: '#3D2822',
  },
  patternNameInput: {
    flex: 1,
  },
  accountNameInput: {
    flex: 1,
  },
  accountRenameInput: {
    flex: 1,
  },
  singleAmountInput: {
    minWidth: 120,
  },
  disabledInput: {
    borderColor: '#C8D0D9',
    backgroundColor: '#F2F5F8',
    color: '#7A8794',
  },
  textarea: {
    height: 132,
    maxHeight: 132,
    borderWidth: 1,
    borderColor: '#E7D2C3',
    borderRadius: 14,
    padding: 12,
    backgroundColor: '#FFFCF7',
    color: '#3D2822',
    textAlignVertical: 'top',
  },
  primaryButton: {
    minWidth: 96,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#A9432F',
    paddingHorizontal: 14,
  },
  primaryButtonPressed: {
    backgroundColor: '#843626',
  },
  primaryButtonWide: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#A9432F',
    paddingHorizontal: 14,
  },
  primaryButtonText: {
    flexShrink: 1,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  secondaryButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E1CABC',
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 14,
  },
  secondaryButtonText: {
    flexShrink: 1,
    color: '#263238',
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  compactSecondaryButton: {
    minWidth: 68,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E1CABC',
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 12,
  },
  compactSecondaryButtonPressed: {
    borderColor: '#A9432F',
    backgroundColor: '#F8E9DC',
  },
  compactSecondaryButtonText: {
    flexShrink: 1,
    color: '#263238',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  batchPreviewCard: {
    minHeight: 50,
    gap: 3,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ECDDD3',
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  batchPreviewLabel: {
    color: '#705448',
    fontSize: 12,
    fontWeight: '700',
  },
  batchPreviewText: {
    color: '#3D2822',
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
  },
  batchPreviewSummary: {
    color: '#705448',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  batchPreviewImpactList: {
    gap: 2,
    paddingTop: 2,
  },
  batchPreviewImpactText: {
    color: '#705448',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  batchPreviewImpactMore: {
    color: '#6F5D00',
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  dataSummaryPanel: {
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ECDDD3',
    backgroundColor: '#FFFCF7',
    padding: 12,
  },
  dataSummaryTitle: {
    flexShrink: 1,
    color: '#3D2822',
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 24,
  },
  dataSummaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  dataSummaryItem: {
    flex: 1,
    minWidth: 132,
    minHeight: 58,
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#F5F7FA',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dataSummaryLabel: {
    color: '#705448',
    fontSize: 12,
    fontWeight: '700',
  },
  dataSummaryValue: {
    flexShrink: 1,
    marginTop: 3,
    color: '#3D2822',
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
  },
  dataTransferHint: {
    gap: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C8DED0',
    backgroundColor: '#F2F8F4',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dataTransferHintTitle: {
    color: '#1E5B36',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  dataTransferHintText: {
    color: '#355244',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  dataTransferSafetyHint: {
    gap: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4C15B',
    backgroundColor: '#FFF9E8',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dataTransferSafetyTitle: {
    color: '#7A4B00',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  dataTransferSafetyText: {
    color: '#6F5D00',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  patternDetailSummaryWrap: {
    gap: 10,
  },
  patternDetailSummaryPanel: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  patternDetailSummaryOkValue: {
    marginTop: 3,
    color: '#1B5E20',
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
  },
  patternDetailSummaryWarningValue: {
    marginTop: 3,
    color: '#8A4B00',
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
  },
  inventoryToolBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  inventoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  windowedListWrap: {
    gap: 10,
  },
  windowedListControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  windowedListButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
  },
  windowedListSummaryText: {
    flex: 1,
    minWidth: 180,
    color: '#705448',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  summaryActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  inventorySummaryText: {
    flex: 1,
    minWidth: 190,
    color: '#705448',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  inventoryCell: {
    width: '23%',
    minWidth: 74,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E1CABC',
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  inventoryCellPressed: {
    borderColor: '#A9432F',
    opacity: 0.88,
  },
  inventoryCodeText: {
    width: '100%',
    textAlign: 'center',
    color: '#3D2822',
    fontSize: 13,
    fontWeight: '700',
  },
  inventoryCountText: {
    width: '100%',
    marginTop: 4,
    textAlign: 'center',
    color: '#1B5E20',
    fontSize: 18,
    fontWeight: '800',
  },
  inventorySearchMatchText: {
    width: '100%',
    marginTop: 4,
    textAlign: 'center',
    color: '#3D2822',
    fontSize: 10,
    fontWeight: '700',
  },
  inventoryCellStatusText: {
    width: '100%',
    marginTop: 3,
    textAlign: 'center',
    color: '#3D2822',
    fontSize: 10,
    fontWeight: '800',
  },
  queryResultCard: {
    minHeight: 62,
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ECDDD3',
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  queryResultTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  queryResultBody: {
    flex: 1,
    minWidth: 0,
  },
  queryResultLabel: {
    color: '#705448',
    fontSize: 14,
    fontWeight: '600',
  },
  queryInputSummaryText: {
    marginTop: 3,
    color: '#8A4B00',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  queryResultActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
  },
  queryResultCount: {
    minWidth: 72,
    textAlign: 'right',
    color: '#3D2822',
    fontSize: 28,
    fontWeight: '800',
  },
  queryPatternDemandPanel: {
    gap: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C8DED0',
    backgroundColor: '#F2F8F4',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  queryPatternDemandLabel: {
    color: '#355244',
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  queryPatternDemandText: {
    color: '#3D2822',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  queryMakeReadinessText: {
    color: '#355244',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  queryPatternDemandOkText: {
    color: '#1B5E20',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  queryPatternDemandWarningText: {
    color: '#8A4B00',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  queryPatternDemandMeta: {
    color: '#705448',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  queryPatternDemandMoreText: {
    color: '#705448',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  listItem: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ECDBCF',
    backgroundColor: '#FFFCF7',
    padding: 12,
  },
  itemTitle: {
    flexShrink: 1,
    color: '#3D2822',
    fontSize: 15,
    fontWeight: '600',
  },
  itemMeta: {
    flexShrink: 1,
    marginTop: 3,
    color: '#705448',
    fontSize: 12,
  },
  accountStockAlert: {
    marginTop: 5,
    color: '#8A4A00',
    fontSize: 12,
    fontWeight: '700',
  },
  accountGuardText: {
    marginTop: 5,
    color: '#705448',
    fontSize: 12,
    fontWeight: '600',
  },
  accountSearchMatchText: {
    marginTop: 5,
    color: '#285B3D',
    fontSize: 12,
    fontWeight: '700',
  },
  patternSearchMatchText: {
    marginTop: 5,
    color: '#285B3D',
    fontSize: 12,
    fontWeight: '700',
  },
  queryActionHintText: {
    marginTop: 5,
    color: '#285B3D',
    fontSize: 12,
    fontWeight: '700',
  },
  count: {
    minWidth: 54,
    textAlign: 'right',
    color: '#1B5E20',
    fontSize: 20,
    fontWeight: '800',
  },
  detailRowActions: {
    flexShrink: 0,
    minWidth: 72,
    alignItems: 'flex-end',
    gap: 6,
  },
  emptyStatePanel: {
    gap: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ECDDD3',
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  emptyText: {
    color: '#687684',
    fontSize: 14,
  },
  emptyActionText: {
    color: '#285B3D',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  emptyStateActionButton: {
    minHeight: 44,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#B9C2CC',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    marginTop: 4,
  },
  emptyStateActionButtonText: {
    color: '#234B63',
    fontSize: 13,
    fontWeight: '800',
  },
  patternCard: {
    width: '48%',
    flexGrow: 1,
    gap: 7,
    borderRadius: 20,
    padding: 9,
    borderWidth: 1,
    borderColor: '#ECDBCF',
    backgroundColor: '#FFFCF7',
  },
  featuredCard: {
    width: '100%',
    backgroundColor: '#F0CFC0',
    padding: 13,
    borderRadius: 24,
  },
  patternCardExpanded: {
    width: '100%',
  },
  patternList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  galleryCover: {
    height: 112,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    backgroundColor: '#F3E5D8',
  },
  featuredCover: {
    height: 156,
    borderRadius: 16,
    backgroundColor: '#F6DED1',
  },
  patternImage: {
    width: '100%',
    height: '100%',
  },
  galleryStatus: {
    position: 'absolute',
    top: 8,
    left: 8,
    alignSelf: 'flex-start',
    maxWidth: '90%',
    color: '#4D3127',
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: '#FFF9F2',
    borderRadius: 30,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  galleryStatusWarning: { color: '#843626' },
  galleryCaption: { gap: 7 },
  featuredCaption: { flexDirection: 'row', alignItems: 'center' },
  galleryName: { flexShrink: 1, flexGrow: 1, minWidth: 0 },
  featuredTitle: { color: '#3D2822', fontSize: 21, fontWeight: '800' },
  galleryOpen: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 28,
    paddingHorizontal: 13,
    backgroundColor: '#A9432F',
  },
  galleryOpenText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  galleryMore: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 },
  galleryQuickActions: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#FFF8EE',
    borderTopWidth: 1,
    borderTopColor: '#ECDBCF',
  },
  galleryToolsToggle: {
    minHeight: 44,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  galleryDisclosure: { color: '#843626', fontSize: 18 },
  patternBody: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'space-between',
  },
  patternActions: {
    marginTop: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  smallButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#B9C2CC',
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 10,
  },
  smallButtonPressed: {
    borderColor: '#A9432F',
    backgroundColor: '#F8E9DC',
  },
  patternActionButton: {
    minWidth: 0,
    flexBasis: 74,
    flexGrow: 1,
    flexShrink: 1,
  },
  smallButtonText: {
    flexShrink: 1,
    color: '#263238',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  disabledButton: {
    borderColor: '#ECDDD3',
    backgroundColor: '#F2E9E0',
  },
  disabledButtonText: {
    color: '#5F6F80',
  },
  patternErrorText: {
    marginTop: 6,
    color: '#B42318',
    fontSize: 12,
    lineHeight: 17,
  },
  patternProgressText: {
    marginTop: 6,
    color: '#A9432F',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  patternUnavailableText: {
    marginTop: 6,
    color: '#687684',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  patternStockOkText: {
    marginTop: 4,
    color: '#1B5E20',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  patternStockWarningText: {
    marginTop: 4,
    color: '#8A4B00',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  patternDeductedSummaryText: {
    marginTop: 4,
    color: '#38546B',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  detailStockText: {
    marginTop: 2,
    color: '#705448',
    fontSize: 12,
    lineHeight: 17,
  },
  detailStockWarningText: {
    marginTop: 2,
    color: '#8A4B00',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  dangerSmallButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C62828',
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 10,
  },
  dangerSmallButtonPressed: {
    borderColor: '#B42318',
    backgroundColor: '#FFF1F0',
  },
  dangerSmallButtonText: {
    flexShrink: 1,
    color: '#C62828',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  dangerButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#C62828',
    paddingHorizontal: 14,
  },
  dangerButtonPressed: {
    opacity: 0.9,
  },
  dangerButtonText: {
    color: '#FFFCF7',
    fontSize: 15,
    fontWeight: '700',
  },
  dialogBackdrop: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: 'rgba(12, 18, 24, 0.42)',
    padding: 18,
  },
  dialogPanel: {
    ...dialogPanelShadow,
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#B9C2CC',
    backgroundColor: '#FFFCF7',
    padding: 16,
  },
  patternActionDialogPanel: {
    gap: 8,
    padding: 12,
  },
  dialogTitle: {
    flexShrink: 1,
    color: '#3D2822',
    fontSize: 18,
    fontWeight: '700',
  },
  dialogBody: {
    flexShrink: 1,
    color: '#72594F',
    fontSize: 12,
    lineHeight: 20,
  },
  dialogActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 10,
  },
  patternActionDialogActions: {
    gap: 8,
  },
  patternActionDialogButton: {
    minHeight: 44,
    paddingHorizontal: 10,
  },
  shortagePanel: {
    gap: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#F0C36A',
    backgroundColor: '#FFF8E5',
    padding: 10,
  },
  patternActionShortagePanel: {
    padding: 8,
  },
  warningText: {
    color: '#7A4B00',
    fontSize: 13,
    fontWeight: '700',
  },
  shortageText: {
    color: '#7A4B00',
    fontSize: 13,
    lineHeight: 18,
  },
  shortageMoreText: {
    color: '#7A4B00',
    fontSize: 12,
    lineHeight: 17,
  },
  deductPreviewPanel: {
    gap: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#B9D5EB',
    backgroundColor: '#EFF7FC',
    padding: 10,
  },
  patternActionPreviewPanel: {
    padding: 8,
  },
  deductPreviewTitle: {
    color: '#194E70',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  deductPreviewText: {
    color: '#2E607A',
    fontSize: 13,
    lineHeight: 18,
  },
  deductPreviewWarningText: {
    color: '#7A4B00',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  note: {
    color: '#705448',
    fontSize: 13,
    lineHeight: 19,
  },
  errorPanel: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#F2B8B5',
    backgroundColor: '#FFF4F3',
    padding: 10,
  },
  errorText: {
    color: '#B42318',
    fontSize: 13,
    lineHeight: 18,
  },
  accountCard: {
    minHeight: 86,
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ECDBCF',
    backgroundColor: '#FFFCF7',
    padding: 12,
  },
  accountList: {
    gap: 12,
  },
  accountRowActive: {
    borderColor: '#A9432F',
    backgroundColor: '#F5E4D7',
  },
  accountMain: {
    minHeight: 44,
    justifyContent: 'center',
  },
  accountMainPressed: {
    backgroundColor: '#F8E9DC',
  },
  accountTitleRow: {
    minHeight: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minWidth: 0,
  },
  accountActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
  },
  accountEditArea: {
    gap: 10,
  },
  activeBadge: {
    minHeight: 24,
    minWidth: 44,
    textAlign: 'center',
    textAlignVertical: 'center',
    borderRadius: 14,
    backgroundColor: '#A9432F',
    color: '#FFFCF7',
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  tabs: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 14 + bottomSafeInset,
    backgroundColor: '#FFFCF7',
    borderTopColor: '#ECDBCF',
    borderTopWidth: 1,
  },
  tab: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: 'transparent',
    paddingVertical: 4,
  },
  tabActive: {
    backgroundColor: '#F5E4D7',
  },
  tabPressed: {
    backgroundColor: '#ECDDD3',
  },
  tabActivePressed: {
    backgroundColor: '#EED5C5',
  },
  tabText: {
    flexShrink: 1,
    color: '#42505E',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  tabTextActive: {
    color: '#843626',
    fontWeight: '700',
  },
  modal: {
    flex: 1,
    backgroundColor: '#FFF8EE',
  },
  detailImageWrap: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ECDDD3',
    backgroundColor: '#FFFCF7',
    overflow: 'hidden',
  },
  imageHintButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 1,
    borderTopColor: '#ECDBCF',
  },
  imageHint: {
    padding: 8,
    color: '#705448',
    fontSize: 12,
    textAlign: 'center',
  },
  zoomModal: {
    flex: 1,
    backgroundColor: '#FFF8EE',
  },
  zoomHeader: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: androidStatusBarInset,
    borderBottomWidth: 1,
    borderBottomColor: '#ECDDD1',
    zIndex: 10,
    elevation: 10,
  },
  zoomTitleGroup: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  zoomTitle: {
    flexShrink: 1,
    color: '#3D2822',
    fontSize: 17,
    fontWeight: '700',
  },
  zoomSubtitle: {
    flexShrink: 1,
    color: '#705448',
    fontSize: 12,
    lineHeight: 16,
  },
  zoomRowGuide: { position: 'absolute', borderWidth: 2, borderColor: '#A9432F', backgroundColor: 'rgba(169,67,47,0.12)' },
  zoomProgress: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 8, gap: 7,
    borderTopWidth: 1, borderTopColor: '#ECDBCF',
  },
  zoomPalette: { flexGrow: 0, borderTopWidth: 1, borderTopColor: '#ECDBCF' },
  zoomPaletteContent: { paddingHorizontal: 16, paddingVertical: 8, gap: 7 },
  zoomColor: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#F5E4D7', padding: 7, borderRadius: 10 },
  zoomSwatch: { width: 12, height: 12, borderRadius: 3 },
  zoomCloseButton: {
    flexShrink: 0,
    zIndex: 11,
    elevation: 11,
  },
  zoomCanvas: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomableImageFrame: {
    backgroundColor: '#F1E4D8',
  },
  zoomableImageContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomableImage: {
    backgroundColor: 'transparent',
  },
  colorName: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  detailColorTextGroup: {
    flex: 1,
    minWidth: 0,
  },
  swatch: {
    width: 24,
    height: 24,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#9AA6B2',
  },
});
