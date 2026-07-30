import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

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
  "App.tsx",
  "scripts/verify-pattern-summary-performance.ts",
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

const assertIncludes = (source: string, snippet: string, label: string) => {
  assert(source.includes(snippet), `${label} is missing snippet: ${snippet}`);
};
const assertExcludes = (source: string, snippet: string, label: string) => {
  assert(!source.includes(snippet), `${label} must not contain snippet: ${snippet}`);
};

const checks: Check[] = [
  {
    id: "single-account-card-summary-helper",
    requirement: "Account card inventory totals, low-stock totals, and pattern readiness are computed by one shared summary helper.",
    evidence: [
      "summarizeAccountCardData accumulates inventory total and low-stock totals together",
      "summarizeAccountCardData builds one inventory count map for pattern summary",
      "pattern readiness, shortage, deducted, and bead totals come from summarizePatternsFromMap",
    ],
  },
  {
    id: "memoized-account-card-summaries",
    requirement: "Account list rows reuse memoized per-account summaries and precomputed search matches instead of scanning each account during JSX rendering.",
    evidence: [
      "accountCardSummaries is a useMemo keyed by state and lowStockTarget",
      "accountCardSummaries stores summarizeAccountCardData output by account id",
      "active and delete account targets reuse accountById instead of repeated account array scans",
      "account rows read totalBeads, patternSummary, and lowStock from accountCardSummary",
      "buildFilteredAccountRows filters accounts and prepares searchMatchText before rendering",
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
    id: "pattern-verifier-updated",
    requirement: "The existing pattern summary verifier now pins account cards to the memoized account summary path.",
    evidence: [
      "verify-pattern-summary-performance expects accountCardSummary fields",
      "verify-pattern-summary-performance rejects old per-account summary calls",
    ],
  },
];

assertIncludes(appSource, "const summarizeAccountCardData = (data: AccountData, lowStockTarget: number) => {", "account summary helper");
assertIncludes(appSource, "summary.totalBeads += item.count;", "account summary helper");
assertIncludes(appSource, "summary.lowStockCount += 1;", "account summary helper");
assertIncludes(appSource, "summary.lowStockReplenish += Math.max(0, lowStockTarget - item.count);", "account summary helper");
assertIncludes(appSource, "const inventoryCountMap = buildInventoryCountMap(data.inventory);", "account summary helper");
assertIncludes(appSource, "const patternSummary = summarizePatternsFromMap(data.patterns, inventoryCountMap);", "account summary helper");
assertIncludes(appSource, "const accountCardSummaries = useMemo(() => {", "memoized account summaries");
assertIncludes(appSource, "const summaries = new Map<string, ReturnType<typeof summarizeAccountCardData>>();", "memoized account summaries");
assertIncludes(appSource, "summaries.set(account.id, summarizeAccountCardData(state.dataByAccount[account.id] ?? emptyAccountData(), lowStockTarget));", "memoized account summaries");
assertIncludes(appSource, "}, [state, lowStockTarget]);", "memoized account summaries");
assertIncludes(appSource, "const accountById = useMemo(", "memoized account id map");
assertIncludes(appSource, "() => new Map((state?.accounts ?? []).map((account) => [account.id, account]))", "memoized account id map");
assertIncludes(appSource, "const activeAccount = accountById.get(activeAccountId);", "memoized account id map");
assertIncludes(appSource, "const deleteAccountTarget = deleteAccountId ? accountById.get(deleteAccountId) ?? null : null;", "memoized account id map");
assertIncludes(appSource, "const buildFilteredAccountRows = (", "precomputed account search rows");
assertIncludes(appSource, "const searchMatchText = hasSearch", "precomputed account search rows");
assertIncludes(appSource, "if (hasSearch && !searchMatchText) {", "precomputed account search rows");
assertIncludes(appSource, "const filteredAccounts = useMemo(", "precomputed account search rows");
assertIncludes(appSource, "() => buildFilteredAccountRows(", "precomputed account search rows");
assertIncludes(appSource, "const { account, searchMatchText: accountSearchMatchText } = accountRow;", "precomputed account search rows");
assertIncludes(appSource, "const accountCardSummary = accountCardSummaries.get(account.id);", "account row summary reuse");
assertIncludes(appSource, "if (!accountCardSummary) {\n                return null;\n              }", "account row summary reuse");
assertIncludes(appSource, "const accountTotalBeads = accountCardSummary.totalBeads;", "account row summary reuse");
assertIncludes(appSource, "const accountPatternSummary = accountCardSummary.patternSummary;", "account row summary reuse");
assertIncludes(appSource, "const accountLowStock = accountCardSummary.lowStock;", "account row summary reuse");
assertExcludes(appSource, "const summarizeLowStock = (inventory: AccountData['inventory'], lowStockTarget: number)", "old low-stock helper");
assertExcludes(appSource, "const accountTotalBeads = accountData.inventory.reduce((sum, item) => sum + item.count, 0);", "account render inventory total scan");
assertExcludes(appSource, "const accountPatternSummary = summarizePatterns(accountData.patterns, accountData.inventory);", "account render pattern summary scan");
assertExcludes(appSource, "const accountLowStock = summarizeLowStock(accountData.inventory, lowStockTarget);", "account render low-stock scan");
assertExcludes(appSource, "const activeAccount = state?.accounts.find((account) => account.id === activeAccountId);", "old active account lookup");
assertExcludes(appSource, "const deleteAccountTarget = state?.accounts.find((account) => account.id === deleteAccountId) ?? null;", "old delete account lookup");
assertExcludes(appSource, "const filteredAccounts = useMemo(\n    () => state?.accounts.filter((account) => {", "old account filter scan");
assertExcludes(appSource, "const accountSearchMatchText = hasAccountSearch\n                ? describeAccountSearchMatch(", "account render search scan");
assertIncludes(patternSummaryVerifierSource, "const accountCardSummary = accountCardSummaries.get(account.id);", "pattern summary verifier account path");
assertIncludes(patternSummaryVerifierSource, "const accountPatternSummary = accountCardSummary.patternSummary;", "pattern summary verifier account path");
assertIncludes(patternSummaryVerifierSource, "const accountLowStock = accountCardSummary.lowStock;", "pattern summary verifier account path");
assertIncludes(patternSummaryVerifierSource, "const accountTotalBeads = accountCardSummary.totalBeads;", "pattern summary verifier account path");
assertIncludes(patternSummaryVerifierSource, "const accountPatternSummary = summarizePatterns(accountData.patterns, accountData.inventory);", "pattern summary verifier old path guard");
assertIncludes(patternSummaryVerifierSource, "const accountLowStock = summarizeLowStock(accountData.inventory, lowStockTarget);", "pattern summary verifier old path guard");

mkdirSync(ARTIFACT_DIR, { recursive: true });
const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  checks,
  checkedSnippetCount: 38,
  limitation:
    "This is a static source-contract verifier for account card summary reuse. It does not measure native frame timing or replace real-device responsiveness observation.",
};
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Account summary performance verification passed: ${checks.length} checks.`);
