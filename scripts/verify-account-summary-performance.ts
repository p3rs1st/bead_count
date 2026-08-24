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
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "account-summary-performance-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-account-summary-performance.ts",
  "scripts/stableGeneratedReport.ts",
  "App.tsx",
  "scripts/verify-pattern-summary-performance.ts",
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
const patternSummaryVerifierSource = readText("scripts/verify-pattern-summary-performance.ts");
const webTestSource = readText("tests/web-ui.spec.ts");

const assertIncludes = (source: string, snippet: string, label: string) => {
  assert(source.includes(snippet), `${label} is missing snippet: ${snippet}`);
};
const assertExcludes = (source: string, snippet: string, label: string) => {
  assert(!source.includes(snippet), `${label} must not contain snippet: ${snippet}`);
};
const accountCardRenderSource = appSource.slice(appSource.indexOf("{visibleAccountCards.map(({"));

const checks: Check[] = [
  {
    id: "single-account-card-summary-helper",
    requirement: "Account card inventory totals, low-stock totals, inventory count map, and pattern readiness are computed by one shared summary helper with one inventory pass.",
    evidence: [
      "summarizeAccountCardData initializes inventory totals and the inventory count map together",
      "summarizeAccountCardData accumulates inventory total, low-stock totals, and mapped counts in one for-of inventory loop",
      "summarizeAccountCardData keeps first mapped count per normalized MARD/COCO key for pattern summary",
      "pattern readiness, shortage, deducted, and bead totals come from summarizePatternsFromMap",
      "old account-card buildInventoryCountMap(data.inventory) second inventory pass is absent",
    ],
  },
  {
    id: "memoized-account-card-summaries",
    requirement: "Visible account list rows reuse memoized per-account card rows and precomputed search matches instead of scanning hidden accounts or rebuilding summaries during JSX rendering.",
    evidence: [
      "visibleAccountCards is a useMemo keyed by state, visibleAccounts, and lowStockTarget",
      "visibleAccountCards stores summarizeAccountCardData output, account data, hints, and status only for visible account ids",
      "active and delete account targets reuse accountById instead of repeated account array scans",
      "delete account impact copy is computed from the selected account data, not from the visible account-card window",
      "account rows read totalBeads, patternSummary, lowStock, and accountSummaryHint from precomputed visible account card rows",
      "buildFilteredAccountRows filters accounts and prepares searchMatchText before rendering",
      "account search stops before scanning pattern beads once account name and inventory matches fill the visible match summary",
      "account rows read searchMatchText from the precomputed account row",
    ],
  },
  {
    id: "render-scan-regression-removed",
    requirement: "The account card render path no longer performs inventory reduce, summarizePatterns, or summarizeLowStock work inline.",
    evidence: [
      "old accountData.inventory.reduce total snippet is absent",
      "old summarizePatterns(accountData.patterns, accountData.inventory) snippet is absent",
      "old summarizeLowStock(accountData.inventory, lowStockTarget) snippet and helper are absent",
    ],
  },
  {
    id: "account-list-windowing",
    requirement: "Long account lists render in expandable windows instead of mounting every filtered account row at once.",
    evidence: [
      "account list has initial and incremental visible-count constants",
      "visibleAccounts slices filteredAccounts by the effective visible count",
      "account JSX renders visibleAccountCards instead of filteredAccounts",
      "visibleAccountCards summarizes visibleAccounts instead of all state.accounts",
      "delete-account impact summary is computed from the selected delete target even if the account-card window changes",
      "show-more and collapse controls expose remaining account counts and share named disabled states",
      "Web UI tests cover account list expansion and collapse with more than the initial visible count",
    ],
  },
  {
    id: "pattern-verifier-updated",
    requirement: "The existing pattern summary verifier now pins account cards to the memoized account card row path.",
    evidence: [
      "verify-pattern-summary-performance expects visibleAccountCards fields",
      "verify-pattern-summary-performance rejects old per-account summary calls",
    ],
  },
  {
    id: "synchronous-account-window-reset",
    requirement: "Account search and active-account switches use the initial visible window during the reset render, avoiding one-frame over-mounting from a previously expanded account list.",
    evidence: [
      "accountWindowResetKey includes active account and normalized account search terms",
      "appliedAccountWindowResetKey tracks the last committed account window reset key",
      "effectiveVisibleAccountCount falls back to accountListInitialVisibleCount until the reset effect commits",
      "visibleAccounts slices by effectiveVisibleAccountCount instead of the stale requested visible count",
    ],
  },
];

assertIncludes(appSource, "const summarizeAccountCardData = (data: AccountData, lowStockTarget: number) => {", "account summary helper");
assertIncludes(appSource, "const inventoryCountMap = new Map<string, number>();", "account summary helper");
assertIncludes(appSource, "const inventorySummary = { totalBeads: 0, lowStockCount: 0, lowStockReplenish: 0 };", "account summary helper");
assertIncludes(appSource, "for (const item of data.inventory) {", "account summary helper");
assertIncludes(appSource, "inventorySummary.totalBeads += item.count;", "account summary helper");
assertIncludes(appSource, "inventorySummary.lowStockCount += 1;", "account summary helper");
assertIncludes(appSource, "inventorySummary.lowStockReplenish += Math.max(0, lowStockTarget - item.count);", "account summary helper");
assertIncludes(appSource, "const key = `${normalizeMardCode(item.mard)}::${normalizeCocoCode(item.coco)}`;", "account summary helper");
assertIncludes(appSource, "if (!inventoryCountMap.has(key))", "account summary helper");
assertIncludes(appSource, "inventoryCountMap.set(key, item.count);", "account summary helper");
assertIncludes(appSource, "const patternSummary = summarizePatternsFromMap(data.patterns, inventoryCountMap);", "account summary helper");
assertExcludes(appSource, "const inventoryCountMap = buildInventoryCountMap(data.inventory);", "account summary helper double inventory pass");
assertIncludes(appSource, "const visibleAccountCards = useMemo(() => {", "memoized account card rows");
assertIncludes(appSource, "return visibleAccounts.map(({ account, searchMatchText }) => {", "memoized account card rows");
assertIncludes(appSource, "const accountCardSummary = summarizeAccountCardData(accountData, lowStockTarget);", "memoized account card rows");
assertIncludes(appSource, "const accountLowStockSummaryHintText = accountLowStock.count", "memoized account card rows");
assertIncludes(appSource, "低库存 ${accountLowStock.count} 色，需补货 ${accountLowStock.replenish} 个", "memoized account card rows");
assertIncludes(appSource, "预警 ${accountLowStock.count} 色，无需补货", "memoized account card rows");
assertIncludes(appSource, "const accountSummaryHint = `${accountData.inventory.length} 色，${accountTotalBeads} 个库存", "memoized account card rows");
assertIncludes(appSource, "const accountMainBaseAccessibilityLabel = isActiveAccount ? `${account.name} 当前账号，重新选择` : `${account.name} 切换账号`;", "memoized account card rows");
assertIncludes(appSource, "const accountMainBusyActionText = busy === '整理账号' ? '整理中' : busy === '保存账号' ? '保存中' : '处理中';", "memoized account card rows");
assertIncludes(appSource, "const accountMainStatusText = isBusy ? accountMainBusyActionText : isActiveAccount ? '当前' : '';", "memoized account card rows");
assertIncludes(appSource, "const accountMainAccessibilityLabel = `${accountMainBaseAccessibilityLabel}${isBusy ? `，${accountMainBusyActionText}` : ''}，${accountSummaryHint}`;", "memoized account card rows");
assertIncludes(appSource, "const accountMainBaseAccessibilityHint = isActiveAccount\n        ? `会重新整理 ${account.name} 的账号摘要；该账号包含 ${accountSummaryHint}；不会切换账号或修改库存、图纸，完成或失败都会提示。`\n        : `会切换到 ${account.name}；该账号包含 ${accountSummaryHint}；不会合并或修改任何账号数据，完成或失败都会提示。`;", "memoized account card rows");
assertIncludes(appSource, "const accountMainAccessibilityHint = busyAccountActionAccessibilityHint(\n        accountMainBaseAccessibilityHint,\n        isActiveAccount ? '重新整理账号摘要' : '切换账号',\n      );", "memoized account card rows");
assertIncludes(appSource, "const accountMetaText = `${accountData.inventory.length} 色 · ${accountTotalBeads} 个 · ${accountData.patterns.length} 张图纸", "memoized account card rows");
assertIncludes(appSource, "const accountPatternMetaText = `可开工 ${accountPatternSummary.ready} 张 · 需补货 ${accountPatternSummary.shortage} 张 · 已扣减 ${accountPatternSummary.deducted} 张`;", "memoized account card rows");
assertIncludes(appSource, "const accountLowStockText = accountLowStock.count", "memoized account card rows");
assertIncludes(appSource, "const accountLowStockFillText = isBusy ? lowStockBatchFillBusyActionText : accountLowStock.replenish > 0 ? '补货' : '无需补货';", "memoized account card rows");
assertIncludes(appSource, "const accountRenameBusyActionText = busy === '检查账号' ? '检查中' : busy === '保存账号' ? '保存中' : '处理中';", "memoized account card rows");
assertIncludes(appSource, "const accountRenameActionText = isBusy ? accountRenameBusyActionText : '重命名';", "memoized account card rows");
assertIncludes(appSource, "const accountDeleteBusyActionText = busy === '整理删除' ? '整理中' : busy === '保存账号' ? '保存中' : '处理中';", "memoized account card rows");
assertIncludes(appSource, "const accountDeleteActionText = isBusy ? accountDeleteBusyActionText : isOnlyAccount ? '需保留' : '删除';", "memoized account card rows");
assertIncludes(appSource, "const accountRenameAccessibilityLabel = isBusy ? `${account.name} 重命名，${accountRenameBusyActionText}` : `${account.name} 重命名`;", "memoized account card rows");
assertIncludes(appSource, "const accountRenameAccessibilityHint = busyAccountActionAccessibilityHint(\n        `会进入 ${account.name} 的重命名编辑；该账号包含 ${accountSummaryHint}；保存前不会修改账号名称、库存或图纸，也不会切换账号或影响账号数据。`,\n        '进入账号重命名',\n      );", "memoized account card rows");
assertIncludes(appSource, "const accountDeleteAccessibilityLabel = isBusy\n        ? `${account.name} 删除，${accountDeleteBusyActionText}`\n        : isOnlyAccount\n          ? `${account.name} 删除，需保留`\n          : `${account.name} 删除`;", "memoized account card rows");
assertIncludes(appSource, "const accountDeleteBaseAccessibilityHint = isOnlyAccount\n        ? '至少保留一个账号，当前账号不能删除。'\n        : `会先打开 ${account.name} 删除确认；该账号包含 ${accountSummaryHint}；确认前不会删除账号、切换账号或修改库存、图纸、账号数据。`;", "memoized account card rows");
assertIncludes(appSource, "const accountDeleteAccessibilityHint = busyAccountActionAccessibilityHint(accountDeleteBaseAccessibilityHint, '打开账号删除确认');", "memoized account card rows");
assertIncludes(appSource, "searchMatchText,", "memoized account card rows");
assertIncludes(appSource, "accountMainAccessibilityLabel,", "memoized account card rows");
assertIncludes(appSource, "accountMainAccessibilityHint,", "memoized account card rows");
assertIncludes(appSource, "accountCardSummary,", "memoized account card rows");
assertIncludes(appSource, "accountMetaText,", "memoized account card rows");
assertIncludes(appSource, "accountPatternMetaText,", "memoized account card rows");
assertIncludes(appSource, "accountLowStockText,", "memoized account card rows");
assertIncludes(appSource, "isActiveAccount,", "memoized account card rows");
assertIncludes(appSource, "isOnlyAccount,", "memoized account card rows");
assertIncludes(appSource, "isAccountMainDisabled,", "memoized account card rows");
assertIncludes(appSource, "isAccountLowStockFillDisabled,", "memoized account card rows");
assertIncludes(appSource, "isAccountRenameDisabled,", "memoized account card rows");
assertIncludes(appSource, "isAccountDeleteDisabled,", "memoized account card rows");
assertIncludes(appSource, "accountRenameAccessibilityLabel,", "memoized account card rows");
assertIncludes(appSource, "accountRenameAccessibilityHint,", "memoized account card rows");
assertIncludes(appSource, "accountDeleteAccessibilityLabel,", "memoized account card rows");
assertIncludes(appSource, "accountDeleteAccessibilityHint,", "memoized account card rows");
assertIncludes(appSource, "}, [state, visibleAccounts, lowStockTarget, busy, isBusy]);", "memoized account card rows");
assertIncludes(appSource, "const accountById = useMemo(", "memoized account id map");
assertIncludes(appSource, "const buildAccountById = (accounts: AppState['accounts'] = []) =>", "memoized account id map");
assertIncludes(appSource, "const map = new Map<string, AppState['accounts'][number]>();", "memoized account id map");
assertIncludes(appSource, "for (const account of accounts) {", "memoized account id map");
assertIncludes(appSource, "() => buildAccountById(state?.accounts)", "memoized account id map");
assertIncludes(appSource, "const activeAccount = accountById.get(activeAccountId);", "memoized account id map");
assertIncludes(appSource, "const deleteAccountTarget = deleteAccountId ? accountById.get(deleteAccountId) ?? null : null;", "memoized account id map");
assertExcludes(appSource, "new Map((state?.accounts ?? []).map((account) => [account.id, account]))", "account id map intermediate array");
assertIncludes(appSource, "const formatAccountDeleteDataLossText = (", "delete account target summary");
assertIncludes(appSource, "const deleteAccountData = useMemo(() => {\n    if (!state || !deleteAccountTarget) {\n      return undefined;\n    }\n    return state.dataByAccount[deleteAccountTarget.id] ?? emptyAccountData();\n  }, [deleteAccountTarget, state]);", "delete account target summary");
assertIncludes(appSource, "const deleteAccountSummary = useMemo(\n    () => deleteAccountData ? summarizeAccountCardData(deleteAccountData, lowStockTarget) : undefined,\n    [deleteAccountData, lowStockTarget],\n  );", "delete account target summary");
assertIncludes(appSource, "const deleteAccountDataLossText = deleteAccountData && deleteAccountSummary\n    ? formatAccountDeleteDataLossText(deleteAccountData, deleteAccountSummary)\n    : '';", "delete account target summary");
assertIncludes(appSource, "const accountData = current.dataByAccount[account.id] ?? emptyAccountData();", "delete account request summary");
assertIncludes(appSource, "const accountSummary = summarizeAccountCardData(accountData, lowStockTarget);", "delete account request summary");
assertIncludes(appSource, "const deleteImpactText = formatAccountDeleteDataLossText(accountData, accountSummary);", "delete account request summary");
assertExcludes(appSource, "const deleteAccountCard = useMemo(", "delete account target visible-card dependency");
assertExcludes(appSource, "() => deleteAccountId ? visibleAccountCards.find((item) => item.account.id === deleteAccountId) : undefined,", "delete account target visible-card dependency");
assertExcludes(appSource, "const accountCard = visibleAccountCards.find((item) => item.account.id === account.id);", "delete account request visible-card dependency");
assertExcludes(appSource, "账号摘要尚未准备好，请刷新账号列表后重试。", "delete account request visible-card dependency");
assertIncludes(appSource, "const accountListInitialVisibleCount = 12;", "account list windowing");
assertIncludes(appSource, "const accountListVisibleBatchSize = 12;", "account list windowing");
assertIncludes(appSource, "const [visibleAccountCount, setVisibleAccountCount] = useState(accountListInitialVisibleCount);", "account list windowing");
assertIncludes(appSource, "const buildFilteredAccountRows = (", "precomputed account search rows");
assertIncludes(appSource, "const searchMatchText = hasSearch", "precomputed account search rows");
assertIncludes(appSource, "if (hasSearch && !searchMatchText) {", "precomputed account search rows");
assertIncludes(appSource, "if (matches.length < 2) {\n    const matchedPatternName = normalizedNameSearch", "bounded account search pattern-name scan");
assertIncludes(appSource, "if (matches.length < 2 && (normalizedMardSearch || normalizedCocoSearch)) {\n    for (const pattern of accountData.patterns) {", "bounded account search pattern-color scan");
assertIncludes(appSource, "matches.push(`图纸用色 ${displayCode(matchedPatternBead.mard, matchedPatternBead.coco)} · ${pattern.name}`);", "account search pattern-color match source");
assertIncludes(appSource, "const filteredAccounts = useMemo(", "precomputed account search rows");
assertIncludes(appSource, "() => buildFilteredAccountRows(", "precomputed account search rows");
assertIncludes(appSource, "setVisibleAccountCount(accountListInitialVisibleCount);", "account list windowing");
assertIncludes(appSource, "const visibleAccounts = useMemo(", "account list windowing");
assertIncludes(appSource, "() => filteredAccounts.slice(0, effectiveVisibleAccountCount)", "account list windowing");
assertIncludes(appSource, "const hiddenFilteredAccountCount = Math.max(0, filteredAccounts.length - visibleAccounts.length);", "account list windowing");
assertIncludes(appSource, "const hasHiddenAccountRows = hiddenFilteredAccountCount > 0;", "account list windowing");
assertIncludes(appSource, "const isAccountListExpanded = visibleAccounts.length > accountListInitialVisibleCount;", "account list windowing");
assertExcludes(appSource, "canShowMoreAccounts", "account list window state naming");
assertExcludes(appSource, "canCollapseAccounts", "account list window state naming");
assertIncludes(appSource, "const isShowMoreAccountsDisabled = isBusy;", "account list windowing disabled states");
assertIncludes(appSource, "const isCollapseAccountsDisabled = isBusy;", "account list windowing disabled states");
assertIncludes(appSource, "const accountSearchClearActionText = hasAccountSearch ? '清空' : '无内容';", "empty account clear action labels");
assertIncludes(appSource, "const hasAccountNameInput = Boolean(trimmedAccountName);", "precomputed account name input");
assertIncludes(appSource, "const isAccountNameClearDisabled = !hasAccountNameInput || isBusy;", "precomputed account name input");
assertIncludes(appSource, "const isDuplicateAccountNameDraft = accountNameExists(state?.accounts, trimmedAccountName);", "precomputed account name input");
assertIncludes(appSource, "const isAccountCreateDisabled = !hasAccountNameInput || isDuplicateAccountNameDraft || isBusy;", "precomputed account name input");
assertIncludes(appSource, "const accountNameClearActionText = hasAccountNameInput ? '清空' : '无内容';", "empty account clear action labels");
assertIncludes(appSource, "const accountCreateBusyActionText = busy === '检查账号' ? '检查中' : '保存中';", "empty account clear action labels");
assertIncludes(appSource, "const accountCreateActionText = isBusy ? accountCreateBusyActionText : isDuplicateAccountNameDraft ? '名称重复' : hasAccountNameInput ? '创建并切换' : '待名称';", "empty account clear action labels");
assertIncludes(appSource, "const showMoreAccountsText = `显示更多 ${Math.min(accountListVisibleBatchSize, hiddenFilteredAccountCount)} 个`;", "account list show-more label");
assertIncludes(appSource, "const collapseAccountsText = `收起到 ${accountListInitialVisibleCount} 个`;", "account list collapse label");
assertIncludes(appSource, "const showMoreAccountsActionText = showMoreAccountsText;", "account list keeps range action labels");
assertIncludes(appSource, "const collapseAccountsActionText = collapseAccountsText;", "account list keeps range action labels");
assertIncludes(appSource, "const collapseAccountsAccessibilityLabel = `收起账号列表，当前显示 ${visibleAccounts.length} 个，收起到 ${accountListInitialVisibleCount} 个`;", "account list collapse accessibility label");
assertIncludes(appSource, "const showMoreAccountsAccessibilityHint = busyListRangeAccessibilityHint('只展开当前账号列表显示范围，不会切换当前账号、重命名、删除账号或修改库存、图纸数据。', '账号列表');", "account list accessibility hints");
assertIncludes(appSource, "const collapseAccountsAccessibilityHint = busyListRangeAccessibilityHint('只收起当前账号列表显示范围，不会切换当前账号、重命名、删除账号或修改库存、图纸数据。', '账号列表');", "account list accessibility hints");
assertIncludes(appSource, "const nextVisibleCount = Math.min(filteredAccounts.length, visibleAccounts.length + accountListVisibleBatchSize);", "account list windowing");
assertIncludes(appSource, "notifyWindowedListRangeChange('账号列表已展开', visibleAccounts.length, nextVisibleCount, filteredAccounts.length, '个账号', '只调整账号列表显示范围，当前账号未切换，账号列表、库存和图纸数据均未改变。');", "account list windowing");
assertIncludes(appSource, "const collapseAccountList = () => {", "account list windowing");
assertIncludes(appSource, "notifyWindowedListRangeChange('账号列表已收起', visibleAccounts.length, accountListInitialVisibleCount, filteredAccounts.length, '个账号', '只调整账号列表显示范围，当前账号未切换，账号列表、库存和图纸数据均未改变。');", "account list windowing");
assertIncludes(appSource, "const getEffectiveWindowedVisibleCount = (requestedCount: number, initialCount: number, activeKey: string, resetKey: string) =>", "synchronous account window reset");
assertIncludes(appSource, "const accountWindowResetKey = [", "synchronous account window reset");
assertIncludes(appSource, "const [appliedAccountWindowResetKey, setAppliedAccountWindowResetKey] = useState(accountWindowResetKey);", "synchronous account window reset");
assertIncludes(appSource, "setAppliedAccountWindowResetKey(accountWindowResetKey);", "synchronous account window reset");
assertIncludes(appSource, "const effectiveVisibleAccountCount = getEffectiveWindowedVisibleCount(", "synchronous account window reset");
assertIncludes(appSource, "appliedAccountWindowResetKey,", "synchronous account window reset");
assertIncludes(appSource, "accountWindowResetKey,", "synchronous account window reset");
assertIncludes(appSource, "() => filteredAccounts.slice(0, effectiveVisibleAccountCount)", "synchronous account window reset");
assertExcludes(appSource, "() => filteredAccounts.slice(0, visibleAccountCount)", "stale account window reset render");
assertIncludes(appSource, "{visibleAccountCards.map(({", "account list windowing");
assertIncludes(appSource, "accessibilityLabel=\"当前账号列表显示控制\"", "account list windowing");
assertIncludes(appSource, "const accountWindowSummaryText = formatWindowedListSummaryText(", "account list windowing");
assertIncludes(appSource, "const showMoreAccountsAccessibilityLabel = `显示更多账号，剩余 ${hiddenFilteredAccountCount} 个`;", "account list windowing");
assertIncludes(appSource, "const collapseAccountsAccessibilityLabel = `收起账号列表，当前显示 ${visibleAccounts.length} 个，收起到 ${accountListInitialVisibleCount} 个`;", "account list windowing");
assertIncludes(appSource, "const showMoreAccountsBusyAccessibilityLabel = isBusy ? `${showMoreAccountsAccessibilityLabel}，处理中` : showMoreAccountsAccessibilityLabel;", "account list busy accessibility label");
assertIncludes(appSource, "const collapseAccountsBusyAccessibilityLabel = isBusy ? `${collapseAccountsAccessibilityLabel}，处理中` : collapseAccountsAccessibilityLabel;", "account list busy accessibility label");
assertIncludes(appSource, "{accountWindowSummaryText}", "account list windowing");
assertIncludes(appSource, "{hasHiddenAccountRows ? (", "account list windowing");
assertIncludes(appSource, "accessibilityLabel={showMoreAccountsBusyAccessibilityLabel}", "account list windowing");
assertIncludes(appSource, "accessibilityHint={showMoreAccountsAccessibilityHint}", "account list accessibility hints");
assertIncludes(appSource, "{showMoreAccountsActionText}", "account list show-more label");
assertIncludes(appSource, "{isAccountListExpanded ? (", "account list windowing");
assertIncludes(appSource, "accessibilityLabel={collapseAccountsBusyAccessibilityLabel}", "account list windowing");
assertIncludes(appSource, "accessibilityHint={collapseAccountsAccessibilityHint}", "account list accessibility hints");
assertIncludes(appSource, "{collapseAccountsActionText}", "account list collapse label");
assertIncludes(appSource, "pressed && !isShowMoreAccountsDisabled && styles.compactSecondaryButtonPressed", "account list windowing disabled states");
assertIncludes(appSource, "disabled={isShowMoreAccountsDisabled}", "account list windowing disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isShowMoreAccountsDisabled, busy: isBusy }}", "account list windowing disabled states");
assertIncludes(appSource, "pressed && !isCollapseAccountsDisabled && styles.compactSecondaryButtonPressed", "account list windowing disabled states");
assertIncludes(appSource, "disabled={isCollapseAccountsDisabled}", "account list windowing disabled states");
assertIncludes(appSource, "accessibilityState={{ disabled: isCollapseAccountsDisabled, busy: isBusy }}", "account list windowing disabled states");
assertIncludes(appSource, "isShowMoreAccountsDisabled && styles.disabledButtonText", "account list windowing disabled states");
assertIncludes(appSource, "isCollapseAccountsDisabled && styles.disabledButtonText", "account list windowing disabled states");
assertIncludes(appSource, "{accountSearchClearActionText}", "empty account clear action labels");
assertIncludes(appSource, "{accountNameClearActionText}", "empty account clear action labels");
assertIncludes(appSource, "searchMatchText: accountSearchMatchText,", "precomputed account search rows");
assertIncludes(appSource, "const rows: Array<{ account: AppState['accounts'][number]; searchMatchText: string }> = [];", "single-pass account filter rows");
assertIncludes(appSource, "for (const account of state.accounts) {", "single-pass account filter rows");
assertIncludes(appSource, "rows.push({ account, searchMatchText });", "single-pass account filter rows");
assertIncludes(appSource, "return rows;", "single-pass account filter rows");
assertIncludes(appSource, "const describeAccountSearchMatch = (\n  accountName: string,\n  accountData: AccountData,\n  normalizedNameSearch: string,", "normalized account search match input");
assertIncludes(appSource, "const hasSearch = Boolean(normalizedNameSearch || normalizedMardSearch || normalizedCocoSearch);\n  if (!hasSearch) {\n    return '';\n  }", "normalized account search match guard");
assertIncludes(appSource, "accountTotalBeads,", "account row summary reuse");
assertIncludes(appSource, "accountPatternSummary,", "account row summary reuse");
assertIncludes(appSource, "accountLowStock,", "account row summary reuse");
assertIncludes(appSource, "accountSummaryHint,", "account row summary reuse");
assertIncludes(appSource, "accountMainAccessibilityLabel,", "account row summary reuse");
assertIncludes(appSource, "accountMainAccessibilityHint,", "account row summary reuse");
assertIncludes(appSource, "accountMetaText,", "account row summary reuse");
assertIncludes(appSource, "accountPatternMetaText,", "account row summary reuse");
assertIncludes(appSource, "accountLowStockText,", "account row summary reuse");
assertIncludes(appSource, "isAccountMainDisabled,", "account row summary reuse");
assertIncludes(appSource, "isAccountLowStockFillDisabled,", "account row summary reuse");
assertIncludes(appSource, "isAccountRenameDisabled,", "account row summary reuse");
assertIncludes(appSource, "isAccountDeleteDisabled,", "account row summary reuse");
assertIncludes(appSource, "accessibilityLabel={accountMainAccessibilityLabel}", "account row summary reuse");
assertIncludes(appSource, "accessibilityHint={accountMainAccessibilityHint}", "account row summary reuse");
assertIncludes(appSource, "accessibilityHint={accountRenameAccessibilityHint}", "account row summary reuse");
assertIncludes(appSource, "accessibilityHint={accountDeleteAccessibilityHint}", "account row summary reuse");
assertIncludes(appSource, "{accountMetaText}", "account row summary reuse");
assertIncludes(appSource, "{accountPatternMetaText}", "account row summary reuse");
assertIncludes(appSource, "{accountLowStockText}", "account row summary reuse");
assertIncludes(appSource, "const trimmedEditingAccountName = editingAccountName.trim();", "precomputed rename account input");
assertIncludes(appSource, "const hasEditingAccountNameInput = Boolean(trimmedEditingAccountName);", "precomputed rename account input");
assertIncludes(appSource, "const nextName = trimmedAccountName;", "precomputed account name input");
assertIncludes(appSource, "const nextName = trimmedEditingAccountName;", "precomputed rename account input");
assertIncludes(appSource, "const isRenameClearDisabled = !hasEditingAccountNameInput || isBusy;", "precomputed rename account input");
assertIncludes(appSource, "const isRenameAccountNameUnchanged = Boolean(\n    editingAccount && trimmedEditingAccountName && editingAccount.name.trim() === trimmedEditingAccountName,\n  );", "precomputed rename account input");
assertIncludes(appSource, "const isDuplicateRenameAccountNameDraft = accountNameExists(state?.accounts, trimmedEditingAccountName, editingAccountId ?? '');", "precomputed rename account input");
assertIncludes(appSource, "const isRenameSaveBlockedByValidation = !hasEditingAccountNameInput || isRenameAccountNameUnchanged || isDuplicateRenameAccountNameDraft;", "precomputed rename account input");
assertIncludes(appSource, "const isRenameSaveDisabled = isRenameSaveBlockedByValidation || isBusy;", "precomputed rename account input");
assertIncludes(appSource, "const renameClearActionText = hasEditingAccountNameInput ? '清空' : '无内容';", "empty account clear action labels");
assertIncludes(appSource, "const renameSaveBusyActionText = busy === '检查账号' ? '检查中' : '保存中';", "empty account clear action labels");
assertIncludes(appSource, "const renameSaveActionText = isBusy\n                ? renameSaveBusyActionText\n                : isDuplicateRenameAccountNameDraft\n                  ? '名称重复'", "empty account clear action labels");
assertExcludes(appSource, "const nextName = editingAccountName.trim();", "repeated rename account trim");
assertExcludes(appSource, "const isAccountCreateDisabled = isAccountNameClearDisabled;", "coupled account create disabled states");
assertExcludes(appSource, "const isAccountCreateDisabled = !trimmedAccountName || isBusy;", "raw account create disabled state");
assertExcludes(appSource, "const isRenameClearDisabled = !trimmedEditingAccountName || isBusy;", "raw rename clear disabled state");
assertExcludes(appSource, "const isRenameClearDisabled = !editingAccountName.trim() || isBusy;", "repeated rename account trim");
assertExcludes(appSource, "const isRenameSaveDisabled = isRenameClearDisabled;", "coupled rename disabled states");
assertExcludes(appSource, "const isRenameSaveDisabled = !trimmedEditingAccountName || isBusy;", "raw rename save disabled state");
assertExcludes(appSource, "const isRenameSaveDisabled = !editingAccountName.trim() || isBusy;", "repeated rename account trim");
assertExcludes(appSource, "const renameClearActionText = trimmedEditingAccountName ? isBusy ? '处理中' : '清空' : '无内容';", "raw rename clear action label");
assertExcludes(appSource, "const renameClearActionText = editingAccountName.trim() ? isBusy ? '处理中' : '清空' : '无内容';", "repeated rename account trim");
assertExcludes(appSource, "const renameSaveActionText = isBusy ? '保存中' : trimmedEditingAccountName ? '保存' : '待名称';", "raw rename save action label");
assertExcludes(appSource, "const renameSaveActionText = isBusy ? '保存中' : editingAccountName.trim() ? '保存' : '待名称';", "repeated rename account trim");
assertIncludes(appSource, "{renameClearActionText}", "empty account clear action labels");
assertExcludes(appSource, "const summarizeLowStock = (inventory: AccountData['inventory'], lowStockTarget: number)", "old low-stock helper");
assertExcludes(appSource, "const accountTotalBeads = accountData.inventory.reduce((sum, item) => sum + item.count, 0);", "account render inventory total scan");
assertExcludes(appSource, "const accountPatternSummary = summarizePatterns(accountData.patterns, accountData.inventory);", "account render pattern summary scan");
assertExcludes(appSource, "const accountLowStock = summarizeLowStock(accountData.inventory, lowStockTarget);", "account render low-stock scan");
assertExcludes(appSource, "const accountCardSummary = accountCardSummaries.get(account.id);", "account render summary map lookup");
assertExcludes(appSource, "const accountLowStock = accountCardSummary.lowStock;\n              const accountSummaryHint = `${accountData.inventory.length} 色，${accountTotalBeads} 个库存", "account render hint build");
assertExcludes(appSource, "accessibilityLabel={`${isActiveAccount ? `${account.name} 当前账号，重新选择` : `${account.name} 切换账号`}，${accountSummaryHint}`}", "account render accessibility label build");
assertExcludes(accountCardRenderSource, "低库存 ${accountLowStock.count} 色 · 补到 ${lowStockTarget} 个还需 ${accountLowStock.replenish} 个", "account render low-stock text build");
assertExcludes(appSource, "const activeAccount = state?.accounts.find((account) => account.id === activeAccountId);", "old active account lookup");
assertExcludes(appSource, "const deleteAccountTarget = state?.accounts.find((account) => account.id === deleteAccountId) ?? null;", "old delete account lookup");
assertExcludes(appSource, "state.accounts.forEach((account) => {\n      summaries.set(account.id, summarizeAccountCardData(state.dataByAccount[account.id] ?? emptyAccountData(), lowStockTarget));\n    });", "all account summary precompute");
assertExcludes(appSource, "const filteredAccounts = useMemo(\n    () => state?.accounts.filter((account) => {", "old account filter scan");
assertExcludes(appSource, "return state.accounts\n    .map((account) => {", "account filter intermediate map");
assertExcludes(appSource, ".filter((item): item is { account: AppState['accounts'][number]; searchMatchText: string } => Boolean(item));", "account filter intermediate null rows");
assertExcludes(appSource, "const accountSearchMatchText = hasAccountSearch\n                ? describeAccountSearchMatch(", "account render search scan");
assertExcludes(appSource, "searchTerm: string,\n  normalizedNameSearch: string,\n  normalizedMardSearch: string,\n  normalizedCocoSearch: string,\n) => {\n  if (!searchTerm.trim())", "repeated account search trim");
assertExcludes(appSource, "buildFilteredAccountRows(\n      state,\n      accountSearchTerm,", "raw account search hot-path parameter");
assertExcludes(appSource, "[state, accountSearchTerm, normalizedAccountNameSearch, normalizedAccountMardSearch, normalizedAccountCocoSearch]", "raw account search memo dependency");
assertExcludes(appSource, "{filteredAccounts.map((accountRow) => {", "account list full render");
assertIncludes(patternSummaryVerifierSource, "const visibleAccountCards = useMemo(() => {", "pattern summary verifier account path");
assertIncludes(patternSummaryVerifierSource, "const accountSummaryHint = `${accountData.inventory.length} 色，${accountTotalBeads} 个库存", "pattern summary verifier account path");
assertIncludes(patternSummaryVerifierSource, "{visibleAccountCards.map(({", "pattern summary verifier account path");
assertIncludes(patternSummaryVerifierSource, "accountPatternSummary,", "pattern summary verifier account path");
assertIncludes(patternSummaryVerifierSource, "accountLowStock,", "pattern summary verifier account path");
assertIncludes(patternSummaryVerifierSource, "accountTotalBeads,", "pattern summary verifier account path");
assertIncludes(patternSummaryVerifierSource, "const accountPatternSummary = summarizePatterns(accountData.patterns, accountData.inventory);", "pattern summary verifier old path guard");
assertIncludes(patternSummaryVerifierSource, "const accountLowStock = summarizeLowStock(accountData.inventory, lowStockTarget);", "pattern summary verifier old path guard");
assertIncludes(webTestSource, 'await expect(accountDisplayControls).toContainText("已显示 12 / 14 个账号");', "web account windowing coverage");
assertIncludes(webTestSource, 'await expect(page.getByRole("button", { name: "显示更多账号，剩余 2 个" })).toContainText("显示更多 2 个");', "web account windowing coverage");
assertIncludes(webTestSource, 'await expect(showMoreAccountsButton).toContainText("显示更多 3 个");', "web account windowing coverage");
assertIncludes(webTestSource, "await showMoreAccountsButton.click();", "web account windowing coverage");
assertIncludes(webTestSource, 'await expect(operationNotice(page)).toContainText("账号列表已展开");', "web account windowing coverage");
assertIncludes(webTestSource, 'await expect(currentAccountList.getByText("窗口账号14", { exact: true })).toBeVisible();', "web account windowing coverage");
assertIncludes(webTestSource, 'await expect(collapseAccountsButton).toContainText("收起到 12 个");', "web account windowing coverage");
assertIncludes(webTestSource, "await collapseAccountsButton.click();", "web account windowing coverage");
assertIncludes(webTestSource, 'await expect(operationNotice(page)).toContainText("账号列表已收起");', "web account windowing coverage");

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
assert.equal(completionBoundary.isCompletionEvidence, false, "account summary performance report must not be completion evidence");
assert.equal(completionBoundary.staticSourceContractOnly, true, "account summary performance report must identify static source scope");
assert.equal(completionBoundary.executesNativeRuntime, false, "account summary performance report must not execute native runtime flows");
assert.equal(completionBoundary.executesNativeManualCases, false, "account summary performance report must not execute native/manual cases");
assert.equal(completionBoundary.collectsNativeEvidence, false, "account summary performance report must not collect native evidence");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "account summary performance report must not create or apply completed candidates",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "account summary performance report must not edit live manual results");
assert.equal(completionBoundary.measuresNativeFrameTiming, false, "account summary performance report must not measure native frame timing");
assert.equal(
  completionBoundary.observesRealDeviceResponsiveness,
  false,
  "account summary performance report must not observe real-device responsiveness",
);
assert.equal(
  completionBoundary.replacesRealDeviceResponsiveness,
  false,
  "account summary performance report must not replace real-device responsiveness evidence",
);
assert.equal(completionBoundary.requiresRealNativeManualEvidence, true, "account summary performance report must require native/manual evidence");
assert.equal(completionBoundary.requiresZeroBlockerCompletionAudit, true, "account summary performance report must require final audit clearance");

mkdirSync(ARTIFACT_DIR, { recursive: true });
let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  checks,
  checkedSnippetCount: 135,
  completionBoundary,
  limitation:
    "This is a static source-contract verifier for account card summary reuse. It does not measure native frame timing or replace real-device responsiveness observation.",
};
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Account summary performance verification passed: ${checks.length} checks.`);
