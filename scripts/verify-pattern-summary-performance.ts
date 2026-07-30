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
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "pattern-summary-performance-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-pattern-summary-performance.ts",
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
    requirement: "Ready, shortage, deducted, and bead-total counts are derived in one pattern pass.",
    evidence: [
      "summarizePatterns builds the inventory map once",
      "summarizePatterns uses patterns.reduce",
      "summarizePatterns increments ready, shortage, deducted, and beadTotal together",
    ],
  },
  {
    id: "active-account-summary-reuse",
    requirement: "The always-visible header uses summarizePatterns instead of repeated patternMatchesFilter passes.",
    evidence: [
      "activePatternSummary is memoized from summarizePatterns",
      "active ready, shortage, deducted, and bead totals read from activePatternSummary",
      "old active ready/shortage/deducted filter useMemo snippets are absent",
    ],
  },
  {
    id: "account-list-summary-reuse",
    requirement: "Account cards use the same summary helper for their visible and accessibility summaries.",
    evidence: [
      "accountPatternSummary is computed once per account card",
      "account visible metadata reads beadTotal, ready, shortage, and deducted from accountPatternSummary",
      "old per-account patternMatchesFilter count variables are absent",
    ],
  },
  {
    id: "behavior-pinned-by-web-tests",
    requirement: "Existing Web UI tests still pin the affected visible account and pattern-count text.",
    evidence: [
      "web tests assert current account overview ready/shortage/deducted counts",
      "web tests assert account card ready/shortage/deducted counts",
      "web tests assert post-deduct account card counts",
    ],
  },
];

assertIncludes(appSource, "const buildInventoryCountMap = (inventory: AccountData['inventory']) =>", "inventory count map");
assertIncludes(appSource, "inventory.reduce<Map<string, number>>", "inventory count map");
assertIncludes(appSource, "if (!map.has(key))", "inventory count map keeps first matching inventory row");
assertIncludes(appSource, "const getMappedInventoryCount = (inventoryMap: Map<string, number>", "mapped inventory lookup");
assertIncludes(appSource, "const hasPatternShortageFromMap = (inventoryMap: Map<string, number>, pattern: Pattern) =>", "mapped shortage check");
assertIncludes(appSource, "const summarizePatterns = (patterns: Pattern[], inventory: AccountData['inventory']) =>", "pattern summary helper");
assertIncludes(appSource, "const inventoryMap = buildInventoryCountMap(inventory);", "pattern summary helper");
assertIncludes(appSource, "return patterns.reduce(", "pattern summary helper");
assertIncludes(appSource, "summary.beadTotal += totalPatternBeads(pattern);", "pattern summary helper");
assertIncludes(appSource, "summary.deducted += 1;", "pattern summary helper");
assertIncludes(appSource, "summary.shortage += 1;", "pattern summary helper");
assertIncludes(appSource, "summary.ready += 1;", "pattern summary helper");
assertIncludes(appSource, "const activePatternSummary = useMemo(", "active pattern summary");
assertIncludes(appSource, "() => summarizePatterns(activeData.patterns, activeData.inventory)", "active pattern summary");
assertIncludes(appSource, "const activePatternBeadTotal = activePatternSummary.beadTotal;", "active pattern summary");
assertIncludes(appSource, "const activeReadyPatternCount = activePatternSummary.ready;", "active pattern summary");
assertIncludes(appSource, "const activeShortagePatternCount = activePatternSummary.shortage;", "active pattern summary");
assertIncludes(appSource, "const activeDeductedPatternCount = activePatternSummary.deducted;", "active pattern summary");
assertExcludes(appSource, "const activeReadyPatternCount = useMemo(\n    () => activeData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'ready'", "active pattern summary");
assertExcludes(appSource, "const activeShortagePatternCount = useMemo(\n    () => activeData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'shortage'", "active pattern summary");
assertExcludes(appSource, "const activeDeductedPatternCount = useMemo(\n    () => activeData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'deducted'", "active pattern summary");
assertIncludes(appSource, "const accountPatternSummary = summarizePatterns(accountData.patterns, accountData.inventory);", "account list summary");
assertIncludes(appSource, "图纸用量 ${accountPatternSummary.beadTotal} 个", "account list summary");
assertIncludes(appSource, "可开工 ${accountPatternSummary.ready} 张，需补货 ${accountPatternSummary.shortage} 张，已扣减 ${accountPatternSummary.deducted} 张", "account accessibility summary");
assertIncludes(appSource, "可开工 {accountPatternSummary.ready} 张 · 需补货 {accountPatternSummary.shortage} 张 · 已扣减 {accountPatternSummary.deducted} 张", "account visible summary");
assertExcludes(appSource, "const accountReadyPatternCount = accountData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'ready'", "account list summary");
assertExcludes(appSource, "const accountShortagePatternCount = accountData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'shortage'", "account list summary");
assertExcludes(appSource, "const accountDeductedPatternCount = accountData.patterns.filter((pattern) => patternMatchesFilter(pattern, 'deducted'", "account list summary");
assertIncludes(webTestSource, 'await expect(headerOverview).toContainText("可开工 0 张 / 需补货 1 张");', "web behavior coverage");
assertIncludes(webTestSource, 'await expect(page.getByText("可开工 0 张 · 需补货 1 张 · 已扣减 0 张", { exact: true })).toBeVisible();', "web behavior coverage");
assertIncludes(webTestSource, 'await expect(page.getByText("可开工 0 张 · 需补货 1 张 · 已扣减 1 张", { exact: true })).toBeVisible();', "web behavior coverage");

mkdirSync(ARTIFACT_DIR, { recursive: true });
const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  checks,
  checkedSnippetCount: 31,
  limitation:
    "This is a static source-contract verifier for always-visible pattern summary work. It does not measure native frame timing or replace real-device responsiveness observation.",
};
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Pattern summary performance verification passed: ${checks.length} checks.`);
