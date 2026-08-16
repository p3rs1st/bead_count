import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { requiredOutcomeNotesByCase } from "./native-manual-prompts";
import { nativeManualResultEntryCompletionBoundary } from "./nativeManualCompletionBoundary";
import { nativeZoomGestureNotesFile } from "./nativeManualProtectedArtifacts";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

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
  completionBlockersCoveredWhenPassed: string[];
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

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type ManualPlanReport = {
  appSourceFingerprint: {
    algorithm: "sha256";
    value: string;
    files: string[];
  };
  sourceSnapshots: SourceSnapshot[];
  manualCompletionAchieved: boolean;
};

type ManualPlanReportGate = {
  path: string;
  appSourceFingerprint: ManualPlanReport["appSourceFingerprint"];
  appSourceFingerprintCurrent: boolean;
  sourceSnapshotsCurrent: boolean;
  manualCompletionAchieved: boolean;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const PLAN_PATH = path.join(ARTIFACT_DIR, "manual-native-plan.json");
const PLAN_REPORT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-report.json");
const TEMPLATE_PATH = path.join(process.cwd(), nativeManualResultArtifacts.templateResults);
const DRAFT_PATH = path.join(process.cwd(), nativeManualResultArtifacts.deviceDraft);
const REPORT_PATH = path.join(ARTIFACT_DIR, "native-manual-result-draft-report.json");
const DEVICE_EVIDENCE_DIR = "docs/test-cases/native-device-evidence";
const REQUIRED_CASE_IDS = [
  "native-pattern-generated-grid",
  "native-pattern-downloaded-webp",
  "native-excel-import",
  "native-backup-import",
  "native-export-share-sheets",
  "native-runtime-responsiveness",
  "native-zoom-gesture",
  "human-visual-review",
] as const;
const COMPLETION_BLOCKER_CASE_IDS_BY_REQUIREMENT: Record<string, Array<(typeof REQUIRED_CASE_IDS)[number]>> = {
  "方便使用：常用流程可快捷完成且状态清晰": [...REQUIRED_CASE_IDS],
  "导入拼豆图纸并自动识别数量": ["native-pattern-generated-grid", "native-pattern-downloaded-webp"],
  "支持导入导出账号内容": ["native-backup-import", "native-export-share-sheets"],
  "使用功能按钮时不能无提示卡住，长操作完成时提示": ["native-runtime-responsiveness"],
  "UI 符合现代审美且可读": ["native-zoom-gesture", "human-visual-review"],
  "多次测试并保证功能正确性": [...REQUIRED_CASE_IDS],
  "测试所有功能": [...REQUIRED_CASE_IDS],
  "测试所有 UI": [...REQUIRED_CASE_IDS],
  "测试用例尽可能覆盖": [...REQUIRED_CASE_IDS],
};
const COMPLETION_BLOCKER_REQUIREMENTS_BY_CASE_ID = REQUIRED_CASE_IDS.reduce(
  (requirementsByCase, caseId) => ({
    ...requirementsByCase,
    [caseId]: Object.entries(COMPLETION_BLOCKER_CASE_IDS_BY_REQUIREMENT)
      .filter(([, caseIds]) => caseIds.includes(caseId))
      .map(([requirement]) => requirement),
  }),
  {} as Record<(typeof REQUIRED_CASE_IDS)[number], string[]>,
);

const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const existsInRepo = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));
const unique = (values: string[]) => Array.from(new Set(values));
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const isRepoRelativePath = (value: string) => value.length > 0 && !path.isAbsolute(value) && !value.split(/[\\/]/).includes("..");
const sourceSnapshotsCurrent = (snapshots: SourceSnapshot[]) =>
  snapshots.every(
    (snapshot) =>
      isRepoRelativePath(snapshot.file) &&
      existsSync(path.join(process.cwd(), snapshot.file)) &&
      sha256File(snapshot.file) === snapshot.sha256,
  );
const buildSourceSnapshots = () =>
  [
    "scripts/generate-native-manual-result-draft.ts",
    "scripts/stableGeneratedReport.ts",
    "scripts/native-manual-prompts.ts",
    "scripts/nativeManualResultArtifacts.ts",
    "scripts/nativeManualCaptureProvenance.ts",
    "scripts/nativeManualMediaEvidence.ts",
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
const manualPlanReport = readJson<ManualPlanReport>(PLAN_REPORT_PATH);
const manualPlanReportGate: ManualPlanReportGate = {
  path: path.relative(process.cwd(), PLAN_REPORT_PATH),
  appSourceFingerprint: manualPlanReport.appSourceFingerprint,
  appSourceFingerprintCurrent:
    manualPlanReport.appSourceFingerprint.algorithm === "sha256" &&
    manualPlanReport.appSourceFingerprint.value === currentAppSourceFingerprint &&
    JSON.stringify(manualPlanReport.appSourceFingerprint.files) === JSON.stringify([...APP_SOURCE_FINGERPRINT_FILES]),
  sourceSnapshotsCurrent: sourceSnapshotsCurrent(manualPlanReport.sourceSnapshots),
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved === true,
};

assert.equal(
  manualPlanReportGate.appSourceFingerprintCurrent,
  true,
  "manual-native-plan-report.json app source fingerprint must be current before generating result-entry drafts",
);
assert.equal(
  manualPlanReportGate.sourceSnapshotsCurrent,
  true,
  "manual-native-plan-report.json source snapshots must be current before generating result-entry drafts",
);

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
    nativeZoomGestureNotesFile,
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
    captureCommand("human-visual-review", "native-visual-review-account-export"),
  ],
};

const screenshotStatusFor = (evidencePath: string) =>
  `${evidencePath.slice(0, -path.extname(evidencePath).length)}-screenshot-status.txt`;
const screenrecordStatusFor = (evidencePath: string) =>
  `${evidencePath.slice(0, -path.extname(evidencePath).length)}-screenrecord-status.txt`;
const foregroundFocusFor = (artifactStemPath: string) => `${artifactStemPath}-focus.txt`;
const foregroundActivityFor = (artifactStemPath: string) => `${artifactStemPath}-activity-top.txt`;
const foregroundEvidenceFor = (artifactStemPath: string) => [
  foregroundFocusFor(artifactStemPath),
  foregroundActivityFor(artifactStemPath),
];
const captureProvenanceFor = (artifactStemPath: string) => `${artifactStemPath}-capture-provenance.txt`;
const expandSuggestedEvidence = (evidencePaths: string[]) =>
  evidencePaths.flatMap((evidencePath) => {
    if (evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) && evidencePath.endsWith(".png")) {
      const artifactStemPath = evidencePath.slice(0, -path.extname(evidencePath).length);
      return [
        evidencePath,
        screenshotStatusFor(evidencePath),
        captureProvenanceFor(artifactStemPath),
        ...foregroundEvidenceFor(artifactStemPath),
      ];
    }
    if (evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) && evidencePath.endsWith(".mp4")) {
      const artifactStemPath = evidencePath.slice(0, -path.extname(evidencePath).length);
      return [
        evidencePath,
        screenrecordStatusFor(evidencePath),
        captureProvenanceFor(artifactStemPath),
        ...foregroundEvidenceFor(artifactStemPath),
      ];
    }
    if (evidencePath.startsWith(`${DEVICE_EVIDENCE_DIR}/`) && evidencePath.endsWith("-ui.xml")) {
      const artifactStemPath = evidencePath.slice(0, -"-ui.xml".length);
      return [
        evidencePath,
        `${artifactStemPath}-ui-hierarchy-status.txt`,
        captureProvenanceFor(artifactStemPath),
        ...foregroundEvidenceFor(artifactStemPath),
      ];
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
    completionBlockersCoveredWhenPassed:
      COMPLETION_BLOCKER_REQUIREMENTS_BY_CASE_ID[manualCase.id as (typeof REQUIRED_CASE_IDS)[number]],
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
  !existsSync(path.join(process.cwd(), nativeManualResultArtifacts.deviceDraft)) ||
    DRAFT_PATH.endsWith(path.basename(nativeManualResultArtifacts.deviceDraft)),
  "draft generator must not target the live manual-native-results.json file",
);

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  appSourceFingerprint: {
    algorithm: "sha256",
    value: currentAppSourceFingerprint,
    files: APP_SOURCE_FINGERPRINT_FILES,
  },
  manualPlanReport: manualPlanReportGate,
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
  completionBlockersCoveredWhenPassed: Object.fromEntries(
    draft.results.map((result) => [result.caseId, result.completionBlockersCoveredWhenPassed]),
  ),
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
  completionBoundary: nativeManualResultEntryCompletionBoundary,
  limitation:
    "This generated draft is a result-entry aid only. Its requiredEvidenceChecklist, requiredStepChecklist, expectedResultChecklist, and requiredOutcomeNotes are prompts for the human tester, not execution evidence. It does not execute native picker, share-sheet, gesture, responsiveness, or visual-review cases, and it must not be treated as completion evidence.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(TEMPLATE_PATH, `${JSON.stringify(template, null, 2)}\n`);
writeFileSync(DRAFT_PATH, `${JSON.stringify(draft, null, 2)}\n`);
report = reuseGeneratedAtWhenUnchanged(REPORT_PATH, report);
writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native manual result draft generated: ${draft.results.length} pending cases and refreshed template.`);
