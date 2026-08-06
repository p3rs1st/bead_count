import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type Report = {
  project?: string;
  checked?: string[];
  consoleErrors?: string[];
  consoleWarnings?: string[];
  dialogMessages?: string[];
  issues?: unknown[];
};
type FeatureEntryCoverage = {
  id: string;
  requirement: string;
  screenshots: string[];
  reports: string[];
} & ({ checkedItem: string } | { checkedItems: string[] });
type WebUiObjectiveCoverageRow = {
  id: string;
  objectivePhrases: string[];
  userRequirement: string;
  testTitles: string[];
  projects: string[];
  expectedTestCount: number;
  passedTestCount: number;
  status: string;
};
type WebUiRunReport = {
  passed: boolean;
  projectCount: number;
  titleCount: number;
  testCount: number;
  expectedProjects: string[];
  expectedTitles: string[];
  tests: Array<{ project: string; title: string; status: string }>;
  objectiveCoverageSummary: {
    rowCount: number;
    objectivePhraseCount: number;
    coveredTitleCount: number;
    expectedTitleCount: number;
    expectedProjectCount: number;
    expectedTestCount: number;
    passedTestCount: number;
    status: string;
    limitation: string;
  };
  objectiveCoverage: WebUiObjectiveCoverageRow[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const UI_DIR = path.join(ARTIFACT_DIR, "ui");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "ui-artifact-report.json");
const WEB_UI_RUN_REPORT_PATH = path.join(ARTIFACT_DIR, "web-ui-run-report.json");
const APP_SOURCE_PATH = path.join(process.cwd(), "App.tsx");
const sourceSnapshotPaths = [
  "scripts/verify-ui-artifacts.ts",
  "App.tsx",
  "tests/web-ui.spec.ts",
  "src/lib/inventory.ts",
  "src/lib/files.ts",
  "src/lib/storage.ts",
  "src/lib/patternRecognition.ts",
] as const;

const projects = ["desktop", "mobile"] as const;
const requiredScreens = [
  "inventory",
  "accounts",
  "direct-actions",
  "account-management",
  "excel-import",
  "pattern-actions",
  "pattern-import",
  "pattern-rerun",
  "real-pattern-import",
  "backup-import",
] as const;
const requiredReports = [
  "report",
  "direct-actions-report",
  "account-management-report",
  "excel-import-report",
  "pattern-actions-report",
  "pattern-import-report",
  "pattern-rerun-report",
  "failed-pattern-rerun-report",
  "empty-success-pattern-report",
  "real-pattern-import-report",
  "backup-import-report",
  "busy-interactions-report",
  "persistence-report",
  "layout-audit-report",
] as const;

const expectedCheckedByReport: Record<(typeof requiredReports)[number], string[]> = {
  report: [
    "inventory summary and swatches",
    "header overview shows current account inventory and pattern readiness",
    "header overview shows deducted pattern count",
    "bottom tabs show inventory, pattern, and account summaries before switching",
    "query by MARD",
    "query by MARD shows the exact stock count for the selected color",
    "query result shows related pattern demand",
    "query result shows selected color pattern demand and sufficiency",
    "pattern list and detail modal",
    "pattern import flow hint explains background recognition and completion feedback",
    "pattern full-screen zoom modal",
    "pattern full-screen zoom header keeps recognition method and usage context visible",
    "pattern detail and full-screen modals expose stable labels",
    "pattern modal close controls return to the previous context",
    "recognition method note",
    "data import/export controls",
    "data import/export controls expose explicit account-scoped action labels",
    "data screen shows current export and import target account summary",
    "data screen shows current account pattern readiness summary",
    "data screen shows current account low-stock summary",
    "data screen disables low-stock batch fill when no replenishment is needed",
    "data screen explains backup import target and merge behavior",
    "data screen explains inventory Excel versus full backup export use cases",
    "data screen explains full backup ZIP versus inventory Excel import files",
    "inventory workbook download through UI",
    "inventory workbook downloaded content matches active account",
    "inventory export shows busy progress and disables duplicate data actions while preparing workbook",
    "inventory export completion summarizes exported colors and bead totals",
    "inventory export download failure shows error notice and clears busy state",
    "inventory export download failure preserves active account data snapshot",
    "inventory export button recovers after download failure",
    "inventory export succeeds after download failure retry",
    "full backup download through UI",
    "full backup downloaded content contains account, inventory, pattern, and image",
    "full backup export shows busy progress and disables duplicate data actions while preparing ZIP",
    "full backup export completion summarizes inventory and pattern totals",
    "full backup export download failure shows error notice and clears busy state",
    "full backup export download failure preserves active account data snapshot",
    "full backup export button recovers after download failure",
    "full backup export succeeds after download failure retry",
    "account list shows inventory totals before switching",
    "account list shows pattern bead totals before switching",
    "account list shows pattern readiness totals before switching",
    "account list shows deducted pattern totals before switching",
    "account switch controls expose inventory and pattern summaries to assistive technology",
    "account switching",
    "account switch resets inventory filter to all",
  ],
  "direct-actions-report": [
    "single inventory add through UI",
    "MARD input filters suggestions and fills the paired COCO code",
    "single inventory preview shows current and next count",
    "single inventory preview shows actual clamped impact when a deduction exceeds stock",
    "single inventory preview shows account inventory total before and after applying",
    "single inventory edit inputs can be cleared",
    "blank single inventory edit keeps apply action disabled",
    "single inventory clear notice confirms cleared fields",
    "single inventory clear closes pending color suggestions",
    "operation notice can be dismissed after feedback is read",
    "visible completion notice after inventory edit",
    "single inventory save failure keeps typed amount and restores inventory",
    "single inventory save failure preserves active account data snapshot",
    "single inventory apply button recovers after save failure",
    "single inventory apply succeeds after save failure retry",
    "single inventory unmatched MARD clears stale COCO code",
    "single inventory unmatched COCO clears stale MARD code",
    "COCO-only single inventory add through UI",
    "negative inventory edit clamps through UI",
    "negative inventory edit applies a zero-floor count through UI",
    "batch inventory add through UI",
    "batch inventory format hint explains per-row and shared quantities",
    "batch inventory save failure keeps rows and restores inventory",
    "batch inventory save failure preserves active account data snapshot",
    "batch inventory apply button recovers after save failure",
    "batch inventory apply succeeds after save failure retry",
    "successful batch inventory apply clears rows and shared amount",
    "batch preview summarizes valid rows before applying",
    "batch preview explains active quantity parsing mode",
    "batch preview shows ignored invalid rows before applying",
    "batch apply notice reports ignored invalid rows",
    "batch inventory supports per-row quantities",
    "batch inventory applies per-row quantities to saved totals",
    "batch inventory accepts single-code per-row quantities",
    "batch inventory accepts single-code rows with a shared quantity",
    "batch inventory merges duplicate single-code rows with a shared quantity",
    "fractional single inventory amount is rejected without changing inventory",
    "fractional and zero batch row amounts are ignored without changing inventory",
    "batch preview rejects rows without shared or row quantities",
    "invalid shared batch quantity shows a specific preview and notice",
    "fractional and zero shared batch quantities preserve inventory",
    "low stock warning highlights colors at or below threshold",
    "low stock warning shows total replenishment amount",
    "low stock warning shows inventory total after replenishment",
    "low stock warning shows per-color replenishment amount",
    "low stock warning caps long lists and summarizes hidden low-stock colors",
    "low stock warning keeps replenishment action visible and disabled when every threshold color is already at target",
    "low stock replenishment target can be adjusted",
    "low stock replenishment target can be reset to default",
    "low stock reset notice confirms default target",
    "fractional low stock replenishment target shows default-value hint",
    "low stock warning can generate replenishment batch rows",
    "low stock replenishment notice summarizes target and total amount",
    "low stock replenishment notice shows inventory total after replenishment",
    "low stock replenishment action exposes an explicit batch-fill label",
    "low stock replenishment action closes pending color suggestions",
    "data overview low-stock fill returns to inventory batch input",
    "bottom tab switch closes pending color suggestions",
    "inventory filters expose natural labels for all, empty, low-stock, enough, and empty states",
    "inventory filter switch closes pending color suggestions",
    "inventory filter summary shows filtered color and bead totals",
    "inventory list search narrows swatches by COCO code",
    "inventory list search combines with stock filters",
    "inventory search result swatches show the matched MARD or COCO source",
    "inventory list search empty state distinguishes search from filter-only empty states",
    "inventory empty states suggest clear or restore next actions",
    "inventory list search can be cleared",
    "inventory filter and search can be restored together",
    "batch palette shortcut fills all MARD/COCO rows",
    "batch palette shortcut clears stale shared amount",
    "batch palette shortcut closes pending color suggestions",
    "batch palette shortcut notice summarizes inserted rows",
    "batch palette shortcut notice explains existing batch input replacement",
    "batch reset clears palette rows and amount",
    "batch reset notice confirms cleared rows and amount",
    "batch reset closes pending color suggestions",
    "batch reset is disabled until batch rows or amount are entered",
    "blank batch inventory edit keeps apply action disabled",
    "batch preview shows merged per-color current delta and next counts",
    "batch preview shows actual clamped impact when a deduction exceeds stock",
    "batch preview summary shows actual clamped total when deductions exceed stock",
    "batch preview shows account inventory total before and after applying",
    "batch preview caps long impact lists and summarizes hidden impact totals",
    "batch preview hidden impact summary shows actual clamped total when deductions exceed stock",
    "batch preview hides impact rows when there are no valid deltas",
    "batch preview truncates very long input with visible full-apply notice",
    "batch apply fully parses rows beyond the preview window",
    "inventory swatch fills single-edit inputs",
    "inventory swatch selection closes pending color suggestions",
    "inventory swatch selection notice includes current stock",
    "inventory swatch selection notice explains reused single-edit amount",
    "inventory swatch labels include current counts",
    "missing single inventory amount shows failure notice and preserves inventory",
    "correcting single inventory input clears the stale validation notice",
    "invalid single inventory edit shows failure notice and preserves inventory",
    "invalid single inventory edit preserves editable input without entering save busy state",
    "invalid batch inventory edit shows actionable failure notice and preserves inventory",
    "correcting batch inventory input clears the stale validation notice",
    "invalid batch inventory edit preserves editable input without entering save busy state",
    "new account name input can be cleared after save failure",
    "new account name clear notice confirms cleared pending name",
    "COCO query through UI",
    "COCO query fills the paired MARD code for edit and replenishment actions",
    "query result shows target-reached status without zero replenishment copy",
    "query result shows low-stock status",
    "query result updates in a named live region",
    "query result shows when no active pattern needs the color",
    "query result explains disabled edit, replenishment, and pattern-shortage actions",
    "query result shows exact replenishment amount",
    "query result can fill replenishment batch row",
    "query replenishment notice shows inventory total after replenishment",
    "query replenishment action closes pending color suggestions",
    "query result caps long pattern demand lists and summarizes hidden related patterns",
    "query result fills single-edit inputs",
    "query inputs can be cleared from the result card",
    "query clear notice confirms cleared query fields",
    "query clear closes pending color suggestions",
    "unknown color query shows an explicit empty state",
    "unknown color query echoes the unmatched user input",
    "unknown color query shows no stock status",
    "reselecting the active account preserves transient inventory inputs",
    "reselecting the active account shows busy progress while account totals are summarized",
    "reselecting the active account disables account controls and tabs while summarizing",
    "account creation save failure keeps typed name and active account",
    "account creation save failure preserves active account data snapshot",
    "account creation button recovers after save failure",
    "account creation succeeds after save failure retry",
    "account creation and switch through UI",
    "account creation exposes an explicit create-and-switch label",
    "account creation completion summarizes empty account totals",
    "account creation controls explain save busy state",
    "account creation button is disabled while local persistence is pending",
    "new account name input is disabled during account creation save",
    "new account name clear button is disabled while account creation save is pending",
    "new account name clear button explains save busy state",
    "blank account creation keeps create action disabled with a reason label",
    "account switch save failure keeps active account and transient inputs",
    "account switch save failure preserves active account data snapshot",
    "account switch button recovers after save failure",
    "account switch succeeds after save failure retry",
    "account switch controls expose current-account selected state",
    "account switch controls explain save busy state",
    "account switch completion summarizes inventory and pattern totals",
    "account switch clears pending account rename editor",
    "account switch clears pending new-account name",
    "account switch closes pending color suggestions",
    "transient inventory inputs reset after account switch",
    "account switch resets inventory search",
    "account switch resets inventory filter to all",
    "account switch resets pattern search",
    "account switch resets pattern filter to all",
  ],
  "account-management-report": [
    "account rename opens inline edit controls",
    "account list shows inventory totals before account management",
    "account list shows pattern bead totals before account management",
    "account list shows pattern readiness totals before account management",
    "account list shows deducted pattern totals before account management",
    "account management controls expose inventory and pattern summaries to assistive technology",
    "account list shows low-stock replenishment needs before account management",
    "account list shows target-reached low-stock accounts without zero replenishment copy",
    "active account card low-stock fill returns to inventory batch input",
    "active account card low-stock fill explains global busy state",
    "account search narrows list by account name",
    "account search narrows list by inventory color",
    "account search narrows list by pattern name",
    "account search result cards show the matched account, inventory, or pattern source",
    "account search empty state is explicit",
    "account search empty state suggests clearing or changing keywords",
    "account search can be cleared",
    "account search can be restored from the summary",
    "blank account creation keeps create action disabled with a reason label",
    "duplicate account creation shows failure notice and preserves account list",
    "correcting new account name clears the stale duplicate-name notice",
    "duplicate account rename shows failure notice and preserves account name",
    "correcting account rename input clears the stale duplicate-name notice",
    "unchanged account rename exits edit mode without saving",
    "renamed account appears in account list and old name is removed",
    "account rename save failure keeps editable name and restores account list",
    "account rename save failure preserves active account data snapshot",
    "account rename save button recovers after save failure",
    "account rename succeeds after save failure retry",
    "account rename name input can be cleared after save failure",
    "blank account rename keeps save action disabled with a reason label",
    "account rename clear notice confirms cleared pending name",
    "account rename inline controls expose explicit cancel and save labels",
    "account rename cancel closes inline editor without renaming the account",
    "account rename shows busy state while local persistence is pending",
    "account rename save button is disabled while local persistence is pending",
    "account rename card action label explains save busy state",
    "account rename cancel button is disabled while local persistence is pending",
    "account rename name input is disabled during account rename save",
    "account rename clear button is disabled while local persistence is pending",
    "account rename clear button explains save busy state",
    "account search input is disabled during account save",
    "account search controls explain global busy state during account save",
    "account main card label explains global busy state during account save",
    "non-active account delete uses in-app confirmation",
    "account delete confirmation summarizes inventory and pattern impact",
    "account delete cancel closes confirmation without deleting the account",
    "account delete save failure keeps confirmation open and restores account list",
    "account delete save failure preserves active account data snapshot",
    "account delete controls recover after save failure",
    "account delete cancel works after save failure",
    "account delete succeeds after save failure retry",
    "account delete confirmation dialog exposes a stable label",
    "account delete shows busy state while local persistence is pending",
    "account delete confirm button is disabled while local persistence is pending",
    "account delete card action label explains save busy state",
    "account delete confirm button explains save busy state",
    "account delete cancel button is disabled while local persistence is pending",
    "account delete cancel explains save busy state",
    "active account delete switches to a remaining account",
    "active account delete notice names the next active account",
    "deleted account inventory is no longer visible",
    "last remaining account delete button is disabled",
    "last remaining account delete explains why it is disabled and labels the retained account",
    "account rename completion summarizes old and new names",
    "account delete completion summarizes removed account impact",
    "visible completion notices after account rename and delete",
  ],
  "excel-import-report": [
    "web file picker opens from the Excel import button",
    "Excel import button exposes an explicit inventory-delta action label",
    "Excel import format hint explains required columns and signed quantities",
    "xlsx fixture imports three inventory deltas",
    "positive imported deltas merge into existing inventory",
    "negative imported delta decrements existing inventory",
    "Excel rows missing zero or fractional quantities are ignored without creating no-op records",
    "visible completion notice after Excel import",
    "Excel import save failure restores inventory and clears busy state",
    "Excel import save failure preserves active account inventory snapshot",
    "Excel import save failure preserves active account data snapshot",
    "Excel import button recovers after save failure",
    "Excel import succeeds after save failure retry",
    "empty Excel import shows actionable failure notice and preserves inventory",
    "empty Excel import preserves active account inventory snapshot",
    "empty Excel import preserves active account data snapshot",
  ],
  "pattern-actions-report": [
    "pattern detail action entry through UI",
    "pattern list shows recognition method labels",
    "pattern list shows total bead usage before opening detail",
    "pattern list shows stock readiness before opening the action dialog",
    "pattern list shows first missing color and amount before opening the action dialog",
    "pattern list shows total missing bead count before opening the action dialog",
    "pattern readiness filters show all, ready, shortage, deducted, and empty states",
    "pattern filter summary shows filtered pattern count and total bead usage",
    "pattern filter summary shows combined shortage for currently visible patterns",
    "pattern filter summary shows inventory total after filling combined shortage",
    "pattern filter summary shows combined readiness when visible patterns can be made together",
    "pattern filter summary excludes deducted and unavailable patterns from combined shortage",
    "combined pattern shortage can be copied into batch inventory input",
    "combined pattern shortage copy returns to inventory batch input",
    "combined pattern shortage copy notice summarizes filtered pattern count and missing bead total",
    "combined pattern shortage copy notice shows inventory total after filling shortage",
    "combined pattern shortage fill is disabled when current pattern filter has no shortage",
    "pattern list search narrows cards by pattern name",
    "pattern list search narrows cards by recognized COCO code",
    "pattern list search combines with readiness filters",
    "pattern search result cards show the matched pattern name or color source",
    "pattern list search empty state is explicit",
    "pattern empty states suggest clear or restore next actions",
    "pattern list search can be cleared",
    "pattern filter and search can be restored together",
    "pattern detail rows show current stock and shortage",
    "pattern detail summary shows total usage and stock readiness",
    "pattern detail summary shows inventory total after filling shortage",
    "pattern detail shortage action fills batch replenishment input",
    "pattern detail rows use natural MARD sorting",
    "pattern detail rows can fill inventory edit inputs",
    "pattern detail inventory edit notice includes current stock",
    "pattern detail inventory edit also updates the query result",
    "query result shows selected color demand from active patterns",
    "query result excludes deducted patterns from active demand",
    "query result pattern shortage fill is disabled when the selected color has no active pattern shortage",
    "query result pattern shortage can be copied into batch inventory input",
    "query result pattern shortage fill closes pending color suggestions",
    "query result pattern shortage copy notice summarizes the selected color and missing bead total",
    "query result pattern shortage copy notice shows inventory total after filling shortage",
    "pattern detail modal exposes a stable label",
    "pattern deduct action and dialog are labelled as deduct instead of select",
    "pattern action dialog exposes explicit normal deduct, fill-shortage, and force-deduct labels",
    "pattern action and delete confirmation dialogs expose stable labels",
    "available pattern enables deduct and disables rollback",
    "normal pattern deduct through UI",
    "pattern deduct completion summarizes affected colors and bead totals",
    "pattern list shows deducted impact summary after normal deduct",
    "deducted pattern card explains rollback-first recovery before repeat deduct or re-recognition",
    "account list shows deducted pattern totals after pattern deduct",
    "pattern action cancel closes dialog without deducting inventory",
    "pattern deduct save failure keeps action dialog and restores inventory",
    "pattern deduct save failure preserves active account data snapshot",
    "pattern deduct controls recover after save failure",
    "pattern deduct cancel works after save failure",
    "pattern deduct succeeds after save failure retry",
    "pattern deduct shows busy state while local persistence is pending",
    "pattern deduct confirm button is disabled while local persistence is pending",
    "pattern action cancel button is disabled while local persistence is pending",
    "pattern action cancel explains save busy state",
    "pattern detail and zoom entry points are disabled while local persistence is pending",
    "pattern zoom button is disabled while local persistence is pending",
    "pattern zoom button explains global busy state during pattern save",
    "pattern detail close button is disabled while local persistence is pending",
    "pattern detail close button explains global busy state during pattern save",
    "pattern detail inventory edit button is disabled while local persistence is pending",
    "pattern detail inventory edit button explains global busy state during pattern save",
    "pattern detail shortage fill button is disabled while local persistence is pending",
    "pattern detail shortage fill button explains generation busy state during pattern save",
    "pattern rollback button is disabled while local persistence is pending",
    "pattern rollback button explains global busy state during pattern save",
    "pattern export button is disabled while local persistence is pending",
    "pattern export button explains global busy state during pattern save",
    "pattern delete button is disabled while local persistence is pending",
    "pattern delete button explains global busy state during pattern save",
    "pattern detail shortage fill explains global busy state",
    "available pattern action buttons explain global busy state",
    "available pattern action buttons show their active labels",
    "deducted pattern disables repeat deduct and rerun while enabling rollback",
    "pattern rollback through UI",
    "pattern rollback confirmation previews restored inventory",
    "pattern rollback cancel closes confirmation without changing inventory",
    "pattern rollback completion summarizes restored colors and bead totals",
    "pattern deducted summary clears after rollback",
    "pattern deducted summary caps long lists and summarizes hidden deducted colors",
    "pattern rollback save failure keeps deducted state and inventory",
    "pattern rollback save failure preserves active account data snapshot",
    "pattern rollback controls recover after save failure",
    "pattern rollback cancel works after save failure",
    "pattern rollback succeeds after save failure retry",
    "pattern rollback shows busy state while local persistence is pending",
    "pattern rollback confirm button is disabled while local persistence is pending",
    "pattern rollback confirm button explains save busy state",
    "pattern rollback cancel button is disabled while local persistence is pending",
    "pattern rollback cancel explains save busy state",
    "rolled back pattern re-enables deduct and disables rollback",
    "shortage explanation through UI",
    "pattern action dialog previews deduction totals",
    "pattern action dialog caps long deduction previews and summarizes hidden colors",
    "pattern deduct dialog explains confirmation will update inventory and mark deducted",
    "pattern deduct dialog labels disabled normal deduct while shortages remain",
    "pattern action dialog rows use natural MARD sorting",
    "pattern workbook rows use natural MARD sorting",
    "shortage dialog shows total missing bead count",
    "shortage dialog shows inventory total after filling shortage",
    "shortage dialog caps long lists and summarizes hidden missing colors",
    "shortage can be copied into batch inventory input",
    "shortage copy closes dialog and returns to inventory batch input",
    "shortage copy notice summarizes pattern name and total missing bead count",
    "shortage copy notice shows inventory total after filling shortage",
    "force pattern deduct clamps missing inventory through UI",
    "force pattern deduct button is disabled while local persistence is pending",
    "force pattern deduct dialog explains save busy state",
    "pattern list shows forced deduct impact summary",
    "forced pattern rollback restores only the actually deducted inventory",
    "pattern workbook download through UI",
    "pattern workbook downloaded content matches selected pattern beads",
    "pattern export shows busy progress and disables duplicate export while preparing workbook",
    "pattern export disables other pattern actions while preparing workbook",
    "pattern export completion summarizes exported colors and bead totals",
    "pattern export download failure shows error notice and clears busy state",
    "pattern export download failure preserves active account data snapshot",
    "pattern export button recovers after download failure",
    "pattern export succeeds after download failure retry",
    "pattern delete confirmation through UI",
    "pattern delete confirmation exposes an explicit confirm label",
    "pattern delete confirmation previews removed usage and unchanged inventory",
    "pattern delete cancel closes confirmation without deleting the pattern",
    "pattern delete save failure keeps confirmation open and restores pattern list",
    "pattern delete save failure preserves active account data snapshot",
    "pattern delete controls recover after save failure",
    "pattern delete cancel works after save failure",
    "pattern delete succeeds after save failure retry",
    "pattern delete shows busy state while local persistence is pending",
    "pattern delete confirm button is disabled while local persistence is pending",
    "pattern delete confirm button explains save busy state",
    "pattern delete cancel button is disabled while local persistence is pending",
    "pattern delete cancel explains save busy state",
    "pattern delete completion summarizes removed usage and unchanged inventory",
    "visible completion notices after pattern actions",
  ],
  "pattern-import-report": [
    "web file picker opens from the pattern import button",
    "pattern import button exposes an explicit image-recognition action label",
    "pattern name hint explains blank names use the image file name",
    "pattern import flow hint explains background recognition and completion feedback",
    "pattern name input can be cleared before import",
    "pattern name clear notice confirms cleared pending name",
    "generated JPEG pattern imports into pattern management",
    "browser base64 recognition completes through the UI",
    "legend-usage recognition note states the labeled color table took priority over grid-color estimation",
    "recognized bead counts are visible in pattern detail",
    "visible completion notice after pattern image import",
    "pattern import completion notice shows recognition method",
    "pattern import completion notice summarizes recognized color and bead totals",
    "pattern import save failure preserves name and leaves no pattern record",
    "pattern import save failure preserves active account data snapshot",
    "pattern import button recovers after save failure",
    "pattern import succeeds after save failure retry",
    "invalid pattern image shows failure notice and clears busy state",
    "invalid pattern image preserves active account data snapshot",
    "invalid pattern image import button recovers after failure",
    "pattern import retry clears stale failure panel",
    "pattern name clear also clears stale failure panel",
    "cancelled retry after failed pattern import leaves no failed pattern record",
    "invalid pattern image import succeeds after failure retry",
  ],
  "pattern-rerun-report": [
    "available pattern exposes a re-recognition action",
    "pattern re-recognition reuses the saved image without opening the file picker",
    "pattern re-recognition keeps the transient recognizing state out of saved data",
    "pattern re-recognition save failure restores previous recognition result",
    "pattern re-recognition button recovers after save failure",
    "pattern re-recognition succeeds after save failure retry",
    "pattern re-recognition shows busy progress and an in-list recognition progress row",
    "recognizing pattern action buttons explain pending recognition",
    "pattern re-recognition completion notice summarizes recognized color count",
    "pattern re-recognition completion notice shows recognition method",
    "pattern re-recognition completion notice summarizes recognized bead total",
    "pattern re-recognition updates the method label, bead count, and detail note",
    "pattern re-recognition keeps the pattern available for normal deduct",
    "deducted pattern disables re-recognition until rollback and labels it as already deducted",
  ],
  "failed-pattern-rerun-report": [
    "failed pattern shows the recognition failure reason in the pattern card",
    "failed pattern card explains recovery actions and unavailable usage actions",
    "failed pattern appears in the recognition anomaly filter",
    "failed pattern keeps detail and deduct disabled before recovery",
    "failed pattern exposes a re-recognition recovery action",
    "failed pattern re-recognition shows busy progress and an in-list recognition progress row",
    "failed pattern recovery completion notice shows recognition method",
    "failed pattern recovery completion notice summarizes recognized color and bead totals",
    "failed pattern recovery removes the pattern from the recognition anomaly filter",
    "failed pattern recovery clears the stale failure reason",
    "failed pattern recovery re-enables detail and deduct actions",
    "failed pattern recovery persists the recognized bead total",
    "failed pattern recovery detail note states the successful recognition method",
  ],
  "empty-success-pattern-report": [
    "successful pattern with zero usage is shown as recognized but unavailable",
    "empty successful pattern card explains that no actionable usage was recognized",
    "empty successful pattern detail action labels the missing detail reason",
    "empty successful pattern deduct action labels no usable pattern usage",
    "empty successful pattern export action labels no usable pattern usage",
    "empty successful pattern deduct action stays disabled and does not open the deduct dialog",
    "empty successful pattern detail action stays disabled and does not open the detail dialog",
  ],
  "real-pattern-import-report": [
    "real downloaded WebP pattern opens from the web file picker",
    "real WebP import uses the explicit pattern image recognition action",
    "browser image conversion feeds WebP content into recognition",
    "fallback grid-color recognition completes when no trusted labeled color table is found",
    "real WebP recognized color count is recorded without exceeding source-page color count",
    "real WebP detail header shows grid-color method and persisted total bead count",
    "grid-color recognition note states no trusted labeled color table was used",
    "recognized H7 black bead row is visible in pattern detail",
    "visible completion notice after real WebP pattern import",
    "real WebP import completion notice shows recognition method",
    "real WebP import completion notice summarizes recognized color and bead totals",
  ],
  "backup-import-report": [
    "web file picker opens from the backup import button",
    "backup import button exposes an explicit current-account action label",
    "data screen explains the active backup import target before file selection",
    "data screen explains backup import merge behavior before file selection",
    "data screen explains export file use cases before backup import",
    "data screen explains full backup ZIP versus inventory Excel import files",
    "backup zip fixture imports into the active account",
    "imported inventory merges with existing active-account inventory",
    "imported pattern and image record appear in pattern management",
    "imported backup pattern image opens in the full-screen viewer after restore",
    "backup import completion summarizes imported inventory and pattern totals",
    "backup import completion names target account and merged totals",
    "backup import save failure restores account data and clears busy state",
    "backup import save failure preserves active account data snapshot",
    "backup import button recovers after save failure",
    "backup import succeeds after save failure retry",
    "backup import with missing pattern image keeps pattern, reports image recovery warning, and labels unavailable image actions",
    "backup import with missing pattern image keeps a persistent card explanation while usage stays available",
    "dirty backup import sanitizes fractional, negative, and unknown inventory rows",
    "dirty backup import filters invalid pattern beads and empty patterns",
    "source account remains isolated after importing into the backup account",
    "account switch resets pattern filter to all",
    "visible completion notice after backup import",
    "invalid backup import shows friendly failure notice and preserves account data",
    "corrupt backup manifest shows friendly failure notice and preserves account data",
    "missing backup manifest shows failure notice and preserves account data",
    "incompatible backup manifest shows failure notice and preserves account data",
    "incomplete backup manifest shows failure notice and preserves account data",
    "invalid backup imports preserve active account inventory and patterns",
    "invalid backup imports preserve active account data snapshot",
  ],
  "busy-interactions-report": [
    "Excel import shows busy live region before file selection completes",
    "single inventory save shows busy live region before local persistence completes",
    "busy live region is exposed as a progressbar",
    "busy live region includes a visible progress indicator",
    "busy live region explains completion feedback",
    "single inventory save disables edit controls while local persistence is pending",
    "single inventory code input is disabled during inventory save",
    "single inventory amount input is disabled during inventory save",
    "Excel import button is disabled while the file picker is pending",
    "Excel import button explains selection and import busy phases",
    "Excel import busy state is checked through the explicit inventory-delta action label",
    "inventory edit and query inputs expose explicit purpose labels",
    "inventory mutating controls are disabled while a file action is pending",
    "inventory mutating controls explain global busy state",
    "single inventory apply button is disabled while a file action is pending",
    "single inventory clear button is disabled while a file action is pending",
    "batch inventory apply button is disabled while a file action is pending",
    "query action controls explain global busy state",
    "query clear button is disabled while a file action is pending",
    "query edit button is disabled while a file action is pending",
    "query replenish button is disabled while a file action is pending",
    "query pattern shortage fill button is disabled while a file action is pending",
    "inventory search and target controls explain global busy state",
    "inventory search clear button is disabled while a file action is pending",
    "inventory color edit card is disabled while a file action is pending",
    "low-stock target reset button is disabled while a file action is pending",
    "low-stock fill button is disabled while a file action is pending",
    "inventory edit inputs are read-only while a file action is pending",
    "query inputs and clear action are disabled while a file action is pending",
    "query MARD input is disabled while a file action is pending",
    "query COCO input is disabled while a file action is pending",
    "batch inventory inputs expose explicit purpose labels",
    "batch inventory code list is read-only while a file action is pending",
    "batch shared amount input is read-only while a file action is pending",
    "batch palette fill button is disabled while a file action is pending",
    "batch reset is disabled while a file action is pending",
    "batch reset button is disabled while a file action is pending",
    "inventory filters are disabled while a file action is pending",
    "inventory shortage filter button is disabled while a file action is pending",
    "busy inventory filters do not change the active inventory list",
    "bottom tabs are disabled while a long action is pending",
    "pattern tab is disabled while a long action is pending",
    "account tab is disabled while a long action is pending",
    "bottom tabs expose explicit destination labels",
    "bottom tabs expose inventory, pattern, data, and account summary labels",
    "busy bottom tabs do not switch the active screen",
    "backup import shows busy live region before file selection completes",
    "backup import disables data action buttons while the file picker is pending",
    "backup import and export buttons explain selection, import, and blocked busy phases",
    "backup import button is disabled during backup import selection",
    "inventory export button is disabled during backup import selection",
    "backup export button is disabled during backup import selection",
    "backup export button explains global busy state during backup import",
    "data overview low-stock fill button is disabled during backup import selection",
    "data overview low-stock fill explains global busy state",
    "backup import disables access to other tabs while the file picker is pending",
    "backup import disables pattern tab while the file picker is pending",
    "backup import disables account tab while the file picker is pending",
    "pattern import shows busy live region before image selection completes",
    "pattern name input exposes an explicit purpose label",
    "pattern name input is read-only while image selection is pending",
    "pattern search input is read-only while image selection is pending",
    "pattern name clear button is disabled while image selection is pending",
    "pattern search clear button is disabled while image selection is pending",
    "pattern import button is disabled while the file picker is pending",
    "pattern import button explains selection, preparation, and recognition busy phases",
    "pattern import button is disabled during image preparation",
    "pattern import busy state is checked through the explicit image-recognition action label",
    "pattern import shows recognition busy live region after fixture selection",
    "pattern setup controls explain global busy state",
    "pattern filters are disabled while image selection is pending",
    "filtered pattern shortage fill button is disabled while image selection is pending",
    "pattern anomaly filter button is disabled while image selection is pending",
    "busy pattern anomaly filter does not change the active pattern list",
    "busy pattern filters do not change the active pattern list",
    "notice dismissal is disabled while a long action is pending",
    "busy notice dismissal does not hide the existing operation notice",
    "pattern import shows an in-list recognition progress row while image recognition is pending",
    "file picker cancellation shows a completion notice and clears busy state",
    "Excel picker cancellation restores the import button",
    "Excel picker cancellation preserves active account data snapshot",
    "backup picker cancellation restores the import button",
    "backup picker cancellation preserves active account data snapshot",
    "pattern picker cancellation restores the import button",
    "pattern picker cancellation preserves active account data snapshot",
    "long file-based actions still show completion notices after fixture selection",
    "Excel import shows parsing and save busy phases after fixture selection",
    "backup import shows parsing sanitize restore and save busy phases after fixture selection",
    "pattern import shows preparation and recognition busy phases after fixture selection",
  ],
  "persistence-report": [
    "startup loading state exposes an accessible progress label",
    "startup loading state exposes a visible progress indicator",
    "startup storage load failure recovers to editable default account",
    "corrupt saved state recovers to editable default account with a visible notice",
    "corrupt saved state recovery accepts a new inventory save",
    "startup storage load failure recovery accepts a new inventory save",
    "startup storage load failure recovery persists saved inventory after reload",
    "inventory edit persists after page reload",
    "created account remains active after page reload",
    "imported pattern remains available after page reload",
    "secondary account inventory remains isolated from default account",
    "secondary account patterns remain isolated from default account",
  ],
  "layout-audit-report": [
    "inventory screen text overflow",
    "patterns screen text overflow",
    "pattern action dialog layout",
    "pattern detail modal layout",
    "data screen action layout",
    "accounts screen action layout",
    "visible interactive touch target sizes",
    "interactive element overlap",
    "visible text contrast against rendered backgrounds",
    "console errors and warnings during layout audit",
  ],
};

const completionNoticeCoverage = [
  {
    id: "inventory-edit",
    action: "single, COCO-only, negative, and batch inventory edits",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "visible completion notice after inventory edit",
  },
  {
    id: "invalid-single-inventory-edit",
    action: "invalid single inventory edit",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "invalid single inventory edit shows failure notice and preserves inventory",
  },
  {
    id: "single-inventory-save-failure",
    action: "single inventory save failure",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItems: [
      "single inventory save failure keeps typed amount and restores inventory",
      "single inventory save failure preserves active account data snapshot",
      "single inventory apply button recovers after save failure",
      "single inventory apply succeeds after save failure retry",
    ],
  },
  {
    id: "batch-inventory-save-failure",
    action: "batch inventory save failure",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItems: [
      "batch inventory save failure keeps rows and restores inventory",
      "batch inventory save failure preserves active account data snapshot",
      "batch inventory apply button recovers after save failure",
      "batch inventory apply succeeds after save failure retry",
    ],
  },
  {
    id: "invalid-single-inventory-edit-input-preservation",
    action: "invalid single inventory edit input preservation",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItems: [
      "correcting single inventory input clears the stale validation notice",
      "invalid single inventory edit preserves editable input without entering save busy state",
    ],
  },
  {
    id: "fractional-single-inventory-edit",
    action: "fractional single inventory edit",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "fractional single inventory amount is rejected without changing inventory",
  },
  {
    id: "fractional-batch-inventory-edit",
    action: "fractional batch inventory edit",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "fractional and zero batch row amounts are ignored without changing inventory",
  },
  {
    id: "invalid-batch-inventory-edit",
    action: "invalid batch inventory edit",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "invalid batch inventory edit shows actionable failure notice and preserves inventory",
  },
  {
    id: "invalid-batch-inventory-edit-input-preservation",
    action: "invalid batch inventory edit input preservation",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItems: [
      "correcting batch inventory input clears the stale validation notice",
      "invalid batch inventory edit preserves editable input without entering save busy state",
    ],
  },
  {
    id: "account-management",
    action: "account rename and delete",
    reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
    checkedItem: "visible completion notices after account rename and delete",
  },
  {
    id: "account-create-save-failure",
    action: "account creation save failure",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItems: [
      "account creation save failure keeps typed name and active account",
      "account creation save failure preserves active account data snapshot",
      "account creation button recovers after save failure",
      "account creation succeeds after save failure retry",
    ],
  },
  {
    id: "account-switch-save-failure",
    action: "account switch save failure",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItems: [
      "account switch save failure keeps active account and transient inputs",
      "account switch save failure preserves active account data snapshot",
      "account switch button recovers after save failure",
      "account switch succeeds after save failure retry",
    ],
  },
  {
    id: "account-rename-save-failure",
    action: "account rename save failure",
    reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
    checkedItems: [
      "account rename save failure keeps editable name and restores account list",
      "account rename save failure preserves active account data snapshot",
      "account rename save button recovers after save failure",
      "account rename succeeds after save failure retry",
    ],
  },
  {
    id: "account-rename-clear-after-failure",
    action: "account rename input clear after failure",
    reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
    checkedItems: [
      "correcting new account name clears the stale duplicate-name notice",
      "correcting account rename input clears the stale duplicate-name notice",
      "account rename name input can be cleared after save failure",
      "blank account rename keeps save action disabled with a reason label",
    ],
  },
  {
    id: "account-delete-save-failure",
    action: "account delete save failure",
    reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
    checkedItems: [
      "account delete save failure keeps confirmation open and restores account list",
      "account delete save failure preserves active account data snapshot",
      "account delete controls recover after save failure",
      "account delete cancel works after save failure",
      "account delete succeeds after save failure retry",
    ],
  },
  {
    id: "excel-import",
    action: "Excel inventory import",
    reports: ["desktop-excel-import-report.json", "mobile-excel-import-report.json"],
    checkedItem: "visible completion notice after Excel import",
  },
  {
    id: "excel-import-save-failure",
    action: "Excel inventory import save failure",
    reports: ["desktop-excel-import-report.json", "mobile-excel-import-report.json"],
    checkedItems: [
      "Excel import save failure restores inventory and clears busy state",
      "Excel import save failure preserves active account inventory snapshot",
      "Excel import save failure preserves active account data snapshot",
      "Excel import button recovers after save failure",
      "Excel import succeeds after save failure retry",
    ],
  },
  {
    id: "empty-excel-import",
    action: "empty Excel inventory import",
    reports: ["desktop-excel-import-report.json", "mobile-excel-import-report.json"],
    checkedItems: [
      "empty Excel import shows actionable failure notice and preserves inventory",
      "empty Excel import preserves active account inventory snapshot",
      "empty Excel import preserves active account data snapshot",
    ],
  },
  {
    id: "pattern-actions",
    action: "pattern deduct, rollback, force deduct, export, and delete",
    reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
    checkedItem: "visible completion notices after pattern actions",
  },
  {
    id: "pattern-deduct-save-failure",
    action: "pattern deduct save failure",
    reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
    checkedItems: [
      "pattern deduct save failure keeps action dialog and restores inventory",
      "pattern deduct save failure preserves active account data snapshot",
      "pattern deduct controls recover after save failure",
      "pattern deduct cancel works after save failure",
      "pattern deduct succeeds after save failure retry",
    ],
  },
  {
    id: "pattern-rollback-save-failure",
    action: "pattern rollback save failure",
    reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
    checkedItems: [
      "pattern rollback save failure keeps deducted state and inventory",
      "pattern rollback save failure preserves active account data snapshot",
      "pattern rollback controls recover after save failure",
      "pattern rollback cancel works after save failure",
      "pattern rollback succeeds after save failure retry",
    ],
  },
  {
    id: "pattern-delete-save-failure",
    action: "pattern delete save failure",
    reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
    checkedItems: [
      "pattern delete save failure keeps confirmation open and restores pattern list",
      "pattern delete save failure preserves active account data snapshot",
      "pattern delete controls recover after save failure",
      "pattern delete cancel works after save failure",
      "pattern delete succeeds after save failure retry",
    ],
  },
  {
    id: "pattern-export-download-failure",
    action: "pattern workbook export download failure",
    reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
    checkedItems: [
      "pattern export download failure shows error notice and clears busy state",
      "pattern export download failure preserves active account data snapshot",
      "pattern export button recovers after download failure",
      "pattern export succeeds after download failure retry",
    ],
  },
  {
    id: "pattern-rerun-recognition",
    action: "pattern re-recognition",
    reports: ["desktop-pattern-rerun-report.json", "mobile-pattern-rerun-report.json"],
    checkedItems: [
      "available pattern exposes a re-recognition action",
      "pattern re-recognition reuses the saved image without opening the file picker",
      "pattern re-recognition keeps the transient recognizing state out of saved data",
      "pattern re-recognition save failure restores previous recognition result",
      "pattern re-recognition button recovers after save failure",
      "pattern re-recognition succeeds after save failure retry",
      "pattern re-recognition shows busy progress and an in-list recognition progress row",
      "recognizing pattern action buttons explain pending recognition",
      "pattern re-recognition completion notice summarizes recognized color count",
      "pattern re-recognition completion notice shows recognition method",
      "pattern re-recognition completion notice summarizes recognized bead total",
      "pattern re-recognition updates the method label, bead count, and detail note",
      "deducted pattern disables re-recognition until rollback and labels it as already deducted",
    ],
  },
  {
    id: "failed-pattern-rerun-recovery",
    action: "failed pattern re-recognition recovery",
    reports: ["desktop-failed-pattern-rerun-report.json", "mobile-failed-pattern-rerun-report.json"],
    checkedItems: [
      "failed pattern shows the recognition failure reason in the pattern card",
      "failed pattern card explains recovery actions and unavailable usage actions",
      "failed pattern appears in the recognition anomaly filter",
      "failed pattern keeps detail and deduct disabled before recovery",
      "failed pattern exposes a re-recognition recovery action",
      "failed pattern re-recognition shows busy progress and an in-list recognition progress row",
      "failed pattern recovery completion notice shows recognition method",
      "failed pattern recovery completion notice summarizes recognized color and bead totals",
      "failed pattern recovery removes the pattern from the recognition anomaly filter",
      "failed pattern recovery clears the stale failure reason",
      "failed pattern recovery re-enables detail and deduct actions",
      "failed pattern recovery persists the recognized bead total",
      "failed pattern recovery detail note states the successful recognition method",
    ],
  },
  {
    id: "generated-pattern-import",
    action: "generated pattern image import",
    reports: ["desktop-pattern-import-report.json", "mobile-pattern-import-report.json"],
    checkedItems: [
      "visible completion notice after pattern image import",
      "pattern import completion notice shows recognition method",
      "pattern import completion notice summarizes recognized color and bead totals",
      "legend-usage recognition note states the labeled color table took priority over grid-color estimation",
    ],
  },
  {
    id: "pattern-import-save-failure",
    action: "pattern image import save failure",
    reports: ["desktop-pattern-import-report.json", "mobile-pattern-import-report.json"],
    checkedItems: [
      "pattern import save failure preserves name and leaves no pattern record",
      "pattern import save failure preserves active account data snapshot",
      "pattern import button recovers after save failure",
      "pattern import succeeds after save failure retry",
    ],
  },
  {
    id: "invalid-pattern-import",
    action: "invalid pattern image import",
    reports: ["desktop-pattern-import-report.json", "mobile-pattern-import-report.json"],
    checkedItems: [
      "invalid pattern image shows failure notice and clears busy state",
      "invalid pattern image preserves active account data snapshot",
      "invalid pattern image import button recovers after failure",
      "invalid pattern image import succeeds after failure retry",
    ],
  },
  {
    id: "downloaded-webp-pattern-import",
    action: "downloaded WebP pattern image import",
    reports: ["desktop-real-pattern-import-report.json", "mobile-real-pattern-import-report.json"],
    checkedItems: [
      "visible completion notice after real WebP pattern import",
      "fallback grid-color recognition completes when no trusted labeled color table is found",
      "real WebP recognized color count is recorded without exceeding source-page color count",
      "real WebP detail header shows grid-color method and persisted total bead count",
      "grid-color recognition note states no trusted labeled color table was used",
      "recognized H7 black bead row is visible in pattern detail",
      "real WebP import completion notice shows recognition method",
      "real WebP import completion notice summarizes recognized color and bead totals",
    ],
  },
  {
    id: "backup-import",
    action: "full backup import",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItem: "visible completion notice after backup import",
  },
  {
    id: "inventory-export-download-failure",
    action: "inventory Excel export download failure",
    reports: ["desktop-report.json", "mobile-report.json"],
    checkedItems: [
      "inventory export download failure shows error notice and clears busy state",
      "inventory export download failure preserves active account data snapshot",
      "inventory export button recovers after download failure",
      "inventory export succeeds after download failure retry",
    ],
  },
  {
    id: "backup-export-download-failure",
    action: "full backup export download failure",
    reports: ["desktop-report.json", "mobile-report.json"],
    checkedItems: [
      "full backup export download failure shows error notice and clears busy state",
      "full backup export download failure preserves active account data snapshot",
      "full backup export button recovers after download failure",
      "full backup export succeeds after download failure retry",
    ],
  },
  {
    id: "backup-import-save-failure",
    action: "full backup import save failure",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItems: [
      "backup import save failure restores account data and clears busy state",
      "backup import save failure preserves active account data snapshot",
      "backup import button recovers after save failure",
      "backup import succeeds after save failure retry",
    ],
  },
  {
    id: "invalid-backup-import",
    action: "invalid full backup import",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItems: [
      "invalid backup import shows friendly failure notice and preserves account data",
      "invalid backup imports preserve active account data snapshot",
    ],
  },
  {
    id: "corrupt-backup-manifest-import",
    action: "backup import with corrupt manifest JSON",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItems: [
      "corrupt backup manifest shows friendly failure notice and preserves account data",
      "invalid backup imports preserve active account data snapshot",
    ],
  },
  {
    id: "missing-backup-manifest-import",
    action: "backup import with missing manifest",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItems: [
      "missing backup manifest shows failure notice and preserves account data",
      "invalid backup imports preserve active account data snapshot",
    ],
  },
  {
    id: "incompatible-backup-import",
    action: "backup import with incompatible manifest",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItems: [
      "incompatible backup manifest shows failure notice and preserves account data",
      "invalid backup imports preserve active account data snapshot",
    ],
  },
  {
    id: "incomplete-backup-import",
    action: "backup import with incomplete manifest data",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItems: [
      "incomplete backup manifest shows failure notice and preserves account data",
      "invalid backup imports preserve active account data snapshot",
    ],
  },
] as const;

const busyProtectedActionCoverage = [
  {
    id: "excel-import",
    action: "Excel inventory import",
    busyLabels: ["选择 Excel", "解析 Excel", "保存库存"],
    disabledControl: "从 Excel 导入增删记录",
    completionFeedback: "Excel 已导入",
    sourceChecks: [
      "const busyRef = useRef('');",
      "const isActionBusy = () => Boolean(busyRef.current || busy);",
      "const busyStatusText = busy ? `正在处理：${busy}` : '';",
      "const busyCompletionHintText = busy ? '完成后会提示结果' : '';",
      "const busyProgressAccessibilityLabel = busyStatusText;",
      "accessibilityLabel={busyProgressAccessibilityLabel}",
      "accessibilityHint={busyCompletionHintText}",
      "{busyStatusText}",
      "{busyCompletionHintText}",
      "const notifyActionBusy = () =>",
      "notify('正在处理', `${label}进行中，请稍后再试。`, 'info');",
      "const isActionBlockedByBusy = () =>",
      "if (busyRef.current) {\n      notifyActionBusy();\n      return false;\n    }",
      "busyRef.current = label;",
      "busyRef.current = '';",
      "if (isActionBlockedByBusy()) {\n      return;\n    }\n    await runBusy('选择 Excel'",
      "await runBusy('选择 Excel'",
      "setBusy('解析 Excel')",
      "setBusy('保存库存')",
      "const firstPickedAsset = (assets: PickedAsset[] | null | undefined, target: string): PickedAsset & { uri: string }",
      "throw new Error(`${target}未返回可读取的文件，请重新选择。`);",
      "parseExcelDeltas(firstPickedAsset(file.assets, 'Excel 导入').uri)",
      "const excelImportActionText = busy === '选择 Excel' ? '选择中' : busy === '解析 Excel' || busy === '保存库存' ? '导入中' : isBusy ? '处理中' : '从 Excel 导入增删记录';",
      "const excelImportAccessibilityLabel = isBusy ? `导入 Excel 库存增删记录，${excelImportActionText}` : '导入 Excel 库存增删记录';",
      "const excelImportAccessibilityHint = `会把 Excel 增删记录应用到当前账号：${activeAccount?.name ?? '当前账号'}；导入前不会修改其他账号。`;",
      "{excelImportActionText}",
      "disabled={isBusy}",
      "accessibilityState={{ disabled: isBusy, busy: isBusy }}",
      "accessibilityLabel={excelImportAccessibilityLabel}",
      "accessibilityHint={excelImportAccessibilityHint}",
      "accessibilityState={{ selected, disabled: isBusy, busy: isBusy }}",
      "const tabItems = TABS.map((item) => {",
      "const summary = tabSummaries[item.key];",
      "const selected = tab === item.key;",
      "metaLabel: isBusy ? '处理中' : summary.label,",
      "? `切换到${item.label}页，${summary.accessibilityLabel}，处理中`",
      ": `切换到${item.label}页，${summary.accessibilityLabel}`",
      "{tabItems.map((item) => (",
      "accessibilityLabel={item.accessibilityLabel}",
      "accessibilityState={{ selected: item.selected, disabled: isBusy, busy: isBusy }}",
      "{item.metaLabel}",
      "await waitForUiPaint();",
      "从 Excel 导入增删记录",
      "Excel 已导入",
    ],
  },
  {
    id: "pattern-import",
    action: "pattern image selection, preparation, and recognition",
    busyLabels: ["选择图纸", "准备图纸", "识别图纸"],
    disabledControl: "选择图片并识别",
    completionFeedback: "识别成功",
    sourceChecks: [
      "if (isActionBlockedByBusy()) {\n      return;\n    }\n    setPatternError('');",
      "const clearPatternNameInput = () => {",
      "可留空，导入后默认使用图片文件名。",
      'accessibilityLabel="图纸导入流程说明"',
      "选择图片后会先加入图纸列表并显示识别中，识别在后台继续；完成或失败都会提示。",
      "const hasPatternNameInput = Boolean(trimmedPatternName);",
      "const patternNameClearAccessibilityLabel = hasPatternNameInput ? isBusy ? '清空图纸名称，处理中' : '清空图纸名称' : '图纸名称暂无内容可清空';",
      "const patternNameClearAccessibilityHint = hasPatternNameInput ? inputClearAccessibilityHint : '当前没有可清空的图纸名称输入。';",
      "accessibilityLabel={patternNameClearAccessibilityLabel}",
      "accessibilityHint={patternNameClearAccessibilityHint}",
      "const patternNameClearActionText = hasPatternNameInput ? isBusy ? '处理中' : '清空' : '无内容';",
      "{patternNameClearActionText}",
      "notify('图纸名称已清空', '已清空待导入图纸名称。', 'info');",
      "notify('无法导入图纸', '当前没有可用账号，请先创建或切换账号。', 'error');",
      "busyRef.current = '选择图纸';",
      "setBusy('选择图纸')",
      "setBusy('准备图纸')",
      "const asset = firstPickedAsset(result.assets, '图纸导入');",
      "setBusy('识别图纸')",
      "const patternImportActionText = busy === '选择图纸' ? '选择中' : busy === '准备图纸' ? '准备中' : busy === '识别图纸' ? '识别中' : isBusy ? '处理中' : '选择图片并识别';",
      "pressed && !isBusy && styles.primaryButtonPressed",
      "const patternImportAccessibilityLabel = isBusy ? `选择图纸图片并识别，${patternImportActionText}` : '选择图纸图片并识别';",
      "const patternImportAccessibilityHint = '会新增一张图纸并在后台识别用量，不会立即扣减库存。';",
      "{patternImportActionText}",
      "busyRef.current = '';",
      "const totalPatternBeadRows = (beads: Pattern['beads']) =>",
      "const recognitionMethod = recognitionMethodLabel(recognition.method);",
      "const recognizedBeadTotal = totalPatternBeadRows(recognition.beads);",
      "notify(`${patternDisplayName} 识别成功`, `识别方式：${recognitionMethod} · 识别到 ${recognition.beads.length} 种颜色、${recognizedBeadTotal} 个图纸用量。`);",
      "notify(`${pattern.name} 重新识别成功`, `识别方式：${recognitionMethod} · 识别到 ${recognition.beads.length} 种颜色、${recognizedBeadTotal} 个图纸用量。`);",
      "const waitForUiPaint = () =>\n  new Promise<void>((resolve) => {\n    if (typeof requestAnimationFrame === 'function') {\n      requestAnimationFrame(() => resolve());\n      return;\n    }\n    setTimeout(resolve, 0);\n  });",
      "await waitForUiPaint();",
      "accessibilityState={{ disabled: isBusy, busy: isBusy }}",
      "accessibilityLabel={patternImportAccessibilityLabel}",
      "accessibilityHint={patternImportAccessibilityHint}",
      "选择图片并识别",
      "识别成功",
    ],
  },
  {
    id: "inventory-export",
    action: "inventory Excel export",
    busyLabels: ["导出库存", "生成库存表", "准备库存文件", "保存库存文件", "分享库存文件"],
    disabledControl: "导出库存 Excel",
    completionFeedback: "导出库存 Excel 完成",
    sourceChecks: [
      "if (isActionBlockedByBusy()) {\n      return;\n    }\n    await runBusy(\n      '导出库存',",
      "'导出库存'",
      "await exportInventoryExcel(activeData, async (label) =>",
      "await onProgress?.(\"生成库存表\");",
      "await onProgress?.(\"准备库存文件\");",
      "await onProgress?.(\"保存库存文件\");",
      "await onProgress?.(\"分享库存文件\");",
      "const isInventoryExportDisabled = isBusy;",
      "pressed && !isInventoryExportDisabled && styles.compactSecondaryButtonPressed",
      "isInventoryExportDisabled && styles.disabledButton",
      "disabled={isInventoryExportDisabled}",
      "accessibilityState={{ disabled: isInventoryExportDisabled, busy: isBusy }}",
      "isInventoryExportDisabled && styles.disabledButtonText",
      "const inventoryExportAccessibilityLabel = isBusy ? `导出当前账号库存 Excel，${inventoryExportActionText}` : '导出当前账号库存 Excel';",
      "const inventoryExportAccessibilityHint = '库存 Excel 适合补货核对。';",
      "accessibilityLabel={inventoryExportAccessibilityLabel}",
      "accessibilityHint={inventoryExportAccessibilityHint}",
      "await waitForUiPaint();",
      "message: `已导出 ${activeData.inventory.length} 色、${totalBeads} 个拼豆。`,",
      "导出库存 Excel",
      "导出库存 Excel 完成",
    ],
  },
  {
    id: "inventory-mutating-actions",
    action: "single and batch inventory edits",
    busyLabels: ["保存库存", "选择 Excel", "选择备份", "选择图纸", "识别图纸"],
    disabledControl: "批量应用",
    completionFeedback: "库存已更新",
    sourceChecks: [
      "const trimmedSingleMard = singleMard.trim();",
      "const trimmedSingleCoco = singleCoco.trim();",
      "const trimmedSingleDelta = singleDelta.trim();",
      "const hasSingleEditInput = Boolean(trimmedSingleMard || trimmedSingleCoco || trimmedSingleDelta);",
      "if (isActionBlockedByBusy()) {\n      return;\n    }\n    if (!trimmedSingleDelta)",
      "const delta = buildBeadDelta(trimmedSingleMard, trimmedSingleCoco, trimmedSingleDelta);",
      "const singleDeltaReuseText = trimmedSingleDelta ? `将沿用当前数量 ${trimmedSingleDelta}。` : '';",
      "notify('无法操作', '请填写 mard 或 coco，并填写非 0 整数数量。', 'error');",
      "notify('无法编辑颜色', '请先选择或输入有效的 MARD/COCO 色号。', 'error');",
      "notify('无法补齐颜色', '请先选择或输入有效的 MARD/COCO 色号。', 'error');",
      "notify('库存已充足', `${displayCode(queryColor.mard, queryColor.coco)} 当前不需要补货。`, 'info');",
      "const queryEditActionText = queryColor ? isBusy ? '处理中' : '编辑' : '待查询';",
      "const queryReplenishFillText = !queryColor ? '待查询' : queryReplenishAmount <= 0 ? '无需补货' : isBusy ? '处理中' : '补齐';",
      "const queryPatternDemandFillText = !queryColor ? '待查询' : !queryPatternDemand?.combinedMissing ? '无需补图纸' : isBusy ? '处理中' : '补图纸';",
      "const trimmedQueryMard = queryMard.trim();",
      "const trimmedQueryCoco = queryCoco.trim();",
      "const hasQueryInput = Boolean(trimmedQueryMard || trimmedQueryCoco);",
      "const queryClearActionText = hasQueryInput ? isBusy ? '处理中' : '清空' : '无内容';",
      "const queryPatternDemandPreviewLimit = 2;",
      "const buildQueryPatternDemand = (",
      "return buildQueryPatternDemand(activeData.patterns, queryColor, queryInventoryCount);",
      "const previewRows: Array<{ id: string; name: string; required: number; missing: number; demandText: string }> = [];",
      "demandText: `${pattern.name} 需 ${bead.count} 个 · ${missing ? `单张缺 ${missing}` : '单张充足'}`",
      "const combinedMissing = Math.max(0, totalRequired - queryInventoryCount);",
      "const hiddenPatternCount = Math.max(0, patternCount - previewRows.length);",
      "demandSummaryText: patternCount",
      "demandStatusText: combinedMissing",
      "hiddenPatternText: hiddenPatternCount",
      "{queryPatternDemand.previewRows.map((item) => (",
      "{queryPatternDemand.demandSummaryText}",
      "{queryPatternDemand.demandStatusText}",
      "{item.demandText}",
      "{queryPatternDemand.hiddenPatternText}",
      "const buildSingleCodeDelta = (code: string, amount: number) =>",
      "findPaletteColorByCoco(code)",
      "return !second || looksLikeAmount(second)",
      "F2 5\\nC02 -2",
      "共享数量需填写非 0 整数",
      "const totalInventoryBeadsResponsive = async (inventory: AccountData['inventory']) =>",
      "const previousTotal = await totalInventoryBeadsResponsive(currentData.inventory);",
      "const nextTotal = await totalInventoryBeadsResponsive(nextInventory);",
      "const describeInventoryDeltaRecordCountResponsive = async (deltas: BeadDelta[]) =>",
      "const colorKeys = new Set<string>();",
      "const recordCountText = await describeInventoryDeltaRecordCountResponsive(deltas);",
      "const formatSignedCount = (value: number) =>",
      "notify(title, `已处理 ${recordCountText}，库存总数 ${previousTotal} → ${nextTotal}（${formatSignedCount(totalDelta)}）。${detail ?? ''}`);",
      "const previousTotal = totalBeads;",
      "nextTotal: previousTotal + next - current,",
      "impactText: describePreviewImpact(delta.delta, current, next),",
      "{singlePreview.code} · 当前 {singlePreview.current} · 变化 {singlePreview.impactText}",
      "库存总数 {singlePreview.previousTotal} → {singlePreview.nextTotal}",
      "const saved = await runBusy('保存库存', () => applyInventoryDeltas([delta]));",
      "if (saved) {\n      setSingleDelta('');\n    }",
      "const buildBatchPreviewResponsive = async (codes: string, sharedAmountText: string): Promise<BatchPreview> =>",
      "const preview = await buildBatchPreviewResponsive(batchCodes, batchDelta);",
      "const clearSingleEditInput = () => {",
      "setSingleMard('');\n    setSingleCoco('');\n    closeColorSuggestionMenu();\n    setSingleDelta('');",
      "notify('单色编辑已清空', '已清空 MARD、COCO 和数量。', 'info');",
      "const isSingleEditActionDisabled = !hasSingleEditInput || isBusy;",
      "const singleApplyActionText = hasSingleEditInput ? isBusy ? '处理中' : '应用' : '待输入';",
      "const singleApplyAccessibilityLabel = hasSingleEditInput ? isBusy ? '应用单色库存，处理中' : '应用单色库存' : '应用单色库存，待输入';",
      "const singleClearActionText = hasSingleEditInput ? isBusy ? '处理中' : '清空' : '无内容';",
      "pressed && !isSingleEditActionDisabled && styles.primaryButtonPressed",
      "isSingleEditActionDisabled && styles.disabledButton",
      "accessibilityLabel={singleApplyAccessibilityLabel}",
      "const singleClearAccessibilityLabel = hasSingleEditInput ? isBusy ? '清空单色编辑，处理中' : '清空单色编辑' : '单色编辑暂无内容可清空';",
      "const inputClearAccessibilityHint = '只会清空当前输入内容，不会修改已保存库存。';",
      "const singleClearAccessibilityHint = hasSingleEditInput ? inputClearAccessibilityHint : '当前没有可清空的单色编辑输入。';",
      "accessibilityLabel={singleClearAccessibilityLabel}",
      "accessibilityHint={singleClearAccessibilityHint}",
      "{singleApplyActionText}",
      "{singleClearActionText}",
      "const singleDeltaReuseText = trimmedSingleDelta ? `将沿用当前数量 ${trimmedSingleDelta}。` : '';",
      "notify('已选择颜色', `${displayCode(mard, coco)} · 当前库存 ${getMappedInventoryCount(activeInventoryCountMap, { mard, coco })} 个。${singleDeltaReuseText}`, 'info');",
      "const ignoredDetail = preview.ignored",
      "applyInventoryDeltas(preview.deltas, '批量库存已更新', `${invalidSharedAmountDetail}${ignoredDetail}`)",
      "已忽略 ${preview.ignored} 行",
      "const trimmedBatchCodes = batchCodes.trim();",
      "const trimmedBatchDelta = batchDelta.trim();",
      "const preview = buildBatchPreview(batchCodes, trimmedBatchDelta);",
      "const batchParseSummaryText = trimmedBatchDelta",
      "const hasBatchInput = Boolean(trimmedBatchCodes || trimmedBatchDelta);",
      "{hasBatchInput ? (",
      "const iterateBatchInputLines = function* (codes: string) {",
      "const lineEnd = codes.indexOf('\\n', start);",
      "for (const line of iterateBatchInputLines(codes)) {",
      "let processedLineCount = 0;",
      "processedLineCount > 0 && processedLineCount % batchApplyParseYieldInterval === 0",
      "const batchPreviewLineLimit = 300;",
      "const collectBatchPreviewLines = (codes: string) => {",
      "let lineCount = 0;",
      "if (previewLines.length < batchPreviewLineLimit) {",
      "return { previewLines, lineCount };",
      "const truncatedLineCount = Math.max(0, lineCount - previewLines.length);",
      "预览仅统计前 {batchPreviewLineLimit} 行，还有 {batchPreview.truncatedLineCount} 行会在应用时完整解析。",
      "const previousTotal = totalBeads;",
      "const impactPreviewRows: BatchPreviewImpactRow[] = [];",
      "hiddenImpactCount: Math.max(0, count - impactPreviewRows.length),",
      "type BatchPreviewImpactDisplayRow = BatchPreviewImpactRow & {",
      "const impactPreviewDisplayRows: BatchPreviewImpactDisplayRow[] = impactPreviewRows.map((item) => ({",
      "label: displayCode(item.mard, item.coco),",
      "impactText: describePreviewImpact(item.delta, item.current, item.next),",
      "const hiddenImpactSummaryText = hiddenImpactDelta",
      "impactPreviewDisplayRows,",
      "hiddenImpactSummaryText,",
      "nextTotal: previousTotal + actualTotalDelta,",
      "库存总数 {batchPreview.previousTotal} → {batchPreview.nextTotal}",
      "batchPreview.actualTotalDelta === batchPreview.totalDelta ? '' : ` · 实际 ${formatSignedCount(batchPreview.actualTotalDelta)}`",
      "{batchPreview.impactPreviewDisplayRows.map((item) => (",
      "{item.label} 当前 {item.current} · {item.impactText}",
      "{batchPreview.hiddenImpactSummaryText}",
      "const buildCollectionBatchInputResponsive = async (colors: typeof COLOR_COLLECTIONS[number]['colors']) =>",
      "const collectionFillActionText = (label: string) => isBusy ? '处理中' : label;",
      "const collectionFillAccessibilityLabel = (label: string) => isBusy ? `填入${label}到批量输入，处理中` : `填入${label}到批量输入`;",
      "const batchInputOnlyAccessibilityHint = '只会把数量填入批量输入，不会立即修改库存；检查后点批量应用保存。';",
      "const unavailableBatchInputAccessibilityHint = '当前没有可填入批量输入的数量。';",
      "const collectionFillAccessibilityHint = batchInputOnlyAccessibilityHint;",
      "{collectionFillActionText(collection.label)}",
      "accessibilityLabel={collectionFillAccessibilityLabel(collection.label)}",
      "accessibilityHint={collectionFillAccessibilityHint}",
      "pressed && !isBusy && styles.collectionChipPressed",
      "await runBusy('填入色卡', async () =>",
      "const batchCodes = await buildCollectionBatchInputResponsive(collection.colors);",
      "closeColorSuggestionMenu();\n      setBatchCodes(batchCodes);\n      setBatchDelta('');",
      "closeColorSuggestionMenu();\n    setBatchCodes('');\n    setBatchDelta('');",
      "const batchReplacementNoticeText = hasBatchInput ? '已替换原有批量输入。' : '';",
      "const appendBatchReplacementNotice = (message: string) => `${message}${batchReplacementNoticeText}`;",
      "closeColorSuggestionMenu();\n    setBatchCodes(`${queryColor.mard} ${queryColor.coco} ${queryReplenishAmount}`);",
      "补齐后当前账号库存 ${totalBeads + queryReplenishAmount} 个。",
      "notify('已填入查询颜色', appendBatchReplacementNotice(",
      "{queryEditActionText}",
      "const queryEditAccessibilityLabel = queryColor ? isBusy ? '编辑查询颜色，处理中' : '编辑查询颜色' : '编辑查询颜色，待查询';",
      "accessibilityLabel={queryEditAccessibilityLabel}",
      "{queryReplenishFillText}",
      "const queryReplenishAccessibilityLabel = !queryColor ? '补齐查询颜色，待查询' : queryReplenishAmount <= 0 ? '补齐查询颜色，无需补货' : isBusy ? '补齐查询颜色，处理中' : '补齐查询颜色';",
      "const queryReplenishAccessibilityHint = queryColor && queryReplenishAmount > 0 ? batchInputOnlyAccessibilityHint : unavailableBatchInputAccessibilityHint;",
      "accessibilityLabel={queryReplenishAccessibilityLabel}",
      "accessibilityHint={queryReplenishAccessibilityHint}",
      "closeColorSuggestionMenu();\n    setBatchCodes(`${queryColor.mard} ${queryColor.coco} ${combinedMissing}`);",
      "notify('已填入图纸缺口', appendBatchReplacementNotice(",
      "{queryPatternDemandFillText}",
      "const queryPatternDemandFillAccessibilityLabel = !queryColor ? '填入查询颜色图纸缺口到批量输入，待查询' : !queryPatternDemand?.combinedMissing ? '填入查询颜色图纸缺口到批量输入，无需补图纸' : isBusy ? '填入查询颜色图纸缺口到批量输入，处理中' : '填入查询颜色图纸缺口到批量输入';",
      "const queryPatternDemandFillAccessibilityHint = queryColor && queryPatternDemand?.combinedMissing ? batchInputOnlyAccessibilityHint : unavailableBatchInputAccessibilityHint;",
      "accessibilityLabel={queryPatternDemandFillAccessibilityLabel}",
      "accessibilityHint={queryPatternDemandFillAccessibilityHint}",
      "{queryClearActionText}",
      "const queryClearAccessibilityHint = hasQueryInput ? inputClearAccessibilityHint : '当前没有可清空的查询输入。';",
      "accessibilityHint={queryClearAccessibilityHint}",
      "type LowStockPreviewRow = AccountData['inventory'][number] & {",
      "lowStockItems: [] as LowStockPreviewRow[],",
      "const lowStockRow = {",
      "codeLabel: displayCode(item.mard, item.coco),",
      "countText: item.count < lowStockTarget",
      "{item.codeLabel}",
      "{item.countText}",
      "const buildLowStockBatchInputResponsive = async (rows: AccountData['inventory'], target: number) =>",
      "await runBusy('生成补库存', async () =>",
      "const batchCodes = await buildLowStockBatchInputResponsive(lowStockRows, lowStockTarget);",
      "closeColorSuggestionMenu();\n      setBatchCodes(batchCodes);\n      setBatchDelta('');\n      setTab('inventory');",
      "补齐后当前账号库存 ${totalBeads + lowStockReplenishTotal} 个。",
      "notify('已生成补库存记录', appendBatchReplacementNotice(",
      "notify('已填入色卡', appendBatchReplacementNotice(",
      "const batchResetAccessibilityLabel = hasBatchInput ? isBusy ? '重置批量输入，处理中' : '重置批量输入' : '批量输入暂无内容可重置';",
      "const batchResetAccessibilityHint = hasBatchInput ? inputClearAccessibilityHint : '当前没有可重置的批量输入。';",
      "accessibilityLabel={batchResetAccessibilityLabel}",
      "accessibilityHint={batchResetAccessibilityHint}",
      "notify('批量输入已重置', '已清空批量颜色和共享数量。', 'info');",
      "notify('查询颜色已清空', '已清空查询 MARD 和 COCO。', 'info');",
      "const isBatchActionDisabled = !hasBatchInput || isBusy;",
      "const batchApplyActionText = hasBatchInput\n    ? isBusy\n      ? '处理中'\n      : !batchPreview.invalidSharedAmount && batchPreview.truncatedLineCount\n        ? '完整解析并应用'\n        : '批量应用'\n    : '待输入';",
      "const batchApplyAccessibilityLabel = hasBatchInput ? isBusy ? '应用批量库存，处理中' : '应用批量库存' : '应用批量库存，待输入';",
      "const batchResetActionText = hasBatchInput ? isBusy ? '处理中' : '重置' : '无内容';",
      "pressed && !isBatchActionDisabled && styles.primaryButtonPressed",
      "pressed && !isBatchActionDisabled && styles.compactSecondaryButtonPressed",
      "accessibilityState={{ disabled: isBatchActionDisabled, busy: isBusy }}",
      "accessibilityLabel={batchApplyAccessibilityLabel}",
      "{batchApplyActionText}",
      "{batchResetActionText}",
      "closeColorSuggestionMenu();\n    setSingleMard(normalizedMard);",
      "const codeLabel = displayCode(item.mard, item.coco);",
      "const mardLabel = normalizeMardCode(item.mard) || '-';",
      "const cocoLabel = normalizeCocoCode(item.coco) || '-';",
      "const accessibilityLabel = `${codeLabel} 当前库存 ${item.count}${inventorySearchMatchText ? `，${inventorySearchMatchText}` : ''}，选择编辑`;",
      "style={({ pressed }) => [\n                        styles.inventoryCell,",
      "pressed && !isBusy && styles.inventoryCellPressed",
      "inventoryCellPressed: {\n    borderColor: '#1565C0',\n    opacity: 0.88",
      "accessibilityLabel={accessibilityLabel}",
      "{mardLabel}",
      "{cocoLabel}",
      "const inventoryCellStatusText = isBusy ? '处理中' : '';",
      "{inventoryCellStatusText}",
      "styles.inventoryCellStatusText",
      "待输入",
      "无内容",
    ],
  },
  {
    id: "backup-export",
    action: "full account backup export",
    busyLabels: ["导出数据", "打包备份", "准备备份文件", "保存备份", "分享备份"],
    disabledControl: "导出完整数据备份",
    completionFeedback: "导出完整数据备份完成",
    sourceChecks: [
      "if (isActionBlockedByBusy()) {\n      return;\n    }\n    if (!activeAccount)",
      "notify('无法导出备份', '当前没有可用账号，请先创建或切换账号。', 'error');",
      "'导出数据'",
      "await buildBackupZip(activeAccount, activeData, async (label) =>",
      "busyRef.current = label;",
      "setBusy(label);",
      "await onProgress?.(\"打包备份\");",
      "await onProgress?.(\"准备备份文件\");",
      "await onProgress?.(\"保存备份\");",
      "await onProgress?.(\"分享备份\");",
      "const isBackupExportDisabled = isBusy;",
      "pressed && !isBackupExportDisabled && styles.compactSecondaryButtonPressed",
      "isBackupExportDisabled && styles.disabledButton",
      "disabled={isBackupExportDisabled}",
      "accessibilityState={{ disabled: isBackupExportDisabled, busy: isBusy }}",
      "isBackupExportDisabled && styles.disabledButtonText",
      "const backupExportAccessibilityLabel = isBusy ? `导出当前账号完整数据备份，${backupExportActionText}` : '导出当前账号完整数据备份';",
      "const backupExportAccessibilityHint = '完整备份用于换机或迁移，并包含图纸记录和图片。';",
      "accessibilityLabel={backupExportAccessibilityLabel}",
      "accessibilityHint={backupExportAccessibilityHint}",
      "await waitForUiPaint();",
      "const exportSummary = await summarizeAccountDataResponsive(activeData);",
      "notify('导出完整数据备份完成', `已导出 ${exportSummary.message}。`);",
      "导出完整数据备份",
      "导出完整数据备份完成",
    ],
  },
  {
    id: "backup-import",
    action: "full account backup import",
    busyLabels: ["选择备份", "解析备份", "还原图纸", "保存数据"],
    disabledControl: "导入完整数据到当前账号",
    completionFeedback: "数据已导入",
    sourceChecks: [
      "if (isActionBlockedByBusy()) {\n      return;\n    }\n    await runBusy('选择备份'",
      "await runBusy('选择备份'",
      "setBusy('解析备份')",
      "parseBackupZip(firstPickedAsset(file.assets, '完整备份导入').uri)",
      "setBusy('还原图纸')",
      "setBusy('保存数据')",
      "const isBackupImportDisabled = isBusy;",
      "const inventoryExportBusyLabels = new Set(['导出库存', '生成库存表', '准备库存文件', '保存库存文件', '分享库存文件']);",
      "const backupExportBusyLabels = new Set(['导出数据', '打包备份', '准备备份文件', '保存备份', '分享备份']);",
      "const backupImportProgressBusyLabels = new Set(['解析备份', '整理备份', '还原图纸', '保存数据']);",
      "const inventoryExportActionText = inventoryExportBusyLabels.has(busy) ? '导出中' : isBusy ? '处理中' : '导出库存 Excel';",
      "const backupExportActionText = backupExportBusyLabels.has(busy) ? '导出中' : isBusy ? '处理中' : '导出完整数据备份';",
      "const backupImportActionText = busy === '选择备份' ? '选择中' : backupImportProgressBusyLabels.has(busy) ? '导入中' : isBusy ? '处理中' : '导入完整数据到当前账号';",
      "pressed && !isBackupImportDisabled && styles.compactSecondaryButtonPressed",
      "isBackupImportDisabled && styles.disabledButton",
      "disabled={isBackupImportDisabled}",
      "accessibilityState={{ disabled: isBackupImportDisabled, busy: isBusy }}",
      "isBackupImportDisabled && styles.disabledButtonText",
      "{inventoryExportActionText}",
      "{backupExportActionText}",
      "{backupImportActionText}",
      "const backupImportAccessibilityLabel = isBusy ? `导入完整数据备份到当前账号，${backupImportActionText}` : '导入完整数据备份到当前账号';",
      "const backupImportAccessibilityHint = `备份会合并到当前账号：${activeAccount?.name ?? '当前账号'}；其他账号不会被覆盖。同色库存按数量累加，图纸会新增到列表顶部。`;",
      "accessibilityLabel={backupImportAccessibilityLabel}",
      "accessibilityHint={backupImportAccessibilityHint}",
      "await waitForUiPaint();",
      "导入完整数据到当前账号",
      "await buildImportedInventoryDeltasResponsive(imported.inventory);",
      "await mergeBackupImportPatternsResponsive(restoredPatterns, currentData.patterns);",
      "const mergedInventoryTotal = await totalInventoryBeadsResponsive(mergedInventory);",
      "const importedPatternTotal = patternMerge.importedPatternTotal;",
      "patternMerge.mergedPatternTotal",
      "数据已导入",
    ],
  },
  {
    id: "pattern-export",
    action: "pattern workbook export",
    busyLabels: ["导出图纸", "生成图纸表", "准备图纸文件", "保存图纸文件", "分享图纸文件"],
    disabledControl: "accessibilityLabel={patternExportAccessibilityLabel}",
    completionFeedback: "导出图纸 Excel 完成",
    sourceChecks: [
      "if (isActionBlockedByBusy()) {\n      return;\n    }\n    await runBusy(",
      "'导出图纸'",
      "await exportPatternExcel(pattern, async (label) =>",
      "await onProgress?.(\"生成图纸表\");",
      "await onProgress?.(\"准备图纸文件\");",
      "await onProgress?.(\"保存图纸文件\");",
      "await onProgress?.(\"分享图纸文件\");",
      "isPatternExportDisabled: !canInspect || isBusy,",
      "disabled={isPatternExportDisabled}",
      "accessibilityState={{ disabled: isPatternExportDisabled, busy: isBusy }}",
      "const patternExportAccessibilityHint = canInspect\n        ? '会导出该图纸的用量明细，不会修改库存或图纸。'\n        : '识别成功且有用量明细后才能导出。';",
      "accessibilityHint={patternExportAccessibilityHint}",
      "await waitForUiPaint();",
      "const patternTotal = await totalPatternsBeadsResponsive([pattern]);",
      "notify('导出图纸 Excel 完成', `${pattern.name} · ${pattern.beads.length} 色、${patternTotal} 个图纸用量。`);",
      "导出图纸 Excel 完成",
    ],
  },
  {
    id: "pattern-mutating-actions",
    action: "pattern deduct, rollback, and delete",
    busyLabels: ["准备明细", "准备扣减", "保存图纸", "选择 Excel", "选择备份", "选择图纸", "识别图纸"],
    disabledControl: "accessibilityLabel={patternDeleteAccessibilityLabel}",
    completionFeedback: "图纸已删除",
    sourceChecks: [
      "isInspectDisabled: !canInspect || isBusy,",
      "isZoomDisabled: !pattern.imageUri || isBusy,",
      "isRerunRecognitionDisabled: !canRerunRecognition || isBusy,",
      "isDeductDisabled: !canDeduct || isBusy,",
      "isRollbackDisabled: !canRollback || isBusy,",
      "const patternMissingImageReasonText = canInspect && !pattern.imageUri ? '图纸图片未恢复，仍可查看用量和扣减库存。' : '';",
      "const patternInspectActionText = canInspect ? isBusy ? '处理中' : '明细' : pattern.recognitionStatus === 'success' ? '无明细' : '待识别';",
      "const patternZoomActionText = pattern.imageUri ? isBusy ? '处理中' : '放大' : '无图片';",
      "const patternRerunActionText = pattern.status === 'deducted' ? '已扣减' : pattern.imageUri ? isBusy ? '处理中' : '重识别' : '无图片';",
      "const patternDeductActionText = pattern.status === 'deducted' ? '已扣减' : canInspect ? isBusy ? '处理中' : '扣减' : pattern.recognitionStatus === 'success' ? '无用量' : '待识别';",
      "const patternRollbackActionText = pattern.status === 'deducted' ? isBusy ? '处理中' : '回退' : '无需回退';",
      "const patternExportActionText = canInspect ? isBusy ? '处理中' : '导出' : pattern.recognitionStatus === 'success' ? '无用量' : '待识别';",
      "const patternDeleteActionText = isBusy ? '处理中' : '删除';",
      "const patternInspectAccessibilityLabel = isBusy ? `${pattern.name} 明细，处理中` : canInspect ? `${pattern.name} 明细` : `${pattern.name} 明细，${patternInspectActionText}`;",
      "const patternZoomAccessibilityLabel = isBusy ? `${pattern.name} 放大，处理中` : pattern.imageUri ? `${pattern.name} 放大` : `${pattern.name} 放大，无图片`;",
      "const patternRerunAccessibilityLabel = isBusy ? `${pattern.name} 重新识别，处理中` : canRerunRecognition ? `${pattern.name} 重新识别` : `${pattern.name} 重新识别，${patternRerunActionText}`;",
      "const patternDeductAccessibilityLabel = isBusy ? `${pattern.name} 扣减，处理中` : canDeduct ? `${pattern.name} 扣减` : `${pattern.name} 扣减，${patternDeductActionText}`;",
      "const patternRollbackAccessibilityLabel = isBusy ? `${pattern.name} 回退，处理中` : canRollback ? `${pattern.name} 回退` : `${pattern.name} 回退，无需回退`;",
      "const patternExportAccessibilityLabel = isBusy ? `${pattern.name} 导出，处理中` : canInspect ? `${pattern.name} 导出` : `${pattern.name} 导出，${patternExportActionText}`;",
      "const patternDeleteAccessibilityLabel = isBusy ? `${pattern.name} 删除，处理中` : `${pattern.name} 删除`;",
      "const patternRerunAccessibilityHint = canRerunRecognition\n        ? '会重新识别图纸用量并替换当前识别结果，不会立即扣减库存。'\n        : pattern.status === 'deducted'\n          ? '已扣减图纸需先回退库存后才能重新识别。'\n          : '需要保留图纸图片后才能重新识别。';",
      "patternInspectActionText,",
      "patternZoomActionText,",
      "patternRerunActionText,",
      "patternDeductActionText,",
      "patternRollbackActionText,",
      "patternExportActionText,",
      "patternDeleteActionText,",
      "patternInspectAccessibilityLabel,",
      "patternZoomAccessibilityLabel,",
      "patternRerunAccessibilityLabel,",
      "patternRerunAccessibilityHint,",
      "patternDeductAccessibilityLabel,",
      "patternRollbackAccessibilityLabel,",
      "patternExportAccessibilityLabel,",
      "patternDeleteAccessibilityLabel,",
      "isPatternDeleteDisabled: isBusy,",
      "pressed && !isInspectDisabled && styles.smallButtonPressed",
      "pressed && !isZoomDisabled && styles.smallButtonPressed",
      "pressed && !isRerunRecognitionDisabled && styles.smallButtonPressed",
      "pressed && !isDeductDisabled && styles.smallButtonPressed",
      "pressed && !isRollbackDisabled && styles.smallButtonPressed",
      "pressed && !isPatternExportDisabled && styles.smallButtonPressed",
      "pressed && !isBusy && styles.smallButtonPressed",
      "pressed && !isBusy && styles.compactSecondaryButtonPressed",
      "isInspectDisabled && styles.disabledButton",
      "isZoomDisabled && styles.disabledButton",
      "isRerunRecognitionDisabled && styles.disabledButton",
      "isDeductDisabled && styles.disabledButton",
      "isRollbackDisabled && styles.disabledButton",
      "isPatternExportDisabled && styles.disabledButton",
      "const selectedPatternCloseAccessibilityLabel = isBusy ? '关闭图纸明细，处理中' : '关闭图纸明细';",
      "accessibilityLabel={selectedPatternCloseAccessibilityLabel}",
      'accessibilityLabel="图纸明细对话框"',
      "const selectedPatternDialogAccessibilityHint = [",
      "accessibilityHint={selectedPatternDialogAccessibilityHint}",
      "const selectedPatternCloseActionText = isBusy ? '处理中' : '关闭';",
      "const selectedPatternShortageFillActionText = isBusy ? '生成中' : '补齐该图纸缺口';",
      "const selectedPatternZoomActionText = isBusy ? '处理中' : '打开全屏';",
      "const selectedPatternEditActionText = isBusy ? '处理中' : '编辑';",
      "const openSelectedPattern = async (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "await runBusy('准备明细', async () =>",
      "const buildPatternDetailDataResponsive = async (",
      "stockText: `库存 ${inventoryCount} · ${missing ? `缺 ${missing}` : '充足'}`,",
      "editAccessibilityLabel: `${label} 编辑库存`,",
      "const detailData = await buildPatternDetailDataResponsive(pattern, activeInventoryCountMap, totalBeads);",
      "setSelectedPatternDetailData(detailData);",
      "const selectedPatternDetail = selectedPatternDetailData?.patternId === selectedPattern?.id ? selectedPatternDetailData : null;",
      "{bead.stockText}",
      "accessibilityLabel={isBusy ? `${bead.editAccessibilityLabel}，处理中` : bead.editAccessibilityLabel}",
      "const summarizePatternCardFromMap = (pattern: Pattern, inventoryMap: Map<string, number>) =>",
      "const visiblePatternCards = useMemo(() => {",
      "const cardSummary = summarizePatternCardFromMap(pattern, activeInventoryCountMap);",
      "const statusMetaText = `${recognitionStatusLabel(pattern.recognitionStatus)}",
      "const stockStatusText = cardSummary.shortageCount && cardSummary.firstShortage",
      "deductedSummaryText: canRollback ? describeDeductedDeltas(pattern.deductedDeltas) : '',",
      "statusMetaText,",
      "stockStatusText,",
      "{visiblePatternCards.map(({",
      "deductedSummaryText,",
      "statusMetaText,",
      "stockStatusText,",
      "{deductedSummaryText}",
      "{stockStatusText}",
      "const zoomedPatternModalAccessibilityHint = '双指缩放或拖动查看图纸细节，关闭后返回图纸明细';",
      'accessibilityLabel="全屏图纸对话框"',
      "accessibilityHint={zoomedPatternModalAccessibilityHint}",
      "const zoomedPatternCloseAccessibilityLabel = isBusy ? '关闭全屏图纸，处理中' : '关闭全屏图纸';",
      "accessibilityLabel={zoomedPatternCloseAccessibilityLabel}",
      "styles.zoomTitleGroup",
      "styles.zoomSubtitle",
      "const zoomedPatternTitleText = zoomedPattern?.name ?? '';",
      "const zoomedPatternBeadTotal = useMemo(",
      "const zoomedPatternSubtitleText = useMemo(",
      "zoomedPatternBeadTotal} 个",
      "const zoomedPatternCloseActionText = isBusy ? '处理中' : '关闭';",
      "{zoomedPatternTitleText}",
      "{zoomedPatternSubtitleText}",
      "{zoomedPatternCloseActionText}",
      "pressed && !isPatternDeleteDisabled && styles.dangerSmallButtonPressed",
      "isPatternDeleteDisabled && styles.disabledButton",
      "smallButtonPressed: {\n    borderColor: '#1565C0',\n    backgroundColor: '#F0F6FF'",
      "dangerSmallButtonPressed: {\n    borderColor: '#B42318',\n    backgroundColor: '#FFF1F0'",
      "disabled={isPatternDeleteDisabled}",
      "accessibilityState={{ disabled: isPatternDeleteDisabled, busy: isBusy }}",
      'accessibilityLabel="图纸扣减对话框"',
      "const patternActionCancelAccessibilityLabel = isBusy ? '取消图纸扣减，处理中' : '取消图纸扣减';",
      "const patternActionCancelAccessibilityHint = '只会关闭扣减确认，不会修改库存。';",
      "accessibilityLabel={patternActionCancelAccessibilityLabel}",
      "accessibilityHint={patternActionCancelAccessibilityHint}",
      "const patternShortageFillAccessibilityLabel = isBusy ? '填入图纸缺口到批量输入，生成中' : '填入图纸缺口到批量输入';",
      "const patternShortageFillAccessibilityHint = patternActionShortageCount ? batchInputOnlyAccessibilityHint : unavailableBatchInputAccessibilityHint;",
      "accessibilityLabel={patternShortageFillAccessibilityLabel}",
      "accessibilityHint={patternShortageFillAccessibilityHint}",
      "const isPatternShortageFillDisabled = !patternAction || isBusy;",
      "pressed && !isPatternShortageFillDisabled && styles.compactSecondaryButtonPressed",
      "const isPatternDeductConfirmDisabled = patternActionShortageCount > 0 || !patternAction || isBusy;",
      "const patternShortageFillActionText = isBusy ? '生成中' : '补齐缺口';",
      "const patternDeductConfirmActionText = isBusy ? '保存中' : patternActionShortageCount ? '先补缺口' : '数量扣减';",
      "const patternForceDeductActionText = isBusy ? '保存中' : '数量强制扣减';",
      "const patternDeductConfirmAccessibilityLabel = isBusy\n    ? '确认扣减图纸库存，保存中'\n    : patternActionShortageCount\n      ? '确认扣减图纸库存，先补缺口'\n      : '确认扣减图纸库存';",
      "const patternForceDeductAccessibilityLabel = isBusy\n    ? '强制扣减图纸库存到零，保存中'\n    : '强制扣减图纸库存到零，数量强制扣减';",
      "const dialogCancelActionText = isBusy ? '处理中' : '取消';",
      "pressed && !isPatternDeductConfirmDisabled && styles.primaryButtonPressed",
      "pressed && !isPatternForceDeductDisabled && styles.dangerButtonPressed",
      "dangerButtonPressed: {\n    opacity: 0.9",
      "disabled={isPatternDeductConfirmDisabled}",
      "accessibilityState={{ disabled: isPatternDeductConfirmDisabled, busy: isBusy }}",
      "style={[styles.primaryButtonText, isPatternDeductConfirmDisabled && styles.disabledButtonText]}",
      "{dialogCancelActionText}",
      "{patternShortageFillActionText}",
      "{patternDeductConfirmActionText}",
      "accessibilityLabel={patternDeductConfirmAccessibilityLabel}",
      "accessibilityLabel={patternForceDeductAccessibilityLabel}",
      "const isPatternForceDeductDisabled = !patternAction || isBusy;",
      "isPatternForceDeductDisabled && styles.disabledButton",
      "{patternForceDeductActionText}",
      'accessibilityLabel="回退图纸确认对话框"',
      "const patternRollbackCancelAccessibilityLabel = isBusy ? '取消回退图纸，处理中' : '取消回退图纸';",
      "const patternRollbackCancelAccessibilityHint = '只会关闭回退确认，不会恢复库存。';",
      "accessibilityLabel={patternRollbackCancelAccessibilityLabel}",
      "accessibilityHint={patternRollbackCancelAccessibilityHint}",
      "const patternRollbackConfirmAccessibilityLabel = isBusy ? '确认回退图纸库存，保存中' : '确认回退图纸库存';",
      "accessibilityLabel={patternRollbackConfirmAccessibilityLabel}",
      "const isPatternRollbackConfirmDisabled = !rollbackPatternTarget || isBusy;",
      "pressed && !isPatternRollbackConfirmDisabled && styles.primaryButtonPressed",
      "const rollbackPatternConfirmText = rollbackPatternTarget",
      "{rollbackPatternConfirmText}",
      "rollbackPatternImpactText",
      "const rollbackPatternDialogAccessibilityHint = [rollbackPatternConfirmText, rollbackPatternImpactText].filter(Boolean).join(' ');",
      "accessibilityHint={rollbackPatternDialogAccessibilityHint}",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "将恢复该图纸上次实际扣减的库存，预计涉及 ${rollbackColorCount} 色。",
      'accessibilityLabel="删除图纸确认对话框"',
      "const patternDeleteCancelAccessibilityLabel = isBusy ? '取消删除图纸，处理中' : '取消删除图纸';",
      "const patternDeleteCancelAccessibilityHint = '只会关闭删除确认，不会删除图纸。';",
      "accessibilityLabel={patternDeleteCancelAccessibilityLabel}",
      "accessibilityHint={patternDeleteCancelAccessibilityHint}",
      "const patternDeleteConfirmAccessibilityLabel = isBusy ? '确认删除图纸，保存中' : '确认删除图纸';",
      "accessibilityLabel={patternDeleteConfirmAccessibilityLabel}",
      "const isPatternDeleteConfirmDisabled = !deletePatternTarget || isBusy;",
      "pressed && !isPatternDeleteConfirmDisabled && styles.dangerButtonPressed",
      "{dialogCancelActionText}",
      "const deletePatternConfirmText = deletePatternTarget",
      "{deletePatternConfirmText}",
      "deletePatternImpactText",
      "const deletePatternDialogAccessibilityHint = [deletePatternConfirmText, deletePatternImpactText].filter(Boolean).join(' ');",
      "accessibilityHint={deletePatternDialogAccessibilityHint}",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "将删除 ${deletePatternTarget.beads.length} 色图纸用量；库存数量不会扣减或回退。",
      "const closePatternActionDialog = () => {\n    if (isActionBlockedByBusy())",
      "const closeRollbackPatternDialog = () => {\n    if (isActionBlockedByBusy())",
      "const closeDeletePatternDialog = () => {\n    if (isActionBlockedByBusy())",
      "onRequestClose={closePatternActionDialog}",
      "onRequestClose={closeRollbackPatternDialog}",
      "onRequestClose={closeDeletePatternDialog}",
      "const requestDeletePattern = (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "onPress={() => requestDeletePattern(pattern)}",
      "const rerunPatternRecognition = async (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "onPress={() => rerunPatternRecognition(pattern)}",
      "notify(`${pattern.name} 重新识别成功`",
      "if (isActionBlockedByBusy()) {\n      return;\n    }\n    if (!canDeductPattern(pattern))",
      "const onPatternUsePress = async (pattern: Pattern) => {\n    if (isActionBlockedByBusy())",
      "await runBusy('准备扣减', async () =>",
      "const buildPatternActionDialogDataResponsive = async (",
      "const dialogData = await buildPatternActionDialogDataResponsive(pattern, activeInventoryCountMap, totalBeads);",
      "setPatternActionDialogData(dialogData);",
      "previewText: `${label} 当前 ${current} · 需 ${bead.count} · 扣后 ${next}`",
      "shortageText: `${label} 缺 ${missing}`",
      "shortageSummaryText: `库存不足 ${shortage.length} 种 · 共缺 ${shortageTotal} 个，可强制扣减到 0。`",
      "afterRefillText: `补齐后当前账号库存 ${totalBeads + shortageTotal} 个。`",
      "hiddenShortageText: hiddenShortageCount",
      "hiddenRowText: hiddenRowCount",
      "summaryText: `将扣减 ${requestedTotal} 个 · 实扣 ${actualDeductTotal} 个 · 扣后库存 ${remainingTotal} 个`",
      "if (isActionBlockedByBusy()) {\n      return;\n    }\n    if (!canRollbackPattern(pattern))",
      "notify(\n        '无法扣减图纸'",
      "<Text style={styles.dialogTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>扣减图纸库存</Text>",
      "notify(\n        '无法回退图纸'",
      "notify('需要确认缺口'",
      "const buildPatternShortageBatchInputResponsive = async (shortage: PatternShortageRows) =>",
      "await runBusy('生成缺口', async () =>",
      "const { batchCodes, shortageTotal } = await buildPatternShortageBatchInputResponsive(shortage);",
      "notify('已填入缺口', appendBatchReplacementNotice(",
      "补齐后当前账号库存 ${totalBeads + combinedMissing} 个。",
      "afterRefillTotal: totalBeads + missingTotal,",
      "补齐后当前账号库存 ${filteredPatternCombinedShortage.afterRefillTotal} 个",
      "const filteredPatternShortageFillText = filteredPatternCombinedShortage.colorCount",
      "? isBusy ? '处理中' : '补齐当前筛选缺口'",
      ": '当前筛选无需补货';",
      "const filteredPatternShortageFillAccessibilityLabel = isBusy\n    ? '填入当前筛选图纸合并缺口到批量输入，处理中'\n    : filteredPatternCombinedShortage.colorCount\n      ? '填入当前筛选图纸合并缺口到批量输入'\n      : '填入当前筛选图纸合并缺口到批量输入，当前筛选无需补货';",
      "const filteredPatternShortageFillAccessibilityHint = filteredPatternCombinedShortage.colorCount ? batchInputOnlyAccessibilityHint : unavailableBatchInputAccessibilityHint;",
      "accessibilityLabel={filteredPatternShortageFillAccessibilityLabel}",
      "accessibilityHint={filteredPatternShortageFillAccessibilityHint}",
      "{filteredPatternShortageFillText}",
      "补齐后当前账号库存 ${totalBeads + shortageBatch.shortageTotal} 个。",
      "const buildCombinedPatternShortageBatchInputResponsive = async (",
      "await runBusy('生成筛选缺口', async () =>",
      "const shortageBatch = await buildCombinedPatternShortageBatchInputResponsive(filteredPatterns, activeInventoryCountMap);",
      "setBatchCodes(shortageBatch.batchCodes);",
      "appendBatchReplacementNotice(`${activePatternFilterLabel}",
      "已生成 ${shortageBatch.colorCount} 色、共 ${shortageBatch.shortageTotal} 个缺少拼豆",
      "const patternDetailUsageText = selectedPatternDetail",
      "const patternDetailStockStatusText = selectedPatternDetail?.shortageCount",
      "const patternDetailAfterRefillText = selectedPatternDetail?.shortageCount",
      "const selectedPatternName = selectedPattern?.name ?? '';",
      "const selectedPatternStatusText = selectedPattern",
      "const selectedPatternNoteText = selectedPattern?.recognition.note ?? '';",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n              {selectedPatternNoteText}",
      "const selectedPatternShortageFillLabel = `${selectedPatternName} 从明细填入缺口到批量输入`;",
      "const selectedPatternZoomLabel = `${selectedPatternName} 打开全屏`;",
      "const selectedPatternShortageFillAccessibilityLabel = isBusy ? `${selectedPatternShortageFillLabel}，生成中` : selectedPatternShortageFillLabel;",
      "const selectedPatternShortageFillAccessibilityHint = selectedPatternDetail?.shortageCount ? batchInputOnlyAccessibilityHint : unavailableBatchInputAccessibilityHint;",
      "const selectedPatternZoomAccessibilityLabel = isBusy ? `${selectedPatternZoomLabel}，处理中` : selectedPatternZoomLabel;",
      "{selectedPatternCloseActionText}",
      "{selectedPatternShortageFillActionText}",
      "{selectedPatternZoomActionText}",
      "{selectedPatternEditActionText}",
      "{patternDetailUsageText}",
      "{patternDetailStockStatusText}",
      "{patternDetailAfterRefillText}",
      "{selectedPatternName}",
      "{selectedPatternStatusText}",
      "{selectedPatternNoteText}",
      "accessibilityLabel={selectedPatternShortageFillAccessibilityLabel}",
      "accessibilityHint={selectedPatternShortageFillAccessibilityHint}",
      "accessibilityLabel={selectedPatternZoomAccessibilityLabel}",
      "accessibilityLabel={isBusy ? `${bead.editAccessibilityLabel}，处理中` : bead.editAccessibilityLabel}",
      "const patternActionShortage = patternActionData?.shortage ?? [];",
      "const patternActionShortageSummaryText = patternActionData?.shortageSummaryText ?? \"\";",
      "const patternActionAfterRefillText = patternActionData?.afterRefillText ?? \"\";",
      "const hiddenPatternActionShortageText = patternActionData?.hiddenShortageText ?? \"\";",
      "style={styles.deductPreviewTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "{patternActionPreview.summaryText}",
      "style={styles.deductPreviewText} numberOfLines={2}",
      "style={item.missing ? styles.deductPreviewWarningText : styles.deductPreviewText}\n                    numberOfLines={1}\n                    adjustsFontSizeToFit\n                    minimumFontScale={0.75}",
      "{item.previewText}",
      "style={styles.deductPreviewText} numberOfLines={2}",
      "{patternActionPreview.hiddenRowText}",
      "style={styles.warningText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "{patternActionShortageSummaryText}",
      "style={styles.shortageText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "{patternActionAfterRefillText}",
      "style={styles.shortageText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
      "{item.shortageText}",
      "style={styles.shortageMoreText} numberOfLines={2}",
      "{hiddenPatternActionShortageText}",
      "const patternActionPreviewLimit = 4;",
      "const previewRows: PatternActionPreview['previewRows'] = [];",
      "hiddenRowCount,",
      "const patternActionShortagePreviewLimit = 5;",
      "type PatternShortagePreviewRow = PatternShortageRows[number] & {",
      "const shortagePreviewRows: PatternShortagePreviewRow[] = [];",
      "const hiddenPatternActionShortageCount = patternActionData?.hiddenShortageCount ?? 0;",
      "const patternActionPreview = patternActionData?.preview ?? null;",
      "setQueryMard(normalizedMard);",
      "setQueryCoco(normalizedCoco);",
      "accessibilityLabel={patternDeductAccessibilityLabel}",
      "accessibilityLabel={patternInspectAccessibilityLabel}",
      "accessibilityLabel={patternZoomAccessibilityLabel}",
      "accessibilityLabel={patternRerunAccessibilityLabel}",
      "accessibilityLabel={patternRollbackAccessibilityLabel}",
      "accessibilityLabel={patternExportAccessibilityLabel}",
      "accessibilityLabel={patternDeleteAccessibilityLabel}",
      "{patternInspectActionText}",
      "{patternZoomActionText}",
      "{patternRerunActionText}",
      "{patternDeductActionText}",
      "{patternRollbackActionText}",
      "{patternExportActionText}",
      "{patternDeleteActionText}",
      "const patternRollbackConfirmActionText = isBusy ? '保存中' : '回退';",
      "const patternDeleteConfirmActionText = isBusy ? '保存中' : '删除';",
      "{patternRollbackConfirmActionText}",
      "{patternDeleteConfirmActionText}",
      "const describeDeltaImpactResponsive = async",
      "const deductSummary = await describeDeltaImpactResponsive(deductedDeltas);",
      "notify(force ? '已强制扣减' : '已扣减', `已扣减 ${deductSummary}。`);",
      "const rollbackDeltas = await patternRollbackDeltasResponsive(pattern);",
      "const rollbackSummary = await describeDeltaImpactResponsive(rollbackDeltas);",
      "notify('已回退图纸', `已回退 ${rollbackSummary}。`);",
      "const patternTotal = await totalPatternsBeadsResponsive([pattern]);",
      "notify('图纸已删除', `${pattern.name} · 已删除 ${pattern.beads.length} 色、${patternTotal} 个图纸用量，库存未改变。`);",
      "await runBusy('保存图纸'",
    ],
  },
  {
    id: "account-mutating-actions",
    action: "account switch, rename, delete, and create",
    busyLabels: ["保存账号", "整理账号", "选择 Excel", "选择备份", "选择图纸", "识别图纸"],
    disabledControl: "创建并切换",
    completionFeedback: "账号已创建",
    sourceChecks: [
      "const isAccountMainDisabled = isBusy;",
      "const accountLowStockFillText = accountLowStock.replenish > 0 ? isBusy ? '处理中' : '补货' : '无需补货';",
      "const accountMainStatusText = isBusy ? '处理中' : isActiveAccount ? '当前' : '';",
      "const isAccountLowStockFillDisabled = accountLowStock.replenish <= 0 || isBusy;",
      "const accountLowStockFillAccessibilityLabel = isBusy\n        ? `${account.name} 从账号卡片填入低库存补货到批量输入，处理中`\n        : accountLowStock.replenish > 0\n          ? `${account.name} 从账号卡片填入低库存补货到批量输入`\n          : `${account.name} 从账号卡片填入低库存补货到批量输入，无需补货`;",
      "const isAccountRenameDisabled = isBusy;",
      "const isAccountDeleteDisabled = isOnlyAccount || isBusy;",
      "const accountRenameActionText = isBusy ? '保存中' : '重命名';",
      "const accountDeleteActionText = isBusy ? '保存中' : isOnlyAccount ? '需保留' : '删除';",
      "const accountRenameAccessibilityLabel = isBusy ? `${account.name} 重命名，保存中` : `${account.name} 重命名`;",
      "const accountDeleteAccessibilityLabel = isBusy\n        ? `${account.name} 删除，保存中`\n        : isOnlyAccount\n          ? `${account.name} 删除，需保留`\n          : `${account.name} 删除`;",
      "style={({ pressed }) => [\n                          styles.accountMain,",
      "pressed && !isAccountMainDisabled && styles.accountMainPressed",
      "accountMainPressed: {\n    backgroundColor: '#F0F6FF'",
      "const accountMainBaseAccessibilityLabel = isActiveAccount ? `${account.name} 当前账号，重新选择` : `${account.name} 切换账号`;",
      "const accountMainAccessibilityLabel = `${accountMainBaseAccessibilityLabel}${isBusy ? '，处理中' : ''}，${accountSummaryHint}`;",
      "const accountMetaText = `${accountData.inventory.length} 色 · ${accountTotalBeads} 个 · ${accountData.patterns.length} 张图纸",
      "const accountPatternMetaText = `可开工 ${accountPatternSummary.ready} 张 · 需补货 ${accountPatternSummary.shortage} 张 · 已扣减 ${accountPatternSummary.deducted} 张`;",
      "const accountLowStockText = accountLowStock.count",
      "accountMainAccessibilityLabel,",
      "accountMetaText,",
      "accountPatternMetaText,",
      "accountLowStockText,",
      "accountLowStockFillText,",
      "accountLowStockFillAccessibilityLabel,",
      "accountMainStatusText,",
      "accountRenameActionText,",
      "accountDeleteActionText,",
      "accountRenameAccessibilityLabel,",
      "accountDeleteAccessibilityLabel,",
      "accessibilityLabel={accountMainAccessibilityLabel}",
      "accessibilityHint={accountSummaryHint}",
      "{accountMetaText}",
      "{accountPatternMetaText}",
      "style={[styles.accountSearchMatchText, isAccountMainDisabled && styles.disabledButtonText]}\n                            numberOfLines={1}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "{accountLowStockText}",
      "style={[styles.accountStockAlert, isAccountMainDisabled && styles.disabledButtonText]}\n                            numberOfLines={1}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
      "{accountMainStatusText}",
      "accessibilityState={{ selected: isActiveAccount, disabled: isAccountMainDisabled, busy: isBusy }}",
      "aria-selected={isActiveAccount}",
      "至少保留一个账号，当前账号不能删除。",
      "styles.accountGuardText",
      "pressed && !isAccountLowStockFillDisabled && styles.smallButtonPressed",
      "pressed && !isAccountRenameDisabled && styles.smallButtonPressed",
      "pressed && !isAccountDeleteDisabled && styles.dangerSmallButtonPressed",
      "accessibilityLabel={accountRenameAccessibilityLabel}",
      "accessibilityLabel={accountDeleteAccessibilityLabel}",
      "{accountRenameActionText}",
      "{accountDeleteActionText}",
      "const hasAccountNameInput = Boolean(trimmedAccountName);",
      "const isAccountCreateDisabled = !hasAccountNameInput || isBusy;",
      "const accountCreateActionText = isBusy ? '保存中' : hasAccountNameInput ? '创建并切换' : '待名称';",
      "pressed && !isAccountCreateDisabled && styles.primaryButtonPressed",
      "const isAccountSearchClearDisabled = !hasAccountSearch || isBusy;",
      "const isAccountSearchRestoreDisabled = !hasAccountSearch || isBusy;",
      "const accountSearchClearActionText = hasAccountSearch ? isBusy ? '处理中' : '清空' : '无内容';",
      "const accountSearchRestoreActionText = hasAccountSearch ? isBusy ? '处理中' : '恢复全部' : '已全部';",
      "disabled={isAccountSearchClearDisabled}",
      "accessibilityState={{ disabled: isAccountSearchClearDisabled, busy: isBusy }}",
      "{accountSearchClearActionText}",
      "const accountSearchRestoreAccessibilityLabel = hasAccountSearch ? isBusy ? '恢复全部账号搜索，处理中' : '恢复全部账号搜索' : '账号已显示全部搜索结果';",
      "const accountSearchRestoreAccessibilityHint = hasAccountSearch\n    ? `会清空账号搜索，恢复后显示 ${state?.accounts.length ?? 0} 个账号。`\n    : `当前已显示全部账号，共 ${state?.accounts.length ?? 0} 个。`;",
      "accessibilityLabel={accountSearchRestoreAccessibilityLabel}",
      "accessibilityHint={accountSearchRestoreAccessibilityHint}",
      "accessibilityState={{ disabled: isAccountSearchRestoreDisabled, busy: isBusy }}",
      "onPress={restoreAccountSearch}",
      "notify('账号搜索已恢复', '已显示全部账号。', 'info');",
      "const trimmedAccountName = accountName.trim();\n  const trimmedEditingAccountName = editingAccountName.trim();\n  const hasAccountNameInput = Boolean(trimmedAccountName);\n  const hasEditingAccountNameInput = Boolean(trimmedEditingAccountName);",
      "const isAccountNameClearDisabled = !hasAccountNameInput || isBusy;",
      "const accountNameClearActionText = hasAccountNameInput ? isBusy ? '处理中' : '清空' : '无内容';",
      "disabled={isAccountNameClearDisabled}",
      "accessibilityState={{ disabled: isAccountNameClearDisabled, busy: isBusy }}",
      "{accountNameClearActionText}",
      "isAccountCreateDisabled && styles.disabledButton",
      "disabled={isAccountCreateDisabled}",
      "{accountCreateActionText}",
      "const nextName = trimmedAccountName;",
      "const clearAccountNameInput = () => {",
      "const accountNameClearAccessibilityLabel = hasAccountNameInput ? isBusy ? '清空新账号名称，处理中' : '清空新账号名称' : '新账号名称暂无内容可清空';",
      "const accountNameClearAccessibilityHint = hasAccountNameInput ? inputClearAccessibilityHint : '当前没有可清空的新账号名称输入。';",
      "accessibilityLabel={accountNameClearAccessibilityLabel}",
      "accessibilityHint={accountNameClearAccessibilityHint}",
      "notify('新账号名称已清空', '已清空待创建账号名称。', 'info');",
      "const clearRenameAccountInput = () => {",
      "const renameClearAccessibilityLabel = hasEditingAccountNameInput ? isBusy ? '清空重命名账号名称，处理中' : '清空重命名账号名称' : '重命名账号名称暂无内容可清空';",
      "const renameClearAccessibilityHint = hasEditingAccountNameInput ? inputClearAccessibilityHint : '当前没有可清空的重命名账号名称输入。';",
      "accessibilityLabel={renameClearAccessibilityLabel}",
      "accessibilityHint={renameClearAccessibilityHint}",
      "notify('重命名账号名称已清空', '已清空待重命名账号名称。', 'info');",
      "const isRenameClearDisabled = !hasEditingAccountNameInput || isBusy;",
      "const isRenameSaveDisabled = !hasEditingAccountNameInput || isBusy;",
      "const renameClearActionText = hasEditingAccountNameInput ? isBusy ? '处理中' : '清空' : '无内容';",
      "const renameCancelActionText = isBusy ? '处理中' : '取消';",
      "const renameSaveActionText = isBusy ? '保存中' : hasEditingAccountNameInput ? '保存' : '待名称';",
      "disabled={isRenameClearDisabled}",
      "accessibilityState={{ disabled: isRenameClearDisabled, busy: isBusy }}",
      "{renameClearActionText}",
      "{renameCancelActionText}",
      "disabled={isRenameSaveDisabled}",
      "{renameSaveActionText}",
      "const renameCancelAccessibilityLabel = isBusy ? '取消重命名账号，处理中' : '取消重命名账号';",
      "const renameCancelAccessibilityHint = '只会退出重命名编辑，不会保存账号名称。';",
      "accessibilityLabel={renameCancelAccessibilityLabel}",
      "accessibilityHint={renameCancelAccessibilityHint}",
      "const renameSaveAccessibilityLabel = isBusy\n                ? '保存重命名账号，保存中'\n                : hasEditingAccountNameInput\n                  ? '保存重命名账号'\n                  : '保存重命名账号，待名称';",
      "const renameSaveAccessibilityHint = hasEditingAccountNameInput\n                ? '只会保存当前账号名称，库存数量和图纸不会被修改。'\n                : '输入新的账号名称后才能保存。';",
      "accessibilityLabel={renameSaveAccessibilityLabel}",
      "accessibilityHint={renameSaveAccessibilityHint}",
      "notify('无法创建账号', '账号名称不能为空。', 'error');",
      "const accountNameExistsResponsive = async (accounts: AppState['accounts'], name: string, excludeAccountId = '') =>",
      "if (await accountNameExistsResponsive(stateRef.current?.accounts ?? [], nextName))",
      "if (await accountNameExistsResponsive(stateRef.current?.accounts ?? [], nextName, accountId))",
      "notify('无法创建账号', '已存在同名账号。', 'error');",
      "notify('无法切换账号', '目标账号不存在，请刷新账号列表后重试。', 'error');",
      "notify('无法重命名', '当前没有正在编辑的账号，请重新选择。', 'error');",
      "notify('账号名称未改变', `${account.name} 已保持原名称。`, 'info');",
      "notify('无法重命名', '已存在同名账号。', 'error');",
      "notify('无法重命名', '目标账号不存在，请刷新账号列表后重试。', 'error');",
      "notify('无法删除账号', '账号数据尚未加载完成，请稍后再试。', 'error');",
      "notify('无法删除账号', '目标账号不存在，请刷新账号列表后重试。', 'error');",
      "const deleteAccountImpactText = deleteAccountData",
      "const deleteAccountConfirmText = deleteAccountTarget",
      "{deleteAccountConfirmText}",
      "const deleteAccountDialogAccessibilityHint = [deleteAccountConfirmText, deleteAccountImpactText].filter(Boolean).join(' ');",
      "accessibilityHint={deleteAccountDialogAccessibilityHint}",
      "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
      "const deleteAccountSummary = useMemo(",
      "() => deleteAccountData ? summarizeAccountCardData(deleteAccountData, lowStockTarget) : undefined,",
      "const visibleAccountCards = useMemo(() => {",
      "return visibleAccounts.map(({ account, searchMatchText }) => {",
      "const accountSummaryHint = `${accountData.inventory.length} 色，${accountTotalBeads} 个库存",
      "}, [state, visibleAccounts, lowStockTarget, isBusy]);",
      "将删除 ${deleteAccountData.inventory.length} 色库存、${deleteAccountSummary.totalBeads} 个拼豆",
      "${deleteAccountSummary.patternSummary.beadTotal} 个图纸用量。",
      "const nextActiveAccount = remainingAccounts.find((item) => item.id === nextActiveAccountId);",
      "已切换到 ${nextActiveAccount.name}。",
      "const account = createAccount(nextName);",
      "notify('账号已创建', `${account.name} · ${describeAccountData(emptyAccountData())}`);",
      "const accountCreateAccessibilityLabel = isBusy\n    ? '创建账号并切换，保存中'\n    : hasAccountNameInput\n      ? '创建账号并切换'\n      : '创建账号并切换，待名称';",
      "const accountCreateAccessibilityHint = hasAccountNameInput\n    ? '会新增一个空账号并立即切换到该账号，现有账号库存和图纸不会被修改。'\n    : '输入账号名称后才能创建并切换。';",
      "accessibilityLabel={accountCreateAccessibilityLabel}",
      "accessibilityHint={accountCreateAccessibilityHint}",
      'accessibilityLabel="删除账号确认对话框"',
      "const accountDeleteCancelAccessibilityLabel = isBusy ? '取消删除账号，处理中' : '取消删除账号';",
      "const accountDeleteCancelAccessibilityHint = '只会关闭删除确认，不会删除账号或账号数据。';",
      "accessibilityLabel={accountDeleteCancelAccessibilityLabel}",
      "accessibilityHint={accountDeleteCancelAccessibilityHint}",
      "const isAccountDeleteConfirmDisabled = !deleteAccountTarget || isBusy;",
      "const dialogCancelActionText = isBusy ? '处理中' : '取消';",
      "const accountDeleteConfirmActionText = isBusy ? '保存中' : '删除账号';",
      "const accountDeleteConfirmAccessibilityLabel = isBusy ? '确认删除账号，保存中' : '确认删除账号';",
      "pressed && !isAccountDeleteConfirmDisabled && styles.dangerButtonPressed",
      "isAccountDeleteConfirmDisabled && styles.disabledButton",
      "disabled={isAccountDeleteConfirmDisabled}",
      "accessibilityState={{ disabled: isAccountDeleteConfirmDisabled, busy: isBusy }}",
      "style={[styles.dangerButtonText, isAccountDeleteConfirmDisabled && styles.disabledButtonText]}",
      "{dialogCancelActionText}",
      "{accountDeleteConfirmActionText}",
      "accessibilityLabel={accountDeleteConfirmAccessibilityLabel}",
      "const closeDeleteAccountDialog = () => {\n    if (isActionBlockedByBusy())",
      "onRequestClose={closeDeleteAccountDialog}",
      "await runBusy('保存账号'",
      "await runBusy('整理账号', async () =>",
      "if (isActionBlockedByBusy()) {\n      return;\n    }\n    const current = stateRef.current;",
      "const describeAccountData = (data: AccountData) =>",
      "const accountSummary = await summarizeAccountDataResponsive(currentData);",
      "notify('已在当前账号', `${currentAccount?.name ?? '当前账号'} · ${accountSummary.message}`, 'info');",
      "const accountSummary = await summarizeAccountDataResponsive(targetData);",
      "notify('账号已切换', `${account.name} · ${accountSummary.message}`);",
      "notify('账号已重命名', `${account.name} → ${nextName}`);",
      "const buildAccountDeletePlanResponsive = async (accounts: AppState['accounts'], accountId: string, activeAccountId: string) =>",
      "const { remainingAccounts, nextActiveAccountId, nextActiveAccount } =\n        await buildAccountDeletePlanResponsive(current.accounts, account.id, current.activeAccountId);",
      "notify('账号已删除', `${account.name} · ${deleteCompletionText}`);",
    ],
  },
] as const;

const accessibilityStateCoverage = [
  {
    id: "startup-loading-live-region",
    requirement: "startup loading state is announced as progress feedback before local inventory is ready",
    sourceChecks: [
      'accessibilityLabel="正在加载本地库存"',
      'accessibilityHint="加载完成后进入库存工作台"',
      'accessibilityRole="progressbar"',
      'accessibilityLiveRegion="polite"',
      '<ActivityIndicator size="large" color="#0F766E" accessibilityLabel="启动加载进度指示器" />',
      "style={styles.loading}",
    ],
  },
  {
    id: "busy-live-region",
    requirement: "busy state is announced with visible progress feedback while long actions are running",
    sourceChecks: [
      "const busyStatusText = busy ? `正在处理：${busy}` : '';",
      "const busyCompletionHintText = busy ? '完成后会提示结果' : '';",
      "const busyProgressAccessibilityLabel = busyStatusText;",
      "accessibilityLabel={busyProgressAccessibilityLabel}",
      "accessibilityHint={busyCompletionHintText}",
      "{busyStatusText}",
      "{busyCompletionHintText}",
      'accessibilityLiveRegion="polite"',
      'accessibilityRole="progressbar"',
      '<ActivityIndicator size="small" color="#0F766E" accessibilityLabel="处理进度指示器" />',
      "style={styles.busyPill}",
      "style={styles.busy}",
    ],
  },
  {
    id: "windowed-list-busy-action-labels",
    requirement: "windowed inventory, pattern, pattern-detail, and account list controls replace static paging text with visible busy text while global actions are running",
    sourceChecks: [
      "const showMoreInventoryActionText = isBusy ? '处理中' : showMoreInventoryText;",
      "const collapseInventoryActionText = isBusy ? '处理中' : collapseInventoryText;",
      "const showMorePatternsActionText = isBusy ? '处理中' : showMorePatternsText;",
      "const collapsePatternsActionText = isBusy ? '处理中' : collapsePatternsText;",
      "const showMorePatternDetailActionText = isBusy ? '处理中' : showMorePatternDetailText;",
      "const collapsePatternDetailActionText = isBusy ? '处理中' : collapsePatternDetailText;",
      "const showMoreAccountsActionText = isBusy ? '处理中' : showMoreAccountsText;",
      "const collapseAccountsActionText = isBusy ? '处理中' : collapseAccountsText;",
      "const showMoreInventoryBusyAccessibilityLabel = isBusy ? `${showMoreInventoryAccessibilityLabel}，处理中` : showMoreInventoryAccessibilityLabel;",
      "const collapseInventoryBusyAccessibilityLabel = isBusy ? `${collapseInventoryAccessibilityLabel}，处理中` : collapseInventoryAccessibilityLabel;",
      "const showMorePatternsBusyAccessibilityLabel = isBusy ? `${showMorePatternsAccessibilityLabel}，处理中` : showMorePatternsAccessibilityLabel;",
      "const collapsePatternsBusyAccessibilityLabel = isBusy ? `${collapsePatternsAccessibilityLabel}，处理中` : collapsePatternsAccessibilityLabel;",
      "const showMorePatternDetailBusyAccessibilityLabel = isBusy ? `${showMorePatternDetailAccessibilityLabel}，处理中` : showMorePatternDetailAccessibilityLabel;",
      "const collapsePatternDetailBusyAccessibilityLabel = isBusy ? `${collapsePatternDetailAccessibilityLabel}，处理中` : collapsePatternDetailAccessibilityLabel;",
      "const showMoreAccountsBusyAccessibilityLabel = isBusy ? `${showMoreAccountsAccessibilityLabel}，处理中` : showMoreAccountsAccessibilityLabel;",
      "const collapseAccountsBusyAccessibilityLabel = isBusy ? `${collapseAccountsAccessibilityLabel}，处理中` : collapseAccountsAccessibilityLabel;",
      "metaLabel: isBusy ? '处理中' : summary.label,",
      "{showMoreInventoryActionText}",
      "{collapseInventoryActionText}",
      "{showMorePatternsActionText}",
      "{collapsePatternsActionText}",
      "{showMorePatternDetailActionText}",
      "{collapsePatternDetailActionText}",
      "{showMoreAccountsActionText}",
      "{collapseAccountsActionText}",
      "accessibilityLabel={showMoreInventoryBusyAccessibilityLabel}",
      "accessibilityLabel={collapseInventoryBusyAccessibilityLabel}",
      "accessibilityLabel={showMorePatternsBusyAccessibilityLabel}",
      "accessibilityLabel={collapsePatternsBusyAccessibilityLabel}",
      "accessibilityLabel={showMorePatternDetailBusyAccessibilityLabel}",
      "accessibilityLabel={collapsePatternDetailBusyAccessibilityLabel}",
      "accessibilityLabel={showMoreAccountsBusyAccessibilityLabel}",
      "accessibilityLabel={collapseAccountsBusyAccessibilityLabel}",
    ],
  },
  {
    id: "notice-live-region",
    requirement: "operation notices are announced and dismissible",
    sourceChecks: [
      "setNotice({ kind, title, message });",
      "const noticeAccessibilityHint = notice ? [notice.title, notice.message].filter(Boolean).join('：') : '';",
      'accessibilityLabel="操作通知"',
      "accessibilityHint={noticeAccessibilityHint}",
      'accessibilityRole="alert"',
      'accessibilityLiveRegion="polite"',
      'accessibilityRole="button"',
      "const noticeCloseActionText = isBusy ? '处理中' : '关闭';",
      "const noticeCloseAccessibilityLabel = isBusy ? '关闭操作通知，处理中' : '关闭操作通知';",
      "accessibilityLabel={noticeCloseAccessibilityLabel}",
      "{noticeCloseActionText}",
    ],
  },
  {
    id: "color-suggestion-menu",
    requirement: "color suggestion menus remain tappable without a full-screen modal intercepting later controls",
    sourceChecks: [
      "const isSuggestionOpen = focused && !disabled;",
      "const suggestions = isSuggestionOpen\n    ? (() => {",
      "{isSuggestionOpen ? (",
      "<View style={styles.dropdownPanel}>",
      "placeholder={`输入或搜索 ${label}`}",
      "keyboardShouldPersistTaps=\"handled\"",
      "style={({ pressed }) => [styles.suggestionItem, pressed && styles.suggestionItemPressed]}",
      "suggestionItemPressed: {\n    backgroundColor: '#F0F6FF'",
      "codeKind: 'mard' | 'coco';",
      "const searchValue = (codeKind === 'coco' ? normalizeCocoCode(value) : trimmedValue).toLowerCase();",
      "options: Array<{ value: string; searchValue: string }>;",
      "option.searchValue.includes(rawSearchValue) || option.searchValue.includes(searchValue)",
      ".map((value) => ({ value, searchValue: value.toLowerCase() }))",
      "key={option.value}",
      "onChangeText(option.value);",
      "const closeColorFieldIfFocused = (field: ColorField) =>",
      "const closeColorSuggestionMenu = () => setFocusedColorField(null);",
      "const switchTab = (nextTab: Tab) => {\n    if (isActionBlockedByBusy())",
      "const switchInventoryFilter = (nextFilter: InventoryFilter) => {\n    if (isActionBlockedByBusy())",
      "const switchPatternFilter = (nextFilter: PatternFilter) => {\n    if (isActionBlockedByBusy())",
      "const resetInventoryListView = () => {\n    if (isActionBlockedByBusy())",
      "const resetPatternListView = () => {\n    if (isActionBlockedByBusy())",
      "closeColorFieldIfFocused('mard');",
      "closeColorFieldIfFocused('coco');",
      "closeColorFieldIfFocused('queryMard');",
      "closeColorFieldIfFocused('queryCoco');",
      "const trimmedValue = value.trim();\n    if (!trimmedValue) {\n      setSingleMard('');",
      "const matchedColor = findPaletteColorByMard(trimmedValue);",
      "const matchedColor = findPaletteColorByCoco(trimmedValue);",
      "onPress={() => switchTab(item.key)}",
      "onPress={() => switchInventoryFilter(filter.key)}",
      "onPress={() => switchPatternFilter(filter.key)}",
      "onPress={resetInventoryListView}",
      "onPress={resetPatternListView}",
      "onFocus={closeColorSuggestionMenu}",
    ],
    absentSourceChecks: [
      "<Modal visible={focused && !disabled}",
      "{focused && !disabled ? (",
      "if (!value.trim()) {\n      setSingleMard('');",
      "const searchValue = (label === 'coco'",
      "const matchedColor = findPaletteColorByMard(value);",
      "const matchedColor = findPaletteColorByCoco(value);",
      "const optionValue = option.toLowerCase();",
      "key={option}",
      "onChangeText(option);",
    ],
  },
  {
    id: "input-purpose-labels",
    requirement: "form inputs expose stable labels that describe their exact purpose instead of relying only on placeholders",
    sourceChecks: [
      "accessibilityLabel=\"单色 MARD 色号\"",
      "accessibilityLabel=\"单色 COCO 色号\"",
      "accessibilityLabel=\"单色增删数量\"",
      "accessibilityLabel=\"查询 MARD 色号\"",
      "accessibilityLabel=\"查询 COCO 色号\"",
      "accessibilityLabel=\"批量增删颜色列表\"",
      "accessibilityLabel=\"批量同增删数量\"",
      "accessibilityLabel=\"图纸名称\"",
      "accessibilityLabel=\"搜索账号、库存或图纸\"",
      "accessibilityLabel=\"重命名账号名称\"",
      "accessibilityLabel=\"新账号名称\"",
    ],
  },
  {
    id: "inventory-filter-labels",
    requirement: "inventory filter controls expose natural action labels without repeated wording",
    sourceChecks: [
      "accessibilityLabel: '显示全部库存'",
      "accessibilityLabel: '显示缺货颜色'",
      "accessibilityLabel: '显示低库存颜色'",
      "accessibilityLabel: '显示库存充足颜色'",
      "accessibilityLabel={filter.accessibilityLabel}",
      "const inventoryFilterActionText = (label: string, count: number) => isBusy ? '处理中' : `${label} ${count}`;",
      "{inventoryFilterActionText(filter.label, inventoryFilterCounts[filter.key])}",
      "const hasCustomInventoryListView = inventoryFilter !== 'all' || hasInventorySearch;",
      "const inventoryListViewResetActionText = hasCustomInventoryListView ? isBusy ? '处理中' : '恢复全部' : '已全部';",
      "const inventoryListViewResetAccessibilityLabel = hasCustomInventoryListView ? isBusy ? '恢复全部库存筛选和搜索，处理中' : '恢复全部库存筛选和搜索' : '库存已显示全部筛选和搜索';",
      "const inventoryListViewResetAccessibilityHint = hasCustomInventoryListView\n    ? `会清空库存搜索并切回全部筛选，恢复后显示 ${activeData.inventory.length} 色库存。`\n    : `当前已显示全部库存，共 ${activeData.inventory.length} 色。`;",
      "accessibilityLabel={inventoryListViewResetAccessibilityLabel}",
      "accessibilityHint={inventoryListViewResetAccessibilityHint}",
      "notify('库存筛选已恢复', '已显示全部库存并清空搜索。', 'info');",
    ],
  },
  {
    id: "pattern-filter-labels",
    requirement: "pattern filter controls expose natural action labels without repeated wording",
    sourceChecks: [
      "accessibilityLabel: '显示全部图纸'",
      "accessibilityLabel: '显示可开工图纸'",
      "accessibilityLabel: '显示需补货图纸'",
      "accessibilityLabel: '显示已扣减图纸'",
      "accessibilityLabel: '显示识别异常图纸'",
      "accessibilityLabel={filter.accessibilityLabel}",
      "const patternFilterActionText = (label: string, count: number) => isBusy ? '处理中' : `${label} ${count}`;",
      "{patternFilterActionText(filter.label, patternFilterCounts[filter.key])}",
      "const hasCustomPatternListView = patternFilter !== 'all' || hasPatternSearch;",
      "const patternListViewResetActionText = hasCustomPatternListView ? isBusy ? '处理中' : '恢复全部' : '已全部';",
      "const patternListViewResetAccessibilityLabel = hasCustomPatternListView ? isBusy ? '恢复全部图纸筛选和搜索，处理中' : '恢复全部图纸筛选和搜索' : '图纸已显示全部筛选和搜索';",
      "const patternListViewResetAccessibilityHint = hasCustomPatternListView\n    ? `会清空图纸搜索并切回全部筛选，恢复后显示 ${activeData.patterns.length} 张图纸。`\n    : `当前已显示全部图纸，共 ${activeData.patterns.length} 张。`;",
      "accessibilityLabel={patternListViewResetAccessibilityLabel}",
      "accessibilityHint={patternListViewResetAccessibilityHint}",
      "notify('图纸筛选已恢复', '已显示全部图纸并清空搜索。', 'info');",
    ],
  },
  {
    id: "query-result-live-region",
    requirement: "query result changes are exposed through a named polite live region",
    sourceChecks: [
      "accessibilityLabel=\"查询颜色结果\"",
      "accessibilityLiveRegion=\"polite\"",
      "const queryResultLabel =",
      "const queryResultStatus =",
      "const queryResultCount =",
    ],
  },
] as const;

const fileTaskResponsivenessCoverage = [
  {
    id: "excel-parse",
    operation: "Excel import parses workbook rows through a yielding responsive parser after busy UI is visible",
    sourceFile: "src/lib/files.ts",
    sourceChecks: [
      "const parseExcelDeltasBase64WithRowYield = async",
      "const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet,",
      "index % fileTaskRowYieldInterval === 0",
      "const delta = buildExcelBeadDelta(rows[index]);",
      "return parseExcelDeltasBase64WithRowYield(base64);",
    ],
  },
  {
    id: "browser-download",
    operation: "browser export base64 conversion yields during large downloads",
    sourceFile: "src/lib/files.ts",
    sourceChecks: [
      "const waitForFileTaskYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));",
      "index % 65536 === 0",
      "await waitForFileTaskYield();",
    ],
  },
  {
    id: "workbook-export",
    operation: "inventory and pattern workbook exports build rows in yielding responsive helpers",
    sourceFile: "src/lib/files.ts",
    sourceChecks: [
      "const fileTaskRowYieldInterval = 200;",
      "export const createInventoryWorkbookResponsive = async",
      "index % fileTaskRowYieldInterval === 0",
      "export const exportInventoryExcel = async",
      "const base64 = await createInventoryWorkbookResponsive(data);",
      "export const createPatternWorkbookResponsive = async",
      "export const exportPatternExcel = async",
      "const base64 = await createPatternWorkbookResponsive(pattern);",
      "await waitForFileTaskYield();",
      "当前设备不支持系统分享面板，请稍后重试或换用支持分享的设备。",
    ],
  },
  {
    id: "backup-zip",
    operation: "backup zip creation and parsing yield between heavy zip steps",
    sourceFile: "src/lib/files.ts",
    sourceChecks: [
      "export const createBackupZipBase64 = async",
      "for (const pattern of data.patterns)",
      "zip.file(\"bead-count-backup.json\", JSON.stringify(payload, null, 2));",
      "const base64 = await zip.generateAsync({ type: \"base64\" });",
      "return base64;",
      "export const parseBackupZipBase64 = async",
      "let zip: JSZip;",
      "zip = await JSZip.loadAsync(base64, { base64: true });",
      "manifest = JSON.parse(manifestRaw) as BackupFile;",
      "备份文件无法读取，请选择由本应用导出的完整备份 ZIP。",
      "当前设备不支持系统分享面板，请稍后重试或换用支持分享的设备。",
      "await waitForFileTaskYield();",
    ],
  },
  {
    id: "backup-restore",
    operation: "backup import sanitizes rows and restores pattern images sequentially with UI yields",
    sourceFile: "App.tsx",
    sourceChecks: [
      "const { parseBackupZip, parseBackupZipBase64, sanitizeImportedDataResponsive } = await loadFileTools();",
      "busyRef.current = '整理备份';",
      "setBusy('整理备份');",
      "const imported = await sanitizeImportedDataResponsive(manifest.data);",
      "const restoredPatterns: Pattern[] = [];",
      "for (const pattern of imported.patterns)",
      "const restoredPatternId = createEntityId('pattern');",
      "await waitForUiPaint();",
      "restoredPatterns.push({ ...pattern, id: restoredPatternId, imageUri });",
    ],
  },
  {
    id: "backup-sanitize",
    operation: "backup import cleans large inventory and pattern lists through a yielding responsive sanitizer",
    sourceFile: "src/lib/files.ts",
    sourceChecks: [
      "const sanitizeImportedDataWithRowYield = async",
      "for (let index = 0; index < importedInventory.length; index += 1)",
      "index % fileTaskRowYieldInterval === 0",
      "const delta = buildBeadDelta(item.mard, item.coco, item.count);",
      "for (let index = 0; index < importedPatterns.length; index += 1)",
      "const pattern = sanitizePattern(importedPatterns[index]);",
      "export const sanitizeImportedDataResponsive = async",
      "return sanitizeImportedDataWithRowYield(imported);",
    ],
  },
  {
    id: "inventory-delta-apply",
    operation: "inventory edits, pattern deducts, rollbacks, and backup saves apply large delta lists through yielding responsive inventory helpers",
    sourceFile: "src/lib/inventory.ts",
    sourceChecks: [
      "const inventoryTaskYieldInterval = 200;",
      "const waitForInventoryTaskYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));",
      "export const sanitizeInventoryResponsive = async",
      "for (let index = 0; index < inventory.length; index += 1)",
      "export const applyDeltasResponsive = async",
      "const sanitizedInventory = await sanitizeInventoryResponsive(inventory);",
      "for (let index = 0; index < deltas.length; index += 1)",
      "export const buildPatternDeductDeltasResponsive = async",
      "export const patternRollbackDeltasResponsive = async",
      "await sanitizeDeductedDeltasResponsive(pattern.deductedDeltas, pattern.beads)",
      "const sortedBeads = sortPatternBeadsByMard(pattern.beads);",
      "await waitForInventoryTaskYield();",
    ],
  },
  {
    id: "pattern-list-update",
    operation: "pattern recognition, deduct, rollback, and delete saves update large pattern lists through yielding responsive helpers",
    sourceFile: "App.tsx",
    sourceChecks: [
      "const patternListTaskYieldInterval = 200;",
      "const waitForPatternListTaskYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));",
      "const replacePatternByIdResponsive = async",
      "index % patternListTaskYieldInterval === 0",
      "await waitForPatternListTaskYield();",
      "const removePatternByIdResponsive = async",
      "const nextPatterns = await replacePatternByIdResponsive(currentAccountData.patterns, patternId",
      "const nextPatterns = await replacePatternByIdResponsive(currentData.patterns, pattern.id",
      "const recognizingPatterns = await replacePatternByIdResponsive(currentAccountData.patterns, pattern.id",
      "const nextPatterns = await removePatternByIdResponsive(currentData.patterns, pattern.id);",
    ],
  },
  {
    id: "backup-import-merge",
    operation: "backup import save preparation builds inventory deltas, merged pattern lists, and summary totals through yielding helpers",
    sourceFile: "App.tsx",
    sourceChecks: [
      "const backupImportMergeYieldInterval = 200;",
      "const waitForBackupImportMergeYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));",
      "const buildImportedInventoryDeltasResponsive = async",
      "index % backupImportMergeYieldInterval === 0",
      "const totalInventoryBeadsResponsive = async",
      "const mergeBackupImportPatternsResponsive = async",
      "let mergedPatternTotal = 0;",
      "await buildImportedInventoryDeltasResponsive(imported.inventory);",
      "await mergeBackupImportPatternsResponsive(restoredPatterns, currentData.patterns);",
      "const mergedInventoryTotal = await totalInventoryBeadsResponsive(mergedInventory);",
      "patternMerge.mergedPatternTotal",
    ],
  },
  {
    id: "backup-export-summary",
    operation: "backup export completion totals are summarized after busy state through yielding helpers",
    sourceFile: "App.tsx",
    sourceChecks: [
      "const totalPatternsBeadsResponsive = async",
      "const summarizeAccountDataResponsive = async",
      "const inventoryTotal = await totalInventoryBeadsResponsive(data.inventory);",
      "const patternTotal = await totalPatternsBeadsResponsive(data.patterns);",
      "const exportSummary = await summarizeAccountDataResponsive(activeData);",
      "notify('导出完整数据备份完成', `已导出 ${exportSummary.message}。`);",
    ],
  },
  {
    id: "startup-state-normalize",
    operation: "startup load normalizes large saved account, inventory, and pattern lists through yielding responsive helpers",
    sourceFile: "src/lib/storage.ts",
    sourceChecks: [
      "const storageNormalizeYieldInterval = 10;",
      "const waitForStorageNormalizeYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));",
      "export const normalizeAppStateResponsive = async",
      "index % storageNormalizeYieldInterval === 0",
      "await waitForStorageNormalizeYield();",
      "inventory: await sanitizeInventoryResponsive(rawInventory),",
      "patterns: await sanitizePatternsResponsive(rawPatterns),",
      "const normalized = await normalizeAppStateResponsive(parsed);",
    ],
  },
] as const;

const lowStockTargetValidationCoverage = {
  id: "low-stock-target-validation",
  requirement: "fractional or invalid low-stock replenishment target input shows an inline default-value hint",
  reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
  checkedItem: "fractional low stock replenishment target shows default-value hint",
  sourceChecks: [
    "const trimmedLowStockTargetText = lowStockTargetText.trim();",
    "const parsedLowStockTarget = Number(trimmedLowStockTargetText);",
    "const integerLowStockTarget = Math.trunc(parsedLowStockTarget);",
    "const hasLowStockTargetInput = Boolean(trimmedLowStockTargetText);",
    "const lowStockTargetInputInvalid =",
    "const hasCustomLowStockTarget = trimmedLowStockTargetText !== String(defaultLowStockTarget);",
    "const isLowStockTargetResetDisabled = !hasCustomLowStockTarget || isBusy;",
    "const lowStockTargetResetActionText = hasCustomLowStockTarget ? isBusy ? '处理中' : '重置' : '已默认';",
    "const resetLowStockTargetInput = () => {",
    "notify('补货目标已重置', `已恢复默认 ${defaultLowStockTarget} 个。`, 'info');",
    "const lowStockTargetResetAccessibilityLabel = hasCustomLowStockTarget ? isBusy ? '重置补货目标，处理中' : '重置补货目标' : '补货目标已是默认值';",
    "accessibilityLabel={lowStockTargetResetAccessibilityLabel}",
    "disabled={isLowStockTargetResetDisabled}",
    "{lowStockTargetResetActionText}",
    "const hasLowStockReplenishment = lowStockReplenishTotal > 0;",
    "const lowStockReplenishmentAccessibilityLabel = isBusy\n    ? '填入低库存补货到批量输入，处理中'\n    : hasLowStockReplenishment\n      ? '填入低库存补货到批量输入'\n      : '填入低库存补货到批量输入，无需补货';",
    "accessibilityLabel={lowStockReplenishmentAccessibilityLabel}",
    "const lowStockBatchFillAccessibilityHint = hasLowStockReplenishment\n    ? '会把建议补货数量填入批量输入，不会立即修改库存；检查后点批量应用保存。'\n    : '当前没有需要填入批量输入的补货数量。';",
    "accessibilityHint={lowStockBatchFillAccessibilityHint}",
    "const dataLowStockFillAccessibilityLabel = isBusy\n    ? '从数据概览填入低库存补货到批量输入，处理中'\n    : hasLowStockReplenishment\n      ? '从数据概览填入低库存补货到批量输入'\n      : '从数据概览填入低库存补货到批量输入，无需补货';",
    "accessibilityLabel={dataLowStockFillAccessibilityLabel}",
    "!Number.isInteger(parsedLowStockTarget)",
    "integerLowStockTarget <= 0",
    "? integerLowStockTarget",
    "补货目标需填写正整数，已按默认 {defaultLowStockTarget} 个统计。",
    "lowStockTargetHint:",
  ],
} as const;

const lowStockThresholdCopyCoverage = {
  id: "low-stock-threshold-copy",
  requirement: "threshold colors that already meet the replenishment target keep the replenishment action visible but disabled with no zero-replenishment copy",
  reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
  checkedItem: "low stock warning keeps replenishment action visible and disabled when every threshold color is already at target",
  sourceChecks: [
    "阈值内颜色均已达到补货目标。",
    "const hasLowStockReplenishment = lowStockReplenishTotal > 0;",
    "const isLowStockReplenishmentDisabled = !hasLowStockReplenishment || isBusy;",
    "const lowStockReplenishmentActionText = hasLowStockReplenishment ? isBusy ? '处理中' : `补到 ${lowStockTarget} 个` : '无需补货';",
    "const lowStockReplenishmentAccessibilityLabel = isBusy\n    ? '填入低库存补货到批量输入，处理中'\n    : hasLowStockReplenishment\n      ? '填入低库存补货到批量输入'\n      : '填入低库存补货到批量输入，无需补货';",
    "const lowStockBatchFillAccessibilityHint = hasLowStockReplenishment\n    ? '会把建议补货数量填入批量输入，不会立即修改库存；检查后点批量应用保存。'\n    : '当前没有需要填入批量输入的补货数量。';",
    "accessibilityLabel={lowStockReplenishmentAccessibilityLabel}",
    "accessibilityHint={lowStockBatchFillAccessibilityHint}",
    "disabled={isLowStockReplenishmentDisabled}",
    "accessibilityState={{ disabled: isLowStockReplenishmentDisabled, busy: isBusy }}",
    "{lowStockReplenishmentActionText}",
    "lowStockSummaryText: '全部充足'",
    "summary.lowStockReplenishText = summary.lowStockTotal",
    "summary.hiddenLowStockText = summary.hiddenLowStockCount",
    "lowStockEmptyText: `暂无 ${lowStockTarget} 个及以下的颜色。`",
    "const lowStockSummaryText = activeInventorySummary.lowStockSummaryText;",
    "const lowStockReplenishText = activeInventorySummary.lowStockReplenishText;",
    "const hiddenLowStockText = activeInventorySummary.hiddenLowStockText;",
    "const lowStockEmptyText = activeInventorySummary.lowStockEmptyText;",
    "style={styles.lowStockSummary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
    "{lowStockSummaryText}",
    "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
    "{lowStockReplenishText}",
    "style={styles.lowStockMoreText} numberOfLines={2}",
    "{hiddenLowStockText}",
    "style={styles.lowStockOkText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
    "{lowStockEmptyText}",
    "当前 ${item.count} · 已达目标",
    "const dataLowStockFillActionText = hasLowStockReplenishment ? isBusy ? '处理中' : '填入补货' : '无需补货';",
    "const dataLowStockFillAccessibilityLabel = isBusy\n    ? '从数据概览填入低库存补货到批量输入，处理中'\n    : hasLowStockReplenishment\n      ? '从数据概览填入低库存补货到批量输入'\n      : '从数据概览填入低库存补货到批量输入，无需补货';",
    "const lowStockBatchFillAccessibilityHint = hasLowStockReplenishment\n    ? '会把建议补货数量填入批量输入，不会立即修改库存；检查后点批量应用保存。'\n    : '当前没有需要填入批量输入的补货数量。';",
    "disabled={isDataLowStockFillDisabled}",
    "accessibilityLabel={dataLowStockFillAccessibilityLabel}",
    "accessibilityHint={lowStockBatchFillAccessibilityHint}",
    "{dataLowStockFillActionText}",
  ],
} as const;

const accountLowStockSummaryCoverage = {
  id: "account-low-stock-summary-copy",
  requirement: "account cards show target-reached low-stock summaries without zero-replenishment copy",
  reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
  checkedItem: "account list shows target-reached low-stock accounts without zero replenishment copy",
  sourceChecks: [
    "accountLowStock.replenish > 0",
    "const accountLowStockText = accountLowStock.count",
    "const accountLowStockFillText = accountLowStock.replenish > 0 ? isBusy ? '处理中' : '补货' : '无需补货';",
    "const isAccountLowStockFillDisabled = accountLowStock.replenish <= 0 || isBusy;",
    "const accountLowStockFillAccessibilityLabel = isBusy\n        ? `${account.name} 从账号卡片填入低库存补货到批量输入，处理中`\n        : accountLowStock.replenish > 0\n          ? `${account.name} 从账号卡片填入低库存补货到批量输入`\n          : `${account.name} 从账号卡片填入低库存补货到批量输入，无需补货`;",
    "const lowStockBatchFillAccessibilityHint = hasLowStockReplenishment\n    ? '会把建议补货数量填入批量输入，不会立即修改库存；检查后点批量应用保存。'\n    : '当前没有需要填入批量输入的补货数量。';",
    "style={[styles.accountStockAlert, isAccountMainDisabled && styles.disabledButtonText]}\n                            numberOfLines={1}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
    "{accountLowStockText}",
    "{accountLowStockFillText}",
    "accessibilityLabel={accountLowStockFillAccessibilityLabel}",
    "accessibilityHint={lowStockBatchFillAccessibilityHint}",
    "isActiveAccount && accountLowStock.count",
    "从账号卡片填入低库存补货到批量输入",
  ],
} as const;

const dataSummaryCopyCoverage = {
  id: "data-summary-copy",
  requirement: "data import/export summary cards render precomputed account, inventory, pattern, low-stock, and import-target copy",
  reportChecks: [
    {
      report: "desktop-report.json",
      checkedItems: [
        "data screen shows current export and import target account summary",
        "data screen shows current account pattern readiness summary",
        "data screen shows current account low-stock summary",
      ],
    },
    {
      report: "mobile-report.json",
      checkedItems: [
        "data screen shows current export and import target account summary",
        "data screen shows current account pattern readiness summary",
        "data screen shows current account low-stock summary",
      ],
    },
    {
      report: "desktop-backup-import-report.json",
      checkedItems: ["data screen explains the active backup import target before file selection"],
    },
    {
      report: "mobile-backup-import-report.json",
      checkedItems: ["data screen explains the active backup import target before file selection"],
    },
  ],
  sourceChecks: [
    "const activeAccountName = activeAccount?.name ?? '未选择账号';",
    "const dataSummaryInventoryText = `${activeData.inventory.length} 色 / ${totalBeads} 个`;",
    "const dataSummaryPatternUsageText = `${activeData.patterns.length} 张 / ${activePatternBeadTotal} 个`;",
    "const dataSummaryPatternStatusText = `可开工 ${activeReadyPatternCount} 张 / 需补货 ${activeShortagePatternCount} 张`;",
    "const dataSummaryLowStockText = `${lowStockTotal} 色 / 需补 ${lowStockReplenishTotal} 个`;",
    "const dataImportTargetText = `导入目标：${activeAccountName}`;",
    "const hasLowStockReplenishment = lowStockReplenishTotal > 0;",
    "const isDataLowStockFillDisabled = !hasLowStockReplenishment || isBusy;",
    "const dataLowStockFillAccessibilityLabel = isBusy\n    ? '从数据概览填入低库存补货到批量输入，处理中'\n    : hasLowStockReplenishment\n      ? '从数据概览填入低库存补货到批量输入'\n      : '从数据概览填入低库存补货到批量输入，无需补货';",
    "const isInventoryExportDisabled = isBusy;",
    "const isBackupExportDisabled = isBusy;",
    "const isBackupImportDisabled = isBusy;",
    "{activeAccountName}",
    "{dataSummaryInventoryText}",
    "{dataSummaryPatternUsageText}",
    "{dataSummaryPatternStatusText}",
    "{dataSummaryLowStockText}",
    "{dataImportTargetText}",
    "style={styles.dataTransferHintTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}",
    "style={styles.dataTransferHintText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}",
    "style={styles.note} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>\n              完整备份包含当前账号库存、图纸记录和图纸图片",
    "disabled={isDataLowStockFillDisabled}",
    "accessibilityLabel={dataLowStockFillAccessibilityLabel}",
  ],
  absentSourceChecks: [
    "{activeData.inventory.length} 色 / {totalBeads} 个",
    "{activeData.patterns.length} 张 / {activePatternBeadTotal} 个",
    "可开工 {activeReadyPatternCount} 张 / 需补货 {activeShortagePatternCount} 张",
    "{lowStockTotal} 色 / 需补 {lowStockReplenishTotal} 个",
    "导入目标：{activeAccount?.name ?? '未选择账号'}",
  ],
} as const;

const accountSearchMatchCoverage = {
  id: "account-search-match-summary",
  requirement: "account search result cards explain whether the match came from the account name, inventory color, or pattern",
  reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
  checkedItem: "account search result cards show the matched account, inventory, or pattern source",
  sourceChecks: [
    "const describeAccountSearchMatch = (\n  accountName: string,\n  accountData: AccountData,\n  normalizedNameSearch: string,",
    "const hasSearch = Boolean(normalizedNameSearch || normalizedMardSearch || normalizedCocoSearch);\n  if (!hasSearch) {\n    return '';\n  }",
    "matches.push(`账号名 ${accountName}`);",
    "matches.push(`库存 ${displayCode(matchedInventory.mard, matchedInventory.coco)}`);",
    "matches.push(`图纸 ${matchedPattern.name}`);",
    "return matches.length ? `匹配：${matches.slice(0, 2).join(' · ')}` : '';",
    "const buildFilteredAccountRows = (",
    "const rows: Array<{ account: AppState['accounts'][number]; searchMatchText: string }> = [];",
    "for (const account of state.accounts) {",
    "const searchMatchText = hasSearch",
    "rows.push({ account, searchMatchText });",
    "return rows;",
    "const visibleAccountCards = useMemo(() => {",
    "searchMatchText,",
    "searchMatchText: accountSearchMatchText,",
    "style={[styles.accountSearchMatchText, isAccountMainDisabled && styles.disabledButtonText]}\n                            numberOfLines={1}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
  ],
  absentSourceChecks: [
    "searchTerm: string,\n  normalizedNameSearch: string,\n  normalizedMardSearch: string,\n  normalizedCocoSearch: string,\n) => {\n  if (!searchTerm.trim())",
    "buildFilteredAccountRows(\n      state,\n      accountSearchTerm,",
    "return state.accounts\n    .map((account) => {",
    ".filter((item): item is { account: AppState['accounts'][number]; searchMatchText: string } => Boolean(item));",
  ],
} as const;

const accountDeleteGuardCoverage = {
  id: "account-delete-guard-copy",
  requirement: "last remaining account delete controls explain why deletion is disabled",
  reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
  checkedItem: "last remaining account delete explains why it is disabled and labels the retained account",
  sourceChecks: [
    "至少保留一个账号，当前账号不能删除。",
    "styles.accountGuardText",
    "style={[styles.accountGuardText, isAccountMainDisabled && styles.disabledButtonText]}\n                            numberOfLines={2}\n                            adjustsFontSizeToFit\n                            minimumFontScale={0.75}",
    "disabled={isAccountDeleteDisabled}",
  ],
} as const;

const inventorySearchMatchCoverage = {
  id: "inventory-search-match-summary",
  requirement: "inventory search result swatches explain whether the match came from the MARD or COCO code",
  reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
  checkedItem: "inventory search result swatches show the matched MARD or COCO source",
  sourceChecks: [
    "const describeInventorySearchMatch = (",
    "matches.push(`MARD ${mard}`);",
    "matches.push(`COCO ${coco}`);",
    "return matches.length ? `匹配：${matches.join(' · ')}` : '';",
    "const visibleInventoryCells = useMemo(() => {",
    "const inventorySearchMatchText = hasInventorySearch",
    "const isInventorySearchClearDisabled = !hasInventorySearch || isBusy;",
    "const inventorySearchClearActionText = hasInventorySearch ? isBusy ? '处理中' : '清空' : '无内容';",
    "return { item, backgroundColor, textColor, inventorySearchMatchText, codeLabel, mardLabel, cocoLabel, accessibilityLabel };",
    "const inventoryCellStatusText = isBusy ? '处理中' : '';",
    "{visibleInventoryCells.map(({ item, backgroundColor, textColor, inventorySearchMatchText, mardLabel, cocoLabel, accessibilityLabel }) => (",
    "{inventorySearchClearActionText}",
    "styles.inventorySearchMatchText",
    "styles.inventoryCellStatusText",
  ],
} as const;

const patternSearchMatchCoverage = {
  id: "pattern-search-match-summary",
  requirement: "pattern search result cards explain whether the match came from the pattern name or a recognized color",
  reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
  checkedItem: "pattern search result cards show the matched pattern name or color source",
  sourceChecks: [
    "const describePatternSearchMatch = (\n  pattern: Pattern,\n  normalizedNameSearch: string,",
    "const hasSearch = Boolean(normalizedNameSearch || normalizedMardSearch || normalizedCocoSearch);\n  if (!hasSearch) {\n    return '';\n  }",
    "matches.push(`图纸名 ${pattern.name}`);",
    "matches.push(`色号 ${displayCode(matchedBead.mard, matchedBead.coco)}`);",
    "return matches.length ? `匹配：${matches.slice(0, 2).join(' · ')}` : '';",
    "const visiblePatternCards = useMemo(() => {",
    "const patternSearchMatchText = hasPatternSearch",
    "const isPatternSearchClearDisabled = !hasPatternSearch || isBusy;",
    "const patternSearchClearActionText = hasPatternSearch ? isBusy ? '处理中' : '清空' : '无内容';",
    "const patternSearchClearAccessibilityHint = hasPatternSearch ? inputClearAccessibilityHint : '当前没有可清空的图纸搜索输入。';",
    "accessibilityHint={patternSearchClearAccessibilityHint}",
    "patternSearchMatchText,",
    "{visiblePatternCards.map(({",
    "{patternSearchClearActionText}",
    "styles.patternSearchMatchText",
  ],
  absentSourceChecks: [
    "pattern: Pattern,\n  searchTerm: string,\n  normalizedNameSearch: string,",
    "if (!searchTerm.trim()) {\n    return '';\n  }",
    "describePatternSearchMatch(\n          pattern,\n          patternSearchTerm,",
    "patternSearchTerm,\n    isBusy,\n    visiblePatterns,",
  ],
} as const;

const featureEntryCoverage: FeatureEntryCoverage[] = [
  {
    id: "inventory-view",
    requirement: "view inventory count, low-stock warnings, and swatches",
    screenshots: ["desktop-inventory.png", "mobile-inventory.png"],
    reports: ["desktop-report.json", "mobile-report.json", "desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItems: [
      "inventory summary and swatches",
      "header overview shows current account inventory and pattern readiness",
      "header overview shows deducted pattern count",
      "bottom tabs show inventory, pattern, and account summaries before switching",
      "MARD input filters suggestions and fills the paired COCO code",
      "single inventory preview shows current and next count",
      "single inventory preview shows actual clamped impact when a deduction exceeds stock",
      "single inventory preview shows account inventory total before and after applying",
      "single inventory edit inputs can be cleared",
      "blank single inventory edit keeps apply action disabled",
      "single inventory clear notice confirms cleared fields",
      "single inventory clear closes pending color suggestions",
      "operation notice can be dismissed after feedback is read",
      "single inventory save failure keeps typed amount and restores inventory",
      "single inventory apply button recovers after save failure",
      "single inventory apply succeeds after save failure retry",
      "single inventory unmatched MARD clears stale COCO code",
      "single inventory unmatched COCO clears stale MARD code",
      "negative inventory edit applies a zero-floor count through UI",
      "batch inventory format hint explains per-row and shared quantities",
      "successful batch inventory apply clears rows and shared amount",
      "batch inventory save failure keeps rows and restores inventory",
      "batch inventory apply button recovers after save failure",
      "batch inventory apply succeeds after save failure retry",
      "batch preview summarizes valid rows before applying",
      "batch preview explains active quantity parsing mode",
      "batch preview shows ignored invalid rows before applying",
      "batch apply notice reports ignored invalid rows",
      "batch inventory supports per-row quantities",
      "batch inventory applies per-row quantities to saved totals",
      "batch inventory accepts single-code per-row quantities",
      "batch inventory accepts single-code rows with a shared quantity",
      "batch inventory merges duplicate single-code rows with a shared quantity",
      "fractional single inventory amount is rejected without changing inventory",
      "fractional and zero batch row amounts are ignored without changing inventory",
      "batch preview rejects rows without shared or row quantities",
      "invalid shared batch quantity shows a specific preview and notice",
      "fractional and zero shared batch quantities preserve inventory",
      "low stock warning highlights colors at or below threshold",
      "low stock warning shows total replenishment amount",
      "low stock warning shows inventory total after replenishment",
      "low stock warning shows per-color replenishment amount",
      "low stock warning caps long lists and summarizes hidden low-stock colors",
      "low stock warning keeps replenishment action visible and disabled when every threshold color is already at target",
      "low stock replenishment target can be adjusted",
      "low stock replenishment target can be reset to default",
      "low stock reset notice confirms default target",
      "fractional low stock replenishment target shows default-value hint",
      "low stock warning can generate replenishment batch rows",
      "low stock replenishment notice summarizes target and total amount",
      "low stock replenishment notice shows inventory total after replenishment",
      "low stock replenishment action exposes an explicit batch-fill label",
      "low stock replenishment action closes pending color suggestions",
      "data overview low-stock fill returns to inventory batch input",
      "bottom tab switch closes pending color suggestions",
      "inventory filters expose natural labels for all, empty, low-stock, enough, and empty states",
      "inventory filter switch closes pending color suggestions",
      "inventory filter summary shows filtered color and bead totals",
      "inventory list search narrows swatches by COCO code",
      "inventory list search combines with stock filters",
      "inventory search result swatches show the matched MARD or COCO source",
      "inventory list search empty state distinguishes search from filter-only empty states",
      "inventory empty states suggest clear or restore next actions",
      "inventory list search can be cleared",
      "inventory filter and search can be restored together",
      "batch palette shortcut clears stale shared amount",
      "batch palette shortcut closes pending color suggestions",
      "batch palette shortcut notice summarizes inserted rows",
      "batch palette shortcut notice explains existing batch input replacement",
      "batch reset notice confirms cleared rows and amount",
      "batch reset closes pending color suggestions",
      "batch reset is disabled until batch rows or amount are entered",
      "blank batch inventory edit keeps apply action disabled",
      "batch preview shows merged per-color current delta and next counts",
      "batch preview shows actual clamped impact when a deduction exceeds stock",
      "batch preview summary shows actual clamped total when deductions exceed stock",
      "batch preview shows account inventory total before and after applying",
      "batch preview caps long impact lists and summarizes hidden impact totals",
      "batch preview hidden impact summary shows actual clamped total when deductions exceed stock",
      "batch preview hides impact rows when there are no valid deltas",
      "batch preview truncates very long input with visible full-apply notice",
      "batch apply fully parses rows beyond the preview window",
      "inventory swatch fills single-edit inputs",
      "inventory swatch selection closes pending color suggestions",
      "inventory swatch selection notice includes current stock",
      "inventory swatch selection notice explains reused single-edit amount",
      "inventory swatch labels include current counts",
      "missing single inventory amount shows failure notice and preserves inventory",
      "correcting single inventory input clears the stale validation notice",
      "invalid single inventory edit preserves editable input without entering save busy state",
      "correcting batch inventory input clears the stale validation notice",
      "invalid batch inventory edit preserves editable input without entering save busy state",
      "reselecting the active account preserves transient inventory inputs",
      "reselecting the active account shows busy progress while account totals are summarized",
      "reselecting the active account disables account controls and tabs while summarizing",
      "account creation save failure keeps typed name and active account",
      "account creation button recovers after save failure",
      "account creation succeeds after save failure retry",
      "account creation exposes an explicit create-and-switch label",
      "account creation completion summarizes empty account totals",
      "account creation controls explain save busy state",
      "account creation button is disabled while local persistence is pending",
      "new account name input is disabled during account creation save",
      "new account name clear button is disabled while account creation save is pending",
      "new account name clear button explains save busy state",
      "blank account creation keeps create action disabled with a reason label",
      "new account name input can be cleared after save failure",
      "new account name clear notice confirms cleared pending name",
      "account switch save failure keeps active account and transient inputs",
      "account switch button recovers after save failure",
      "account switch succeeds after save failure retry",
      "account switch controls expose current-account selected state",
      "account switch controls explain save busy state",
      "account switch completion summarizes inventory and pattern totals",
      "account switch clears pending account rename editor",
      "account switch clears pending new-account name",
      "account switch closes pending color suggestions",
      "account switch resets inventory search",
      "account switch resets pattern search",
      "query result updates in a named live region",
      "query result shows related pattern demand",
      "query result caps long pattern demand lists and summarizes hidden related patterns",
      "query result shows when no active pattern needs the color",
      "query result explains disabled edit, replenishment, and pattern-shortage actions",
    ],
  },
  {
    id: "account-management",
    requirement: "switch accounts and manage account summaries, names, deletion, and low-stock replenishment shortcuts",
    screenshots: ["desktop-accounts.png", "mobile-accounts.png", "desktop-account-management.png", "mobile-account-management.png"],
    reports: ["desktop-report.json", "mobile-report.json", "desktop-account-management-report.json", "mobile-account-management-report.json"],
    checkedItems: [
      "account list shows inventory totals before switching",
      "account list shows pattern bead totals before switching",
      "account list shows pattern readiness totals before switching",
      "account list shows deducted pattern totals before switching",
      "account switch controls expose inventory and pattern summaries to assistive technology",
      "account switching",
      "account switch resets inventory filter to all",
      "account rename opens inline edit controls",
      "account list shows inventory totals before account management",
      "account list shows pattern bead totals before account management",
      "account list shows pattern readiness totals before account management",
      "account list shows deducted pattern totals before account management",
      "account management controls expose inventory and pattern summaries to assistive technology",
      "account list shows low-stock replenishment needs before account management",
      "account list shows target-reached low-stock accounts without zero replenishment copy",
      "active account card low-stock fill returns to inventory batch input",
      "active account card low-stock fill explains global busy state",
      "account search narrows list by account name",
      "account search narrows list by inventory color",
      "account search narrows list by pattern name",
      "account search result cards show the matched account, inventory, or pattern source",
      "account search empty state is explicit",
      "account search empty state suggests clearing or changing keywords",
      "account search can be cleared",
      "account search can be restored from the summary",
      "blank account creation keeps create action disabled with a reason label",
      "duplicate account creation shows failure notice and preserves account list",
      "correcting new account name clears the stale duplicate-name notice",
      "duplicate account rename shows failure notice and preserves account name",
      "correcting account rename input clears the stale duplicate-name notice",
      "unchanged account rename exits edit mode without saving",
      "renamed account appears in account list and old name is removed",
      "account rename save failure keeps editable name and restores account list",
      "account rename save failure preserves active account data snapshot",
      "account rename save button recovers after save failure",
      "account rename succeeds after save failure retry",
      "account rename name input can be cleared after save failure",
      "blank account rename keeps save action disabled with a reason label",
      "account rename clear notice confirms cleared pending name",
      "account rename inline controls expose explicit cancel and save labels",
      "account rename cancel closes inline editor without renaming the account",
      "account rename shows busy state while local persistence is pending",
      "account rename save button is disabled while local persistence is pending",
      "account rename card action label explains save busy state",
      "account rename cancel button is disabled while local persistence is pending",
      "account rename name input is disabled during account rename save",
      "account rename clear button is disabled while local persistence is pending",
      "account rename clear button explains save busy state",
      "account search input is disabled during account save",
      "account search controls explain global busy state during account save",
      "account main card label explains global busy state during account save",
      "non-active account delete uses in-app confirmation",
      "account delete confirmation summarizes inventory and pattern impact",
      "account delete save failure keeps confirmation open and restores account list",
      "account delete save failure preserves active account data snapshot",
      "account delete controls recover after save failure",
      "account delete cancel works after save failure",
      "account delete succeeds after save failure retry",
      "active account delete switches to a remaining account",
      "last remaining account delete explains why it is disabled and labels the retained account",
      "account delete shows busy state while local persistence is pending",
      "account delete confirm button is disabled while local persistence is pending",
      "account delete card action label explains save busy state",
      "account delete cancel button is disabled while local persistence is pending",
      "visible completion notices after account rename and delete",
    ],
  },
  {
    id: "color-query",
    requirement: "query a specific color by MARD or COCO",
    screenshots: ["desktop-inventory.png", "mobile-inventory.png", "desktop-direct-actions.png", "mobile-direct-actions.png"],
    reports: ["desktop-report.json", "mobile-report.json", "desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItems: [
      "query by MARD",
      "query by MARD shows the exact stock count for the selected color",
      "COCO query through UI",
      "COCO query fills the paired MARD code for edit and replenishment actions",
      "query result shows low-stock status",
      "query result shows target-reached status without zero replenishment copy",
      "query result updates in a named live region",
      "query result shows related pattern demand",
      "query result shows selected color pattern demand and sufficiency",
      "query result shows when no active pattern needs the color",
      "query result explains disabled edit, replenishment, and pattern-shortage actions",
      "query result shows exact replenishment amount",
      "query result can fill replenishment batch row",
      "query replenishment notice shows inventory total after replenishment",
      "query replenishment action closes pending color suggestions",
      "query result caps long pattern demand lists and summarizes hidden related patterns",
      "query result fills single-edit inputs",
      "query clear notice confirms cleared query fields",
      "query clear closes pending color suggestions",
      "unknown color query shows an explicit empty state",
      "unknown color query echoes the unmatched user input",
      "unknown color query shows no stock status",
    ],
  },
  {
    id: "pattern-detail-and-zoom",
    requirement: "inspect imported pattern details and zoom image",
    screenshots: [
      "desktop-pattern-actions.png",
      "mobile-pattern-actions.png",
      "desktop-pattern-rerun.png",
      "mobile-pattern-rerun.png",
    ],
    reports: [
      "desktop-report.json",
      "mobile-report.json",
      "desktop-pattern-actions-report.json",
      "mobile-pattern-actions-report.json",
      "desktop-pattern-rerun-report.json",
      "mobile-pattern-rerun-report.json",
      "desktop-failed-pattern-rerun-report.json",
      "mobile-failed-pattern-rerun-report.json",
    ],
    checkedItems: [
      "pattern list and detail modal",
      "pattern import flow hint explains background recognition and completion feedback",
      "pattern full-screen zoom modal",
      "pattern full-screen zoom header keeps recognition method and usage context visible",
      "pattern detail and full-screen modals expose stable labels",
      "pattern detail action entry through UI",
      "pattern list shows recognition method labels",
      "pattern list shows total bead usage before opening detail",
      "pattern list shows stock readiness before opening the action dialog",
      "pattern list shows first missing color and amount before opening the action dialog",
      "pattern list shows total missing bead count before opening the action dialog",
      "pattern readiness filters show all, ready, shortage, deducted, and empty states",
      "pattern filter summary shows filtered pattern count and total bead usage",
      "pattern filter summary shows combined shortage for currently visible patterns",
      "pattern filter summary shows inventory total after filling combined shortage",
      "pattern filter summary shows combined readiness when visible patterns can be made together",
      "pattern filter summary excludes deducted and unavailable patterns from combined shortage",
      "combined pattern shortage can be copied into batch inventory input",
      "combined pattern shortage copy returns to inventory batch input",
      "combined pattern shortage copy notice summarizes filtered pattern count and missing bead total",
      "combined pattern shortage copy notice shows inventory total after filling shortage",
      "combined pattern shortage fill is disabled when current pattern filter has no shortage",
      "pattern list search narrows cards by pattern name",
      "pattern list search narrows cards by recognized COCO code",
      "pattern list search combines with readiness filters",
      "pattern search result cards show the matched pattern name or color source",
      "pattern list search empty state is explicit",
      "pattern empty states suggest clear or restore next actions",
      "pattern list search can be cleared",
      "pattern filter and search can be restored together",
      "pattern detail rows show current stock and shortage",
      "pattern detail summary shows total usage and stock readiness",
      "pattern detail summary shows inventory total after filling shortage",
      "pattern detail shortage action fills batch replenishment input",
      "pattern detail rows can fill inventory edit inputs",
      "pattern detail inventory edit notice includes current stock",
      "pattern detail inventory edit also updates the query result",
      "query result shows selected color demand from active patterns",
      "query result excludes deducted patterns from active demand",
      "query result pattern shortage fill is disabled when the selected color has no active pattern shortage",
      "query result pattern shortage can be copied into batch inventory input",
      "query result pattern shortage fill closes pending color suggestions",
      "query result pattern shortage copy notice summarizes the selected color and missing bead total",
      "query result pattern shortage copy notice shows inventory total after filling shortage",
      "pattern deduct action and dialog are labelled as deduct instead of select",
      "pattern action dialog exposes explicit normal deduct, fill-shortage, and force-deduct labels",
      "pattern action and delete confirmation dialogs expose stable labels",
      "pattern detail modal exposes a stable label",
      "pattern detail and zoom entry points are disabled while local persistence is pending",
      "pattern zoom button is disabled while local persistence is pending",
      "pattern zoom button explains global busy state during pattern save",
      "pattern detail close button is disabled while local persistence is pending",
      "pattern detail close button explains global busy state during pattern save",
      "pattern detail inventory edit button is disabled while local persistence is pending",
      "pattern detail inventory edit button explains global busy state during pattern save",
      "pattern detail shortage fill button is disabled while local persistence is pending",
      "pattern detail shortage fill button explains generation busy state during pattern save",
      "pattern rollback button is disabled while local persistence is pending",
      "pattern rollback button explains global busy state during pattern save",
      "pattern export button is disabled while local persistence is pending",
      "pattern export button explains global busy state during pattern save",
      "pattern delete button is disabled while local persistence is pending",
      "pattern delete button explains global busy state during pattern save",
      "pattern detail shortage fill explains global busy state",
      "available pattern action buttons show their active labels",
      "available pattern enables deduct and disables rollback",
      "pattern deduct completion summarizes affected colors and bead totals",
      "pattern list shows deducted impact summary after normal deduct",
      "deducted pattern card explains rollback-first recovery before repeat deduct or re-recognition",
      "account list shows deducted pattern totals after pattern deduct",
      "deducted pattern disables repeat deduct and rerun while enabling rollback",
      "pattern deduct controls recover after save failure",
      "pattern deduct cancel works after save failure",
      "pattern deduct succeeds after save failure retry",
      "pattern deduct confirm button is disabled while local persistence is pending",
      "pattern action cancel button is disabled while local persistence is pending",
      "pattern rollback confirmation previews restored inventory",
      "pattern rollback confirm button is disabled while local persistence is pending",
      "pattern rollback cancel closes confirmation without changing inventory",
      "pattern rollback controls recover after save failure",
      "pattern rollback cancel works after save failure",
      "pattern rollback succeeds after save failure retry",
      "pattern rollback cancel button is disabled while local persistence is pending",
      "pattern rollback completion summarizes restored colors and bead totals",
      "pattern deducted summary clears after rollback",
      "pattern deducted summary caps long lists and summarizes hidden deducted colors",
      "rolled back pattern re-enables deduct and disables rollback",
      "shortage dialog shows total missing bead count",
      "shortage dialog shows inventory total after filling shortage",
      "shortage dialog caps long lists and summarizes hidden missing colors",
      "pattern action dialog previews deduction totals",
      "pattern action dialog caps long deduction previews and summarizes hidden colors",
      "pattern deduct dialog explains confirmation will update inventory and mark deducted",
      "pattern deduct dialog labels disabled normal deduct while shortages remain",
      "shortage can be copied into batch inventory input",
      "shortage copy notice summarizes pattern name and total missing bead count",
      "shortage copy notice shows inventory total after filling shortage",
      "force pattern deduct button is disabled while local persistence is pending",
      "force pattern deduct dialog explains save busy state",
      "pattern list shows forced deduct impact summary",
      "forced pattern rollback restores only the actually deducted inventory",
      "pattern delete confirmation previews removed usage and unchanged inventory",
      "pattern delete controls recover after save failure",
      "pattern delete cancel works after save failure",
      "pattern delete succeeds after save failure retry",
      "available pattern exposes a re-recognition action",
      "pattern re-recognition reuses the saved image without opening the file picker",
      "pattern re-recognition keeps the transient recognizing state out of saved data",
      "pattern re-recognition save failure restores previous recognition result",
      "pattern re-recognition button recovers after save failure",
      "pattern re-recognition succeeds after save failure retry",
      "pattern re-recognition shows busy progress and an in-list recognition progress row",
      "recognizing pattern action buttons explain pending recognition",
      "pattern re-recognition completion notice summarizes recognized color count",
      "pattern re-recognition completion notice shows recognition method",
      "pattern re-recognition completion notice summarizes recognized bead total",
      "pattern re-recognition updates the method label, bead count, and detail note",
      "deducted pattern disables re-recognition until rollback and labels it as already deducted",
      "failed pattern shows the recognition failure reason in the pattern card",
      "failed pattern card explains recovery actions and unavailable usage actions",
      "failed pattern appears in the recognition anomaly filter",
      "failed pattern keeps detail and deduct disabled before recovery",
      "failed pattern exposes a re-recognition recovery action",
      "failed pattern re-recognition shows busy progress and an in-list recognition progress row",
      "failed pattern recovery completion notice shows recognition method",
      "failed pattern recovery completion notice summarizes recognized color and bead totals",
      "failed pattern recovery removes the pattern from the recognition anomaly filter",
      "failed pattern recovery clears the stale failure reason",
      "failed pattern recovery re-enables detail and deduct actions",
      "failed pattern recovery persists the recognized bead total",
      "failed pattern recovery detail note states the successful recognition method",
    ],
  },
  {
    id: "data-import-export",
    requirement: "import and export inventory, patterns, and full account content",
    screenshots: ["desktop-backup-import.png", "mobile-backup-import.png", "desktop-excel-import.png", "mobile-excel-import.png"],
    reports: [
      "desktop-report.json",
      "mobile-report.json",
      "desktop-excel-import-report.json",
      "mobile-excel-import-report.json",
      "desktop-backup-import-report.json",
      "mobile-backup-import-report.json",
      "desktop-pattern-actions-report.json",
      "mobile-pattern-actions-report.json",
    ],
    checkedItems: [
      "data import/export controls",
      "data import/export controls expose explicit account-scoped action labels",
      "data screen shows current export and import target account summary",
      "data screen shows current account pattern readiness summary",
      "data screen shows current account low-stock summary",
      "data screen disables low-stock batch fill when no replenishment is needed",
      "data screen explains backup import target and merge behavior",
      "data screen explains inventory Excel versus full backup export use cases",
      "data screen explains full backup ZIP versus inventory Excel import files",
      "inventory workbook download through UI",
      "inventory workbook downloaded content matches active account",
      "inventory export shows busy progress and disables duplicate data actions while preparing workbook",
      "inventory export completion summarizes exported colors and bead totals",
      "inventory export download failure shows error notice and clears busy state",
      "inventory export button recovers after download failure",
      "inventory export succeeds after download failure retry",
      "full backup download through UI",
      "full backup downloaded content contains account, inventory, pattern, and image",
      "full backup export shows busy progress and disables duplicate data actions while preparing ZIP",
      "full backup export completion summarizes inventory and pattern totals",
      "full backup export download failure shows error notice and clears busy state",
      "full backup export button recovers after download failure",
      "full backup export succeeds after download failure retry",
      "pattern workbook downloaded content matches selected pattern beads",
      "pattern export shows busy progress and disables duplicate export while preparing workbook",
      "pattern export disables other pattern actions while preparing workbook",
      "pattern export completion summarizes exported colors and bead totals",
      "pattern export download failure shows error notice and clears busy state",
      "pattern export button recovers after download failure",
      "pattern export succeeds after download failure retry",
      "web file picker opens from the Excel import button",
      "Excel import button exposes an explicit inventory-delta action label",
      "Excel import format hint explains required columns and signed quantities",
      "Excel import save failure restores inventory and clears busy state",
      "Excel import button recovers after save failure",
      "Excel import succeeds after save failure retry",
      "Excel rows missing zero or fractional quantities are ignored without creating no-op records",
      "web file picker opens from the backup import button",
      "backup import button exposes an explicit current-account action label",
      "data screen explains the active backup import target before file selection",
      "data screen explains backup import merge behavior before file selection",
      "data screen explains export file use cases before backup import",
      "data screen explains full backup ZIP versus inventory Excel import files",
      "backup zip fixture imports into the active account",
      "imported inventory merges with existing active-account inventory",
      "imported pattern and image record appear in pattern management",
      "imported backup pattern image opens in the full-screen viewer after restore",
      "backup import completion summarizes imported inventory and pattern totals",
      "backup import completion names target account and merged totals",
      "backup import save failure restores account data and clears busy state",
      "backup import button recovers after save failure",
      "backup import succeeds after save failure retry",
      "backup import with missing pattern image keeps pattern, reports image recovery warning, and labels unavailable image actions",
      "backup import with missing pattern image keeps a persistent card explanation while usage stays available",
      "dirty backup import sanitizes fractional, negative, and unknown inventory rows",
      "dirty backup import filters invalid pattern beads and empty patterns",
      "source account remains isolated after importing into the backup account",
    ],
  },
] as const;

const readJson = (filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as Report;
const appSource = readFileSync(APP_SOURCE_PATH, "utf8");
const sourceTextByPath = new Map<string, string>(
  sourceSnapshotPaths.map((sourcePath) => [sourcePath, readFileSync(path.join(process.cwd(), sourcePath), "utf8")]),
);
const fileSource = sourceTextByPath.get("src/lib/files.ts") ?? "";
const appAndFileSource = `${appSource}\n${fileSource}`;
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const assertPng = (filePath: string) => {
  const buffer = readFileSync(filePath);
  assert(buffer.length > 1024, `${filePath} is unexpectedly small`);
  assert.equal(buffer[0], 0x89, `${filePath} is not a PNG`);
  assert.equal(buffer[1], 0x50, `${filePath} is not a PNG`);
  assert.equal(buffer[2], 0x4e, `${filePath} is not a PNG`);
  assert.equal(buffer[3], 0x47, `${filePath} is not a PNG`);
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  assert(width > 0, `${filePath} has invalid width`);
  assert(height > 0, `${filePath} has invalid height`);
  return { bytes: buffer.length, width, height };
};

const validateReport = (filePath: string, expectedProject: string, expectedKind: (typeof requiredReports)[number]) => {
  const report = readJson(filePath);
  assert.equal(report.project, expectedProject, `${filePath} project mismatch`);
  assert(Array.isArray(report.checked), `${filePath} missing checked list`);
  assert.deepEqual(report.checked, expectedCheckedByReport[expectedKind], `${filePath} checked coverage changed unexpectedly`);
  if (report.consoleErrors) {
    assert.deepEqual(report.consoleErrors, [], `${filePath} has console errors`);
  }
  if (report.consoleWarnings) {
    assert.deepEqual(report.consoleWarnings, [], `${filePath} has console warnings`);
  }
  if (report.dialogMessages) {
    assert.deepEqual(report.dialogMessages, [], `${filePath} has unexpected dialogs`);
  }
  if (report.issues) {
    assert.deepEqual(report.issues, [], `${filePath} has layout issues`);
  }
  return {
    checkedCount: report.checked.length,
    hasConsoleErrorsField: Array.isArray(report.consoleErrors),
    hasConsoleWarningsField: Array.isArray(report.consoleWarnings),
    hasDialogMessagesField: Array.isArray(report.dialogMessages),
    hasIssuesField: Array.isArray(report.issues),
  };
};

const validateWebUiObjectiveCoverage = () => {
  const report = readJson(WEB_UI_RUN_REPORT_PATH) as WebUiRunReport;
  assert.equal(report.passed, true, "Web UI run report must pass before mapping objective coverage");
  assert.deepEqual(report.expectedProjects, [...projects], "Web UI objective coverage project matrix changed unexpectedly");
  assert.equal(report.projectCount, projects.length, "Web UI run report project count changed unexpectedly");
  assert.equal(report.titleCount, 15, "Web UI run report title count changed unexpectedly");
  assert.equal(report.testCount, 30, "Web UI run report test count changed unexpectedly");
  assert.equal(report.objectiveCoverageSummary.rowCount, 9, "Web UI objective coverage row count changed unexpectedly");
  assert.equal(
    report.objectiveCoverageSummary.objectivePhraseCount,
    23,
    "Web UI objective coverage phrase count changed unexpectedly",
  );
  assert.equal(
    report.objectiveCoverageSummary.coveredTitleCount,
    15,
    "Web UI objective coverage covered-title count changed unexpectedly",
  );
  assert.equal(
    report.objectiveCoverageSummary.expectedTitleCount,
    15,
    "Web UI objective coverage expected-title count changed unexpectedly",
  );
  assert.equal(
    report.objectiveCoverageSummary.expectedProjectCount,
    projects.length,
    "Web UI objective coverage expected-project count changed unexpectedly",
  );
  assert.equal(
    report.objectiveCoverageSummary.expectedTestCount,
    30,
    "Web UI objective coverage expected-test count changed unexpectedly",
  );
  assert.equal(
    report.objectiveCoverageSummary.passedTestCount,
    30,
    "Web UI objective coverage passed-test count changed unexpectedly",
  );
  assert.equal(report.objectiveCoverageSummary.status, "passed", "Web UI objective coverage must pass");
  assert(
    /does not replace native picker, share-sheet, gesture, responsiveness, or real-device visual-review evidence/.test(
      report.objectiveCoverageSummary.limitation,
    ),
    "Web UI objective coverage limitation must keep native/manual evidence gap explicit",
  );
  assert.equal(
    report.objectiveCoverage.length,
    report.objectiveCoverageSummary.rowCount,
    "Web UI objective coverage rows do not match summary",
  );

  const expectedTitles = new Set(report.expectedTitles);
  const coveredTitles = new Set<string>();
  for (const row of report.objectiveCoverage) {
    assert(row.id, "Web UI objective coverage row id is missing");
    assert(row.userRequirement, `${row.id} Web UI objective coverage row is missing userRequirement`);
    assert(row.objectivePhrases.length > 0, `${row.id} Web UI objective coverage row has no objective phrases`);
    assert(row.testTitles.length > 0, `${row.id} Web UI objective coverage row has no test titles`);
    assert.equal(row.status, "passed", `${row.id} Web UI objective coverage row must pass`);
    assert.deepEqual(row.projects, [...projects], `${row.id} Web UI objective coverage projects changed unexpectedly`);
    assert.equal(
      row.expectedTestCount,
      row.testTitles.length * projects.length,
      `${row.id} Web UI objective coverage expected test count is inconsistent`,
    );
    assert.equal(
      row.passedTestCount,
      row.expectedTestCount,
      `${row.id} Web UI objective coverage passed test count is inconsistent`,
    );
    for (const title of row.testTitles) {
      assert(expectedTitles.has(title), `${row.id} Web UI objective coverage has unknown title: ${title}`);
      coveredTitles.add(title);
      for (const project of projects) {
        assert(
          report.tests.some((test) => test.project === project && test.title === title && test.status === "passed"),
          `${row.id} Web UI objective coverage missing passed ${project} test: ${title}`,
        );
      }
    }
  }
  assert.deepEqual(
    [...coveredTitles].sort(),
    [...expectedTitles].sort(),
    "Web UI objective coverage does not cover every expected title",
  );

  return {
    file: path.relative(process.cwd(), WEB_UI_RUN_REPORT_PATH),
    rowCount: report.objectiveCoverageSummary.rowCount,
    objectivePhraseCount: report.objectiveCoverageSummary.objectivePhraseCount,
    coveredTitleCount: coveredTitles.size,
    expectedTitleCount: report.objectiveCoverageSummary.expectedTitleCount,
    expectedProjectCount: report.objectiveCoverageSummary.expectedProjectCount,
    expectedTestCount: report.objectiveCoverageSummary.expectedTestCount,
    passedTestCount: report.objectiveCoverageSummary.passedTestCount,
    status: report.objectiveCoverageSummary.status,
    limitation: report.objectiveCoverageSummary.limitation,
  };
};

mkdirSync(ARTIFACT_DIR, { recursive: true });

const summary = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  screenshots: [] as Array<{ file: string; project: string; view: string; bytes: number; width: number; height: number }>,
  reports: [] as Array<{
    file: string;
    project: string;
    kind: string;
    checkedCount: number;
    hasConsoleErrorsField: boolean;
    hasConsoleWarningsField: boolean;
    hasDialogMessagesField: boolean;
    hasIssuesField: boolean;
  }>,
  fixtures: [] as Array<{ file: string; bytes: number }>,
  interactionEvidence: {
    completionNotices: [] as Array<{
      id: string;
      action: string;
      reports: string[];
      reportCount: number;
    } & ({ checkedItem: string } | { checkedItems: string[] })>,
    busyProtectedActions: [] as Array<{
      id: string;
      action: string;
      busyLabels: string[];
      disabledControl: string;
      completionFeedback: string;
      sourceCheckCount: number;
    }>,
    busyInteractionReports: [] as Array<{
      id: string;
      action: string;
      reports: string[];
      checkedItems: string[];
      reportCount: number;
    }>,
    persistenceReports: [] as Array<{
      id: string;
      action: string;
      reports: string[];
      checkedItems: string[];
      reportCount: number;
    }>,
    transientResetReports: [] as Array<{
      id: string;
      action: string;
      reports: string[];
      checkedItems: string[];
      reportCount: number;
    }>,
    accessibilityStates: [] as Array<{
      id: string;
      requirement: string;
      sourceCheckCount: number;
    }>,
    fileTaskResponsiveness: [] as Array<{
      id: string;
      operation: string;
      sourceFile: string;
      sourceCheckCount: number;
    }>,
    lowStockTargetValidation: [] as Array<{
      id: string;
      requirement: string;
      reports: string[];
      checkedItem?: string;
      checkedItems?: string[];
      sourceCheckCount: number;
      absentSourceCheckCount?: number;
      reportCount: number;
    }>,
    featureEntries: [] as Array<{
      id: string;
      requirement: string;
      screenshots: string[];
      reports: string[];
      checkedItems: string[];
      screenshotCount: number;
      reportCount: number;
    }>,
  },
  webObjectiveCoverage: validateWebUiObjectiveCoverage(),
  assertions: [
    "all expected desktop and mobile screenshots exist",
    "all screenshots are valid non-empty PNG files",
    "all expected JSON reports exist and contain the exact required checked coverage lists",
    "reports with console diagnostics have no errors or warnings",
    "reports with dialogMessages have no unexpected dialogs",
    "layout audit reports have no text overflow, low contrast text, small touch target, or overlap issues",
    "completion notice coverage is pinned for mutating and long-running Web UI actions",
    "busy state and disabled controls are observed during Web file-picker interactions",
    "Web persistence and account-isolation behavior is observed after page reload",
    "transient inputs and filters reset after account switch",
    "busy-protected long action controls are pinned to App.tsx source checks",
    "busy and notice accessible live-region states are pinned to App.tsx source checks",
    "operation notices avoid blocking system dialogs",
    "heavy file import/export work is pinned to cooperative UI-yield source checks",
    "fractional low-stock target input shows an inline default-value hint",
    "feature-entry coverage maps primary user requirements to saved screenshots and checked report items",
    "saved Web UI objective coverage maps passed desktop/mobile tests to user requirements",
    "web Excel import fixture exists and is non-empty",
    "web Excel missing-amount fixture exists and is non-empty",
    "web backup import ZIP fixture exists and is non-empty",
    "web missing-pattern-image backup fixture exists and is non-empty",
    "web corrupt manifest backup fixture exists and is non-empty",
    "web missing manifest backup fixture exists and is non-empty",
    "web incompatible backup fixture exists and is non-empty",
    "web incomplete backup fixture exists and is non-empty",
    "web invalid pattern fixture exists and is non-empty",
  ],
};

for (const project of projects) {
  for (const screen of requiredScreens) {
    const file = path.join(UI_DIR, `${project}-${screen}.png`);
    const png = assertPng(file);
    summary.screenshots.push({
      file: path.relative(process.cwd(), file),
      project,
      view: screen,
      ...png,
    });
  }
  for (const reportKind of requiredReports) {
    const file = path.join(UI_DIR, `${project}-${reportKind}.json`);
    const report = validateReport(file, project, reportKind);
    summary.reports.push({
      file: path.relative(process.cwd(), file),
      project,
      kind: reportKind,
      ...report,
    });
  }
}

const backupFixturePath = path.join(UI_DIR, "web-import-backup.zip");
const dirtyBackupFixturePath = path.join(UI_DIR, "web-dirty-backup.zip");
const missingPatternImageBackupFixturePath = path.join(UI_DIR, "web-missing-pattern-image-backup.zip");
const excelFixturePath = path.join(UI_DIR, "web-import-deltas.xlsx");
const missingAmountExcelFixturePath = path.join(UI_DIR, "web-missing-amount-deltas.xlsx");
const emptyExcelFixturePath = path.join(UI_DIR, "web-empty-deltas.xlsx");
const invalidBackupFixturePath = path.join(UI_DIR, "web-invalid-backup.zip");
const corruptManifestBackupFixturePath = path.join(UI_DIR, "web-corrupt-manifest-backup.zip");
const missingManifestBackupFixturePath = path.join(UI_DIR, "web-missing-manifest-backup.zip");
const incompatibleBackupFixturePath = path.join(UI_DIR, "web-incompatible-backup.zip");
const incompleteBackupFixturePath = path.join(UI_DIR, "web-incomplete-backup.zip");
const invalidPatternFixturePath = path.join(UI_DIR, "invalid-pattern.txt");
const excelFixture = readFileSync(excelFixturePath);
assert(excelFixture.length > 1024, "web Excel import fixture is unexpectedly small");
summary.fixtures.push({
  file: path.relative(process.cwd(), excelFixturePath),
  bytes: excelFixture.length,
});

const missingAmountExcelFixture = readFileSync(missingAmountExcelFixturePath);
assert(missingAmountExcelFixture.length > 1024, "web Excel missing-amount fixture is unexpectedly small");
summary.fixtures.push({
  file: path.relative(process.cwd(), missingAmountExcelFixturePath),
  bytes: missingAmountExcelFixture.length,
});

const emptyExcelFixture = readFileSync(emptyExcelFixturePath);
assert(emptyExcelFixture.length > 1024, "web empty Excel import fixture is unexpectedly small");
summary.fixtures.push({
  file: path.relative(process.cwd(), emptyExcelFixturePath),
  bytes: emptyExcelFixture.length,
});

const backupFixture = readFileSync(backupFixturePath);
assert(backupFixture.length > 1024, "web backup import ZIP fixture is unexpectedly small");
summary.fixtures.push({
  file: path.relative(process.cwd(), backupFixturePath),
  bytes: backupFixture.length,
});

const dirtyBackupFixture = readFileSync(dirtyBackupFixturePath);
assert(dirtyBackupFixture.length > 1024, "web dirty backup import ZIP fixture is unexpectedly small");
summary.fixtures.push({
  file: path.relative(process.cwd(), dirtyBackupFixturePath),
  bytes: dirtyBackupFixture.length,
});

const missingPatternImageBackupFixture = readFileSync(missingPatternImageBackupFixturePath);
assert(missingPatternImageBackupFixture.length > 1024, "web missing-pattern-image backup fixture is unexpectedly small");
summary.fixtures.push({
  file: path.relative(process.cwd(), missingPatternImageBackupFixturePath),
  bytes: missingPatternImageBackupFixture.length,
});

const invalidBackupFixture = readFileSync(invalidBackupFixturePath);
assert(invalidBackupFixture.length > 0, "web invalid backup fixture is empty");
summary.fixtures.push({
  file: path.relative(process.cwd(), invalidBackupFixturePath),
  bytes: invalidBackupFixture.length,
});

const corruptManifestBackupFixture = readFileSync(corruptManifestBackupFixturePath);
assert(corruptManifestBackupFixture.length > 0, "web corrupt manifest backup fixture is empty");
summary.fixtures.push({
  file: path.relative(process.cwd(), corruptManifestBackupFixturePath),
  bytes: corruptManifestBackupFixture.length,
});

const missingManifestBackupFixture = readFileSync(missingManifestBackupFixturePath);
assert(missingManifestBackupFixture.length > 0, "web missing manifest backup fixture is empty");
summary.fixtures.push({
  file: path.relative(process.cwd(), missingManifestBackupFixturePath),
  bytes: missingManifestBackupFixture.length,
});

const incompatibleBackupFixture = readFileSync(incompatibleBackupFixturePath);
assert(incompatibleBackupFixture.length > 0, "web incompatible backup fixture is empty");
summary.fixtures.push({
  file: path.relative(process.cwd(), incompatibleBackupFixturePath),
  bytes: incompatibleBackupFixture.length,
});

const incompleteBackupFixture = readFileSync(incompleteBackupFixturePath);
assert(incompleteBackupFixture.length > 0, "web incomplete backup fixture is empty");
summary.fixtures.push({
  file: path.relative(process.cwd(), incompleteBackupFixturePath),
  bytes: incompleteBackupFixture.length,
});

const invalidPatternFixture = readFileSync(invalidPatternFixturePath);
assert(invalidPatternFixture.length > 0, "web invalid pattern fixture is empty");
summary.fixtures.push({
  file: path.relative(process.cwd(), invalidPatternFixturePath),
  bytes: invalidPatternFixture.length,
});

const reportByFileName = new Map(
  summary.reports.map((report) => [path.basename(report.file), readJson(path.join(process.cwd(), report.file))]),
);
const screenshotFileNames = new Set(summary.screenshots.map((screenshot) => path.basename(screenshot.file)));
const busyInteractionReportNames = ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"];
const busyInteractionCheckedItems = expectedCheckedByReport["busy-interactions-report"];
const persistenceReportNames = ["desktop-persistence-report.json", "mobile-persistence-report.json"];
const persistenceCheckedItems = expectedCheckedByReport["persistence-report"];

for (const item of completionNoticeCoverage) {
  const checkedItems = "checkedItem" in item ? [item.checkedItem] : [...item.checkedItems];
  for (const reportFileName of item.reports) {
    const report = reportByFileName.get(reportFileName);
    assert(report, `${item.id} completion notice report is missing: ${reportFileName}`);
    for (const checkedItem of checkedItems) {
      assert(
        report.checked?.includes(checkedItem),
        `${item.id} completion notice report does not include checked item: ${checkedItem}`,
      );
    }
  }
  summary.interactionEvidence.completionNotices.push({
    id: item.id,
    action: item.action,
    reports: [...item.reports],
    reportCount: item.reports.length,
    ...("checkedItem" in item ? { checkedItem: item.checkedItem } : { checkedItems }),
  });
}

for (const item of busyProtectedActionCoverage) {
  for (const sourceCheck of item.sourceChecks) {
    assert(appAndFileSource.includes(sourceCheck), `${item.id} busy-protected source check is missing: ${sourceCheck}`);
  }
  for (const label of item.busyLabels) {
    assert(appAndFileSource.includes(label), `${item.id} busy label is missing from source: ${label}`);
  }
  assert(appSource.includes(item.disabledControl), `${item.id} disabled control label is missing from App.tsx`);
  assert(appSource.includes(item.completionFeedback), `${item.id} completion feedback is missing from App.tsx`);
  summary.interactionEvidence.busyProtectedActions.push({
    id: item.id,
    action: item.action,
    busyLabels: [...item.busyLabels],
    disabledControl: item.disabledControl,
    completionFeedback: item.completionFeedback,
    sourceCheckCount: item.sourceChecks.length,
  });
}

for (const reportFileName of busyInteractionReportNames) {
  const report = reportByFileName.get(reportFileName);
  assert(report, `busy interaction report is missing: ${reportFileName}`);
  assert.deepEqual(
    report.checked,
    busyInteractionCheckedItems,
    `${reportFileName} busy interaction checks changed unexpectedly`,
  );
}
summary.interactionEvidence.busyInteractionReports.push({
  id: "web-file-picker-busy-states",
  action: "Excel, backup, and pattern file-picker flows expose busy states before fixture selection completes",
  reports: busyInteractionReportNames,
  checkedItems: busyInteractionCheckedItems,
  reportCount: busyInteractionReportNames.length,
});

for (const reportFileName of persistenceReportNames) {
  const report = reportByFileName.get(reportFileName);
  assert(report, `persistence report is missing: ${reportFileName}`);
  assert.deepEqual(report.checked, persistenceCheckedItems, `${reportFileName} persistence checks changed unexpectedly`);
}
summary.interactionEvidence.persistenceReports.push({
  id: "web-reload-persistence-account-isolation",
  action: "Startup load failure recovers to an editable default account before inventory edits, created accounts, and imported patterns survive reload without leaking between accounts",
  reports: persistenceReportNames,
  checkedItems: persistenceCheckedItems,
  reportCount: persistenceReportNames.length,
});

const transientResetReportNames = ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"];
const transientResetCheckedItems = [
  "reselecting the active account preserves transient inventory inputs",
  "reselecting the active account shows busy progress while account totals are summarized",
  "reselecting the active account disables account controls and tabs while summarizing",
  "account switch save failure keeps active account and transient inputs",
  "account switch controls expose current-account selected state",
  "account switch controls explain save busy state",
  "account switch completion summarizes inventory and pattern totals",
  "account switch clears pending account rename editor",
  "account switch clears pending new-account name",
  "account switch closes pending color suggestions",
  "transient inventory inputs reset after account switch",
  "account switch resets inventory filter to all",
  "account switch resets pattern search",
  "account switch resets pattern filter to all",
];
for (const reportFileName of transientResetReportNames) {
  const report = reportByFileName.get(reportFileName);
  assert(report, `transient reset report is missing: ${reportFileName}`);
  for (const checkedItem of transientResetCheckedItems) {
    assert(
      report.checked?.includes(checkedItem),
      `${reportFileName} does not include transient reset coverage: ${checkedItem}`,
    );
  }
}
summary.interactionEvidence.transientResetReports.push({
  id: "account-switch-transient-input-reset",
  action: "Account switching clears edit inputs and resets inventory and pattern filters before editing the next account",
  reports: transientResetReportNames,
  checkedItems: transientResetCheckedItems,
  reportCount: transientResetReportNames.length,
});

for (const item of accessibilityStateCoverage) {
  for (const sourceCheck of item.sourceChecks) {
    assert(appSource.includes(sourceCheck), `${item.id} accessibility source check is missing: ${sourceCheck}`);
  }
  for (const absentSourceCheck of "absentSourceChecks" in item ? item.absentSourceChecks : []) {
    assert(!appSource.includes(absentSourceCheck), `${item.id} accessibility source check should be absent: ${absentSourceCheck}`);
  }
  summary.interactionEvidence.accessibilityStates.push({
    id: item.id,
    requirement: item.requirement,
    sourceCheckCount: item.sourceChecks.length,
  });
}
assert(!appSource.includes("Alert.alert"), "operation notices must not use blocking system dialogs");
assert(!appSource.includes("  Alert,"), "Alert import should stay out of the default non-blocking notice path");
assert(
  !appSource.includes("const accountNameExists = (name: string, excludeAccountId = '') =>"),
  "account duplicate-name checks must use the responsive helper inside the save-account busy state",
);
assert(
  !appSource.includes("const isAccountCreateDisabled = isAccountNameClearDisabled;"),
  "account create disabled state must stay independent from the clear action disabled state",
);
assert(
  !appSource.includes("const isAccountCreateDisabled = !trimmedAccountName || isBusy;"),
  "account create disabled state must use the named account-name input state",
);
assert(
  !appSource.includes("const isPatternNameClearDisabled = !trimmedPatternName || isBusy;"),
  "pattern name clear disabled state must use the named pattern-name input state",
);
assert(
  !appSource.includes("const patternNameClearActionText = trimmedPatternName ? isBusy ? '处理中' : '清空' : '无内容';"),
  "pattern name clear action label must use the named pattern-name input state",
);
assert(
  !appSource.includes("const isRenameSaveDisabled = isRenameClearDisabled;"),
  "account rename save disabled state must stay independent from the clear action disabled state",
);
assert(
  !appSource.includes("const isRenameClearDisabled = !trimmedEditingAccountName || isBusy;"),
  "account rename clear disabled state must use the named rename input state",
);
assert(
  !appSource.includes("const isRenameSaveDisabled = !trimmedEditingAccountName || isBusy;"),
  "account rename save disabled state must use the named rename input state",
);
assert(
  !appSource.includes("const renameClearActionText = trimmedEditingAccountName ? isBusy ? '处理中' : '清空' : '无内容';"),
  "account rename clear action label must use the named rename input state",
);
assert(
  !appSource.includes("const renameSaveActionText = isBusy ? '保存中' : trimmedEditingAccountName ? '保存' : '待名称';"),
  "account rename save action label must use the named rename input state",
);
assert(
  !appSource.includes("const isLowStockReplenishmentDisabled = lowStockReplenishTotal <= 0 || isBusy;"),
  "low-stock replenishment disabled state must use the named low-stock replenishment state",
);
assert(
  !appSource.includes("const isDataLowStockFillDisabled = lowStockReplenishTotal <= 0 || isBusy;"),
  "data low-stock fill disabled state must use the named low-stock replenishment state",
);
assert(
  !appSource.includes("const lowStockReplenishmentActionText = lowStockReplenishTotal > 0 ? isBusy ? '处理中' : `补到 ${lowStockTarget} 个` : '无需补货';"),
  "low-stock replenishment action text must use the named low-stock replenishment state",
);
assert(
  !appSource.includes("const dataLowStockFillActionText = lowStockReplenishTotal > 0 ? isBusy ? '处理中' : '填入补货' : '无需补货';"),
  "data low-stock fill action text must use the named low-stock replenishment state",
);
assert(
  !appSource.includes("const canResetLowStockTarget = trimmedLowStockTargetText !== String(defaultLowStockTarget);"),
  "low-stock target reset state must use the named custom-target state",
);
assert(
  !appSource.includes("const isLowStockTargetResetDisabled = !canResetLowStockTarget || isBusy;"),
  "low-stock target reset disabled state must use the named custom-target state",
);
assert(
  !appSource.includes("const canResetInventoryListView = inventoryFilter !== 'all' || hasInventorySearch;"),
  "inventory list reset state must use the named custom-list-view state",
);
assert(
  !appSource.includes("const isInventoryListViewResetDisabled = !canResetInventoryListView || isBusy;"),
  "inventory list reset disabled state must use the named custom-list-view state",
);
assert(
  !appSource.includes("const canResetPatternListView = patternFilter !== 'all' || hasPatternSearch;"),
  "pattern list reset state must use the named custom-list-view state",
);
assert(
  !appSource.includes("const isPatternListViewResetDisabled = !canResetPatternListView || isBusy;"),
  "pattern list reset disabled state must use the named custom-list-view state",
);
assert(
  !appSource.includes("if (accountNameExists(nextName"),
  "account duplicate-name checks must not run synchronously before save-account busy feedback is visible",
);

for (const item of fileTaskResponsivenessCoverage) {
  const source = item.sourceFile === "App.tsx" ? appSource : sourceTextByPath.get(item.sourceFile);
  assert(source, `${item.id} file-task responsiveness source file is missing: ${item.sourceFile}`);
  for (const sourceCheck of item.sourceChecks) {
    assert(source.includes(sourceCheck), `${item.id} file-task responsiveness source check is missing: ${sourceCheck}`);
  }
  summary.interactionEvidence.fileTaskResponsiveness.push({
    id: item.id,
    operation: item.operation,
    sourceFile: item.sourceFile,
    sourceCheckCount: item.sourceChecks.length,
  });
}

for (const sourceCheck of lowStockTargetValidationCoverage.sourceChecks) {
  assert(
    appSource.includes(sourceCheck),
    `${lowStockTargetValidationCoverage.id} source check is missing: ${sourceCheck}`,
  );
}
for (const reportFileName of lowStockTargetValidationCoverage.reports) {
  const report = reportByFileName.get(reportFileName);
  assert(report, `${lowStockTargetValidationCoverage.id} report is missing: ${reportFileName}`);
  assert(
    report.checked?.includes(lowStockTargetValidationCoverage.checkedItem),
    `${reportFileName} does not include low-stock target validation coverage`,
  );
}
summary.interactionEvidence.lowStockTargetValidation.push({
  id: lowStockTargetValidationCoverage.id,
  requirement: lowStockTargetValidationCoverage.requirement,
  reports: [...lowStockTargetValidationCoverage.reports],
  checkedItem: lowStockTargetValidationCoverage.checkedItem,
  sourceCheckCount: lowStockTargetValidationCoverage.sourceChecks.length,
  reportCount: lowStockTargetValidationCoverage.reports.length,
});

for (const sourceCheck of lowStockThresholdCopyCoverage.sourceChecks) {
  assert(
    appSource.includes(sourceCheck),
    `${lowStockThresholdCopyCoverage.id} source check is missing: ${sourceCheck}`,
  );
}
for (const reportFileName of lowStockThresholdCopyCoverage.reports) {
  const report = reportByFileName.get(reportFileName);
  assert(report, `${lowStockThresholdCopyCoverage.id} report is missing: ${reportFileName}`);
  assert(
    report.checked?.includes(lowStockThresholdCopyCoverage.checkedItem),
    `${reportFileName} does not include low-stock threshold copy coverage`,
  );
}
summary.interactionEvidence.lowStockTargetValidation.push({
  id: lowStockThresholdCopyCoverage.id,
  requirement: lowStockThresholdCopyCoverage.requirement,
  reports: [...lowStockThresholdCopyCoverage.reports],
  checkedItem: lowStockThresholdCopyCoverage.checkedItem,
  sourceCheckCount: lowStockThresholdCopyCoverage.sourceChecks.length,
  reportCount: lowStockThresholdCopyCoverage.reports.length,
});

for (const sourceCheck of accountLowStockSummaryCoverage.sourceChecks) {
  assert(
    appSource.includes(sourceCheck),
    `${accountLowStockSummaryCoverage.id} source check is missing: ${sourceCheck}`,
  );
}
for (const reportFileName of accountLowStockSummaryCoverage.reports) {
  const report = reportByFileName.get(reportFileName);
  assert(report, `${accountLowStockSummaryCoverage.id} report is missing: ${reportFileName}`);
  assert(
    report.checked?.includes(accountLowStockSummaryCoverage.checkedItem),
    `${reportFileName} does not include account low-stock summary coverage`,
  );
}
summary.interactionEvidence.lowStockTargetValidation.push({
  id: accountLowStockSummaryCoverage.id,
  requirement: accountLowStockSummaryCoverage.requirement,
  reports: [...accountLowStockSummaryCoverage.reports],
  checkedItem: accountLowStockSummaryCoverage.checkedItem,
  sourceCheckCount: accountLowStockSummaryCoverage.sourceChecks.length,
  reportCount: accountLowStockSummaryCoverage.reports.length,
});

for (const sourceCheck of dataSummaryCopyCoverage.sourceChecks) {
  assert(
    appSource.includes(sourceCheck),
    `${dataSummaryCopyCoverage.id} source check is missing: ${sourceCheck}`,
  );
}
for (const absentSourceCheck of dataSummaryCopyCoverage.absentSourceChecks) {
  assert(
    !appSource.includes(absentSourceCheck),
    `${dataSummaryCopyCoverage.id} source check should be absent: ${absentSourceCheck}`,
  );
}
for (const reportCheck of dataSummaryCopyCoverage.reportChecks) {
  const report = reportByFileName.get(reportCheck.report);
  assert(report, `${dataSummaryCopyCoverage.id} report is missing: ${reportCheck.report}`);
  for (const checkedItem of reportCheck.checkedItems) {
    assert(
      report.checked?.includes(checkedItem),
      `${reportCheck.report} does not include data summary copy coverage: ${checkedItem}`,
    );
  }
}
summary.interactionEvidence.lowStockTargetValidation.push({
  id: dataSummaryCopyCoverage.id,
  requirement: dataSummaryCopyCoverage.requirement,
  reports: dataSummaryCopyCoverage.reportChecks.map((reportCheck) => reportCheck.report),
  checkedItem: dataSummaryCopyCoverage.reportChecks.flatMap((reportCheck) => reportCheck.checkedItems).join(' | '),
  sourceCheckCount: dataSummaryCopyCoverage.sourceChecks.length,
  absentSourceCheckCount: dataSummaryCopyCoverage.absentSourceChecks.length,
  reportCount: dataSummaryCopyCoverage.reportChecks.length,
});

for (const sourceCheck of accountSearchMatchCoverage.sourceChecks) {
  assert(
    appSource.includes(sourceCheck),
    `${accountSearchMatchCoverage.id} source check is missing: ${sourceCheck}`,
  );
}
for (const absentSourceCheck of accountSearchMatchCoverage.absentSourceChecks) {
  assert(
    !appSource.includes(absentSourceCheck),
    `${accountSearchMatchCoverage.id} source check should be absent: ${absentSourceCheck}`,
  );
}
for (const reportFileName of accountSearchMatchCoverage.reports) {
  const report = reportByFileName.get(reportFileName);
  assert(report, `${accountSearchMatchCoverage.id} report is missing: ${reportFileName}`);
  assert(
    report.checked?.includes(accountSearchMatchCoverage.checkedItem),
    `${reportFileName} does not include account search match summary coverage`,
  );
}
summary.interactionEvidence.lowStockTargetValidation.push({
  id: accountSearchMatchCoverage.id,
  requirement: accountSearchMatchCoverage.requirement,
  reports: [...accountSearchMatchCoverage.reports],
  checkedItem: accountSearchMatchCoverage.checkedItem,
  sourceCheckCount: accountSearchMatchCoverage.sourceChecks.length,
  absentSourceCheckCount: accountSearchMatchCoverage.absentSourceChecks.length,
  reportCount: accountSearchMatchCoverage.reports.length,
});

for (const sourceCheck of accountDeleteGuardCoverage.sourceChecks) {
  assert(
    appSource.includes(sourceCheck),
    `${accountDeleteGuardCoverage.id} source check is missing: ${sourceCheck}`,
  );
}
for (const reportFileName of accountDeleteGuardCoverage.reports) {
  const report = reportByFileName.get(reportFileName);
  assert(report, `${accountDeleteGuardCoverage.id} report is missing: ${reportFileName}`);
  assert(
    report.checked?.includes(accountDeleteGuardCoverage.checkedItem),
    `${reportFileName} does not include account delete guard copy coverage`,
  );
}
summary.interactionEvidence.lowStockTargetValidation.push({
  id: accountDeleteGuardCoverage.id,
  requirement: accountDeleteGuardCoverage.requirement,
  reports: [...accountDeleteGuardCoverage.reports],
  checkedItem: accountDeleteGuardCoverage.checkedItem,
  sourceCheckCount: accountDeleteGuardCoverage.sourceChecks.length,
  reportCount: accountDeleteGuardCoverage.reports.length,
});

for (const sourceCheck of inventorySearchMatchCoverage.sourceChecks) {
  assert(
    appSource.includes(sourceCheck),
    `${inventorySearchMatchCoverage.id} source check is missing: ${sourceCheck}`,
  );
}
for (const reportFileName of inventorySearchMatchCoverage.reports) {
  const report = reportByFileName.get(reportFileName);
  assert(report, `${inventorySearchMatchCoverage.id} report is missing: ${reportFileName}`);
  assert(
    report.checked?.includes(inventorySearchMatchCoverage.checkedItem),
    `${reportFileName} does not include inventory search match summary coverage`,
  );
}
summary.interactionEvidence.lowStockTargetValidation.push({
  id: inventorySearchMatchCoverage.id,
  requirement: inventorySearchMatchCoverage.requirement,
  reports: [...inventorySearchMatchCoverage.reports],
  checkedItem: inventorySearchMatchCoverage.checkedItem,
  sourceCheckCount: inventorySearchMatchCoverage.sourceChecks.length,
  reportCount: inventorySearchMatchCoverage.reports.length,
});

for (const sourceCheck of patternSearchMatchCoverage.sourceChecks) {
  assert(
    appSource.includes(sourceCheck),
    `${patternSearchMatchCoverage.id} source check is missing: ${sourceCheck}`,
  );
}
for (const absentSourceCheck of patternSearchMatchCoverage.absentSourceChecks) {
  assert(
    !appSource.includes(absentSourceCheck),
    `${patternSearchMatchCoverage.id} source check should be absent: ${absentSourceCheck}`,
  );
}
for (const reportFileName of patternSearchMatchCoverage.reports) {
  const report = reportByFileName.get(reportFileName);
  assert(report, `${patternSearchMatchCoverage.id} report is missing: ${reportFileName}`);
  assert(
    report.checked?.includes(patternSearchMatchCoverage.checkedItem),
    `${reportFileName} does not include pattern search match summary coverage`,
  );
}
summary.interactionEvidence.lowStockTargetValidation.push({
  id: patternSearchMatchCoverage.id,
  requirement: patternSearchMatchCoverage.requirement,
  reports: [...patternSearchMatchCoverage.reports],
  checkedItem: patternSearchMatchCoverage.checkedItem,
  sourceCheckCount: patternSearchMatchCoverage.sourceChecks.length,
  absentSourceCheckCount: patternSearchMatchCoverage.absentSourceChecks.length,
  reportCount: patternSearchMatchCoverage.reports.length,
});

for (const item of featureEntryCoverage) {
  const checkedItems = "checkedItem" in item ? [item.checkedItem] : [...item.checkedItems];
  for (const screenshotFileName of item.screenshots) {
    assert(screenshotFileNames.has(screenshotFileName), `${item.id} feature screenshot is missing: ${screenshotFileName}`);
  }
  for (const reportFileName of item.reports) {
    const report = reportByFileName.get(reportFileName);
    assert(report, `${item.id} feature report is missing: ${reportFileName}`);
  }
  for (const checkedItem of checkedItems) {
    assert(
      item.reports.some((reportFileName) => reportByFileName.get(reportFileName)?.checked?.includes(checkedItem)),
      `${item.id} feature coverage does not include checked item: ${checkedItem}`,
    );
  }
  summary.interactionEvidence.featureEntries.push({
    id: item.id,
    requirement: item.requirement,
    screenshots: [...item.screenshots],
    reports: [...item.reports],
    checkedItems,
    screenshotCount: item.screenshots.length,
    reportCount: item.reports.length,
  });
}

writeFileSync(OUTPUT_PATH, `${JSON.stringify(summary, null, 2)}\n`);
console.log(`UI artifact verification passed: ${summary.screenshots.length} screenshots, ${summary.reports.length} reports.`);
