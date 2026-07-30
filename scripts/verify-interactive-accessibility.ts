import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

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

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "interactive-accessibility-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-interactive-accessibility.ts",
  "App.tsx",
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
  if (!label) {
    issues.push(`${line} Pressable is missing an accessibilityLabel`);
  }
  if (!block.includes('accessibilityRole="button"')) {
    issues.push(`${line} Pressable is missing accessibilityRole="button"`);
  }
  const disabledCondition = extractBracedExpression(block, "disabled={");
  if (disabledCondition) {
    checkedDisabledPressables.push({
      line,
      label,
      disabledCondition: disabledCondition.replace(/\s+/g, " "),
    });
    if (!/accessibilityState=\{\{[\s\S]*?disabled:/u.test(block)) {
      issues.push(`${line} Pressable with disabled={${disabledCondition}} is missing accessibilityState.disabled`);
    }
  } else {
    const isColorSuggestionOption =
      block.includes("style={styles.suggestionItem}") &&
      block.includes('accessibilityLabel={`${label} 色号 ${option}`}') &&
      block.includes("onChangeText(option);") &&
      appSource.includes("{focused && !disabled ? (");
    if (isColorSuggestionOption) {
      checkedEnabledPressableExceptions.push({
        line,
        label,
        reason: "ColorCodeInput suggestion options are only rendered inside the parent focused && !disabled gate.",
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

assert(counts.Pressable >= 50, "interactive accessibility check must cover the main button surface");
assert(counts.TextInput >= 12, "interactive accessibility check must cover the main input surface");
assert(counts.Image >= 2, "interactive accessibility check must cover pattern image labels");
assert(counts.ActivityIndicator >= 2, "interactive accessibility check must cover visible progress indicators");
assert(counts.progressbar >= 2, "interactive accessibility check must cover startup and busy progressbar containers");
assert(checkedDisabledPressables.length >= 60, "interactive accessibility check must cover disabled Pressable state exposure");
assert.equal(checkedEnabledPressableExceptions.length, 1, "only the ColorCodeInput suggestion option may omit its own disabled prop");
assert.equal(checkedModals.length, 6, "interactive accessibility check must cover every app modal");
assert(checkedLiveRegions.length >= 5, "interactive accessibility check must cover dynamic polite live regions");
assert(
  ["单色预览", "查询颜色结果", "批量预览", "低库存预警", "操作通知"].every((label) =>
    checkedLiveRegions.some((region) => region.label === label),
  ),
  "interactive accessibility check must cover dynamic preview, query, low-stock, and notice live regions",
);
assert(appSource.includes('accessibilityLabel={`${pattern.name} 图纸预览图片`}'), "pattern thumbnail images must expose pattern-specific labels");
assert(appSource.includes('accessibilityLabel={`${selectedPattern.name} 图纸明细图片`}'), "pattern detail images must expose pattern-specific labels");
assert(appSource.includes('accessibilityLabel={`${zoomedPattern.name} 全屏图纸图片`}'), "fullscreen pattern images must expose pattern-specific labels");
assert.deepEqual(issues, [], "interactive accessibility issues were found");

const report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  checkedElementCount: checkedElements.length,
  counts,
  checkedElements,
  checkedDisabledPressableCount: checkedDisabledPressables.length,
  checkedDisabledPressables,
  checkedEnabledPressableExceptionCount: checkedEnabledPressableExceptions.length,
  checkedEnabledPressableExceptions,
  checkedModalCount: checkedModals.length,
  checkedModals,
  checkedLiveRegionCount: checkedLiveRegions.length,
  checkedLiveRegions,
  assertions: [
    "all Pressable controls expose accessibility labels and button roles",
    "all disabled Pressable controls expose accessibility disabled state",
    "only ColorCodeInput suggestion options omit an explicit disabled prop, and they are rendered behind the parent disabled gate",
    "all modals expose request-close handlers, labelled roots, and modal accessibility boundaries",
    "dynamic single preview, query result, batch preview, low-stock, and notice panels expose polite live regions",
    "all TextInput controls expose accessibility labels and state",
    "all pattern images expose image roles and pattern-specific accessibility labels",
    "all visible progress indicators expose accessibility labels",
    "startup and busy progress containers expose progressbar roles and polite live regions",
  ],
  limitation:
    "This verifier statically checks interactive accessibility labels, roles, and progress semantics in App.tsx. It does not replace native screen-reader or device accessibility testing.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Interactive accessibility verification passed: ${checkedElements.length} elements across ${Object.keys(counts).length} kinds.`,
);
