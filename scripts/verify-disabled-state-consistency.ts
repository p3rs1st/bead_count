import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type CheckedControl = {
  line: number;
  label: string;
  disabledCondition: string;
  kind: "complex" | "busy-only";
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "disabled-state-consistency-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-disabled-state-consistency.ts",
  "App.tsx",
] as const;
const expectedControlBreakdown = {
  complex: 48,
  busyOnly: 21,
  dynamicTextColorExceptions: 1,
} as const;
const expectedCheckedControlCount = expectedControlBreakdown.complex + expectedControlBreakdown.busyOnly;

const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const appSource = readText("App.tsx");

const normalizeExpression = (value: string) =>
  value
    .replace(/\s+/g, "")
    .replace(/^\((.*)\)$/u, "$1")
    .replace(/[()]/g, "");

const disabledStateAliases = new Map(
  Array.from(appSource.matchAll(/\bconst\s+(is[A-Z][A-Za-z0-9]*Disabled)\s*=\s*([^;]+);/gu)).map((match) => [
    match[1],
    normalizeExpression(match[2]),
  ]),
);
const busyOnlyAliasControls = new Set([
  "isInventoryExportDisabled",
  "isBackupExportDisabled",
  "isBackupImportDisabled",
]);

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
  const templatedLabel = extractBracedExpression(block, "accessibilityLabel={");
  return templatedLabel ? templatedLabel.replace(/\s+/g, " ") : "unlabeled Pressable";
};

const lineForOffset = (offset: number) => appSource.slice(0, offset).split(/\r?\n/u).length;
const pressableBlocks = Array.from(appSource.matchAll(/<Pressable[\s\S]*?<\/Pressable>/gu)).map((match) => ({
  block: match[0],
  line: lineForOffset(match.index ?? 0),
}));

const checkedControls: CheckedControl[] = [];
const allowedDynamicTextColorControls: CheckedControl[] = [];
const issues: string[] = [];

for (const { block, line } of pressableBlocks) {
  const disabledCondition = extractBracedExpression(block, "disabled={");
  if (!disabledCondition) {
    continue;
  }
  const normalizedDisabled = normalizeExpression(disabledCondition);
  const hasComplexCondition =
    /[!|&?:<>]/u.test(disabledCondition) || /^is[A-Z][A-Za-z0-9]*Disabled$/u.test(disabledCondition);
  const hasBusyOnlyCondition =
    normalizedDisabled === "isBusy" ||
    (busyOnlyAliasControls.has(normalizedDisabled) && disabledStateAliases.get(normalizedDisabled) === "isBusy");
  if (!hasComplexCondition && !hasBusyOnlyCondition) {
    continue;
  }

  const label = extractLabel(block);
  const normalizedBlock = normalizeExpression(block);
  const hasStyleDisabled = normalizedBlock.includes(`${normalizedDisabled}&&styles.disabledButton`);
  const hasTextDisabled = normalizedBlock.includes(`${normalizedDisabled}&&styles.disabledButtonText`);
  const allowsDynamicReadableTextColor =
    block.includes("styles.inventoryCell") &&
    block.includes("{ color: textColor }") &&
    hasStyleDisabled;
  const accessibilityDisabled = block.match(/accessibilityState=\{\{[\s\S]*?disabled:\s*([^,}\n]+)/u)?.[1]?.trim();
  const hasAccessibilityDisabled =
    Boolean(accessibilityDisabled) && normalizeExpression(accessibilityDisabled as string) === normalizedDisabled;

  const checkedControl: CheckedControl = {
    line,
    label,
    disabledCondition: disabledCondition.replace(/\s+/g, " "),
    kind: hasBusyOnlyCondition ? "busy-only" : "complex",
  };
  checkedControls.push(checkedControl);
  if (allowsDynamicReadableTextColor) {
    allowedDynamicTextColorControls.push(checkedControl);
  }

  if (!hasStyleDisabled) {
    issues.push(`${line} ${label}: visual button disabled style does not use ${disabledCondition}`);
  }
  if (!hasTextDisabled && !allowsDynamicReadableTextColor) {
    issues.push(`${line} ${label}: disabled text style does not use ${disabledCondition}`);
  }
  if (!hasAccessibilityDisabled) {
    issues.push(`${line} ${label}: accessibility disabled state does not use ${disabledCondition}`);
  }
}

const complexDisabledControls = checkedControls.filter((control) => control.kind === "complex");
const busyOnlyDisabledControls = checkedControls.filter((control) => control.kind === "busy-only");

assert.equal(checkedControls.length, expectedCheckedControlCount, "disabled-state checked control count changed unexpectedly");
assert.equal(
  complexDisabledControls.length,
  expectedControlBreakdown.complex,
  "complex disabled Pressable coverage changed unexpectedly",
);
assert.equal(
  busyOnlyDisabledControls.length,
  expectedControlBreakdown.busyOnly,
  "busy-only disabled Pressable coverage changed unexpectedly",
);
assert.equal(
  allowedDynamicTextColorControls.length,
  expectedControlBreakdown.dynamicTextColorExceptions,
  "dynamic text-color disabled-state exception count changed unexpectedly",
);
assert.deepEqual(issues, [], "complex Pressable disabled state consistency issues were found");

const report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  checkedControlCount: checkedControls.length,
  checkedControls,
  checkedControlBreakdown: {
    complex: complexDisabledControls.length,
    busyOnly: busyOnlyDisabledControls.length,
    dynamicTextColorExceptions: allowedDynamicTextColorControls.length,
  },
  dynamicTextColorExceptions: allowedDynamicTextColorControls,
  assertions: [
    "complex Pressable disabled conditions share the same visual disabled style",
    "complex Pressable disabled conditions share the same disabled text style",
    "complex Pressable disabled conditions share the same accessibility disabled state",
    "busy-only Pressable disabled conditions share the same visual, text, and accessibility disabled state",
    "inventory swatch Pressable controls may keep dynamic readable text color while still sharing visual and accessibility disabled state",
  ],
  limitation:
    "This verifier statically checks React Native Pressable disabled-state consistency in App.tsx, including busy-only controls. It does not execute native touch handling or replace device accessibility review.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Disabled-state consistency verification passed: ${checkedControls.length} controls.`);
