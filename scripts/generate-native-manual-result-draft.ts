import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type ManualCase = {
  id: string;
  category: string;
  title: string;
  required: boolean;
  fixtures: string[];
  steps: string[];
  expectedResults: string[];
  requiredEvidence: string[];
};

type ManualPlan = {
  schemaVersion: number;
  updatedAt: string;
  fixtures: Array<{ id: string; path: string; required: boolean; purpose: string }>;
  cases: ManualCase[];
};

type ManualResult = {
  caseId: string;
  status: "pending";
  tester: string;
  executedAt: string;
  environment: string;
  evidence: string[];
  captureCommands: string[];
  requiredEvidenceChecklist: string[];
  requiredStepChecklist: string[];
  expectedResultChecklist: string[];
  requiredOutcomeNotes: string[];
  observations: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const PLAN_PATH = path.join(ARTIFACT_DIR, "manual-native-plan.json");
const TEMPLATE_PATH = path.join(ARTIFACT_DIR, "manual-native-results.template.json");
const DRAFT_PATH = path.join(ARTIFACT_DIR, "manual-native-results.device-draft.json");
const REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-draft-report.json");
const DEVICE_EVIDENCE_DIR = "docs/test-cases/native-device-evidence";

const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const existsInRepo = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));
const unique = (values: string[]) => Array.from(new Set(values));
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  [
    "scripts/generate-native-manual-result-draft.ts",
    "docs/test-cases/manual-native-plan.json",
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const APP_SOURCE_FINGERPRINT_FILES = [
  "App.tsx",
  "app.json",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "src/lib/files.ts",
  "src/lib/inventory.ts",
  "src/lib/palette.ts",
  "src/lib/patternRecognition.ts",
  "src/lib/storage.ts",
  "src/lib/types.ts",
] as const;
const buildAppSourceFingerprint = () => {
  const hash = createHash("sha256");
  for (const relativePath of APP_SOURCE_FINGERPRINT_FILES) {
    hash.update(`${relativePath}\0`);
    hash.update(readFileSync(path.join(process.cwd(), relativePath)));
    hash.update("\0");
  }
  return hash.digest("hex");
};
const currentAppSourceFingerprint = buildAppSourceFingerprint();

const suggestedEvidenceByCase: Record<string, string[]> = {
  "native-pattern-generated-grid": [
    `${DEVICE_EVIDENCE_DIR}/native-pattern-generated-grid-busy.png`,
    `${DEVICE_EVIDENCE_DIR}/native-pattern-generated-grid-busy-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-pattern-generated-grid-detail.png`,
    `${DEVICE_EVIDENCE_DIR}/native-pattern-generated-grid-detail-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-pattern-generated-grid-notes.txt`,
  ],
  "native-pattern-downloaded-webp": [
    `${DEVICE_EVIDENCE_DIR}/native-pattern-downloaded-webp-picker.png`,
    `${DEVICE_EVIDENCE_DIR}/native-pattern-downloaded-webp-picker-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-pattern-downloaded-webp-result.png`,
    `${DEVICE_EVIDENCE_DIR}/native-pattern-downloaded-webp-result-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-pattern-downloaded-webp-notes.txt`,
  ],
  "native-excel-import": [
    `${DEVICE_EVIDENCE_DIR}/native-excel-import-before.png`,
    `${DEVICE_EVIDENCE_DIR}/native-excel-import-before-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-excel-import-after-main.png`,
    `${DEVICE_EVIDENCE_DIR}/native-excel-import-after-main-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-excel-import-filtered-rows.png`,
    `${DEVICE_EVIDENCE_DIR}/native-excel-import-filtered-rows-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-excel-import-empty-failure.png`,
    `${DEVICE_EVIDENCE_DIR}/native-excel-import-empty-failure-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-excel-import-notes.txt`,
  ],
  "native-backup-import": [
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-before.png`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-before-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-after.png`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-after-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-missing-image-warning.png`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-missing-image-warning-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-dirty-sanitized.png`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-dirty-sanitized-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-invalid-nonzip.png`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-invalid-nonzip-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-corrupt-manifest.png`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-corrupt-manifest-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-missing-manifest.png`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-missing-manifest-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-incompatible-version.png`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-incompatible-version-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-incomplete-failure.png`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-incomplete-failure-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-backup-import-notes.txt`,
  ],
  "native-export-share-sheets": [
    `${DEVICE_EVIDENCE_DIR}/native-export-share-sheets-inventory-share-sheet.png`,
    `${DEVICE_EVIDENCE_DIR}/native-export-share-sheets-inventory-share-sheet-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-export-share-sheets-backup-share-sheet.png`,
    `${DEVICE_EVIDENCE_DIR}/native-export-share-sheets-backup-share-sheet-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-export-share-sheets-pattern-share-sheet.png`,
    `${DEVICE_EVIDENCE_DIR}/native-export-share-sheets-pattern-share-sheet-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-export-share-sheets-completion.png`,
    `${DEVICE_EVIDENCE_DIR}/native-export-share-sheets-completion-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-export-share-sheets-notes.txt`,
  ],
  "native-runtime-responsiveness": [
    `${DEVICE_EVIDENCE_DIR}/native-runtime-responsiveness-recognition.png`,
    `${DEVICE_EVIDENCE_DIR}/native-runtime-responsiveness-recognition-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-runtime-responsiveness-recognition-gfxinfo.txt`,
    `${DEVICE_EVIDENCE_DIR}/native-runtime-responsiveness-backup-import.png`,
    `${DEVICE_EVIDENCE_DIR}/native-runtime-responsiveness-backup-import-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-runtime-responsiveness-backup-import-gfxinfo.txt`,
    `${DEVICE_EVIDENCE_DIR}/native-runtime-responsiveness-backup-export.mp4`,
    `${DEVICE_EVIDENCE_DIR}/native-runtime-responsiveness-backup-export-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-runtime-responsiveness-backup-export-gfxinfo.txt`,
    `${DEVICE_EVIDENCE_DIR}/native-runtime-responsiveness-notes.txt`,
  ],
  "native-zoom-gesture": [
    `${DEVICE_EVIDENCE_DIR}/native-zoom-gesture-viewer-open.png`,
    `${DEVICE_EVIDENCE_DIR}/native-zoom-gesture-viewer-open-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-zoom-gesture-pinch-zoomed.png`,
    `${DEVICE_EVIDENCE_DIR}/native-zoom-gesture-pinch-zoomed-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-zoom-gesture-dragged-zoomed.png`,
    `${DEVICE_EVIDENCE_DIR}/native-zoom-gesture-dragged-zoomed-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-zoom-gesture-viewer-closed.png`,
    `${DEVICE_EVIDENCE_DIR}/native-zoom-gesture-viewer-closed-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-zoom-gesture-notes.txt`,
  ],
  "human-visual-review": [
    "docs/test-cases/visual-review-report.json",
    "docs/test-cases/web-visual-review-report.json",
    `${DEVICE_EVIDENCE_DIR}/human-visual-review-notes.txt`,
    `${DEVICE_EVIDENCE_DIR}/native-visual-review-inventory.png`,
    `${DEVICE_EVIDENCE_DIR}/native-visual-review-inventory-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-visual-review-pattern-detail.png`,
    `${DEVICE_EVIDENCE_DIR}/native-visual-review-pattern-detail-ui.xml`,
    `${DEVICE_EVIDENCE_DIR}/native-visual-review-account-export.png`,
    `${DEVICE_EVIDENCE_DIR}/native-visual-review-account-export.mp4`,
    `${DEVICE_EVIDENCE_DIR}/native-visual-review-account-export-ui.xml`,
  ],
};

const baseDeviceEvidence = [
  `${DEVICE_EVIDENCE_DIR}/adb-devices.txt`,
  `${DEVICE_EVIDENCE_DIR}/device-props.txt`,
  `${DEVICE_EVIDENCE_DIR}/screenshot-status.txt`,
  `${DEVICE_EVIDENCE_DIR}/current-screen.png`,
  `${DEVICE_EVIDENCE_DIR}/ui-hierarchy-status.txt`,
  `${DEVICE_EVIDENCE_DIR}/current-ui.xml`,
];

const captureCommand = (caseId: string, label: string, captureVideo = false) =>
  `CASE_ID=${caseId} CAPTURE_LABEL=${label}${captureVideo ? " CAPTURE_VIDEO=1" : ""} npm run test:native-case-evidence`;

const suggestedCaptureCommandsByCase: Record<string, string[]> = {
  "native-pattern-generated-grid": [
    captureCommand("native-pattern-generated-grid", "busy"),
    captureCommand("native-pattern-generated-grid", "detail"),
  ],
  "native-pattern-downloaded-webp": [
    captureCommand("native-pattern-downloaded-webp", "picker"),
    captureCommand("native-pattern-downloaded-webp", "result"),
  ],
  "native-excel-import": [
    captureCommand("native-excel-import", "before"),
    captureCommand("native-excel-import", "after-main"),
    captureCommand("native-excel-import", "filtered-rows"),
    captureCommand("native-excel-import", "empty-failure"),
  ],
  "native-backup-import": [
    captureCommand("native-backup-import", "before"),
    captureCommand("native-backup-import", "after"),
    captureCommand("native-backup-import", "missing-image-warning"),
    captureCommand("native-backup-import", "dirty-sanitized"),
    captureCommand("native-backup-import", "invalid-nonzip"),
    captureCommand("native-backup-import", "corrupt-manifest"),
    captureCommand("native-backup-import", "missing-manifest"),
    captureCommand("native-backup-import", "incompatible-version"),
    captureCommand("native-backup-import", "incomplete-failure"),
  ],
  "native-export-share-sheets": [
    captureCommand("native-export-share-sheets", "inventory-share-sheet"),
    captureCommand("native-export-share-sheets", "backup-share-sheet"),
    captureCommand("native-export-share-sheets", "pattern-share-sheet"),
    captureCommand("native-export-share-sheets", "completion"),
  ],
  "native-runtime-responsiveness": [
    captureCommand("native-runtime-responsiveness", "recognition"),
    captureCommand("native-runtime-responsiveness", "backup-import"),
    captureCommand("native-runtime-responsiveness", "backup-export", true),
  ],
  "native-zoom-gesture": [
    captureCommand("native-zoom-gesture", "viewer-open"),
    captureCommand("native-zoom-gesture", "pinch-zoomed"),
    captureCommand("native-zoom-gesture", "dragged-zoomed"),
    captureCommand("native-zoom-gesture", "viewer-closed"),
  ],
  "human-visual-review": [
    captureCommand("human-visual-review", "native-visual-review-inventory"),
    captureCommand("human-visual-review", "native-visual-review-pattern-detail"),
    captureCommand("human-visual-review", "native-visual-review-account-export", true),
  ],
};

const requiredOutcomeNotesByCase: Record<string, string[]> = {
  "native-pattern-generated-grid": [
    "Record the observed recognition method, including grid-color-count if the case passed.",
    "Record the expected counts exactly as F2=40, B2=30, and C5=15.",
    "Record the busy state, or explain why recognition completed too quickly to capture it.",
    "Record responsiveness notes during recognition.",
  ],
  "native-pattern-downloaded-webp": [
    "Describe the native picker WebP behavior.",
    "Record the user-visible success or failure state.",
    "State that no silent hang occurred, or mark the case failed/blocked.",
    "Record responsiveness notes during image normalization or recognition.",
  ],
  "native-excel-import": [
    "Record the target inventory before Excel import.",
    "Record the main Excel import completion notice and the three processed bead colors.",
    "Confirm F2 +11, B2 +4, and C5 -2 were applied to the active account.",
    "Record that missing, zero, and fractional Excel rows were ignored.",
    "Confirm the missing-amount workbook applied only the valid B2 +6 row.",
    "Record the empty Excel import failure notice and unchanged inventory.",
    "Record DocumentPicker behavior, busy labels, and responsiveness during Excel imports.",
  ],
  "native-backup-import": [
    "Record the target account before import.",
    "Record the backup import completion notice.",
    "Describe the imported inventory or pattern merge result.",
    "State whether other accounts remained isolated.",
    "Record the missing-pattern-image backup warning and confirm the pattern detail remains available.",
    "State whether the missing image zoom entry is disabled.",
    "Record the dirty backup sanitization result, including filtered fractional, negative, unknown, invalid, or empty rows.",
    "Confirm the valid dirty backup pattern remains available after sanitization.",
    "Record the invalid non-ZIP backup unreadable-file failure notice and unchanged account data.",
    "Record the corrupt-manifest backup parse failure notice and unchanged account data.",
    "Record the missing-manifest backup failure notice and unchanged account data.",
    "Record the incompatible-version backup failure notice and unchanged account data.",
    "Record the incomplete backup failure notice.",
    "State whether inventory, patterns, and active account stayed unchanged after the incomplete backup failure.",
  ],
  "native-export-share-sheets": [
    "List inventory export, backup export, and pattern export outcomes.",
    "Confirm the inventory export native share sheet opened and returned to the app.",
    "Confirm the backup export native share sheet opened and returned to the app.",
    "Confirm the pattern export native share sheet opened and returned to the app.",
    "Record the app completion notice after returning from export.",
  ],
  "native-runtime-responsiveness": [
    "Record recognition, backup import, and backup export responsiveness.",
    "Mention visible busy state and disabled conflicting buttons.",
    "Record completion or failure feedback and observed delay or duration.",
  ],
  "native-zoom-gesture": [
    "Confirm pinch zoom changed image scale.",
    "Confirm drag worked while zoomed.",
    "Confirm the close control remained usable.",
    "Record any native viewer clipping or overlap.",
  ],
  "human-visual-review": [
    "Record reviewer identity and review date.",
    "List saved Web screenshots and native inventory, pattern detail, and account/export screens reviewed.",
    "State the pass/fail visual criteria, including clipping, overlap, hidden controls, and long-action state clarity.",
  ],
};

const screenshotStatusFor = (evidencePath: string) =>
  `${evidencePath.slice(0, -path.extname(evidencePath).length)}-screenshot-status.txt`;
const screenrecordStatusFor = (evidencePath: string) =>
  `${evidencePath.slice(0, -path.extname(evidencePath).length)}-screenrecord-status.txt`;
const expandSuggestedEvidence = (evidencePaths: string[]) =>
  evidencePaths.flatMap((evidencePath) => {
    if (evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) && evidencePath.endsWith(".png")) {
      return [evidencePath, screenshotStatusFor(evidencePath)];
    }
    if (evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) && evidencePath.endsWith(".mp4")) {
      return [evidencePath, screenrecordStatusFor(evidencePath)];
    }
    if (evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) && evidencePath.endsWith("-ui.xml")) {
      return [evidencePath, `${evidencePath.slice(0, -"-ui.xml".length)}-ui-hierarchy-status.txt`];
    }
    return [evidencePath];
  });
const buildEvidence = (manualCase: ManualCase) =>
  unique([...baseDeviceEvidence, ...expandSuggestedEvidence(suggestedEvidenceByCase[manualCase.id])]);
const buildRequiredEvidenceChecklist = (manualCase: ManualCase) =>
  manualCase.requiredEvidence.map((requiredEvidence, index) => `E${index + 1}: ${requiredEvidence}`);
const buildRequiredStepChecklist = (manualCase: ManualCase) =>
  manualCase.steps.map((step, index) => `S${index + 1}: ${step}`);
const buildExpectedResultChecklist = (manualCase: ManualCase) =>
  manualCase.expectedResults.map((expectedResult, index) => `R${index + 1}: ${expectedResult}`);

assert(existsSync(PLAN_PATH), "manual-native-plan.json is missing");
const plan = readJson<ManualPlan>(PLAN_PATH);
assert.equal(plan.schemaVersion, 1, "manual plan schema version changed unexpectedly");
assert(plan.cases.length >= 7, "manual plan must cover all native/manual cases");

const fixtureIds = new Set(plan.fixtures.map((fixture) => fixture.id));
for (const fixture of plan.fixtures) {
  if (fixture.required) {
    assert(existsInRepo(fixture.path), `required fixture is missing: ${fixture.path}`);
  }
}

const buildPromptedResult = (manualCase: ManualCase, options: { includeSuggestedEvidence: boolean }): ManualResult => {
  assert.equal(manualCase.required, true, `${manualCase.id} must remain required until final completion`);
  assert(suggestedEvidenceByCase[manualCase.id], `${manualCase.id} is missing suggested draft evidence`);
  assert(suggestedCaptureCommandsByCase[manualCase.id], `${manualCase.id} is missing suggested capture commands`);
  assert(requiredOutcomeNotesByCase[manualCase.id], `${manualCase.id} is missing required outcome notes`);
  for (const fixtureId of manualCase.fixtures) {
    assert(fixtureIds.has(fixtureId), `${manualCase.id} references missing fixture ${fixtureId}`);
  }
  const evidence = buildEvidence(manualCase);
  assert(
    evidence.length >= manualCase.requiredEvidence.length,
    `${manualCase.id} draft evidence does not cover the required evidence count`,
  );

  return {
    caseId: manualCase.id,
    status: "pending",
    tester: options.includeSuggestedEvidence ? "TODO: tester name after real-device execution" : "",
    executedAt: options.includeSuggestedEvidence ? "TODO: ISO timestamp after real-device execution" : "",
    environment: options.includeSuggestedEvidence
      ? `TODO: Android device or stable simulator model, Android OS/SDK version, app package com.anonymous.bead_count, app build or source revision, and App source fingerprint: ${currentAppSourceFingerprint}`
      : "",
    evidence: options.includeSuggestedEvidence ? evidence : [],
    captureCommands: suggestedCaptureCommandsByCase[manualCase.id],
    requiredEvidenceChecklist: buildRequiredEvidenceChecklist(manualCase),
    requiredStepChecklist: buildRequiredStepChecklist(manualCase),
    expectedResultChecklist: buildExpectedResultChecklist(manualCase),
    requiredOutcomeNotes: requiredOutcomeNotesByCase[manualCase.id],
    observations: options.includeSuggestedEvidence
      ? `TODO: execute '${manualCase.title}' on a real device or stable simulator, write the Evidence reviewed summary, list Reviewed evidence files, answer every requiredEvidenceChecklist item with the exact E-number prefix, every requiredStepChecklist item with the exact S-number prefix, every expectedResultChecklist item with the exact R-number prefix, and every requiredOutcomeNotes item with the exact Q-number prefix, replace this note with observed results, then change status only after the evidence files exist.`
      : "Pending native simulator or real-device execution. Use the E/S/R checklists and capture commands below when recording real results.",
  };
};

const results: ManualResult[] = plan.cases.map((manualCase) => buildPromptedResult(manualCase, { includeSuggestedEvidence: true }));
const templateResults: ManualResult[] = plan.cases.map((manualCase) =>
  buildPromptedResult(manualCase, { includeSuggestedEvidence: false }),
);

const draft = {
  schemaVersion: 1,
  updatedAt: new Date().toISOString().slice(0, 10),
  summary: {
    overallStatus: "pending",
    completionClaim:
      "Draft only. This file is generated from manual-native-plan.json to make future real-device result entry less error-prone. It is not execution evidence and does not satisfy completion.",
    testedBy: "TODO: tester name after real-device execution",
    executionWindow: "TODO: execution window after real-device execution",
    environments: [
      "TODO: real Android device or stable emulator model plus Android OS/SDK version",
      `TODO: app package com.anonymous.bead_count plus app build/source revision and App source fingerprint: ${currentAppSourceFingerprint}`,
    ],
  },
  results,
};
const template = {
  schemaVersion: 1,
  updatedAt: new Date().toISOString().slice(0, 10),
  summary: {
    overallStatus: "pending",
    completionClaim:
      "Template only. No native/manual case has been executed yet. This file records the required result shape and keeps final completion blocked until real evidence is filled in.",
    testedBy: "",
    executionWindow: "",
    environments: [],
  },
  results: templateResults,
};

assert.equal(draft.results.length, plan.cases.length, "draft result count must match plan case count");
assert.equal(template.results.length, plan.cases.length, "template result count must match plan case count");
assert.deepEqual(
  draft.results.map((result) => result.status),
  plan.cases.map(() => "pending"),
  "draft must keep every case pending",
);
assert.deepEqual(
  template.results.map((result) => result.status),
  plan.cases.map(() => "pending"),
  "template must keep every case pending",
);
assert(
  /Draft only/.test(draft.summary.completionClaim),
  "draft summary must not look like completed execution evidence",
);
assert(
  /Template only/.test(template.summary.completionClaim),
  "template summary must not look like completed execution evidence",
);
assert(
  !existsSync(path.join(process.cwd(), "docs/test-cases/manual-native-results.device-draft.json")) ||
    DRAFT_PATH.endsWith("manual-native-results.device-draft.json"),
  "draft generator must not target the live manual-native-results.json file",
);

const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  appSourceFingerprint: {
    algorithm: "sha256",
    value: currentAppSourceFingerprint,
    files: APP_SOURCE_FINGERPRINT_FILES,
  },
  passed: true,
  draft: path.relative(process.cwd(), DRAFT_PATH),
  template: path.relative(process.cwd(), TEMPLATE_PATH),
  plan: path.relative(process.cwd(), PLAN_PATH),
  caseCount: plan.cases.length,
  resultStatus: {
    overallStatus: draft.summary.overallStatus,
    passed: 0,
    pending: draft.results.length,
    blocked: 0,
    failed: 0,
  },
  evidenceCounts: Object.fromEntries(draft.results.map((result) => [result.caseId, result.evidence.length])),
  evidence: Object.fromEntries(draft.results.map((result) => [result.caseId, result.evidence])),
  captureCommands: Object.fromEntries(draft.results.map((result) => [result.caseId, result.captureCommands])),
  requiredEvidenceChecklist: Object.fromEntries(
    draft.results.map((result) => [result.caseId, result.requiredEvidenceChecklist]),
  ),
  requiredStepChecklist: Object.fromEntries(
    draft.results.map((result) => [result.caseId, result.requiredStepChecklist]),
  ),
  expectedResultChecklist: Object.fromEntries(
    draft.results.map((result) => [result.caseId, result.expectedResultChecklist]),
  ),
  requiredOutcomeNotes: Object.fromEntries(draft.results.map((result) => [result.caseId, result.requiredOutcomeNotes])),
  observations: Object.fromEntries(draft.results.map((result) => [result.caseId, result.observations])),
  limitation:
    "This generated draft is a result-entry aid only. Its requiredEvidenceChecklist, requiredStepChecklist, expectedResultChecklist, and requiredOutcomeNotes are prompts for the human tester, not execution evidence. It does not execute native picker, share-sheet, gesture, responsiveness, or visual-review cases, and it must not be treated as completion evidence.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(TEMPLATE_PATH, `${JSON.stringify(template, null, 2)}\n`);
writeFileSync(DRAFT_PATH, `${JSON.stringify(draft, null, 2)}\n`);
writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native manual result draft generated: ${draft.results.length} pending cases and refreshed template.`);
