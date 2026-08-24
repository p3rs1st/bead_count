import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type CheckedInput = {
  line: number;
  label: string;
  disabledCondition: string;
};

type CheckedColorCodeInput = {
  line: number;
  label: string;
  disabledCondition: string;
};

type ColorCodeInputReplacementErgonomics = {
  inputLabels: string[];
  dropdownInputLabels: string[];
  selectTextOnFocus: true;
};

type BatchCodeInputErgonomics = {
  label: string;
  autoCapitalize: "characters";
  autoCorrect: false;
  multiline: true;
  returnKeyType: "done";
  textAlignVertical: "top";
};

type NumericInputErgonomics = {
  inputLabels: string[];
  selectTextOnFocus: true;
  signedInputModeLabels: string[];
  positiveIntegerInputModeLabels: string[];
  positiveIntegerInputMode: "numeric";
};

type NameInputErgonomics = {
  inputLabels: string[];
  autoCapitalize: "none";
  autoCorrect: false;
  selectTextOnFocus: true;
};

type NameInputHints = {
  patternNameHint: string;
  accountNameHint: string;
  renameInputHint: string;
};

type SubmitShortcut = {
  label: string;
  onSubmitEditing: string;
};

type SearchSubmitBehavior = {
  colorCodeInputAction: "closeSuggestions";
  listSearchAction: "dismissKeyboard";
  listSearchInputLabels: string[];
};

type SearchInputErgonomics = {
  codeOnlyInputLabels: string[];
  mixedNameAndCodeInputLabels: string[];
  codeOnlyAutoCapitalize: "characters";
  mixedNameAndCodeAutoCapitalize: "none";
  autoCorrect: false;
  inputMode: "search";
  selectTextOnFocus: true;
};

type PlaceholderErgonomics = {
  color: "#7A8794";
  inputCount: number;
  lowStockTargetPlaceholder: "目标";
};

type LowStockTargetInputHint = {
  inputLabel: "低库存补货目标";
  hint: string;
  emptyHint: string;
  invalidHint: string;
};

type PassiveDoneDismiss = {
  inputLabels: string[];
  action: "dismissKeyboard";
};

type InventoryEditInputHints = {
  inputLabels: string[];
  hint: string;
};

type ColorCodeInputHints = {
  inventoryEditInputLabels: string[];
  queryInputLabels: string[];
  queryHint: string;
};

type BusyInputAccessibilityHints = {
  helper: string;
  textInputLabels: string[];
  colorCodeInputLabels: string[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "text-input-disabled-consistency-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-text-input-disabled-consistency.ts",
  "scripts/stableGeneratedReport.ts",
  "App.tsx",
] as const;
const expectedBusyDisabledTextInputCount = 12;
const expectedColorCodeInputCount = 4;
const expectedColorCodeKeyboardInputCount = 2;
const expectedNumericKeyboardInputCount = 3;
const expectedNumericKeyboardInputLabels = ["单色增删数量", "批量同增删数量", "低库存补货目标"] as const;
const expectedSignedNumericInputLabels = ["单色增删数量", "批量同增删数量"] as const;
const expectedPositiveIntegerInputLabels = ["低库存补货目标"] as const;
const expectedNameInputLabels = ["图纸名称", "重命名账号名称", "新账号名称"] as const;
const expectedSubmitShortcuts = [
  { label: "单色增删数量", onSubmitEditing: "onSingleApply" },
  { label: "批量同增删数量", onSubmitEditing: "onBatchApply" },
  { label: "重命名账号名称", onSubmitEditing: "saveRenameAccount" },
  { label: "新账号名称", onSubmitEditing: "addAccount" },
] as const;
const expectedPassiveDoneDismissInputLabels = ["低库存补货目标", "图纸名称"] as const;
const expectedListSearchInputLabels = ["搜索库存色号", "搜索图纸或色号", "搜索账号、库存或图纸用色"] as const;
const expectedCodeOnlySearchInputLabels = ["搜索库存色号"] as const;
const expectedMixedNameAndCodeSearchInputLabels = ["搜索图纸或色号", "搜索账号、库存或图纸用色"] as const;
const expectedInventoryEditInputHintLabels = ["单色增删数量", "批量增删颜色列表", "批量同增删数量"] as const;
const expectedColorCodeInventoryEditInputHintLabels = ["单色 MARD 色号", "单色 COCO 色号"] as const;
const expectedColorCodeQueryInputHintLabels = ["查询 MARD 色号", "查询 COCO 色号"] as const;
const expectedColorCodeInputLabels = [...expectedColorCodeInventoryEditInputHintLabels, ...expectedColorCodeQueryInputHintLabels] as const;
const expectedSearchReturnKeyCount = 5;
const expectedDoneReturnKeyCount = 7;
const expectedPlaceholderColor = "#7A8794";
const expectedInventoryEditInputHint = "输入内容只会更新预览，不会立即修改库存；检查后点应用保存。";
const expectedColorQueryInputHint = "输入内容只会查询当前库存和未扣减图纸需求，并自动补齐配对色号；不会修改库存数量、单色编辑或批量输入。";
const expectedLowStockTargetInputHint = "只会调整低库存预警和补货建议，不会立即修改库存数量、单色编辑、查询输入或批量输入。";
const expectedLowStockTargetEmptyInputHint = "未填写补货目标，当前按默认 10 个统计；输入正整数后会立即更新预警和补货建议。";
const expectedLowStockTargetInvalidInputHint = "补货目标需填写正整数，已按默认 10 个统计；填正整数后才会更新预警和补货建议。";
const expectedPatternNameInputHint = "输入内容只会作为待导入图纸名称，选择图片并识别后才会新增图纸。";
const expectedInventorySearchInputHint = "按 MARD 或 COCO 色号筛选当前库存列表，只改变显示结果，不会修改库存数量、单色编辑、批量输入或查询草稿。";
const expectedPatternSearchInputHint = "按图纸名称、MARD 或 COCO 色号筛选图纸列表，只改变显示结果，不会修改图纸、库存、账号数据或页面草稿。";
const expectedAccountSearchInputHint = "按账号名称、库存色号、图纸名称或图纸用色筛选账号列表，只改变显示结果，不会切换当前账号或修改账号列表、库存、图纸、页面草稿。";
const expectedAccountNameInputHint = "输入内容只会作为待创建账号名称，点击创建并切换后才会新增账号。";
const expectedRenameInputHint = "输入内容只会作为待保存账号名称，点击保存后才会修改账号名称。";
const expectedBusyInputAccessibilityHint =
  "const busyInputAccessibilityHint = (hint: string) => isBusy ? `${hint}当前正在处理操作，完成前不能编辑此输入内容。` : hint;";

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
  return bracedLabel ? bracedLabel.replace(/\s+/g, " ") : "unlabeled TextInput";
};

const extractDisabledInputCondition = (block: string) => {
  const match = block.match(/([A-Za-z0-9_!?.|&\s]+?)\s*&&\s*styles\.disabledInput/u);
  return match?.[1].trim() ?? null;
};

const lineForOffset = (offset: number) => appSource.slice(0, offset).split(/\r?\n/u).length;
const textInputBlocks = Array.from(appSource.matchAll(/<TextInput[\s\S]*?\/>/gu)).map((match) => ({
  block: match[0],
  line: lineForOffset(match.index ?? 0),
}));
const colorCodeInputBlocks = Array.from(appSource.matchAll(/<ColorCodeInput[\s\S]*?\/>/gu)).map((match) => ({
  block: match[0],
  line: lineForOffset(match.index ?? 0),
}));

const checkedInputs: CheckedInput[] = [];
const checkedColorCodeInputs: CheckedColorCodeInput[] = [];
const issues: string[] = [];

const findTextInputBlockByLabel = (label: string) => {
  const result = textInputBlocks.find(({ block }) => block.includes(`accessibilityLabel="${label}"`));
  assert(result, `missing TextInput with accessibilityLabel="${label}"`);
  return result;
};

for (const { block, line } of textInputBlocks) {
  const disabledCondition = extractDisabledInputCondition(block);
  if (!disabledCondition) {
    continue;
  }

  const label = extractLabel(block);
  const normalizedDisabled = normalizeExpression(disabledCondition);
  const editableExpression = extractBracedExpression(block, "editable={");
  const accessibilityDisabled = block.match(/accessibilityState=\{\{[\s\S]*?disabled:\s*([^,}\n]+)/u)?.[1]?.trim();
  const accessibilityBusy = block.match(/accessibilityState=\{\{[\s\S]*?busy:\s*([^,}\n]+)/u)?.[1]?.trim();

  checkedInputs.push({
    line,
    label,
    disabledCondition: disabledCondition.replace(/\s+/g, " "),
  });

  if (!editableExpression || normalizeExpression(editableExpression) !== `!${normalizedDisabled}`) {
    issues.push(`${line} ${label}: editable does not use !${disabledCondition}`);
  }
  if (!accessibilityDisabled || normalizeExpression(accessibilityDisabled) !== normalizedDisabled) {
    issues.push(`${line} ${label}: accessibility disabled state does not use ${disabledCondition}`);
  }
  if (!accessibilityBusy || normalizeExpression(accessibilityBusy) !== normalizedDisabled) {
    issues.push(`${line} ${label}: accessibility busy state does not use ${disabledCondition}`);
  }
}

for (const { block, line } of colorCodeInputBlocks) {
  const label = extractLabel(block);
  const disabledExpression = extractBracedExpression(block, "disabled={");
  checkedColorCodeInputs.push({
    line,
    label,
    disabledCondition: disabledExpression?.replace(/\s+/g, " ") ?? "",
  });
  if (!disabledExpression || normalizeExpression(disabledExpression) !== "isBusy") {
    issues.push(`${line} ${label}: ColorCodeInput disabled prop does not use isBusy`);
  }
}

assert.equal(
  checkedInputs.length,
  expectedBusyDisabledTextInputCount,
  "busy-disabled TextInput coverage changed unexpectedly",
);
assert.equal(
  checkedColorCodeInputs.length,
  expectedColorCodeInputCount,
  "ColorCodeInput busy-disabled call count changed unexpectedly",
);
assert(appSource.includes("accessibilityHint?: string;"), "ColorCodeInput must accept an optional accessibility hint");
assert(appSource.includes("function ColorCodeInput({ label, codeKind, accessibilityLabel, accessibilityHint, value, options, focused, disabled = false"), "ColorCodeInput must keep an explicit disabled prop default and hint prop");
assert(appSource.includes("style={[styles.input, disabled && styles.disabledInput]}"), "ColorCodeInput main input must use disabledInput style");
assert(appSource.includes("style={[styles.dropdownInput, disabled && styles.disabledInput]}"), "ColorCodeInput dropdown input must use disabledInput style");
assert(appSource.includes("editable={!disabled}"), "ColorCodeInput inputs must become non-editable when disabled");
const colorCodeInputFunctionSource = appSource.slice(
  appSource.indexOf("function ColorCodeInput("),
  appSource.indexOf("function ZoomableImage("),
);
assert.equal(
  (colorCodeInputFunctionSource.match(/accessibilityHint=\{accessibilityHint\}/gu) ?? []).length,
  2,
  "ColorCodeInput main and dropdown inputs must expose the forwarded accessibility hint",
);
assert(appSource.includes("accessibilityState={{ disabled: disabled, busy: disabled }}"), "ColorCodeInput inputs must expose disabled accessibility state");
assert(appSource.includes("onFocus={disabled ? undefined : onFocus}"), "ColorCodeInput must suppress focus-open behavior while disabled");
assert(appSource.includes("const isSuggestionOpen = focused && !disabled;"), "ColorCodeInput dropdown must reuse one focused-and-enabled state");
assert(appSource.includes("{isSuggestionOpen ? ("), "ColorCodeInput dropdown must stay closed while disabled");
assert(appSource.includes("const suggestions = isSuggestionOpen\n    ? (() => {"), "ColorCodeInput suggestions must only filter while the dropdown is open");
assert(appSource.includes("const trimmedValue = value.trim();"), "ColorCodeInput search must reuse one trimmed input value");
assert(appSource.includes("codeKind: 'mard' | 'coco';"), "ColorCodeInput must receive an explicit code kind for suggestion normalization");
assert(appSource.includes("const searchValue = (codeKind === 'coco' ? normalizeCocoCode(value) : trimmedValue).toLowerCase();"), "ColorCodeInput MARD search must reuse trimmed input");
assert(appSource.includes("const rawSearchValue = trimmedValue.toLowerCase();"), "ColorCodeInput raw search must reuse trimmed input");
assert(appSource.includes("options: Array<{ value: string; searchValue: string; pairedLabel: string }>;"), "ColorCodeInput suggestions must receive precomputed searchable option text and paired-code labels");
assert(appSource.includes("option.searchValue.includes(rawSearchValue) || option.searchValue.includes(searchValue)"), "ColorCodeInput suggestions must filter against precomputed searchable option text");
assert(appSource.includes("const pairedCoco = pairedColor?.coco ?? '';"), "MARD suggestions must expose paired COCO text");
assert(appSource.includes("const pairedMard = findPaletteColorByCoco(value)?.mard ?? '';"), "COCO suggestions must expose paired MARD text");
assert(appSource.includes("searchValue: `${value} ${pairedCoco}`.toLowerCase(),"), "MARD suggestions must precompute lowercase searchable paired option text");
assert(appSource.includes("searchValue: `${value} ${pairedMard}`.toLowerCase(),"), "COCO suggestions must precompute lowercase searchable paired option text");
assert(!appSource.includes("const searchValue = (label === 'coco'"), "ColorCodeInput suggestion normalization must not depend on the display label");
assert(!appSource.includes("const searchValue = (codeKind === 'coco' ? normalizeCocoCode(value) : value.trim()).toLowerCase();"), "ColorCodeInput MARD search must not trim the same input again");
assert(!appSource.includes("const rawSearchValue = value.trim().toLowerCase();"), "ColorCodeInput raw search must not trim the same input again");
assert(!appSource.includes("const optionValue = option.toLowerCase();"), "ColorCodeInput suggestion filtering must not lowercase every option on each keystroke");
assert(appSource.includes("const colorCodeKeyboard: KeyboardTypeOptions = 'numbers-and-punctuation';"), "ColorCodeInput must keep a dedicated color-code keyboard type");
assert(appSource.includes("const numericKeyboard: KeyboardTypeOptions = 'numbers-and-punctuation';"), "numeric inputs must keep a dedicated signed-number keyboard type");
assert(appSource.includes("const positiveIntegerInputMode = 'numeric';"), "positive integer-only inputs must keep an explicit numeric inputMode");
assert(appSource.includes("const listSearchInputMode = 'search';"), "list search inputs must keep an explicit search inputMode");
assert(appSource.includes(`const inputPlaceholderColor = '${expectedPlaceholderColor}';`), "TextInputs must share a readable placeholder color token");
assert(appSource.includes(`const inventoryEditInputAccessibilityHint = '${expectedInventoryEditInputHint}';`), "inventory edit inputs must share a non-mutating preview accessibility hint");
assert(appSource.includes(`const colorQueryInputAccessibilityHint = '${expectedColorQueryInputHint}';`), "color query inputs must share a non-mutating query accessibility hint");
assert(appSource.includes("  Keyboard,\n  Modal,"), "search inputs must import Keyboard so search submit can dismiss the keyboard");
assert.equal(
  (appSource.match(/keyboardType=\{colorCodeKeyboard\}/gu) ?? []).length,
  expectedColorCodeKeyboardInputCount,
  "ColorCodeInput main and dropdown inputs must use the color-code keyboard",
);
assert.equal(
  (appSource.match(/keyboardType=\{numericKeyboard\}/gu) ?? []).length,
  expectedNumericKeyboardInputCount,
  "single amount, batch shared amount, and low-stock target inputs must use the numeric keyboard",
);
assert.equal(
  (appSource.match(/returnKeyType="search"/gu) ?? []).length,
  expectedSearchReturnKeyCount,
  "Color-code and search inputs must expose a search return key on mobile keyboards",
);
assert.equal(
  (appSource.match(/returnKeyType="done"/gu) ?? []).length,
  expectedDoneReturnKeyCount,
  "count and naming inputs must expose a done return key on mobile keyboards",
);
assert.equal(
  (appSource.match(/placeholderTextColor=\{inputPlaceholderColor\}/gu) ?? []).length,
  expectedBusyDisabledTextInputCount,
  "every TextInput must use the shared placeholder color",
);
for (const { block } of textInputBlocks) {
  const label = extractLabel(block);
  assert(block.includes("placeholderTextColor={inputPlaceholderColor}"), `${label} must use the shared placeholder color`);
}
const batchCodeInputBlock = findTextInputBlockByLabel("批量增删颜色列表").block;
assert(batchCodeInputBlock.includes('autoCapitalize="characters"'), "batch color-list input must auto-capitalize bead codes");
assert(batchCodeInputBlock.includes("autoCorrect={false}"), "batch color-list input must disable autocorrect for bead codes");
assert(batchCodeInputBlock.includes("multiline"), "batch color-list input must remain multiline");
assert(batchCodeInputBlock.includes('returnKeyType="done"'), "batch color-list input must keep a done return key");
assert(
  /textarea: \{[\s\S]*?textAlignVertical: 'top'/.test(appSource),
  "batch color-list multiline input must top-align text for Android readability",
);
assert.equal(
  (appSource.match(/onSubmitEditing=\{onBlur\}/gu) ?? []).length,
  expectedColorCodeKeyboardInputCount,
  "ColorCodeInput search submits must close suggestions through onBlur",
);
const colorCodeInputTextInputs = Array.from(colorCodeInputFunctionSource.matchAll(/<TextInput[\s\S]*?\/>/gu)).map((match) => match[0]);
assert.equal(colorCodeInputTextInputs.length, 2, "ColorCodeInput must render a main input and a dropdown search input");
assert.equal(
  colorCodeInputTextInputs[0]?.includes("accessibilityLabel={accessibilityLabel}") && colorCodeInputTextInputs[0]?.includes("selectTextOnFocus"),
  true,
  "ColorCodeInput main input must select the current color code on focus",
);
assert.equal(
  colorCodeInputTextInputs[1]?.includes("accessibilityLabel={`${accessibilityLabel}搜索`}") && colorCodeInputTextInputs[1]?.includes("selectTextOnFocus"),
  true,
  "ColorCodeInput dropdown search input must select the current color code on focus",
);
for (const label of expectedNumericKeyboardInputLabels) {
  const numericInputBlock = findTextInputBlockByLabel(label).block;
  assert(numericInputBlock.includes("selectTextOnFocus"), `${label} must select existing text on focus`);
}
for (const label of expectedSignedNumericInputLabels) {
  const numericInputBlock = findTextInputBlockByLabel(label).block;
  assert(
    !numericInputBlock.includes("inputMode={positiveIntegerInputMode}"),
    `${label} must not use positiveIntegerInputMode because it needs signed quantities for deductions`,
  );
}
for (const label of expectedPositiveIntegerInputLabels) {
  const numericInputBlock = findTextInputBlockByLabel(label).block;
  assert(
    numericInputBlock.includes("inputMode={positiveIntegerInputMode}"),
    `${label} must use positiveIntegerInputMode because it only accepts positive integer targets`,
  );
}
const lowStockTargetBlock = findTextInputBlockByLabel("低库存补货目标").block;
assert(lowStockTargetBlock.includes('placeholder="目标"'), "low-stock target input must expose a compact placeholder");
assert(
  appSource.includes("const lowStockTargetDefaultHintText = `补货目标需填写正整数，已按默认 ${defaultLowStockTarget} 个统计；填正整数后才会更新预警和补货建议。`;"),
  "low-stock target input must keep an invalid-input fallback explanation",
);
assert(
  appSource.includes("const lowStockTargetEmptyHintText = `未填写补货目标，当前按默认 ${defaultLowStockTarget} 个统计；输入正整数后会立即更新预警和补货建议。`;"),
  "low-stock target input must keep an empty-input fallback explanation",
);
assert(
  appSource.includes("const lowStockTargetHelperText = lowStockTargetInputInvalid ? lowStockTargetDefaultHintText : hasLowStockTargetInput ? '' : lowStockTargetEmptyHintText;"),
  "low-stock target helper text must distinguish empty default fallback from invalid input",
);
assert(
  appSource.includes("const lowStockTargetInputAccessibilityHint = lowStockTargetInputInvalid\n    ? `${lowStockTargetDefaultHintText} 输入内容不会修改库存数量、单色编辑、查询输入或批量输入。`\n    : hasLowStockTargetInput\n      ? '只会调整低库存预警和补货建议，不会立即修改库存数量、单色编辑、查询输入或批量输入。'\n      : `${lowStockTargetEmptyHintText} 输入内容不会修改库存数量、单色编辑、查询输入或批量输入。`;"),
  "low-stock target input must switch its accessibility hint for valid, empty, and invalid target text",
);
assert(
  lowStockTargetBlock.includes("accessibilityHint={busyInputAccessibilityHint(lowStockTargetInputAccessibilityHint)}"),
  "low-stock target input must expose its contextual target hint and busy edit lockout",
);
for (const label of expectedListSearchInputLabels) {
  const searchInputBlock = findTextInputBlockByLabel(label).block;
  assert(
    searchInputBlock.includes("onSubmitEditing={Keyboard.dismiss}"),
    `${label} must dismiss the mobile keyboard on search submit`,
  );
  assert(
    searchInputBlock.includes("inputMode={listSearchInputMode}"),
    `${label} must request a search input mode without changing stored data`,
  );
  assert(searchInputBlock.includes("selectTextOnFocus"), `${label} must select existing search text on focus for quick replacement`);
}
for (const label of expectedCodeOnlySearchInputLabels) {
  const searchInputBlock = findTextInputBlockByLabel(label).block;
  assert(searchInputBlock.includes('autoCapitalize="characters"'), `${label} must auto-capitalize code-only searches`);
  assert(searchInputBlock.includes("autoCorrect={false}"), `${label} must disable autocorrect for bead-code searches`);
}
for (const label of expectedMixedNameAndCodeSearchInputLabels) {
  const searchInputBlock = findTextInputBlockByLabel(label).block;
  assert(searchInputBlock.includes('autoCapitalize="none"'), `${label} must preserve typed case for user names`);
  assert(searchInputBlock.includes("autoCorrect={false}"), `${label} must disable autocorrect for mixed name and bead-code searches`);
}
for (const label of expectedPassiveDoneDismissInputLabels) {
  const passiveDoneInputBlock = findTextInputBlockByLabel(label).block;
  assert(
    passiveDoneInputBlock.includes("onSubmitEditing={Keyboard.dismiss}"),
    `${label} must dismiss the mobile keyboard on done without triggering another action`,
  );
}
for (const label of expectedNameInputLabels) {
  const nameInputBlock = findTextInputBlockByLabel(label).block;
  assert(nameInputBlock.includes('autoCapitalize="none"'), `${label} must not auto-capitalize user-provided names`);
  assert(nameInputBlock.includes("autoCorrect={false}"), `${label} must disable autocorrect for user-provided names`);
  assert(nameInputBlock.includes("selectTextOnFocus"), `${label} must select existing text on focus for quick replacement`);
}
assert(appSource.includes(`const patternNameInputAccessibilityHint = '${expectedPatternNameInputHint}';`), "pattern name input must keep a deferred-create hint");
assert(appSource.includes(`const inventorySearchInputAccessibilityHint = '${expectedInventorySearchInputHint}';`), "inventory search input must keep a filter-only hint");
assert(appSource.includes(`const patternSearchInputAccessibilityHint = '${expectedPatternSearchInputHint}';`), "pattern search input must keep a filter-only hint");
assert(appSource.includes(`const accountSearchInputAccessibilityHint = '${expectedAccountSearchInputHint}';`), "account search input must keep a filter-only hint");
assert(appSource.includes("const accountNameInputAccessibilityHint = isDuplicateAccountNameDraft"), "new account name input must expose duplicate-name validation state");
assert(appSource.includes(expectedAccountNameInputHint), "new account name input must keep a deferred-create hint");
assert(appSource.includes("当前草稿不会新增账号、切换账号或修改库存、图纸。"), "new account name input must explain duplicate-name protection");
assert(appSource.includes("const renameInputAccessibilityHint = isDuplicateRenameAccountNameDraft"), "rename account input must expose duplicate-name validation state");
assert(appSource.includes(expectedRenameInputHint), "rename account input must keep a deferred-save hint");
assert(appSource.includes("当前名称没有变化，账号名称、库存、图纸和当前账号都不会被修改。"), "rename account input must explain unchanged-name protection");
assert(appSource.includes("当前草稿不会修改账号名称、切换账号或修改库存、图纸。"), "rename account input must explain duplicate-name protection");
assert(appSource.includes(expectedBusyInputAccessibilityHint), "busy-disabled inputs must append a busy edit-lockout accessibility hint");
assert(
  findTextInputBlockByLabel("图纸名称").block.includes("accessibilityHint={busyInputAccessibilityHint(patternNameInputAccessibilityHint)}"),
  "pattern name input must expose its deferred-create hint and busy edit lockout",
);
assert(
  findTextInputBlockByLabel("搜索库存色号").block.includes("accessibilityHint={busyInputAccessibilityHint(inventorySearchInputAccessibilityHint)}"),
  "inventory search input must expose its filter-only hint and busy edit lockout",
);
assert(
  findTextInputBlockByLabel("搜索图纸或色号").block.includes("accessibilityHint={busyInputAccessibilityHint(patternSearchInputAccessibilityHint)}"),
  "pattern search input must expose its filter-only hint and busy edit lockout",
);
assert(
  findTextInputBlockByLabel("搜索账号、库存或图纸用色").block.includes("accessibilityHint={busyInputAccessibilityHint(accountSearchInputAccessibilityHint)}"),
  "account search input must expose its filter-only hint and busy edit lockout",
);
assert(
  findTextInputBlockByLabel("新账号名称").block.includes("accessibilityHint={busyInputAccessibilityHint(accountNameInputAccessibilityHint)}"),
  "new account name input must expose its deferred-create hint and busy edit lockout",
);
assert(
  findTextInputBlockByLabel("重命名账号名称").block.includes("accessibilityHint={busyInputAccessibilityHint(renameInputAccessibilityHint)}"),
  "rename account input must expose its deferred-save hint and busy edit lockout",
);
for (const { label, onSubmitEditing } of expectedSubmitShortcuts) {
  const shortcutInputBlock = findTextInputBlockByLabel(label).block;
  assert(
    shortcutInputBlock.includes(`onSubmitEditing={${onSubmitEditing}}`),
    `${label} must submit to ${onSubmitEditing} from the mobile keyboard`,
  );
}
for (const label of expectedInventoryEditInputHintLabels) {
  const editInputBlock = findTextInputBlockByLabel(label).block;
  assert(
    editInputBlock.includes("accessibilityHint={busyInputAccessibilityHint(inventoryEditInputAccessibilityHint)}"),
    `${label} must explain that typing only updates the preview until apply and busy blocks editing`,
  );
}
for (const label of expectedColorCodeInventoryEditInputHintLabels) {
  const editInputBlock = colorCodeInputBlocks.find(({ block }) => block.includes(`accessibilityLabel="${label}"`))?.block;
  assert(editInputBlock, `missing ColorCodeInput with accessibilityLabel="${label}"`);
  assert(
    editInputBlock.includes("accessibilityHint={busyInputAccessibilityHint(inventoryEditInputAccessibilityHint)}"),
    `${label} must explain that selecting a color only updates the preview until apply and busy blocks editing`,
  );
}
for (const label of expectedColorCodeQueryInputHintLabels) {
  const queryInputBlock = colorCodeInputBlocks.find(({ block }) => block.includes(`accessibilityLabel="${label}"`))?.block;
  assert(queryInputBlock, `missing ColorCodeInput with accessibilityLabel="${label}"`);
  assert(
    queryInputBlock.includes("accessibilityHint={busyInputAccessibilityHint(colorQueryInputAccessibilityHint)}"),
    `${label} must explain that querying does not modify inventory and busy blocks editing`,
  );
}
assert.deepEqual(issues, [], "TextInput disabled-state consistency issues were found");

const batchCodeInputErgonomics: BatchCodeInputErgonomics = {
  label: "批量增删颜色列表",
  autoCapitalize: "characters",
  autoCorrect: false,
  multiline: true,
  returnKeyType: "done",
  textAlignVertical: "top",
};
const numericInputErgonomics: NumericInputErgonomics = {
  inputLabels: [...expectedNumericKeyboardInputLabels],
  selectTextOnFocus: true,
  signedInputModeLabels: [...expectedSignedNumericInputLabels],
  positiveIntegerInputModeLabels: [...expectedPositiveIntegerInputLabels],
  positiveIntegerInputMode: "numeric",
};
const nameInputErgonomics: NameInputErgonomics = {
  inputLabels: [...expectedNameInputLabels],
  autoCapitalize: "none",
  autoCorrect: false,
  selectTextOnFocus: true,
};
const nameInputHints: NameInputHints = {
  patternNameHint: expectedPatternNameInputHint,
  accountNameHint: expectedAccountNameInputHint,
  renameInputHint: expectedRenameInputHint,
};
const submitShortcuts: SubmitShortcut[] = expectedSubmitShortcuts.map((shortcut) => ({ ...shortcut }));
const colorCodeInputReplacementErgonomics: ColorCodeInputReplacementErgonomics = {
  inputLabels: [...expectedColorCodeInputLabels],
  dropdownInputLabels: expectedColorCodeInputLabels.map((label) => `${label}搜索`),
  selectTextOnFocus: true,
};
const searchSubmitBehavior: SearchSubmitBehavior = {
  colorCodeInputAction: "closeSuggestions",
  listSearchAction: "dismissKeyboard",
  listSearchInputLabels: [...expectedListSearchInputLabels],
};
const searchInputErgonomics: SearchInputErgonomics = {
  codeOnlyInputLabels: [...expectedCodeOnlySearchInputLabels],
  mixedNameAndCodeInputLabels: [...expectedMixedNameAndCodeSearchInputLabels],
  codeOnlyAutoCapitalize: "characters",
  mixedNameAndCodeAutoCapitalize: "none",
  autoCorrect: false,
  inputMode: "search",
  selectTextOnFocus: true,
};
const placeholderErgonomics: PlaceholderErgonomics = {
  color: expectedPlaceholderColor,
  inputCount: expectedBusyDisabledTextInputCount,
  lowStockTargetPlaceholder: "目标",
};
const lowStockTargetInputHint: LowStockTargetInputHint = {
  inputLabel: "低库存补货目标",
  hint: expectedLowStockTargetInputHint,
  emptyHint: expectedLowStockTargetEmptyInputHint,
  invalidHint: expectedLowStockTargetInvalidInputHint,
};
const passiveDoneDismiss: PassiveDoneDismiss = {
  inputLabels: [...expectedPassiveDoneDismissInputLabels],
  action: "dismissKeyboard",
};
const inventoryEditInputHints: InventoryEditInputHints = {
  inputLabels: [...expectedInventoryEditInputHintLabels],
  hint: expectedInventoryEditInputHint,
};
const colorCodeInputHints: ColorCodeInputHints = {
  inventoryEditInputLabels: [...expectedColorCodeInventoryEditInputHintLabels],
  queryInputLabels: [...expectedColorCodeQueryInputHintLabels],
  queryHint: expectedColorQueryInputHint,
};
const busyInputAccessibilityHints: BusyInputAccessibilityHints = {
  helper: "当前正在处理操作，完成前不能编辑此输入内容。",
  textInputLabels: [
    ...expectedInventoryEditInputHintLabels,
    "低库存补货目标",
    "图纸名称",
    "搜索库存色号",
    "搜索图纸或色号",
    "搜索账号、库存或图纸用色",
    "新账号名称",
    "重命名账号名称",
  ],
  colorCodeInputLabels: [
    ...expectedColorCodeInventoryEditInputHintLabels,
    ...expectedColorCodeQueryInputHintLabels,
  ],
};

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

assert.equal(completionBoundary.isCompletionEvidence, false, "TextInput consistency report must not be completion evidence");
assert.equal(completionBoundary.sourceOrSavedWebOnly, true, "TextInput consistency report must identify source or saved-Web scope");
assert.equal(
  completionBoundary.executesNativeKeyboardFocus,
  false,
  "TextInput consistency report must not execute native keyboard focus",
);
assert.equal(
  completionBoundary.executesNativeTouchHandling,
  false,
  "TextInput consistency report must not execute native touch handling",
);
assert.equal(
  completionBoundary.executesNativeManualCases,
  false,
  "TextInput consistency report must not execute native/manual cases",
);
assert.equal(
  completionBoundary.collectsNativeEvidence,
  false,
  "TextInput consistency report must not collect native evidence",
);
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "TextInput consistency report must not create or apply completed candidates",
);
assert.equal(
  completionBoundary.editsLiveManualResults,
  false,
  "TextInput consistency report must not edit live manual results",
);
assert.equal(
  completionBoundary.requiresRealNativeManualEvidence,
  true,
  "TextInput consistency report must require native/manual evidence",
);
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "TextInput consistency report must require a zero-blocker completion audit",
);

let report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  checkedInputCount: checkedInputs.length,
  checkedInputs,
  checkedColorCodeInputCount: checkedColorCodeInputs.length,
  checkedColorCodeInputs,
  colorCodeKeyboard: {
    type: "numbers-and-punctuation",
    inputCount: expectedColorCodeKeyboardInputCount,
  },
  numericKeyboard: {
    type: "numbers-and-punctuation",
    inputCount: expectedNumericKeyboardInputCount,
    inputLabels: [...expectedNumericKeyboardInputLabels],
  },
  returnKeyTypes: {
    search: {
      inputCount: expectedSearchReturnKeyCount,
      inputGroups: ["ColorCodeInput main and dropdown inputs", "inventory search", "pattern search", "account search"],
    },
    done: {
      inputCount: expectedDoneReturnKeyCount,
      inputGroups: ["batch color list", "single amount", "batch shared amount", "low-stock target", "pattern name", "account rename", "new account name"],
    },
  },
  batchCodeInputErgonomics,
  numericInputErgonomics,
  nameInputErgonomics,
  nameInputHints,
  submitShortcuts,
  colorCodeInputReplacementErgonomics,
  searchSubmitBehavior,
  searchInputErgonomics,
  placeholderErgonomics,
  lowStockTargetInputHint,
  passiveDoneDismiss,
  inventoryEditInputHints,
  colorCodeInputHints,
  busyInputAccessibilityHints,
  completionBoundary,
  assertions: [
    "busy-disabled TextInput controls share the same visual disabled style",
    "busy-disabled TextInput controls become non-editable with the same condition",
    "busy-disabled TextInput controls expose matching accessibility disabled and busy states",
    "ColorCodeInput call sites pass busy state through the disabled prop",
    "ColorCodeInput internal inputs keep visual, editable, focus, dropdown, and accessibility disabled states aligned",
    "ColorCodeInput main and dropdown inputs use a numbers-and-punctuation keyboard for MARD and COCO codes",
    "ColorCodeInput suggestion normalization uses an explicit code kind instead of display labels",
    "ColorCodeInput search reuses one trimmed input value for raw and normalized suggestion matching",
    "ColorCodeInput suggestion filtering uses precomputed lowercase option text",
    "ColorCodeInput suggestion filtering only runs while the dropdown is open",
    "single amount, batch shared amount, and low-stock target inputs use a numbers-and-punctuation keyboard for signed counts",
    "positive-integer-only low-stock target input requests numeric inputMode while signed count inputs preserve negative entry",
    "Color-code and search inputs expose a search return key on mobile keyboards",
    "batch entry, count, and naming inputs expose a done return key on mobile keyboards",
    "batch color-list input auto-capitalizes bead codes and disables autocorrect",
    "numeric count inputs select existing text on focus for quick replacement",
    "user-provided names keep typed capitalization, disable autocorrect, and select existing text on focus",
    "name inputs explain that typed names are pending until import, create, or save actions run",
    "single amount, batch shared amount, account rename, and account creation inputs submit from the mobile keyboard",
    "ColorCodeInput main and dropdown inputs select the current color code on focus for fast replacement",
    "search key submits close color-code suggestions or dismiss list-search keyboards",
    "code-only search auto-capitalizes bead codes while mixed name/code search preserves user-typed case",
    "list search inputs request search inputMode while preserving filter-only behavior",
    "list search inputs select existing text on focus for fast keyword replacement",
    "all TextInput placeholders use a shared readable color and compact low-stock target placeholder",
    "low-stock target input explains valid and invalid target changes before replenishment suggestions update",
    "busy-disabled inputs append an accessibility hint explaining that current work must finish before editing",
    "passive done inputs dismiss the mobile keyboard without triggering another action",
    "inventory edit inputs explain that typing updates previews and does not save until apply",
    "ColorCodeInput controls explain whether color entry edits inventory preview or only queries stock",
  ],
  limitation:
    "This verifier statically checks React Native TextInput and ColorCodeInput disabled-state consistency in App.tsx. It does not execute native keyboard focus or device accessibility review.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`TextInput disabled-state consistency verification passed: ${checkedInputs.length} inputs.`);
