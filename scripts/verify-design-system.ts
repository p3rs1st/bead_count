import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type LayoutReport = {
  project: string;
  issues: unknown[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const UI_DIR = path.join(ARTIFACT_DIR, "ui");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "design-system-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-design-system.ts",
  "scripts/stableGeneratedReport.ts",
  "App.tsx",
  "tests/web-ui.spec.ts",
  "docs/test-cases/ui/desktop-layout-audit-report.json",
  "docs/test-cases/ui/mobile-layout-audit-report.json",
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
const webTestSource = readText("tests/web-ui.spec.ts");

const styleBlock = appSource.match(/const styles = StyleSheet\.create\(\{([\s\S]*)\}\);\s*$/)?.[1] ?? "";
assert(styleBlock, "App.tsx StyleSheet block was not found");

const hexColors = Array.from(new Set(appSource.match(/#[0-9A-Fa-f]{6}/g) ?? [])).map((value) => value.toUpperCase());
const hexToRgb = (hex: string) => ({
  r: Number.parseInt(hex.slice(1, 3), 16),
  g: Number.parseInt(hex.slice(3, 5), 16),
  b: Number.parseInt(hex.slice(5, 7), 16),
});
const colorFamily = (hex: string) => {
  const { r, g, b } = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 24) {
    return "neutral";
  }
  if (b >= r + 20 && b >= g - 5) {
    return "blue";
  }
  if (g >= r + 18 && g >= b + 8) {
    return "green";
  }
  if (r >= g + 28 && r >= b + 28) {
    return g > b + 16 ? "amber" : "red";
  }
  if (g >= r && b >= r) {
    return "teal";
  }
  return "mixed";
};
const familyCounts = hexColors.reduce<Record<string, number>>((counts, hex) => {
  const family = colorFamily(hex);
  counts[family] = (counts[family] ?? 0) + 1;
  return counts;
}, {});
const accentFamilyOrder = ["green", "blue", "red", "amber", "mixed", "teal"] as const;
const accentFamilies = accentFamilyOrder.filter((family) => (familyCounts[family] ?? 0) > 0);

const lineNumberAt = (source: string, index: number) => source.slice(0, index).split(/\r?\n/).length;
const forbiddenVisualDecorations = [
  {
    id: "gradient",
    pattern: /\b(?:LinearGradient|linearGradient|gradient)\b/g,
  },
  {
    id: "orb-blob-bokeh",
    pattern: /\b(?:orb|blob|bokeh)\b/gi,
  },
  {
    id: "decorative-background-layer",
    pattern: /\b(?:decorativeBackground|backgroundLayer|backgroundOrb|heroBackground)\b/g,
  },
] as const;
const forbiddenVisualDecorationMatches = forbiddenVisualDecorations.flatMap(({ id, pattern }) =>
  Array.from(appSource.matchAll(pattern)).map((match) => ({
    id,
    line: lineNumberAt(appSource, match.index ?? 0),
    match: match[0],
  })),
);
const findNestedCardContainers = (source: string) => {
  const nested: Array<{
    line: number;
    parent: string[];
    child: string[];
  }> = [];
  const viewStack: Array<{ cardStyles: string[] }> = [];
  const tokenPattern = /<View\b[\s\S]*?\/?>|<\/View>/g;
  for (const match of source.matchAll(tokenPattern)) {
    const token = match[0];
    if (token === "</View>") {
      viewStack.pop();
      continue;
    }

    const cardStyles = Array.from(token.matchAll(/\bstyles\.([A-Za-z0-9_]*Card)\b/g)).map((styleMatch) => styleMatch[1]);
    const parentCard = [...viewStack].reverse().find((entry) => entry.cardStyles.length > 0);
    if (cardStyles.length > 0 && parentCard) {
      nested.push({
        line: lineNumberAt(source, match.index ?? 0),
        parent: parentCard.cardStyles,
        child: cardStyles,
      });
    }
    if (!/\/>$/.test(token)) {
      viewStack.push({ cardStyles });
    }
  }
  return nested;
};
const nestedCardContainers = findNestedCardContainers(appSource);
const expectedVisualComposition = {
  forbiddenDecorationMatches: [] as typeof forbiddenVisualDecorationMatches,
  nestedCardContainers: [] as typeof nestedCardContainers,
  guardrails: [
    "decorative gradients are not used as app or section backgrounds",
    "orb, blob, and bokeh background decorations are not used",
    "card-styled containers are not nested inside other card-styled containers",
  ],
} as const;

const numericValues = (property: string) =>
  Array.from(styleBlock.matchAll(new RegExp(`${property}:\\s*(-?\\d+(?:\\.\\d+)?)`, "g"))).map((match) => Number(match[1]));
const borderRadii = numericValues("borderRadius");
const fontSizes = numericValues("fontSize");
const expectedRadius = {
  count: 42,
  max: 8,
} as const;
const expectedTypography = {
  count: 95,
  max: 28,
  viewportScaledFontSize: false,
  letterSpacingUsed: false,
} as const;
const expectedPalette = {
  uniqueHexColors: 66,
  familyCounts: {
    neutral: 31,
    green: 6,
    blue: 17,
    red: 3,
    amber: 7,
    mixed: 2,
  },
  accentFamilies: ["green", "blue", "red", "amber", "mixed"],
} as const;

const requiredStyleSnippets = [
  {
    id: "restrained-radius",
    snippets: ["borderRadius: 8", "borderRadius: 6", "borderRadius: 5"],
  },
  {
    id: "comfortable-primary-touch-targets",
    snippets: ["primaryButton: {\n    minWidth: 96,\n    minHeight: 44", "primaryButtonWide: {\n    minHeight: 46"],
  },
  {
    id: "comfortable-secondary-touch-targets",
    snippets: ["secondaryButton: {\n    minHeight: 44", "compactSecondaryButton: {\n    minWidth: 68,\n    minHeight: 44"],
  },
  {
    id: "stable-action-text-fitting",
    snippets: [
      "primaryButtonText: {\n    flexShrink: 1",
      "primaryButtonText: {\n    flexShrink: 1,\n    color: '#FFFFFF',\n    fontSize: 15,\n    fontWeight: '700',\n    textAlign: 'center'",
      "secondaryButtonText: {\n    flexShrink: 1",
      "secondaryButtonText: {\n    flexShrink: 1,\n    color: '#263238',\n    fontSize: 15,\n    fontWeight: '600',\n    textAlign: 'center'",
      "compactSecondaryButtonText: {\n    flexShrink: 1",
      "compactSecondaryButtonText: {\n    flexShrink: 1,\n    color: '#263238',\n    fontSize: 14,\n    fontWeight: '700',\n    textAlign: 'center'",
      "smallButtonText: {\n    flexShrink: 1",
      "smallButtonText: {\n    flexShrink: 1,\n    color: '#263238',\n    fontSize: 13,\n    fontWeight: '600',\n    textAlign: 'center'",
      "dangerSmallButtonText: {\n    flexShrink: 1",
      "dangerSmallButtonText: {\n    flexShrink: 1,\n    color: '#C62828',\n    fontSize: 13,\n    fontWeight: '700',\n    textAlign: 'center'",
      "collectionChipText: {\n    flexShrink: 1",
      "collectionChipText: {\n    flexShrink: 1,\n    color: '#263238',\n    fontSize: 13,\n    fontWeight: '700',\n    textAlign: 'center'",
      "tabText: {\n    flexShrink: 1",
      "tabText: {\n    flexShrink: 1,\n    color: '#42505E',\n    fontSize: 14,\n    fontWeight: '600',\n    textAlign: 'center'",
      "tabMetaText: {\n    flexShrink: 1",
      "tabMetaText: {\n    flexShrink: 1,\n    marginTop: 2,\n    color: '#62707D',\n    fontSize: 11,\n    fontWeight: '700',\n    lineHeight: 14,\n    textAlign: 'center'",
      "style={[styles.tabText, item.selected && styles.tabTextActive, isBusy && styles.disabledButtonText]}\n              numberOfLines={1}\n              adjustsFontSizeToFit",
      "style={[styles.tabText, item.selected && styles.tabTextActive, isBusy && styles.disabledButtonText]}\n              numberOfLines={1}\n              adjustsFontSizeToFit\n              minimumFontScale={0.75}",
      "style={[styles.tabMetaText, item.selected && styles.tabMetaTextActive, isBusy && styles.disabledButtonText]}\n              numberOfLines={1}\n              adjustsFontSizeToFit",
      "style={[styles.tabMetaText, item.selected && styles.tabMetaTextActive, isBusy && styles.disabledButtonText]}\n              numberOfLines={1}\n              adjustsFontSizeToFit\n              minimumFontScale={0.75}",
      "headerTitleGroup: {\n    flex: 1,\n    minWidth: 0",
      "style={styles.busy} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.busyHint} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.loadingText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "subtitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "subtitleDetail} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "itemTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{pattern.name}</Text>",
      "dataSummaryTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{activeAccountName}</Text>",
      "style={[styles.itemTitle, isAccountMainDisabled && styles.disabledButtonText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{selectedPatternName}</Text>",
      "patternBody: {\n    flex: 1,\n    minWidth: 0",
      "dataSummaryItem: {\n    flex: 1,\n    minWidth: 132",
      "style={styles.dataTransferHintTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.dataTransferHintText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n              {dataImportResultDetailText}",
      "style={[\n                        styles.compactSecondaryButtonText,\n                        isDataLowStockFillDisabled && styles.disabledButtonText,\n                      ]}\n                      numberOfLines={1}\n                      adjustsFontSizeToFit\n                      minimumFontScale={0.75}",
      "style={[styles.secondaryButtonText, isInventoryExportDisabled && styles.disabledButtonText]}\n                numberOfLines={1}\n                adjustsFontSizeToFit\n                minimumFontScale={0.75}",
      "style={[styles.secondaryButtonText, isBackupExportDisabled && styles.disabledButtonText]}\n                numberOfLines={1}\n                adjustsFontSizeToFit\n                minimumFontScale={0.75}",
      "style={[styles.secondaryButtonText, isBackupImportDisabled && styles.disabledButtonText]}\n                numberOfLines={1}\n                adjustsFontSizeToFit\n                minimumFontScale={0.75}",
      "accountTitleRow: {\n    minHeight: 22,\n    flexDirection: 'row',\n    alignItems: 'center',\n    justifyContent: 'space-between',\n    gap: 10,\n    minWidth: 0",
      "style={[styles.activeBadge, isAccountMainDisabled && styles.disabledButtonText]}\n                              numberOfLines={1}\n                              adjustsFontSizeToFit\n                              minimumFontScale={0.75}",
      "style={[styles.accountSearchMatchText, isAccountMainDisabled && styles.disabledButtonText]}\n                            numberOfLines={1}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "style={[styles.accountStockAlert, isAccountMainDisabled && styles.disabledButtonText]}\n                            numberOfLines={1}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "style={[styles.itemMeta, isAccountMainDisabled && styles.disabledButtonText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={[styles.accountGuardText, isAccountMainDisabled && styles.disabledButtonText]}\n                            numberOfLines={2}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isAccountSearchClearDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isAccountSearchRestoreDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isRenameClearDisabled && styles.disabledButtonText]}\n                            numberOfLines={1}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isBusy && styles.disabledButtonText]}\n                            numberOfLines={1}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "style={[styles.primaryButtonText, isRenameSaveDisabled && styles.disabledButtonText]}\n                            numberOfLines={1}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "style={[styles.smallButtonText, isAccountLowStockFillDisabled && styles.disabledButtonText]}\n                              numberOfLines={1}\n                              adjustsFontSizeToFit\n                              minimumFontScale={0.75}",
      "style={[styles.smallButtonText, isAccountRenameDisabled && styles.disabledButtonText]}\n                            numberOfLines={1}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "style={[styles.dangerSmallButtonText, isAccountDeleteDisabled && styles.disabledButtonText]}\n                            numberOfLines={1}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isShowMoreAccountsDisabled && styles.disabledButtonText]}\n                          numberOfLines={1}\n                          adjustsFontSizeToFit\n                          minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isCollapseAccountsDisabled && styles.disabledButtonText]}\n                          numberOfLines={1}\n                          adjustsFontSizeToFit\n                          minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isAccountNameClearDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.primaryButtonText, isAccountCreateDisabled && styles.disabledButtonText]}\n                numberOfLines={1}\n                adjustsFontSizeToFit\n                minimumFontScale={0.75}",
      "style={styles.noticeTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{notice.title}</Text>",
      "style={styles.noticeMessage} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "noticeContent: {\n    flex: 1,\n    minWidth: 0",
      "noticeCloseButton: {\n    flexShrink: 0,\n    minWidth: 44,\n    minHeight: 44,\n    alignItems: 'center'",
      "style={[styles.noticeCloseText, isBusy && styles.disabledButtonText]}\n              numberOfLines={1}\n              adjustsFontSizeToFit\n              minimumFontScale={0.75}",
      "style={styles.dialogTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.dialogBody} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "dialogTitle: {\n    flexShrink: 1",
      "dialogBody: {\n    flexShrink: 1",
      "style={[styles.compactSecondaryButtonText, isBusy && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.secondaryButtonText, isPatternShortageFillDisabled && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "style={[styles.primaryButtonText, isPatternDeductConfirmDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.dangerButtonText, isPatternForceDeductDisabled && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "style={[styles.primaryButtonText, isPatternRollbackConfirmDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.dangerButtonText, isPatternDeleteConfirmDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.dangerButtonText, isAccountDeleteConfirmDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={styles.zoomTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{zoomedPatternTitleText}</Text>",
      "style={styles.zoomSubtitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "zoomTitle: {\n    flexShrink: 1",
      "zoomSubtitle: {\n    flexShrink: 1",
      "zoomCloseButton: {\n    flexShrink: 0",
      "style={[styles.smallButtonText, isBusy && styles.disabledButtonText]}\n                numberOfLines={1}\n                adjustsFontSizeToFit\n                minimumFontScale={0.75}",
      "style={[styles.secondaryButtonText, isBusy && styles.disabledButtonText]}\n                      numberOfLines={1}\n                      adjustsFontSizeToFit\n                      minimumFontScale={0.75}",
      "style={[styles.imageHint, isBusy && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}\n                  >\n                    {selectedPatternZoomActionText}",
      "style={[styles.smallButtonText, isBusy && styles.disabledButtonText]}\n                        numberOfLines={1}\n                        adjustsFontSizeToFit\n                        minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isShowMorePatternDetailRowsDisabled && styles.disabledButtonText]}\n                        numberOfLines={1}\n                        adjustsFontSizeToFit\n                        minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isCollapsePatternDetailRowsDisabled && styles.disabledButtonText]}\n                        numberOfLines={1}\n                        adjustsFontSizeToFit\n                        minimumFontScale={0.75}",
      "detailColorTextGroup: {\n    flex: 1,\n    minWidth: 0",
      "style={styles.itemTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{bead.label}</Text>",
      "style={styles.count} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{bead.count}</Text>",
      "detailRowActions: {\n    flexShrink: 0",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n              {selectedPatternNoteText}",
      "style={styles.dataSummaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "dataSummaryValue: {\n    flexShrink: 1",
      "style={styles.inventorySummaryText}\n                accessibilityLabel=\"当前库存筛选摘要\"\n                numberOfLines={1}\n                adjustsFontSizeToFit\n                minimumFontScale={0.75}",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n              {colorQueryScopeHintText}",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n              {excelImportTargetHintText}",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                {inventorySearchScopeHintText}",
      "style={[styles.inventoryCodeText, { color: textColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={[styles.inventoryCountText, { color: textColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={[styles.inventoryCellStatusText, { color: textColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.inventorySummaryText}\n                accessibilityLabel=\"当前图纸筛选摘要\"\n                numberOfLines={2}\n                adjustsFontSizeToFit\n                minimumFontScale={0.75}",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                {patternSearchScopeHintText}",
      "style={styles.inventorySummaryText}\n                accessibilityLabel=\"当前账号搜索摘要\"\n                numberOfLines={1}\n                adjustsFontSizeToFit\n                minimumFontScale={0.75}",
      "style={styles.windowedListSummaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.dropdownTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={[styles.suggestionText, selected && styles.suggestionTextSelected]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "style={styles.suggestionMutedText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={[styles.collectionChipText, selected && styles.collectionChipActiveText, isBusy && styles.disabledButtonText]}\n                        numberOfLines={1}\n                        adjustsFontSizeToFit\n                        minimumFontScale={0.75}\n                      >\n                        {inventoryFilterActionText(filter.label, inventoryFilterCounts[filter.key])}",
      "style={[styles.compactSecondaryButtonText, isInventorySearchClearDisabled && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}\n                  >\n                    {inventorySearchClearActionText}",
      "style={[styles.compactSecondaryButtonText, isInventoryListViewResetDisabled && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}\n                  >\n                    {inventoryListViewResetActionText}",
      "style={[styles.compactSecondaryButtonText, isShowMoreInventoryDisabled && styles.disabledButtonText]}\n                          numberOfLines={1}\n                          adjustsFontSizeToFit\n                          minimumFontScale={0.75}\n                        >\n                          {showMoreInventoryActionText}",
      "style={[styles.compactSecondaryButtonText, isCollapseInventoryDisabled && styles.disabledButtonText]}\n                          numberOfLines={1}\n                          adjustsFontSizeToFit\n                          minimumFontScale={0.75}\n                        >\n                          {collapseInventoryActionText}",
      "style={selectedPatternDetail.shortageCount ? styles.patternDetailSummaryWarningValue : styles.patternDetailSummaryOkValue}\n                      numberOfLines={2}\n                      adjustsFontSizeToFit\n                      minimumFontScale={0.75}",
      "style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={bead.missing ? styles.detailStockWarningText : styles.detailStockText}\n                        numberOfLines={2}\n                        adjustsFontSizeToFit\n                        minimumFontScale={0.75}",
      "style={styles.queryResultLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.queryInputSummaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.queryResultCount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.batchPreviewLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.queryPatternDemandLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.lowStockTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.lowStockTargetLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.dataSummaryLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={[styles.primaryButtonText, isSingleApplyDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isSingleClearDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isQueryEditDisabled && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isQueryReplenishDisabled && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isQueryPatternDemandFillDisabled && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isQueryClearDisabled && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "style={styles.queryPatternDemandText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "accessibilityLabel=\"批量增删格式说明\"\n              numberOfLines={2}\n              adjustsFontSizeToFit\n              minimumFontScale={0.75}",
      "accessibilityLabel=\"Excel导入格式说明\"\n              numberOfLines={2}\n              adjustsFontSizeToFit\n              minimumFontScale={0.75}",
      "style={styles.lowStockTargetHint} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={queryPatternDemand.combinedMissing ? styles.queryPatternDemandWarningText : styles.queryPatternDemandOkText}\n                        numberOfLines={2}\n                        adjustsFontSizeToFit\n                        minimumFontScale={0.75}",
      "style={styles.queryPatternDemandMeta}\n                          numberOfLines={2}\n                          adjustsFontSizeToFit\n                          minimumFontScale={0.75}",
      "style={styles.queryPatternDemandMoreText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.lowStockSummary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isLowStockTargetResetDisabled && styles.disabledButtonText]}\n                      numberOfLines={1}\n                      adjustsFontSizeToFit\n                      minimumFontScale={0.75}",
      "style={[styles.secondaryButtonText, isLowStockReplenishmentDisabled && styles.disabledButtonText]}\n                        numberOfLines={1}\n                        adjustsFontSizeToFit\n                        minimumFontScale={0.75}",
      "style={styles.lowStockMoreText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.lowStockOkText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.batchPreviewText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.batchPreviewSummary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.batchPreviewImpactText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.batchPreviewImpactMore} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={[styles.collectionChipText, isBusy && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "style={[styles.primaryButtonText, isBatchApplyDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isBatchResetDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.secondaryButtonText, isBusy && styles.disabledButtonText]}\n                numberOfLines={1}\n                adjustsFontSizeToFit\n                minimumFontScale={0.75}",
      "style={styles.deductPreviewTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.deductPreviewText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={item.missing ? styles.deductPreviewWarningText : styles.deductPreviewText}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "style={styles.warningText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.shortageText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.shortageText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.shortageMoreText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.note} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>\n                当前库存满足该图纸，库存数量未改变。",
      "style={styles.patternSearchMatchText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.itemMeta} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{patternRecognitionConfidenceText}",
      "style={styles.itemMeta} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>\n                            总用量 {cardSummary.beadTotal} 个",
      "style={styles.itemMeta} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                {selectedPatternStatusText}",
      "style={styles.dataSummaryLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>\n                      识别可信度",
      "style={styles.dataSummaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>\n                      {selectedPatternRecognitionConfidenceText}",
      "style={cardSummary.shortageCount ? styles.patternStockWarningText : styles.patternStockOkText}\n                            numberOfLines={2}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "style={styles.patternDeductedSummaryText}\n                            accessibilityLabel={`${pattern.name} 已扣影响摘要`}\n                            numberOfLines={2}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "style={styles.patternUnavailableText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={styles.patternProgressText}\n                            accessibilityLabel={`${pattern.name} 正在识别色号用量`}\n                            accessibilityLiveRegion=\"polite\"\n                            numberOfLines={2}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "style={styles.patternErrorText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isPatternNameClearDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.primaryButtonText, isBusy && styles.disabledButtonText]}\n                numberOfLines={1}\n                adjustsFontSizeToFit\n                minimumFontScale={0.75}",
      "style={styles.note} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>\n              可留空，导入后默认使用图片文件名。",
      "accessibilityLabel=\"图纸导入流程说明\"\n              numberOfLines={2}\n              adjustsFontSizeToFit\n              minimumFontScale={0.75}",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n              {patternImportTargetHintText}",
      "style={styles.errorText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                  {patternError}",
      "style={styles.infoTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>\n                识别方式",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                a. 优先读取图纸中的色号用量栏",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                b. 未读取到可信色号栏时",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                c. 仍无法按格统计时",
      "emptyStatePanel: {\n    gap: 4",
      "style={styles.emptyText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                  {inventoryEmptyTitleText}",
      "style={styles.emptyActionText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                  {inventoryEmptyActionText}",
      "style={styles.emptyText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                  {patternEmptyTitleText}",
      "style={styles.emptyActionText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                  {patternEmptyActionText}",
      "style={styles.emptyText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                  {accountEmptyTitleText}",
      "style={styles.emptyActionText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                  {accountEmptyActionText}",
      "style={styles.emptyText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n                还没有识别到图纸用量。",
      "style={[styles.collectionChipText, selected && styles.collectionChipActiveText, isBusy && styles.disabledButtonText]}\n                        numberOfLines={1}\n                        adjustsFontSizeToFit\n                        minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isPatternSearchClearDisabled && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isPatternListViewResetDisabled && styles.disabledButtonText]}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "style={[styles.secondaryButtonText, isFilteredPatternShortageFillDisabled && styles.disabledButtonText]}\n                  numberOfLines={1}\n                  adjustsFontSizeToFit\n                  minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isShowMorePatternsDisabled && styles.disabledButtonText]}\n                          numberOfLines={1}\n                          adjustsFontSizeToFit\n                          minimumFontScale={0.75}",
      "style={[styles.compactSecondaryButtonText, isCollapsePatternsDisabled && styles.disabledButtonText]}\n                          numberOfLines={1}\n                          adjustsFontSizeToFit\n                          minimumFontScale={0.75}",
      "style={[styles.smallButtonText, isInspectDisabled && styles.disabledButtonText]}\n                              numberOfLines={1}\n                              adjustsFontSizeToFit\n                              minimumFontScale={0.75}",
      "style={[styles.smallButtonText, isZoomDisabled && styles.disabledButtonText]}\n                              numberOfLines={1}\n                              adjustsFontSizeToFit\n                              minimumFontScale={0.75}",
      "style={[styles.smallButtonText, isRerunRecognitionDisabled && styles.disabledButtonText]}\n                              numberOfLines={1}\n                              adjustsFontSizeToFit\n                              minimumFontScale={0.75}",
      "style={[styles.smallButtonText, isDeductDisabled && styles.disabledButtonText]}\n                              numberOfLines={1}\n                              adjustsFontSizeToFit\n                              minimumFontScale={0.75}",
      "style={[styles.smallButtonText, isRollbackDisabled && styles.disabledButtonText]}\n                              numberOfLines={1}\n                              adjustsFontSizeToFit\n                              minimumFontScale={0.75}",
      "style={[styles.smallButtonText, isPatternExportDisabled && styles.disabledButtonText]}\n                              numberOfLines={1}\n                              adjustsFontSizeToFit\n                              minimumFontScale={0.75}",
      "style={[styles.dangerSmallButtonText, isPatternDeleteDisabled && styles.disabledButtonText]}\n                              numberOfLines={1}\n                              adjustsFontSizeToFit\n                              minimumFontScale={0.75}",
    ],
  },
  {
    id: "high-frequency-button-touch-feedback",
    snippets: [
      "pressed && !isSingleApplyDisabled && styles.primaryButtonPressed",
      "pressed && !isSingleClearDisabled && styles.compactSecondaryButtonPressed",
      "pressed && !isBatchApplyDisabled && styles.primaryButtonPressed",
      "pressed && !isQueryEditDisabled && styles.compactSecondaryButtonPressed",
      "pressed && !isBusy && styles.collectionChipPressed",
      "pressed && !isLowStockTargetResetDisabled && styles.compactSecondaryButtonPressed",
      "pressed && !isInventorySearchClearDisabled && styles.compactSecondaryButtonPressed",
      "pressed && !isShowMoreInventoryDisabled && styles.compactSecondaryButtonPressed",
      "selected && styles.suggestionItemSelected",
      "pressed && styles.suggestionItemPressed",
      "dropdownInput: {\n    minHeight: 44",
      "lowStockTargetInput: {\n    width: 96,\n    minHeight: 44",
      "collectionChip: {\n    minHeight: 44",
      "suggestionItem: {\n    minHeight: 44",
      "primaryButtonPressed: {\n    backgroundColor: '#0D47A1'",
      "compactSecondaryButtonPressed: {\n    borderColor: '#1565C0',\n    backgroundColor: '#F0F6FF'",
      "collectionChipPressed: {\n    borderColor: '#1565C0',\n    backgroundColor: '#F0F6FF'",
      "suggestionItemSelected: {\n    backgroundColor: '#E8F1FF'",
      "suggestionItemPressed: {\n    backgroundColor: '#F0F6FF'",
      "suggestionTextSelected: {\n    color: '#0D47A1',\n    fontWeight: '800'",
    ],
  },
  {
    id: "bottom-tab-touch-feedback",
    snippets: [
      "style={({ pressed }) => [\n              styles.tab,",
      "pressed && !isBusy && (item.selected ? styles.tabActivePressed : styles.tabPressed)",
      "tabPressed: {\n    backgroundColor: '#D9E0E8'",
      "tabActivePressed: {\n    backgroundColor: '#0D47A1'",
    ],
  },
  {
    id: "high-frequency-card-touch-feedback",
    snippets: [
      "pressed && !isBusy && styles.inventoryCellPressed",
      "inventoryCellPressed: {\n    borderColor: '#1565C0',\n    opacity: 0.88",
      "pressed && !isAccountMainDisabled && styles.accountMainPressed",
      "accountMain: {\n    minHeight: 44",
      "accountMainPressed: {\n    backgroundColor: '#F0F6FF'",
    ],
  },
  {
    id: "pattern-action-touch-feedback",
    snippets: [
      "pressed && !isInspectDisabled && styles.smallButtonPressed",
      "pressed && !isPatternDeleteDisabled && styles.dangerSmallButtonPressed",
      "smallButtonPressed: {\n    borderColor: '#1565C0',\n    backgroundColor: '#F0F6FF'",
      "dangerSmallButtonPressed: {\n    borderColor: '#B42318',\n    backgroundColor: '#FFF1F0'",
    ],
  },
  {
    id: "data-and-confirm-touch-feedback",
    snippets: [
      "pressed && !isInventoryExportDisabled && styles.compactSecondaryButtonPressed",
      "pressed && !isBackupImportDisabled && styles.compactSecondaryButtonPressed",
      "pressed && !isPatternDeductConfirmDisabled && styles.primaryButtonPressed",
      "pressed && !isPatternDeleteConfirmDisabled && styles.dangerButtonPressed",
      "pressed && !isAccountCreateDisabled && styles.primaryButtonPressed",
      "pressed && !isAccountDeleteConfirmDisabled && styles.dangerButtonPressed",
      "pressed && !isDataLowStockFillDisabled && styles.compactSecondaryButtonPressed",
      "pressed && !isAccountSearchRestoreDisabled && styles.compactSecondaryButtonPressed",
      "pressed && !isBusy && styles.compactSecondaryButtonPressed",
      "dangerButtonPressed: {\n    opacity: 0.9",
    ],
  },
  {
    id: "compact-touch-target-floor",
    snippets: [
      "smallButton: {\n    minWidth: 44,\n    minHeight: 44",
      "dangerSmallButton: {\n    minWidth: 44,\n    minHeight: 44",
      "noticeCloseButton: {\n    flexShrink: 0,\n    minWidth: 44,\n    minHeight: 44",
      "collectionChip: {\n    minHeight: 44",
      "suggestionItem: {\n    minHeight: 44",
      "dropdownInput: {\n    minHeight: 44",
      "lowStockTargetInput: {\n    width: 96,\n    minHeight: 44",
      "accountMain: {\n    minHeight: 44",
      "imageHintButton: {\n    minHeight: 44",
      "patternActionDialogButton: {\n    minHeight: 44",
    ],
  },
  {
    id: "stable-inventory-grid",
    snippets: ["inventoryCell: {\n    width: '23%'", "aspectRatio: 1", "minWidth: 74"],
  },
  {
    id: "stable-pattern-thumbnail",
    snippets: ["patternImage: {\n    width: 76,\n    height: 76"],
  },
  {
    id: "readable-swatch-text",
    snippets: [
      "const readableTextColor = (hex?: string) =>",
      "return luminance > 120 ? '#1C242C' : '#FFFFFF';",
      "numberOfLines={1} adjustsFontSizeToFit",
    ],
  },
  {
    id: "accessible-layout-audit",
    snippets: [
      'kind: "text-overflow" | "small-touch-target" | "interactive-overlap" | "low-contrast-text"',
      "visible text contrast against rendered backgrounds",
    ],
    source: webTestSource,
  },
] as const;

for (const check of requiredStyleSnippets) {
  const source = "source" in check ? check.source : appSource;
  const missing = check.snippets.filter((snippet) => !source.includes(snippet));
  assert.deepEqual(missing, [], `${check.id} design snippet is missing`);
}

assert.equal(appSource.includes("letterSpacing"), false, "UI must not use negative or viewport-sensitive letter spacing");
assert.equal(/fontSize:\s*windowSize|fontSize:\s*window\.innerWidth|fontSize:\s*Dimensions/.test(appSource), false, "font sizes must not scale with viewport width");
assert.deepEqual(
  {
    forbiddenDecorationMatches: forbiddenVisualDecorationMatches,
    nestedCardContainers,
    guardrails: expectedVisualComposition.guardrails,
  },
  expectedVisualComposition,
  "visual composition guardrails changed unexpectedly",
);
assert.deepEqual(
  {
    count: borderRadii.length,
    max: Math.max(...borderRadii),
  },
  expectedRadius,
  "design radius matrix changed unexpectedly",
);
assert.deepEqual(
  {
    count: fontSizes.length,
    max: Math.max(...fontSizes),
    viewportScaledFontSize: false,
    letterSpacingUsed: false,
  },
  expectedTypography,
  "design typography matrix changed unexpectedly",
);
assert.deepEqual(
  {
    uniqueHexColors: hexColors.length,
    familyCounts,
    accentFamilies,
  },
  expectedPalette,
  "design palette matrix changed unexpectedly",
);

const layoutReports = ["desktop-layout-audit-report.json", "mobile-layout-audit-report.json"].map((file) => {
  const report = JSON.parse(readFileSync(path.join(UI_DIR, file), "utf8")) as LayoutReport;
  assert.deepEqual(report.issues, [], `${file} must not contain layout issues`);
  return {
    file: path.relative(process.cwd(), path.join(UI_DIR, file)),
    project: report.project,
    issueCount: report.issues.length,
  };
});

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

assert.equal(completionBoundary.isCompletionEvidence, false, "design system report must not be completion evidence");
assert.equal(completionBoundary.sourceOrSavedWebOnly, true, "design system report must identify source or saved-Web scope");
assert.equal(completionBoundary.executesNativeManualCases, false, "design system report must not execute native/manual cases");
assert.equal(completionBoundary.collectsNativeEvidence, false, "design system report must not collect native evidence");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "design system report must not create or apply completed candidates",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "design system report must not edit live manual results");
assert.equal(completionBoundary.replacesNativeVisualReview, false, "design system report must not replace native visual review");
assert.equal(completionBoundary.replacesHumanVisualJudgment, false, "design system report must not replace human visual judgment");
assert.equal(completionBoundary.requiresRealNativeManualEvidence, true, "design system report must require native/manual evidence");
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "design system report must require a zero-blocker completion audit",
);

let report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  checks: {
    radius: {
      count: borderRadii.length,
      max: Math.max(...borderRadii),
    },
    typography: {
      count: fontSizes.length,
      max: Math.max(...fontSizes),
      viewportScaledFontSize: false,
      letterSpacingUsed: false,
    },
    palette: {
      uniqueHexColors: hexColors.length,
      familyCounts,
      accentFamilies,
    },
    stableDimensions: [
      "inventory grid uses width, minWidth, and aspectRatio",
      "pattern thumbnails use fixed width and height",
      "buttons and tabs keep explicit 44px touch target floors",
      "high-frequency inventory buttons and chips expose pressed visual feedback",
      "bottom tabs expose pressed visual feedback without changing busy-disabled state",
      "inventory cells and account cards expose pressed feedback without hiding dynamic inventory color",
      "pattern action buttons expose pressed visual feedback without changing busy-disabled state",
      "color-code suggestion options expose pressed and selected visual feedback while keeping stable row height",
      "data transfer, utility, pagination, notice, and confirmation buttons expose pressed visual feedback without changing disabled state",
      "shared button, chip, and tab labels center and shrink text inside stable touch targets",
      "bottom tab labels and meta counts stay single-line and font-fit inside stable touch targets",
      "bottom tab labels and account status badges use explicit minimum scale inside fixed touch targets",
      "user-provided account and pattern names fit inside headers, cards, and summaries without flex overflow",
      "header summaries, user names, pattern names, dialog bodies, and detail counts font-fit with explicit minimum scale",
      "busy notices, inventory cells, account metadata, and zoom titles font-fit with explicit minimum scale",
      "account guard explanations cap lines inside account cards while preserving action access",
      "account search, rename, pagination, and create action labels stay single-line and font-fit inside stable buttons",
      "operation notices cap long text while preserving the dismiss button hit target",
      "operation notices and full-screen zoom status subtitles cap lines and font-fit long dynamic status text",
      "confirmation dialogs cap long user-provided names while preserving action button access",
      "confirmation dialog action labels stay single-line and font-fit inside stable buttons",
      "full-screen zoom headers cap long pattern names while preserving close button access",
      "pattern detail bead rows cap long color labels while preserving count and edit controls",
      "pattern detail and zoom modal action labels stay single-line and font-fit inside stable buttons",
      "notice, inventory filter, inventory pagination, and detail image action labels stay single-line and font-fit inside stable controls",
      "pattern list recognition method and confidence stay single-line inside compact card metadata",
      "pattern detail recognition notes cap lines and font-fit below compact summaries",
      "pattern detail recognition method and confidence stay single-line inside compact summary cells",
      "data summary values stay single-line and font-fit inside compact overview cells",
      "data transfer hint titles, descriptions, and backup notes cap lines inside import/export actions",
      "data import/export action labels stay single-line and font-fit inside stable buttons",
      "inventory, pattern, account, and detail list summaries stay single-line and font-fit beside pagination controls",
      "color-code suggestion labels and pattern pagination actions stay bounded inside dropdowns and list controls",
      "pattern import guidance, method explanations, and error messages cap lines and font-fit near import controls",
      "inventory, pattern, account, and detail empty states cap lines and font-fit without resizing nearby controls",
      "batch, Excel, and low-stock helper text cap lines and font-fit near form controls",
      "preview, low-stock, demand, and data summary labels stay single-line and font-fit beside dynamic values",
      "inventory query, preview, low-stock, and data summary values stay single-line and font-fit beside labels",
      "pattern card total counts and detail status summaries cap lines and font-fit",
      "pattern detail summary values cap lines and font-fit inside compact overview cells",
      "pattern card dynamic summaries cap lines and font-fit beside fixed thumbnails",
      "pattern import, filter, shortage, and card action labels stay single-line and font-fit inside stable buttons",
      "query result card dynamic counts and pattern demand summaries cap lines and font-fit",
      "single and batch inventory preview dynamic summaries cap lines and font-fit impact rows",
      "multi-line dynamic detail, demand, shortage, and hidden-count summaries cap lines and font-fit",
      "high-frequency inventory action labels stay single-line and font-fit inside stable buttons and chips",
      "pattern deduct dialog dynamic summaries cap lines and font-fit preview rows",
      "startup loading text, app title, section headings, and deduct confirmation copy stay single-line or capped with explicit minimum scale",
    ],
    readability: [
      "inventory swatch text uses luminance-based text color",
      "inventory swatch labels use one-line fitting text",
      "desktop and mobile layout audit reports contain no issues",
    ],
    visualComposition: {
      forbiddenDecorationMatches: forbiddenVisualDecorationMatches,
      nestedCardContainers,
      guardrails: [...expectedVisualComposition.guardrails],
    },
    layoutReports,
  },
  completionBoundary,
  limitation:
    "This source and saved-Web-layout verifier checks design-system guardrails for the Web-rendered app. It does not replace native screen review or final human visual judgment.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Design system verification passed: ${hexColors.length} colors, ${borderRadii.length} radii.`);
