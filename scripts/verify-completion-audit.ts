import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

type ChecklistItem = {
  requirement: string;
  evidence: string[];
  artifacts: string[];
  commands: string[];
  status: "covered" | "partial" | "blocked";
  gap?: string;
};

type NativeManualNextCaseAction = {
  id: string;
  category: string;
  missingEvidenceCount: number;
  missingRequiredEvidenceCount: number;
  missingRequiredStepCount: number;
  missingExpectedResultCount: number;
  missingRequiredOutcomeNoteCount: number;
  allCaptureCommands?: string[];
  captureEvidenceManifestSummary?: {
    commandCount: number;
    readyCommandCount: number;
    notReadyCommandCount: number;
    expectedArtifactCount: number;
    presentArtifactCount: number;
    missingArtifactCount: number;
    allCommandsReady: boolean;
  };
  nextCaptureCommand: string;
  notesTemplate: string;
  readyForResultEntry: string;
};

type NativeManualRecommendedSession = {
  helper: {
    file: string;
    generatorCommand: string;
    preflightCommand: string;
    executionGate: string;
    phaseVariable: string;
    resultCandidateVariable: string;
    allPhaseFinalizationGate: string;
  };
  commands: Array<{
    phase: string;
    command: string;
    requiresConnectedDevice: boolean;
    purpose: string;
  }>;
  recommendedConnectedDeviceSequence: string[];
  guardedAllInOneCommand: string;
  dryRunCommands: string[];
  preflightCommand: string;
  captureProvenanceChecklist: string[];
  resultEntryChecklist: {
    command: string;
    markdown: string;
    report: string;
    purpose: string;
  };
  resultEntryCompletionBoundary: CompletionBoundary;
  limitation: string;
};

type ObjectiveTraceabilityItem = {
  sourceText: string;
  mappedRequirements: string[];
  status: ChecklistItem["status"];
  artifacts: string[];
  commands: string[];
  gaps: string[];
  nativeCaseIds?: string[];
  nextActions?: NativeManualNextCaseAction[];
};

type ObjectiveDeliverable = {
  id: string;
  successCriterion: string;
  sourcePhrases: string[];
  mappedRequirements: string[];
  status: ChecklistItem["status"];
  artifacts: string[];
  commands: string[];
  gates: PromptArtifactGate[];
  gaps: string[];
  nativeCaseIds?: string[];
  nextActions?: NativeManualNextCaseAction[];
};

type PromptArtifactGate = {
  name: string;
  status: "passed" | "blocked";
  artifact: string;
  command: string;
  detail: string;
};

type PromptToArtifactChecklistItem = {
  id: string;
  promptItem: string;
  deliverableIds: string[];
  mappedRequirements: string[];
  status: ChecklistItem["status"];
  evidenceArtifacts: string[];
  verificationCommands: string[];
  gates: PromptArtifactGate[];
  gaps: string[];
  nativeCaseIds?: string[];
  nextActions?: NativeManualNextCaseAction[];
};

type BlockerCategory = {
  id: string;
  label: string;
  kind: "app-feature-ux-runtime" | "testing-coverage";
  requirements: string[];
  blockerCount: number;
};

type ChecklistStatusCounts = Record<ChecklistItem["status"], number>;

type GateStatusCounts = Record<PromptArtifactGate["status"], number>;

type PackageJson = {
  scripts: Record<string, string>;
};

type CompletionBoundary = {
  isCompletionEvidence: boolean;
  resultEntryAidOnly: boolean;
  connectsToDevice: boolean;
  collectsNativeEvidence: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  requiresRealNativeManualEvidence: boolean;
  blockedUntil: string;
};

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type QaToolingReport = {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: "aitest_available" | "aitest_unavailable";
  bytedcli: {
    available: boolean;
    path?: string;
    pathSource: "PATH" | "candidate" | "missing";
    pathProbe: {
      command: string;
      exitCode: number | null;
      stdoutTail: string[];
      stderrTail: string[];
    };
  };
  aitest: {
    available: boolean;
    helpReturnedGenericBytedcli: boolean;
    skillListRejectedAitest: boolean;
    expectedWorkflow: string[];
    probes: {
      help: {
        command: string;
        exitCode: number | null;
        stdoutTail: string[];
        stderrTail: string[];
      };
      skillList: {
        command: string;
        exitCode: number | null;
        stdoutTail: string[];
        stderrTail: string[];
      };
    };
  };
  limitation: string;
};

type PixelbeadsPatternMetadata = {
  name: string;
  sourcePage: string;
  sourceImage: string;
  localImage: string;
  downloadedAt: string;
  format: "webp";
  manualTestPurpose: string;
  expectedSummaryFromSourcePage: {
    totalBeads: number;
    colorCount: number;
    gridSize: string;
  };
  expectedCountsFromSourcePage: Array<{
    mard: string;
    hex: string;
    count: number;
  }>;
  automationStatus: string;
};

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type AppSourceFingerprint = {
  algorithm: "sha256";
  value: string;
  files: string[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "completion-audit-report.json");
const COMPLETION_AUDIT_REPORT_ARTIFACT = "docs/test-cases/completion-audit-report.json";

const isRepoRelativePath = (relativePath: string) =>
  relativePath.trim() === relativePath && !path.isAbsolute(relativePath) && !relativePath.split(/[\\/]+/).includes("..");
const fileExists = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));
const fileIsRegularFile = (relativePath: string) => statSync(path.join(process.cwd(), relativePath)).isFile();
const fileHasContent = (relativePath: string) => statSync(path.join(process.cwd(), relativePath)).size > 0;
const artifactReadyInRepo = (relativePath: string) =>
  isRepoRelativePath(relativePath) && fileExists(relativePath) && fileIsRegularFile(relativePath) && fileHasContent(relativePath);
const assertArtifactReadyOrGeneratedByCompletionAudit = (relativePath: string, context: string) => {
  assert(isRepoRelativePath(relativePath), `${context} artifact must be repo-relative: ${relativePath}`);
  if (relativePath === COMPLETION_AUDIT_REPORT_ARTIFACT) {
    return;
  }
  assert(artifactReadyInRepo(relativePath), `${context} artifact must exist and be non-empty: ${relativePath}`);
};
const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const readBytes = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath));
const parseJsonArtifact = (relativePath: string) => JSON.parse(readText(relativePath)) as unknown;
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readBytes(relativePath)).digest("hex");
const NATIVE_RERUN_GATE_OUTPUT_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".sh", ".md"]);
const collectNativeRerunGateOutputFiles = (relativeRoot: string): string[] => {
  const absoluteRoot = path.join(process.cwd(), relativeRoot);
  const files: string[] = [];
  for (const entry of readdirSync(absoluteRoot, { withFileTypes: true })) {
    const relativePath = path.join(relativeRoot, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectNativeRerunGateOutputFiles(relativePath));
      continue;
    }
    if (entry.isFile() && NATIVE_RERUN_GATE_OUTPUT_EXTENSIONS.has(path.extname(entry.name))) {
      const source = readText(relativePath);
      if (source.includes("Native rerun gate:")) {
        files.push(relativePath);
      }
    }
  }
  return files.sort();
};
type NativeRerunGateStdoutTailGap = {
  file: string;
  path: string;
  missing: string[];
};
type NativeAcceptableSignalMismatch = {
  file: string;
  path: string;
  actual: string[];
};
type NativeRerunGateMismatch = {
  file: string;
  path: string;
  actual: unknown;
};
type NativeCompletionClaimMismatch = {
  file: string;
  path: string;
  expected: unknown[];
  actual: unknown;
};
type SourceSnapshotAuditArray = {
  file: string;
  path: string;
  count: number;
};
type SourceSnapshotAuditMismatch = {
  file: string;
  path: string;
  snapshot: unknown;
  reason: string;
  actualSha256?: string;
};
const collectNativeRerunGateStdoutTailGaps = (
  value: unknown,
  file: string,
  requiredLines: string[],
  valuePath = "",
): NativeRerunGateStdoutTailGap[] => {
  if (Array.isArray(value)) {
    const gaps = value.flatMap((item, index) =>
      collectNativeRerunGateStdoutTailGaps(item, file, requiredLines, `${valuePath}[${index}]`),
    );
    if (
      valuePath.endsWith("stdoutTail") &&
      value.some((item) => typeof item === "string" && item.includes("Native rerun gate:"))
    ) {
      const stringItems = value.filter((item): item is string => typeof item === "string");
      const missing = requiredLines.filter((line) => !stringItems.includes(line));
      if (missing.length > 0) {
        return [...gaps, { file, path: valuePath, missing }];
      }
    }
    return gaps;
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) =>
      collectNativeRerunGateStdoutTailGaps(item, file, requiredLines, valuePath ? `${valuePath}.${key}` : key),
    );
  }
  return [];
};
const collectNativeAcceptableSignalMismatches = (
  value: unknown,
  file: string,
  expectedSignals: string[],
  valuePath = "",
): NativeAcceptableSignalMismatch[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      collectNativeAcceptableSignalMismatches(item, file, expectedSignals, `${valuePath}[${index}]`),
    );
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    const currentMismatch =
      "acceptableNewSignals" in value && Array.isArray((value as { acceptableNewSignals?: unknown }).acceptableNewSignals)
        ? JSON.stringify((value as { acceptableNewSignals: string[] }).acceptableNewSignals) === JSON.stringify(expectedSignals)
          ? []
          : [
              {
                file,
                path: valuePath ? `${valuePath}.acceptableNewSignals` : "acceptableNewSignals",
                actual: (value as { acceptableNewSignals: string[] }).acceptableNewSignals,
              },
            ]
        : [];
    return [
      ...currentMismatch,
      ...entries.flatMap(([key, item]) =>
        collectNativeAcceptableSignalMismatches(item, file, expectedSignals, valuePath ? `${valuePath}.${key}` : key),
      ),
    ];
  }
  return [];
};
const collectNativeRerunGateMismatches = (
  value: unknown,
  file: string,
  expectedGate: NativeRerunGate,
  valuePath = "",
): NativeRerunGateMismatch[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      collectNativeRerunGateMismatches(item, file, expectedGate, `${valuePath}[${index}]`),
    );
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    const currentMismatch =
      "rerunGate" in value
        ? JSON.stringify((value as { rerunGate?: unknown }).rerunGate) === JSON.stringify(expectedGate)
          ? []
          : [
              {
                file,
                path: valuePath ? `${valuePath}.rerunGate` : "rerunGate",
                actual: (value as { rerunGate?: unknown }).rerunGate,
              },
            ]
        : [];
    return [
      ...currentMismatch,
      ...entries.flatMap(([key, item]) =>
        collectNativeRerunGateMismatches(item, file, expectedGate, valuePath ? `${valuePath}.${key}` : key),
      ),
    ];
  }
  return [];
};
const collectNativeCompletionClaimMismatches = (
  value: unknown,
  file: string,
  expectedClaims: Record<string, unknown[]>,
  valuePath = "",
): NativeCompletionClaimMismatch[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      collectNativeCompletionClaimMismatches(item, file, expectedClaims, `${valuePath}[${index}]`),
    );
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) => {
      const pathToItem = valuePath ? `${valuePath}.${key}` : key;
      const expected = expectedClaims[key];
      const currentMismatch =
        Array.isArray(expected) && !expected.some((expectedValue) => Object.is(item, expectedValue))
          ? [
              {
                file,
                path: pathToItem,
                expected,
                actual: item,
              },
            ]
          : [];
      return [
        ...currentMismatch,
        ...collectNativeCompletionClaimMismatches(item, file, expectedClaims, pathToItem),
      ];
    });
  }
  return [];
};
const isSourceSnapshotArray = (value: unknown): value is SourceSnapshot[] =>
  Array.isArray(value) &&
  value.every(
    (item) =>
      item &&
      typeof item === "object" &&
      "file" in item &&
      typeof (item as { file?: unknown }).file === "string" &&
      "sha256" in item &&
      typeof (item as { sha256?: unknown }).sha256 === "string",
  );
const collectSourceSnapshotAuditArrays = (
  value: unknown,
  file: string,
  valuePath = "",
): SourceSnapshotAuditArray[] => {
  const current =
    valuePath.endsWith("sourceSnapshots") && isSourceSnapshotArray(value)
      ? [{ file, path: valuePath, count: value.length }]
      : [];
  if (Array.isArray(value)) {
    return [
      ...current,
      ...value.flatMap((item, index) => collectSourceSnapshotAuditArrays(item, file, `${valuePath}[${index}]`)),
    ];
  }
  if (value && typeof value === "object") {
    return [
      ...current,
      ...Object.entries(value).flatMap(([key, item]) =>
        collectSourceSnapshotAuditArrays(item, file, valuePath ? `${valuePath}.${key}` : key),
      ),
    ];
  }
  return current;
};
const collectSourceSnapshotAuditMismatches = (
  value: unknown,
  file: string,
  valuePath = "",
): SourceSnapshotAuditMismatch[] => {
  const current =
    valuePath.endsWith("sourceSnapshots") && isSourceSnapshotArray(value)
      ? value.flatMap((snapshot, index) => {
          const snapshotPath = `${valuePath}[${index}]`;
          if (!isRepoRelativePath(snapshot.file)) {
            return [{ file, path: snapshotPath, snapshot, reason: "non_repo_relative_path" }];
          }
          if (!fileExists(snapshot.file)) {
            return [{ file, path: snapshotPath, snapshot, reason: "missing_file" }];
          }
          if (!/^[a-f0-9]{64}$/.test(snapshot.sha256)) {
            return [{ file, path: snapshotPath, snapshot, reason: "invalid_sha256" }];
          }
          const actualSha256 = sha256File(snapshot.file);
          return snapshot.sha256 === actualSha256
            ? []
            : [{ file, path: snapshotPath, snapshot, reason: "stale_sha256", actualSha256 }];
        })
      : [];
  if (Array.isArray(value)) {
    return [
      ...current,
      ...value.flatMap((item, index) => collectSourceSnapshotAuditMismatches(item, file, `${valuePath}[${index}]`)),
    ];
  }
  if (value && typeof value === "object") {
    return [
      ...current,
      ...Object.entries(value).flatMap(([key, item]) =>
        collectSourceSnapshotAuditMismatches(item, file, valuePath ? `${valuePath}.${key}` : key),
      ),
    ];
  }
  return current;
};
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
    hash.update(readBytes(relativePath));
    hash.update("\0");
  }
  return hash.digest("hex");
};
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const caseIdFromCommand = (command: string) => {
  const match = command.match(/\bCASE_ID=([^\s]+)/);
  assert(match, `capture command must include CASE_ID: ${command}`);
  return match[1];
};
const captureLabelFromCommand = (command: string) => {
  const match = command.match(/\bCAPTURE_LABEL=([^\s]+)/);
  assert(match, `capture command must include CAPTURE_LABEL: ${command}`);
  return match[1];
};
const lineAfterHeader = (templateText: string, header: string) => {
  const lines = templateText.split(/\r?\n/);
  const headerIndex = lines.findIndex((line) => line === header);
  assert.notEqual(headerIndex, -1, `template must include header: ${header}`);
  return lines[headerIndex + 1] ?? "";
};
const extractIndentedListAfterLine = (templateText: string, marker: string) => {
  const lines = templateText.split(/\r?\n/);
  const markerIndex = lines.findIndex((line) => line === marker);
  assert.notEqual(markerIndex, -1, `template must include list marker: ${marker}`);

  const values: string[] = [];
  for (const line of lines.slice(markerIndex + 1)) {
    if (!line.startsWith("  - ")) {
      break;
    }
    values.push(line.slice("  - ".length));
  }

  return values;
};
const extractListAfterLine = (templateText: string, marker: string) => {
  const lines = templateText.split(/\r?\n/);
  const markerIndex = lines.findIndex((line) => line === marker);
  assert.notEqual(markerIndex, -1, `template must include list marker: ${marker}`);

  const values: string[] = [];
  for (const line of lines.slice(markerIndex + 1)) {
    if (!line.startsWith("- ")) {
      break;
    }
    values.push(line.slice("- ".length));
  }

  return values;
};
const assertUnique = (label: string, values: readonly string[]) => {
  const duplicates = values.filter((value, index) => values.indexOf(value) !== index);
  assert.deepEqual([...new Set(duplicates)], [], `${label} must not contain duplicates`);
};
const extractTemplateArtifactsForLabel = (templateText: string, label: string) => {
  const lines = templateText.split(/\r?\n/);
  const labelIndex = lines.findIndex((line) => line === `- ${label}:`);
  assert.notEqual(labelIndex, -1, `template must include artifact label: ${label}`);

  const artifactLines: string[] = [];
  for (const line of lines.slice(labelIndex + 1)) {
    if (line === "" || (line.startsWith("- ") && !line.startsWith("  - "))) {
      break;
    }
    if (line.startsWith("  - docs/test-cases/")) {
      artifactLines.push(line.slice("  - ".length));
    }
  }

  return artifactLines;
};
const assertNativeNotesTemplateGuidance = (label: string, templateText: string) => {
  assert(templateText.includes("Do not list this template as passed evidence"), `${label} must keep evidence boundary explicit`);
  assert(templateText.includes("Evidence reviewed:"), `${label} must include evidence reviewed summary`);
  assert(templateText.includes("Reviewed evidence files:"), `${label} must include reviewed evidence section`);
  assert(templateText.includes("Result entry guidance:"), `${label} must include result-entry guidance`);
  assert(templateText.includes("Required fixtures from plan:"), `${label} must include fixture detail guidance`);
  assert(templateText.includes("ISO timestamp"), `${label} must request an ISO-like execution timestamp`);
  assert(templateText.includes("Android OS version"), `${label} must request native OS version`);
  assert(templateText.includes("SDK level"), `${label} must request native SDK level`);
  assert(templateText.includes("adb serial"), `${label} must request adb serial`);
  assert(templateText.includes("app package com.anonymous.bead_count"), `${label} must request the app package name`);
  assert(templateText.includes("App build/source revision:"), `${label} must request app build/source revision`);
  assert(templateText.includes("App source fingerprint:"), `${label} must request app source fingerprint`);
  assert(
    templateText.includes(`App source fingerprint: ${currentAppSourceFingerprint}`),
    `${label} must include the current app source fingerprint`,
  );
  assert(
    templateText.includes("current value from docs/test-cases/manual-native-plan-report.json"),
    `${label} must name the fingerprint source report`,
  );
  assert(templateText.includes("E1:"), `${label} must include E-numbered required evidence prompts`);
  assert(templateText.includes("S1:"), `${label} must include S-numbered step prompts`);
  assert(templateText.includes("R1:"), `${label} must include R-numbered expected result prompts`);
  assert(templateText.includes("Q1:"), `${label} must include Q-numbered required outcome-note prompts`);
};
const assertSourceSnapshotsCurrent = (
  reportName: string,
  actualSnapshots: SourceSnapshot[],
  expectedFiles: readonly string[],
) => {
  assert.deepEqual(
    actualSnapshots.map((snapshot) => snapshot.file),
    [...expectedFiles],
    `${reportName} source snapshot file list changed unexpectedly`,
  );
  for (const snapshot of actualSnapshots) {
    assert(isRepoRelativePath(snapshot.file), `${reportName} source snapshot path must be repo-relative: ${snapshot.file}`);
    assert(fileExists(snapshot.file), `${reportName} source snapshot file is missing: ${snapshot.file}`);
    assert.match(snapshot.sha256, /^[a-f0-9]{64}$/, `${reportName} source snapshot hash is not a sha256 hex digest`);
    assert.equal(
      snapshot.sha256,
      sha256File(snapshot.file),
      `${reportName} source snapshot is stale for ${snapshot.file}; regenerate the report`,
    );
  }
};
const TEXT_ARTIFACT_EXTENSIONS = new Set([".md", ".ts", ".tsx"]);
const isWebpArtifact = (relativePath: string) => {
  const bytes = readBytes(relativePath);
  return bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
};
const commandAvailable = (name: string) =>
  (process.env.PATH ?? "")
    .split(path.delimiter)
    .filter(Boolean)
    .some((directory) => {
      try {
        accessSync(path.join(directory, name), constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });

const expectedUiProjects = ["desktop", "mobile"] as const;
const expectedUiViews = [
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
const expectedUiReportKinds = [
  "report",
  "direct-actions-report",
  "account-management-report",
  "excel-import-report",
  "pattern-actions-report",
  "pattern-import-report",
  "pattern-rerun-report",
  "failed-pattern-rerun-report",
  "real-pattern-import-report",
  "backup-import-report",
  "busy-interactions-report",
  "persistence-report",
  "layout-audit-report",
] as const;
const expectedUiScreenshotIds = expectedUiProjects.flatMap((project) => expectedUiViews.map((view) => `${project}-${view}`));
const expectedUiReportIds = expectedUiProjects.flatMap((project) =>
  expectedUiReportKinds.map((reportKind) => `${project}-${reportKind}`),
);
const uiArtifactMatrixEvidence = `docs/test-cases/ui-artifact-report.json validates ${expectedUiScreenshotIds.length} desktop/mobile screenshots and ${expectedUiReportIds.length} reports`;
const expectedVisualReviewAssertions = [
  "all required desktop and mobile screenshots are decoded from PNG pixel data",
  "all screenshots match the expected saved viewport dimensions for their project",
  "screenshots are not mostly blank white space",
  "screenshots contain visible dark detail or text",
  "screenshots contain enough color variation to catch flat or empty renders",
  "desktop and mobile screenshot matrices cover the same required views",
] as const;
const expectedUiArtifactAssertions = [
  "all expected desktop and mobile screenshots exist",
  "all screenshots are valid non-empty PNG files",
  "all expected JSON reports exist and contain the exact required checked coverage lists",
  "reports with consoleErrors have no errors",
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
  "web Excel import fixture exists and is non-empty",
  "web Excel missing-amount fixture exists and is non-empty",
  "web backup import ZIP fixture exists and is non-empty",
  "web missing-pattern-image backup fixture exists and is non-empty",
  "web corrupt manifest backup fixture exists and is non-empty",
  "web missing manifest backup fixture exists and is non-empty",
  "web incompatible backup fixture exists and is non-empty",
  "web incomplete backup fixture exists and is non-empty",
  "web invalid pattern fixture exists and is non-empty",
] as const;
const expectedUiFixtureMatrix = [
  { file: "docs/test-cases/ui/web-import-deltas.xlsx", bytes: 16224 },
  { file: "docs/test-cases/ui/web-missing-amount-deltas.xlsx", bytes: 16333 },
  { file: "docs/test-cases/ui/web-empty-deltas.xlsx", bytes: 15909 },
  { file: "docs/test-cases/ui/web-import-backup.zip", bytes: 112594 },
  { file: "docs/test-cases/ui/web-dirty-backup.zip", bytes: 225035 },
  { file: "docs/test-cases/ui/web-missing-pattern-image-backup.zip", bytes: 1298 },
  { file: "docs/test-cases/ui/web-invalid-backup.zip", bytes: 16 },
  { file: "docs/test-cases/ui/web-corrupt-manifest-backup.zip", bytes: 157 },
  { file: "docs/test-cases/ui/web-missing-manifest-backup.zip", bytes: 141 },
  { file: "docs/test-cases/ui/web-incompatible-backup.zip", bytes: 236 },
  { file: "docs/test-cases/ui/web-incomplete-backup.zip", bytes: 239 },
  { file: "docs/test-cases/ui/invalid-pattern.txt", bytes: 12 },
] as const;
const expectedInteractiveAccessibilityCounts = {
  Pressable: 67,
  TextInput: 12,
  Image: 2,
  ActivityIndicator: 2,
  progressbar: 2,
} as const;
const expectedInteractiveAccessibilityMatrix = {
  checkedElementCount: 85,
  checkedDisabledPressableCount: 66,
  checkedEnabledPressableExceptionCount: 1,
  checkedModalCount: 6,
  checkedLiveRegionCount: 6,
} as const;
const expectedInteractiveAccessibilityLiveRegionLabels = [
  "操作通知",
  "单色预览",
  "查询颜色结果",
  "批量预览",
  "低库存预警",
  "`${pattern.name} 正在识别色号用量`",
] as const;
const expectedInteractiveAccessibilityAssertions = [
  "all Pressable controls expose accessibility labels and button roles",
  "all disabled Pressable controls expose accessibility disabled state",
  "only ColorCodeInput suggestion options omit an explicit disabled prop, and they are rendered behind the parent disabled gate",
  "all modals expose request-close handlers, labelled roots, and modal accessibility boundaries",
  "dynamic single preview, query result, batch preview, low-stock, and notice panels expose polite live regions",
  "all TextInput controls expose accessibility labels and state",
  "all pattern images expose image roles and pattern-specific accessibility labels",
  "all visible progress indicators expose accessibility labels",
  "startup and busy progress containers expose progressbar roles and polite live regions",
] as const;
const expectedDisabledStateConsistencyBreakdown = {
  complex: 45,
  busyOnly: 21,
  dynamicTextColorExceptions: 1,
} as const;
const expectedDisabledStateConsistencyAssertions = [
  "complex Pressable disabled conditions share the same visual disabled style",
  "complex Pressable disabled conditions share the same disabled text style",
  "complex Pressable disabled conditions share the same accessibility disabled state",
  "busy-only Pressable disabled conditions share the same visual, text, and accessibility disabled state",
  "inventory swatch Pressable controls may keep dynamic readable text color while still sharing visual and accessibility disabled state",
] as const;
const expectedTextInputDisabledConsistencyMatrix = {
  checkedInputCount: 12,
  checkedColorCodeInputCount: 4,
} as const;
const expectedTextInputDisabledConsistencyAssertions = [
  "busy-disabled TextInput controls share the same visual disabled style",
  "busy-disabled TextInput controls become non-editable with the same condition",
  "busy-disabled TextInput controls expose matching accessibility disabled and busy states",
  "ColorCodeInput call sites pass busy state through the disabled prop",
  "ColorCodeInput internal inputs keep visual, editable, focus, dropdown, and accessibility disabled states aligned",
  "ColorCodeInput main and dropdown inputs use a numbers-and-punctuation keyboard for MARD and COCO codes",
  "single amount, batch shared amount, and low-stock target inputs use a numbers-and-punctuation keyboard for signed counts",
] as const;
const expectedVerificationDocSnippets = [
  {
    id: "unfinished-native-manual-plan",
    snippet: "These items still need a device, simulator, or direct manual run before final completion",
  },
  {
    id: "convenient-workflows",
    snippet: "Convenient common workflows",
  },
  {
    id: "query-to-edit-handoff",
    snippet: "query-to-edit handoff",
  },
  {
    id: "interactive-accessibility-command",
    snippet: "npm run test:interactive-accessibility",
  },
  {
    id: "interactive-accessibility-script",
    snippet: "verify-interactive-accessibility.ts",
  },
  {
    id: "interactive-accessibility-report",
    snippet: "interactive-accessibility-report.json",
  },
  {
    id: "native-case-evidence-representative-command",
    snippet: "CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence",
  },
  {
    id: "test-evidence-integrity-command",
    snippet: "npm run test:test-evidence-integrity",
  },
  {
    id: "test-evidence-integrity-report",
    snippet: "test-evidence-integrity-report.json",
  },
  {
    id: "pattern-sufficiency-workflow",
    snippet: "Check whether inventory is sufficient for a pattern",
  },
  {
    id: "pattern-missing-total",
    snippet: "total missing bead count",
  },
  {
    id: "disabled-state-command",
    snippet: "npm run test:disabled-state-consistency",
  },
  {
    id: "disabled-state-label",
    snippet: "disabled-state consistency",
  },
  {
    id: "disabled-state-report",
    snippet: "disabled-state-consistency-report.json",
  },
  {
    id: "text-input-disabled-command",
    snippet: "npm run test:text-input-disabled-consistency",
  },
  {
    id: "text-input-disabled-script",
    snippet: "verify-text-input-disabled-consistency.ts",
  },
  {
    id: "text-input-disabled-report",
    snippet: "text-input-disabled-consistency-report.json",
  },
  {
    id: "web-ui-run-size",
    snippet: "28 total passed tests",
  },
  {
    id: "downloaded-pattern-coverage",
    snippet: "Use downloaded pattern test cases",
  },
  {
    id: "downloaded-pattern-fixture",
    snippet: "pixelbeads-cute-cat.webp",
  },
  {
    id: "native-picker-pending",
    snippet: "native picker device test pending",
  },
  {
    id: "native-screen-review-pending",
    snippet: "native screen review is still pending",
  },
  {
    id: "readiness-negative-candidate-guardrails",
    snippet: "candidate-skeleton, apply/queue/readiness report path, copied-placeholder, invalid-JSON, symlink, directory",
  },
  {
    id: "capture-manifest-guardrails",
    snippet: "capture-manifest-incomplete, capture-artifact-file-missing",
  },
  {
    id: "apply-rejection-guardrails",
    snippet: "rejects the template, generated draft, candidate skeleton, live result file, symlink or directory candidates",
  },
  {
    id: "initializer-overwrite-guardrails",
    snippet: "initializer refuses to overwrite files, symlinks, or directories",
  },
  {
    id: "invalid-apply-candidate-guardrails",
    snippet: "invalid apply candidates, including symlink or directory paths",
  },
  {
    id: "native-session-two-step-preflight",
    snippet:
      "Run that preflight once before `NATIVE_SESSION_PHASE=prepare` as the local/session gate, then rerun it after prepare and before capture as the device-readiness gate.",
  },
  {
    id: "native-readiness-queue-summary",
    snippet:
      "Mirrors the current native/manual execution queue status: 8 required cases, 270 missing evidence entries, 31 capture commands, 0 ready capture commands, and 222 missing capture artifacts.",
  },
  {
    id: "native-readiness-recommended-session",
    snippet:
      "Records `recommendedNativeManualSession`, including the session preflight, 8-step connected-device sequence, guarded all-in-one command, and completed-candidate init/readiness/apply commands.",
  },
  {
    id: "native-readiness-default-candidate-gate",
    snippet:
      "Records that `docs/test-cases/manual-native-results.completed-candidate.json` is still absent and that default candidate initialization remains blocked until capture artifacts and canonical notes exist.",
  },
  {
    id: "native-handoff-canonical-recommended-session",
    snippet:
      "verifies that the plan, runbook, generated draft, capture helper, session helper, fixture staging, app launch prep, readiness helper, apply helper, local audit, completion audit, and canonical `recommendedSession` sequence agree before a tester-supplied result candidate is applied.",
  },
] as const;
const expectedVerificationDocCommandSequences = [
  {
    id: "local-before-completion-audit",
    snippet: "npm run test:local-audit\nnpm run test:completion-audit",
  },
] as const;
const expectedVerificationDocStagedFixtures = [
  "web-incomplete-backup.zip",
  "web-missing-pattern-image-backup.zip",
  "web-dirty-backup.zip",
  "web-invalid-backup.zip",
  "web-corrupt-manifest-backup.zip",
  "web-missing-manifest-backup.zip",
  "web-incompatible-backup.zip",
] as const;
const expectedWebUiRunTitles = [
  "inventory, query, patterns, data, and accounts render without layout regressions",
  "long inventory and pattern lists render in expandable windows",
  "single and batch inventory edits plus account creation work from UI controls",
  "account rename and safe delete work from UI controls",
  "Excel inventory import merges deltas from the web file picker",
  "pattern image import recognizes a local file from the web picker",
  "real downloaded WebP pattern imports through the web picker",
  "pattern recognition can be rerun without deleting the pattern",
  "failed pattern recognition can recover through re-recognition",
  "full backup import merges inventory and patterns into the active web account",
  "busy states disable long-action controls before file selection completes",
  "UI changes persist across reloads and stay account-isolated",
  "key screens pass automated layout quality checks",
  "pattern deduct, rollback, force deduct, and delete work from UI controls",
] as const;
const expectedCoreSourceSnapshotFiles = [
  "scripts/verify-core.ts",
  "src/lib/inventory.ts",
  "src/lib/files.ts",
  "src/lib/storage.ts",
  "src/lib/patternRecognition.ts",
  "src/lib/palette.ts",
  "src/lib/types.ts",
] as const;
const expectedRecognitionResponsivenessSourceSnapshotFiles = [
  "scripts/verify-recognition-responsiveness.ts",
  "src/lib/patternRecognition.ts",
  "App.tsx",
  "docs/test-cases/core-report.json",
] as const;
const expectedRecognitionResponsivenessMatrix = {
  "shared-yield-primitive": {
    requirement: "Recognition work has a shared cooperative yield primitive so long JS loops can give React Native a paint opportunity.",
    snippetCount: 1,
  },
  "palette-loop-yields": {
    requirement: "Palette matching and clustering loops yield while scanning many sampled pixels.",
    snippetCount: 3,
  },
  "legend-component-yields": {
    requirement: "Legend OCR component discovery yields during row scanning and large connected-component flood fills.",
    snippetCount: 3,
  },
  "grid-cell-yields": {
    requirement: "Grid-cell recognition yields while sampling rows in large bead grids.",
    snippetCount: 2,
  },
  "body-scan-yields": {
    requirement: "Fallback body-pixel scanning yields while traversing high-resolution image bodies.",
    snippetCount: 2,
  },
  "app-recognition-phase-feedback": {
    requirement: "The app exposes a visible recognition phase while async image recognition is running.",
    snippetCount: 5,
  },
} as const;
const expectedPatternSummaryPerformanceSourceSnapshotFiles = [
  "scripts/verify-pattern-summary-performance.ts",
  "App.tsx",
  "tests/web-ui.spec.ts",
] as const;
const expectedPatternSummaryPerformanceMatrix = {
  checkedSnippetCount: 250,
  checks: {
    "inventory-count-map": {
      requirement: "Pattern availability summaries build one inventory count map instead of scanning inventory for every bead.",
      evidenceCount: 3,
    },
    "single-pattern-summary-pass": {
      requirement: "Ready, shortage, deducted, and bead-total counts are derived in one pattern pass.",
      evidenceCount: 4,
    },
    "active-account-summary-reuse": {
      requirement: "The always-visible header uses summarizePatterns instead of repeated patternMatchesFilter passes.",
      evidenceCount: 4,
    },
    "active-pattern-filter-map-reuse": {
      requirement: "Pattern filter counts, filtered lists, filtered totals, search labels, combined shortages, shortage previews, and pattern dialogs reuse optimized mapped or single-pass paths.",
      evidenceCount: 18,
    },
    "account-list-summary-reuse": {
      requirement: "Visible account cards use memoized summaries for their visible and accessibility summaries.",
      evidenceCount: 5,
    },
    "behavior-pinned-by-web-tests": {
      requirement: "Existing Web UI tests still pin the affected visible account and pattern-count text.",
      evidenceCount: 4,
    },
    "precomputed-pattern-disabled-states": {
      requirement: "Pattern-page search, name-clear, combined-shortage, and window controls share named disabled states instead of rebuilding equivalent conditions in JSX.",
      evidenceCount: 3,
    },
    "synchronous-pattern-window-reset": {
      requirement: "Pattern filtering and account switches use the initial visible window during the reset render, avoiding one-frame over-mounting from a previously expanded pattern list.",
      evidenceCount: 4,
    },
  },
} as const;
const expectedInventorySummaryPerformanceSourceSnapshotFiles = [
  "scripts/verify-inventory-summary-performance.ts",
  "App.tsx",
  "scripts/verify-ui-artifacts.ts",
  "scripts/verify-interaction-feedback.ts",
] as const;
const expectedInventorySummaryPerformanceMatrix = {
  checkedSnippetCount: 200,
  checks: {
    "single-inventory-summary-pass": {
      requirement: "Always-visible inventory totals, low-stock totals, low-stock rows, filter counts, and filtered inventory summary use memoized single-pass helpers.",
      evidenceCount: 7,
    },
    "mapped-inventory-preview-counts": {
      requirement: "Query, single-edit preview, batch preview, selected-color notices, visible inventory cells, query pattern demand, and pattern detail rows reuse optimized mapped or memoized paths.",
      evidenceCount: 11,
    },
    "low-stock-action-reuse": {
      requirement: "The low-stock refill action reuses precomputed low-stock rows and totals, then yields while building long batch input.",
      evidenceCount: 4,
    },
    "export-total-reuse": {
      requirement: "Inventory export reuses the memoized total bead count, while backup export summarizes full account totals after busy state with yielding helpers.",
      evidenceCount: 3,
    },
    "verifier-contracts-updated": {
      requirement: "Existing UI and interaction verifiers pin the optimized inventory summary paths.",
      evidenceCount: 2,
    },
    "precomputed-inventory-disabled-states": {
      requirement: "High-frequency inventory actions share named disabled states instead of rebuilding equivalent boolean expressions in JSX.",
      evidenceCount: 3,
    },
    "synchronous-inventory-window-reset": {
      requirement: "Inventory filtering and account switches use the initial visible window during the reset render, avoiding one-frame over-mounting from a previously expanded list.",
      evidenceCount: 4,
    },
  },
} as const;
const expectedAccountSummaryPerformanceSourceSnapshotFiles = [
  "scripts/verify-account-summary-performance.ts",
  "App.tsx",
  "scripts/verify-pattern-summary-performance.ts",
  "tests/web-ui.spec.ts",
] as const;
const expectedAccountSummaryPerformanceMatrix = {
  checkedSnippetCount: 113,
  checks: {
    "single-account-card-summary-helper": {
      requirement: "Account card inventory totals, low-stock totals, and pattern readiness are computed by one shared summary helper.",
      evidenceCount: 3,
    },
    "memoized-account-card-summaries": {
      requirement: "Visible account list rows reuse memoized per-account card rows and precomputed search matches instead of scanning hidden accounts or rebuilding summaries during JSX rendering.",
      evidenceCount: 6,
    },
    "render-scan-regression-removed": {
      requirement: "The account card render path no longer performs inventory reduce, summarizePatterns, or summarizeLowStock work inline.",
      evidenceCount: 3,
    },
    "account-list-windowing": {
      requirement: "Long account lists render in expandable windows instead of mounting every filtered account row at once.",
      evidenceCount: 7,
    },
    "pattern-verifier-updated": {
      requirement: "The existing pattern summary verifier now pins account cards to the memoized account card row path.",
      evidenceCount: 2,
    },
    "synchronous-account-window-reset": {
      requirement: "Account search and active-account switches use the initial visible window during the reset render, avoiding one-frame over-mounting from a previously expanded account list.",
      evidenceCount: 4,
    },
  },
} as const;
const expectedUiArtifactSourceSnapshotFiles = [
  "scripts/verify-ui-artifacts.ts",
  "App.tsx",
  "tests/web-ui.spec.ts",
  "src/lib/inventory.ts",
  "src/lib/files.ts",
  "src/lib/storage.ts",
  "src/lib/patternRecognition.ts",
] as const;
const expectedWebUiRunSourceSnapshotFiles = [
  "scripts/verify-web-ui-run.ts",
  "tests/web-ui.spec.ts",
  "playwright.config.ts",
  "package.json",
] as const;
const expectedNativeContractSourceSnapshotFiles = [
  "scripts/verify-native-contracts.ts",
  "App.tsx",
  "src/lib/files.ts",
  "src/lib/inventory.ts",
  "src/lib/storage.ts",
  "docs/verification.md",
] as const;
const expectedNativeContractChecks = [
  {
    name: "startup defers file and recognition tools",
    file: "App.tsx",
    assertion: "App startup uses dynamic imports for Excel, backup, recognition, and native picker helpers instead of static heavy-module imports",
    pass: true,
  },
  {
    name: "startup defers Expo FileSystem",
    file: "src/lib/storage.ts",
    assertion: "Account state helpers can load without a top-level expo-file-system import, normalize large persisted state with cooperative yields, and fail clearly when no writable native file directory exists",
    pass: true,
  },
  {
    name: "native Excel import uses DocumentPicker",
    file: "App.tsx",
    assertion: "DocumentPicker.getDocumentAsync is lazy-loaded and the non-Web Excel import branch validates the returned asset before parsing",
    pass: true,
  },
  {
    name: "web Excel import bypasses Expo FileSystem",
    file: "App.tsx",
    assertion: "Web Excel import reads browser base64 and calls parseExcelDeltasBase64Responsive",
    pass: true,
  },
  {
    name: "native pattern import uses ImagePicker",
    file: "App.tsx",
    assertion: "Pattern import lazy-loads ImagePicker for native devices and validates the returned image asset before copying",
    pass: true,
  },
  {
    name: "web pattern import bypasses Expo image picker",
    file: "App.tsx",
    assertion: "Web pattern import reads browser images and recognizes JPEG base64",
    pass: true,
  },
  {
    name: "native backup import uses DocumentPicker",
    file: "App.tsx",
    assertion: "Backup import lazy-loads DocumentPicker for native ZIP restore and validates the returned asset before parsing",
    pass: true,
  },
  {
    name: "web backup import bypasses Expo FileSystem",
    file: "App.tsx",
    assertion: "Web backup import reads browser ZIP base64 and calls parseBackupZipBase64",
    pass: true,
  },
  {
    name: "native exports use share sheet",
    file: "src/lib/files.ts",
    assertion: "Native export fallback writes files, calls expo-sharing, and reports unavailable share sheets as errors",
    pass: true,
  },
  {
    name: "web exports use browser downloads",
    file: "src/lib/files.ts",
    assertion: "Web export path creates a Blob URL and clicks a download anchor",
    pass: true,
  },
  {
    name: "zoom viewer keeps native pinch support",
    file: "App.tsx",
    assertion: "ZoomableImage is backed by ScrollView with maximumZoomScale and bouncesZoom",
    pass: true,
  },
  {
    name: "recognition yields during heavy loops",
    file: "src/lib/patternRecognition.ts",
    assertion: "Recognition code contains cooperative yieldToUI helper",
    pass: true,
  },
  {
    name: "file operations yield during heavy import and export work",
    file: "src/lib/files.ts, src/lib/inventory.ts, App.tsx",
    assertion: "Excel parsing, workbook export, browser download conversion, backup ZIP, backup restore prep, account, backup, and pattern-export summary prep, inventory delta application, and pattern-list saves include cooperative task yields",
    pass: true,
  },
  {
    name: "manual native verification remains documented",
    file: "docs/verification.md",
    assertion: "Verification docs still distinguish native device validation from Web automation",
    pass: true,
  },
] as const;
const expectedNativeFileHelperSourceSnapshotFiles = [
  "scripts/verify-native-file-helpers.ts",
  "src/lib/files.ts",
  "docs/test-cases/ui/web-import-deltas.xlsx",
  "docs/test-cases/ui/web-missing-amount-deltas.xlsx",
  "docs/test-cases/ui/web-empty-deltas.xlsx",
  "docs/test-cases/ui/web-import-backup.zip",
  "docs/test-cases/ui/web-incomplete-backup.zip",
  "docs/test-cases/ui/web-missing-pattern-image-backup.zip",
  "docs/test-cases/ui/web-dirty-backup.zip",
  "docs/test-cases/ui/web-invalid-backup.zip",
  "docs/test-cases/ui/web-corrupt-manifest-backup.zip",
  "docs/test-cases/ui/web-missing-manifest-backup.zip",
  "docs/test-cases/ui/web-incompatible-backup.zip",
  "docs/test-cases/native-file-uri-fixtures/拼豆 库存 导入 测试.xlsx",
  "docs/test-cases/native-file-uri-fixtures/拼豆 完整备份 导入 测试.zip",
] as const;
const expectedNativeFileHelperChecks = [
  "parseExcelDeltasFromReader reads a file:// workbook through an injected base64 reader",
  "parsed Excel deltas match the Web picker fixture used by UI tests",
  "parseExcelDeltasFromReader ignores missing, zero, and fractional rows in the file:// Excel fixture",
  "parseExcelDeltasFromReader returns zero rows for an empty file:// Excel fixture",
  "parseExcelDeltasFromReader reads a percent-encoded native-style file:// workbook path with spaces and non-ASCII characters",
  "parseBackupZipFromReader reads a file:// backup ZIP through an injected base64 reader",
  "parsed backup manifest includes account data, inventory, patterns, and pattern image mapping",
  "parseBackupZipFromReader reads a percent-encoded native-style file:// backup path with spaces and non-ASCII characters",
  "parseBackupZipFromReader preserves a missing pattern-image manifest mapping for app-level partial restore handling",
  "parseBackupZipFromReader reads a raw dirty backup file:// fixture",
  "sanitizeImportedData cleans dirty backup inventory and pattern rows after parsing",
  "parseBackupZipFromReader rejects invalid non-ZIP file:// backup with a friendly error",
  "parseBackupZipFromReader rejects corrupt-manifest file:// backup with a friendly error",
  "parseBackupZipFromReader rejects missing-manifest file:// backup with a friendly error",
  "parseBackupZipFromReader rejects incompatible file:// backup with a friendly error",
  "parseBackupZipFromReader rejects an incomplete file:// backup manifest with a friendly error",
] as const;
const expectedNativeBundleSourceSnapshotFiles = [
  "scripts/verify-native-bundles.ts",
  "App.tsx",
  "index.ts",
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
const expectedNativeBundleChecks = [
  "Expo can bundle the app entry for Android with Metro",
  "Expo can bundle the app entry for iOS with Metro",
  "Android and iOS export metadata point to non-empty platform bundles",
  "Native-only Expo module imports resolve during platform bundle generation",
] as const;
const expectedNativeLaunchAttemptSourceSnapshotFiles = [
  "scripts/verify-native-launch-attempt.ts",
  "App.tsx",
  "index.ts",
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
  "docs/test-cases/native-direct-build-attempt-report.json",
] as const;
const expectedWebVisualReviewSourceSnapshotFiles = [
  "scripts/verify-web-visual-review.ts",
  "docs/test-cases/web-visual-review.json",
  "docs/test-cases/ui-artifact-report.json",
  "docs/test-cases/visual-review-report.json",
  "docs/test-cases/ui/desktop-layout-audit-report.json",
  "docs/test-cases/ui/mobile-layout-audit-report.json",
] as const;
const expectedLocalAuditSourceSnapshotFiles = [
  "scripts/verify-local-audit.ts",
  "docs/verification.md",
  "package.json",
  "scripts/verify-qa-tooling.ts",
  "scripts/verify-core.ts",
  "scripts/verify-recognition-responsiveness.ts",
  "scripts/verify-pattern-summary-performance.ts",
  "scripts/verify-inventory-summary-performance.ts",
  "scripts/verify-account-summary-performance.ts",
  "scripts/verify-ui-artifacts.ts",
  "scripts/verify-web-visual-review.ts",
  "scripts/verify-interaction-feedback.ts",
  "scripts/verify-interactive-accessibility.ts",
  "scripts/verify-test-evidence-integrity.ts",
  "scripts/verify-disabled-state-consistency.ts",
  "scripts/verify-text-input-disabled-consistency.ts",
  "scripts/verify-visual-review.ts",
  "scripts/verify-design-system.ts",
  "scripts/verify-native-contracts.ts",
  "scripts/verify-native-file-helpers.ts",
  "scripts/verify-native-bundles.ts",
  "scripts/verify-native-launch-attempt.ts",
  "scripts/verify-native-unblocker.ts",
  "scripts/verify-native-device-evidence.ts",
  "scripts/stage-native-fixtures.ts",
  "scripts/verify-native-direct-build-attempt.ts",
  "scripts/prepare-native-app-launch.ts",
  "scripts/capture-native-case-evidence.ts",
  "scripts/generate-native-manual-result-draft.ts",
  "scripts/native-manual-prompts.ts",
  "scripts/verify-native-notes-templates.ts",
  "scripts/verify-native-case-evidence-negative.ts",
  "scripts/verify-native-case-evidence-queue-preflight.ts",
  "scripts/verify-manual-plan.ts",
  "scripts/verify-manual-plan-negative.ts",
  "scripts/verify-native-manual-evidence-gaps.ts",
  "scripts/verify-native-manual-execution-queue.ts",
  "scripts/verify-native-manual-capture-commands.ts",
  "scripts/verify-native-manual-execution-queue-negative.ts",
  "scripts/verify-native-manual-next-actions.ts",
  "scripts/verify-native-manual-result-entry-checklist.ts",
  "scripts/verify-native-manual-session-script.ts",
  "scripts/verify-native-manual-session-preflight.ts",
  "scripts/verify-native-manual-session-preflight-negative.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/verify-native-manual-result-apply-negative.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/init-native-manual-result-candidate.ts",
  "scripts/verify-native-manual-result-candidate-init.ts",
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/verify-native-manual-result-readiness-negative.ts",
  "scripts/verify-native-manual-clean-state.ts",
  "scripts/verify-native-manual-runbook.ts",
  "scripts/verify-native-manual-handoff.ts",
  "scripts/verify-android-emulator-probe.ts",
  "scripts/verify-native-readiness.ts",
] as const;
const expectedLocalAuditSteps = [
  { id: "typecheck", command: "npm run typecheck" },
  { id: "qa-tooling", command: "npm run test:qa-tooling" },
  { id: "core", command: "npm run test:core" },
  { id: "recognition-responsiveness", command: "npm run test:recognition-responsiveness" },
  { id: "pattern-summary-performance", command: "npm run test:pattern-summary-performance" },
  { id: "inventory-summary-performance", command: "npm run test:inventory-summary-performance" },
  { id: "account-summary-performance", command: "npm run test:account-summary-performance" },
  { id: "ui-artifacts", command: "npm run test:ui-artifacts" },
  { id: "visual-review", command: "npm run test:visual-review" },
  { id: "web-visual-review", command: "npm run test:web-visual-review" },
  { id: "interaction-feedback", command: "npm run test:interaction-feedback" },
  { id: "interactive-accessibility", command: "npm run test:interactive-accessibility" },
  { id: "test-evidence-integrity", command: "npm run test:test-evidence-integrity" },
  { id: "disabled-state-consistency", command: "npm run test:disabled-state-consistency" },
  { id: "text-input-disabled-consistency", command: "npm run test:text-input-disabled-consistency" },
  { id: "design-system", command: "npm run test:design-system" },
  { id: "native-contracts", command: "npm run test:native-contracts" },
  { id: "native-file-helpers", command: "npm run test:native-file-helpers" },
  { id: "native-bundles", command: "npm run test:native-bundles" },
  { id: "native-direct-build-attempt", command: "npm run test:native-direct-build-attempt" },
  { id: "native-launch-attempt", command: "npm run test:native-launch-attempt" },
  { id: "native-unblocker", command: "npm run test:native-unblocker" },
  { id: "native-device-evidence", command: "npm run test:native-device-evidence" },
  { id: "native-fixture-staging", command: "npm run test:native-fixture-staging" },
  { id: "native-app-launch-prep", command: "npm run test:native-app-launch-prep" },
  { id: "manual-plan", command: "npm run test:manual-plan" },
  { id: "manual-plan-negative", command: "npm run test:manual-plan-negative" },
  { id: "native-case-evidence", command: "npm run test:native-case-evidence" },
  { id: "native-case-evidence-negative", command: "npm run test:native-case-evidence-negative" },
  { id: "native-result-draft", command: "npm run test:native-result-draft" },
  { id: "native-manual-evidence-gaps", command: "npm run test:native-manual-evidence-gaps" },
  { id: "native-result-apply-noop", command: "npm run test:native-result-apply" },
  { id: "native-result-apply-negative", command: "npm run test:native-result-apply-negative" },
  { id: "native-manual-execution-queue-bootstrap", command: "npm run test:native-manual-execution-queue" },
  { id: "native-manual-runbook", command: "npm run test:native-manual-runbook" },
  { id: "native-manual-execution-queue", command: "npm run test:native-manual-execution-queue" },
  { id: "native-result-apply-final-noop", command: "npm run test:native-result-apply" },
  { id: "native-result-apply-final-negative", command: "npm run test:native-result-apply-negative" },
  { id: "native-result-readiness-negative", command: "npm run test:native-result-readiness-negative" },
  { id: "native-result-candidate-init-verify", command: "npm run test:native-result-candidate-init-verify" },
  { id: "native-result-readiness-noop", command: "npm run test:native-result-readiness" },
  { id: "native-manual-clean-state", command: "npm run test:native-manual-clean-state" },
  { id: "native-manual-capture-commands", command: "npm run test:native-manual-capture-commands" },
  { id: "native-manual-next-actions", command: "npm run test:native-manual-next-actions" },
  { id: "native-manual-result-entry-checklist", command: "npm run test:native-manual-result-entry-checklist" },
  { id: "native-manual-session-script", command: "npm run test:native-manual-session-script" },
  { id: "native-manual-session-preflight", command: "npm run test:native-manual-session-preflight" },
  { id: "native-manual-session-preflight-negative", command: "npm run test:native-manual-session-preflight-negative" },
  { id: "native-manual-handoff", command: "npm run test:native-manual-handoff" },
  { id: "native-manual-execution-queue-negative", command: "npm run test:native-manual-execution-queue-negative" },
  { id: "native-case-evidence-queue-preflight", command: "npm run test:native-case-evidence-queue-preflight" },
  { id: "native-notes-templates", command: "npm run test:native-notes-templates" },
  { id: "android-emulator-probe", command: "npm run test:android-emulator-probe" },
  { id: "native-readiness", command: "npm run test:native-readiness" },
] as const;
const localAuditStepEvidence = `docs/test-cases/local-audit-report.json records ${expectedLocalAuditSteps.length} prerequisite verification steps across typecheck, optional QA tooling, core logic, UI artifacts, native contracts, native readiness, manual plan, and negative result validation`;
const expectedQaToolingSourceSnapshotFiles = [
  "scripts/verify-qa-tooling.ts",
  "package.json",
  "docs/verification.md",
] as const;
const expectedInteractionFeedbackSourceSnapshotFiles = [
  "scripts/verify-interaction-feedback.ts",
  "App.tsx",
  "src/lib/files.ts",
  "src/lib/storage.ts",
  "tests/web-ui.spec.ts",
] as const;
const expectedInteractiveAccessibilitySourceSnapshotFiles = [
  "scripts/verify-interactive-accessibility.ts",
  "App.tsx",
] as const;
const expectedTestEvidenceIntegritySourceSnapshotFiles = [
  "scripts/verify-test-evidence-integrity.ts",
] as const;
const expectedTestEvidenceCountsByExtension = {
  ".err": 10,
  ".jpg": 8,
  ".json": 86,
  ".log": 8,
  ".md": 3,
  ".pid": 8,
  ".png": 30,
  ".sh": 2,
  ".txt": 180,
  ".webp": 1,
  ".xlsx": 4,
  ".zip": 9,
} as const;
const expectedTestEvidenceIntegrityAssertions = [
  "all saved test evidence files are non-empty except known zero-output native command captures",
  "all JSON evidence files parse successfully",
  "all text evidence files are valid UTF-8",
  "all image and archive evidence files have expected signatures except named negative fixtures",
  "saved evidence covers Web UI screenshots, generated pattern fixtures, backup ZIP fixtures, Excel fixtures, native attempt logs, and verifier reports",
] as const;
const expectedAllowedEmptyEvidenceFiles = [
  "docs/test-cases/native-runtime-headless-direct-start/android-api35-headless-direct-start-adb-start-server.txt",
  "docs/test-cases/native-runtime-headless-persisted-ui-probe/android-api35-headless-persisted-ui-probe-adb-start-server.txt",
  "docs/test-cases/native-runtime-headless-persisted-ui-probe/android-api35-headless-persisted-ui-probe-screencap-initial.err",
  "docs/test-cases/native-runtime-headless-quick-ui-capture/android-api35-headless-quick-ui-capture-adb-start-server.txt",
  "docs/test-cases/native-runtime-headless-quick-ui-capture/android-api35-headless-quick-ui-capture-screencap-initial.err",
  "docs/test-cases/native-runtime-headless-quick-ui-capture/android-api35-headless-quick-ui-capture-uiautomator-status.txt",
  "docs/test-cases/native-runtime-headless-recommended-ui-probe/android-api35-headless-recommended-ui-probe-adb-start-server.txt",
  "docs/test-cases/native-runtime-headless-ui-smoke/android-api35-headless-ui-smoke-adb-start-server.txt",
  "docs/test-cases/native-runtime-optimized-direct-start/android-api35-optimized-direct-start-emulator-err-tail.txt",
  "docs/test-cases/native-runtime-optimized-direct-start/android-api35-optimized-direct-start-emulator-wipe-err-tail.txt",
  "docs/test-cases/native-runtime-optimized-direct-start/android-api35-optimized-direct-start-emulator-wipe.err",
  "docs/test-cases/native-runtime-optimized-direct-start/android-api35-optimized-direct-start-emulator.err",
] as const;
const expectedDisabledStateConsistencySourceSnapshotFiles = [
  "scripts/verify-disabled-state-consistency.ts",
  "App.tsx",
] as const;
const expectedTextInputDisabledConsistencySourceSnapshotFiles = [
  "scripts/verify-text-input-disabled-consistency.ts",
  "App.tsx",
] as const;
const expectedDesignSystemSourceSnapshotFiles = [
  "scripts/verify-design-system.ts",
  "App.tsx",
  "tests/web-ui.spec.ts",
] as const;
const expectedManualPlanSourceSnapshotFiles = [
  "scripts/verify-manual-plan.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-results.template.json",
  "docs/test-cases/manual-native-results.json",
] as const;
const expectedNativeManualRunbookSourceSnapshotFiles = [
  "scripts/verify-native-manual-runbook.ts",
  "scripts/verify-manual-plan.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/native-manual-runbook.md",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-results.device-draft.json",
] as const;
const expectedNativeManualHandoffSourceSnapshotFiles = [
  "scripts/verify-native-manual-handoff.ts",
  "package.json",
  "scripts/verify-local-audit.ts",
  "scripts/verify-completion-audit.ts",
  "scripts/verify-interactive-accessibility.ts",
  "scripts/verify-test-evidence-integrity.ts",
  "scripts/verify-disabled-state-consistency.ts",
  "scripts/verify-text-input-disabled-consistency.ts",
  "scripts/verify-manual-plan.ts",
  "scripts/generate-native-manual-result-draft.ts",
  "scripts/native-manual-prompts.ts",
  "scripts/verify-native-manual-evidence-gaps.ts",
  "scripts/verify-native-manual-execution-queue.ts",
  "scripts/verify-native-manual-result-entry-checklist.ts",
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/verify-native-manual-result-readiness-negative.ts",
  "scripts/init-native-manual-result-candidate.ts",
  "scripts/verify-native-manual-result-candidate-init.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-manual-runbook.md",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-manual-session-preflight-report.json",
  "docs/test-cases/manual-native-results.device-draft.json",
] as const;
const expectedNativeManualDraftSourceSnapshotFiles = [
  "scripts/generate-native-manual-result-draft.ts",
  "scripts/native-manual-prompts.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/manual-native-plan.json",
] as const;
const expectedNativeManualEvidenceGapsSourceSnapshotFiles = [
  "scripts/verify-native-manual-evidence-gaps.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-results.device-draft.json",
  "docs/test-cases/native-case-evidence-capture-report.json",
  "docs/test-cases/native-fixture-staging-report.json",
  "docs/test-cases/native-app-launch-prep-report.json",
  "docs/test-cases/native-unblocker-report.json",
] as const;
const expectedNativeManualExecutionQueueSourceSnapshotFiles = [
  "scripts/verify-native-manual-execution-queue.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-results.device-draft.json",
  "docs/test-cases/native-unblocker-report.json",
] as const;
const expectedNativeManualCaptureCommandsSourceSnapshotFiles = [
  "scripts/verify-native-manual-capture-commands.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-unblocker-report.json",
] as const;
const expectedNativeManualCaptureCommandAssertions = [
  "generated shell script preserves every native/manual capture command in queue order",
  "generated shell script defaults to dry-run mode unless RUN_NATIVE_CAPTURE_COMMANDS=1 is set",
  "generated shell script can filter by CAPTURE_CASE_ID or CAPTURE_LABEL_FILTER without editing commands",
  "generated shell script preflights every matched command before adb-backed execution",
  "generated shell script executes parsed capture commands directly without bash -lc",
  "generated shell script can run execution preflight without adb capture",
  "generated shell script can pause for per-capture confirmation before adb-backed execution",
  "generated shell script prints case-specific canonical notes, candidate, blocked reason, and result-entry evidence counts beside capture commands",
  "generated shell script prints adb serial, app foreground, current-screen, canonical-notes, evidence-review, and readiness guardrails before capture",
  "generated shell script bootstraps Android SDK platform-tools onto PATH before adb-backed capture",
  "generated shell script refreshes native-device-evidence and requires assessment.deviceEvidenceReady before adb-backed capture",
  "generated shell script prints the native rerun gate before dry-run or adb-backed execution",
  "generated shell script fails fast when filters match zero capture commands",
  "generated shell script rejects malformed CAPTURE_CASE_ID and CAPTURE_LABEL_FILTER values before command matching",
  "generated shell script rejects malformed RUN_NATIVE_CAPTURE_* gate values before command matching",
  "generated shell script requires RUN_NATIVE_CAPTURE_COMMANDS=1 before preflight-only or per-capture confirmation gates",
  "generated shell script rejects invalid queued CAPTURE_VIDEO and embedded CAPTURE_VALIDATE_ONLY before adb-backed capture",
  "generated shell script keeps manual-native-results.json and completion-evidence boundaries explicit",
  "generated shell script preserves required CAPTURE_VIDEO=1 commands",
] as const;
const expectedNativeManualSessionScriptSourceSnapshotFiles = [
  "scripts/verify-native-manual-session-script.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "package.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-manual-capture-commands-report.json",
  "docs/test-cases/native-manual-result-entry-checklist-report.json",
] as const;
const expectedNativeManualSessionScriptAssertions = [
  "generated session shell defaults to plan-only dry-run mode",
  "generated session shell requires RUN_NATIVE_SESSION=1 before executing preparation, capture, or finalization commands",
  "generated session shell executes parsed session commands directly without bash -lc",
  "generated session shell rejects unsupported or duplicated parsed commands before execution",
  "generated session shell requires MANUAL_NATIVE_RESULTS_PATH before executing result readiness or apply finalization commands",
  "generated session shell requires RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 before all-phase finalization",
  "generated session shell rejects malformed session gate values before phase execution",
  "generated session shell delegates capture execution to the existing dry-run-gated capture helper",
  "generated session shell preserves prepare, capture, and finalization command order from the next-actions report",
  "generated session shell exposes per-phase execution through NATIVE_SESSION_PHASE",
  "generated session shell prints the result-entry checklist command and artifacts before finalization",
  "generated session shell prints result-entry checklist prompt counts in plan mode",
  "generated session shell prints every case result-entry handoff in plan mode",
  "generated session shell prints every case completion blocker coverage in plan mode",
  "generated session shell prints the current app source fingerprint and fingerprint files in plan mode",
  "generated session shell prints current device-readiness blocker statuses in plan mode",
  "generated session shell prints the native rerun gate in plan mode",
  "generated session shell prints the capture provenance checklist in plan mode",
  "generated session shell bootstraps Android SDK platform-tools onto PATH before device phases",
  "generated session shell keeps manual-native-results.json and completion-evidence boundaries explicit",
] as const;
const expectedNativeManualSessionPreflightSourceSnapshotFiles = [
  "scripts/verify-native-manual-session-preflight.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "package.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-manual-device-session.sh",
  "docs/test-cases/native-manual-session-script-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-manual-capture-commands-report.json",
  "docs/test-cases/native-fixture-staging-report.json",
  "docs/test-cases/native-app-launch-prep-report.json",
  "docs/test-cases/native-device-evidence-report.json",
  "docs/test-cases/native-manual-clean-state-report.json",
  "docs/test-cases/native-direct-build-attempt-report.json",
] as const;
const expectedNativeManualSessionPreflightAssertions = [
  "device session preflight records current adb online-device state",
  "device session preflight preserves the blocked native rerun gate from the generated session plan",
  "device session preflight requires the phase-gated session shell file and capture helper gates",
  "device session preflight requires session parser negative checks before device execution",
  "device session preflight verifies the APK and local fixture inputs exist before device execution",
  "device session preflight mirrors the recommended phase-gated session commands from next actions",
  "device session preflight verifies generated session and capture helpers bootstrap Android SDK platform-tools",
  "device session preflight verifies bootstrapped adb is runnable before device execution",
  "device session preflight verifies the manual plan report app source fingerprint matches current app source before device execution",
  "device session preflight verifies the session app source fingerprint matches manual plan report before device execution",
  "device session preflight verifies the direct-build APK app source fingerprint matches manual plan report before device execution",
  "device session preflight keeps prepare, capture, finalization, and result application unexecuted",
  "device session preflight keeps completed-candidate and temporary result boundaries explicit",
  "device session preflight labels default candidate init, readiness, and apply as blocked until capture artifacts and canonical notes exist",
  "device session preflight mirrors result-entry checklist prompt counts from the session script report",
  "device session preflight reports blocked status while no adb device is online",
] as const;
const expectedNativeManualSessionPreflightNegativeSourceSnapshotFiles = [
  "scripts/verify-native-manual-session-preflight-negative.ts",
  "scripts/verify-native-manual-session-preflight.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "package.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-manual-device-session.sh",
  "docs/test-cases/native-manual-session-script-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-fixture-staging-report.json",
  "docs/test-cases/native-app-launch-prep-report.json",
  "docs/test-cases/native-device-evidence-report.json",
  "docs/test-cases/native-direct-build-attempt-report.json",
  "docs/test-cases/native-manual-clean-state-report.json",
  "docs/test-cases/native-manual-session-preflight-report.json",
] as const;
const expectedNativeManualSessionPreflightNegativeCaseIds = [
  "reject-mutated-session-execution-gate",
  "reject-ungated-session-shell-capture",
  "reject-ungated-session-shell-finalize",
  "reject-stale-next-actions-session-sequence",
  "reject-stale-session-app-source-fingerprint",
  "reject-stale-direct-build-apk-source-fingerprint",
  "reject-stale-device-evidence-source-fingerprint",
  "reject-stale-manual-plan-report-source-fingerprint",
  "reject-stale-fixture-hash",
  "reject-dirty-clean-state-report",
  "reject-created-default-candidate-file",
] as const;
const expectedNativeManualSessionPreflightNegativeAssertions = [
  "session preflight negative verifier rejects a mutated RUN_NATIVE_SESSION gate",
  "session preflight negative verifier rejects an ungated generated session shell",
  "session preflight negative verifier rejects a generated session shell without finalization candidate gating",
  "session preflight negative verifier rejects a stale next-actions session command sequence",
  "session preflight negative verifier rejects a stale session app source fingerprint",
  "session preflight negative verifier rejects a stale direct-build APK app source fingerprint",
  "session preflight negative verifier rejects a stale device-evidence app source fingerprint",
  "session preflight negative verifier rejects a stale manual plan report app source fingerprint",
  "session preflight negative verifier rejects stale fixture hashes",
  "session preflight negative verifier rejects a dirty completed-candidate clean-state report",
  "session preflight negative verifier rejects an accidentally created default completed-candidate file",
  "session preflight negative verifier restores every mutated dependency report and generated shell",
  "session preflight negative verifier refreshes the normal no-device preflight report after negative cases",
  "session preflight negative verifier does not create native/manual completion evidence",
] as const;
const expectedNativeManualExecutionQueueNegativeSourceSnapshotFiles = [
  "scripts/verify-native-manual-execution-queue-negative.ts",
  "scripts/verify-native-manual-execution-queue.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/native-manual-result-draft-report.json",
  "docs/test-cases/native-manual-evidence-gaps-report.json",
  "docs/test-cases/native-manual-handoff-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
] as const;
const expectedNativeManualExecutionQueueNegativeAssertions = [
  "a zero-byte expected capture artifact remains in missingArtifacts",
  "a zero-byte expected capture artifact is not counted in presentArtifacts",
  "top-level, case queue, and next-action capture manifests all preserve the non-empty artifact rule",
  "a capture manifest missing its UI hierarchy status artifact fails queue generation on manifest completeness",
  "temporary queue inputs, queue outputs, and the zero-byte fixture are restored before this report is written",
] as const;
const expectedNativeManualResultCandidateInitSourceSnapshotFiles = [
  "scripts/verify-native-manual-result-candidate-init.ts",
  "scripts/init-native-manual-result-candidate.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
] as const;
const expectedNativeManualResultReadinessSourceSnapshotFiles = [
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/verify-manual-plan.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-results.json",
  "docs/test-cases/manual-native-results.template.json",
  "docs/test-cases/manual-native-results.device-draft.json",
  "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
] as const;
const expectedNativeManualResultReadinessNegativeSourceSnapshotFiles = [
  "scripts/verify-native-manual-result-readiness-negative.ts",
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/verify-manual-plan.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/nativeManualSerialMismatchFixture.ts",
  "docs/test-cases/manual-native-results.json",
  "docs/test-cases/manual-native-results.template.json",
  "docs/test-cases/manual-native-results.device-draft.json",
  "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
] as const;
const expectedNativeManualApplySourceSnapshotFiles = [
  "scripts/apply-native-manual-results.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/verify-manual-plan.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/manual-native-results.json",
  "docs/test-cases/manual-native-results.template.json",
  "docs/test-cases/manual-native-results.device-draft.json",
  "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
] as const;
const expectedNativeManualApplyNegativeSourceSnapshotFiles = [
  "scripts/verify-native-manual-result-apply-negative.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/verify-manual-plan.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/nativeManualSerialMismatchFixture.ts",
  "docs/test-cases/manual-native-results.json",
  "docs/test-cases/manual-native-results.template.json",
  "docs/test-cases/manual-native-results.device-draft.json",
  "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
] as const;
const expectedNativeManualCleanStateSourceSnapshotFiles = [
  "scripts/verify-native-manual-clean-state.ts",
  "scripts/verify-native-manual-result-candidate-init.ts",
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/verify-native-manual-result-readiness-negative.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/verify-native-manual-result-apply-negative.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/native-manual-result-candidate-init-report.json",
  "docs/test-cases/native-manual-result-readiness-report.json",
  "docs/test-cases/native-manual-result-readiness-negative-report.json",
  "docs/test-cases/native-manual-result-apply-report.json",
  "docs/test-cases/native-manual-result-apply-negative-report.json",
] as const;
const expectedNativeManualCleanStateAssertions = [
  "the default completed native/manual result candidate is absent",
  "known native/manual negative-verifier temporary directories are absent",
  "no top-level docs/test-cases .tmp-* entries remain after guardrail runs",
  "no transient manual-native-results.json.tmp-* apply files remain after guardrail runs",
  "readiness remains a no-op and not ready for apply without a tester candidate",
  "apply remains a no-op and does not update manual-native-results.json without a tester candidate",
  "candidate init, readiness negative, and apply negative guardrail reports passed before this clean-state report",
] as const;
const expectedNativeManualNextActionsSourceSnapshotFiles = [
  "scripts/verify-native-manual-next-actions.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "package.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-manual-capture-commands-report.json",
  "docs/test-cases/native-unblocker-report.json",
  "docs/test-cases/native-device-evidence-report.json",
  "docs/test-cases/native-fixture-staging-report.json",
  "docs/test-cases/native-app-launch-prep-report.json",
  "docs/test-cases/native-manual-clean-state-report.json",
] as const;
const expectedNativeManualNextActionsAssertions = [
  "next action report preserves the generated native/manual execution queue case order",
  "every capture command in the next action report comes from the generated queue",
  "every capture case exposes which completion blockers can be closed after passed native/manual evidence",
  "preparation, capture, and finalization npm scripts exist in package.json",
  "capture command shell helper remains dry-run gated before adb-backed execution",
  "capture provenance checklist is surfaced in the capture phase before connected-device execution",
  "capture provenance checklist is surfaced in the recommended session entrypoint",
  "phase-gated native/manual session helper commands are exposed for connected-device execution",
  "result-entry checklist command and artifacts are surfaced before guarded finalization",
  "current local native execution remains blocked by the no-device/no-local-unblocker state",
  "default completed result candidate and temporary result artifacts remain absent",
  "this report is a device-execution handoff aid and not native/manual completion evidence",
] as const;
const expectedNativeManualResultEntryChecklistSourceSnapshotFiles = [
  "scripts/verify-native-manual-result-entry-checklist.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "package.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
  "docs/test-cases/native-manual-result-readiness-report.json",
  "docs/test-cases/native-manual-result-apply-report.json",
  "docs/test-cases/native-manual-clean-state-report.json",
] as const;
const expectedNativeManualResultEntryChecklistAssertions = [
  "result entry checklist preserves the native/manual case order from the execution queue",
  "every result entry maps to one pending candidate skeleton result",
  "candidate summary must list every executed tester and environment exactly before readiness or apply",
  "every result entry requires tester, execution time, environment, evidence, commands, checklists, outcome notes, and observations updates",
  "every candidate skeleton result still contains TODO placeholders and pending status",
  "every candidate evidence list includes the canonical notes file and every queue artifact evidence file",
  "every capture command remains represented in both next-actions and result-entry guidance",
  "every result entry names the completion blockers covered when the native/manual case passes",
  "result entry checklist exposes a blocker-to-case coverage matrix for every remaining native/manual objective blocker",
  "every result entry lists notes review guardrails for Reviewed evidence files, Evidence reviewed summary, capture provenance contents, App source fingerprint, capture commands, and readiness",
  "every blocked result entry labels candidate init, readiness, and apply commands as blocked until capture artifacts and canonical notes exist",
  "readiness and apply commands target the suggested completed-candidate path and are backed by package.json scripts",
  "default completed candidate and temp result artifacts remain absent until real native/manual capture artifacts and notes exist",
  "structured completion boundary marks the checklist as non-evidence and unable to create, apply, or edit completion results",
  "native rerun gate is inherited from the execution queue and blocks repeated native attempts until a new target signal exists",
  "this checklist is a result-entry aid and not native/manual completion evidence",
] as const;
const expectedNativeManualSessionCommandSummaries = [
  {
    phase: "plan",
    command: "bash docs/test-cases/native-manual-device-session.sh",
    requiresConnectedDevice: false,
  },
  {
    phase: "prepare",
    command: "NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    requiresConnectedDevice: true,
  },
  {
    phase: "capture-preflight",
    command: "NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    requiresConnectedDevice: true,
  },
  {
    phase: "capture-interactive",
    command: "NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    requiresConnectedDevice: true,
  },
  {
    phase: "finalize",
    command:
      "NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
    requiresConnectedDevice: false,
  },
  {
    phase: "all",
    command:
      "NATIVE_SESSION_PHASE=all RUN_NATIVE_SESSION=1 RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
    requiresConnectedDevice: true,
  },
] as const;
const expectedManualPlanNegativeSourceSnapshotFiles = [
  "scripts/verify-manual-plan-negative.ts",
  "scripts/verify-manual-plan.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/manual-native-results.json",
] as const;
const expectedNativeUnblockerSourceSnapshotFiles = [
  "scripts/verify-native-unblocker.ts",
  "docs/test-cases/native-launch-attempt-report.json",
] as const;
const expectedNativeDeviceEvidenceSourceSnapshotFiles = [
  "scripts/verify-native-device-evidence.ts",
  "scripts/native-manual-prompts.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/native-unblocker-report.json",
] as const;
const expectedNativeFixtureStagingSourceSnapshotFiles = [
  "scripts/stage-native-fixtures.ts",
  "docs/test-cases/native-unblocker-report.json",
] as const;
const expectedNativeAppLaunchPrepSourceSnapshotFiles = [
  "scripts/prepare-native-app-launch.ts",
  "docs/test-cases/native-direct-build-attempt-report.json",
  "docs/test-cases/native-unblocker-report.json",
] as const;
const expectedNativeDirectBuildAttemptSourceSnapshotFiles = [
  "scripts/verify-native-direct-build-attempt.ts",
  "App.tsx",
  "index.ts",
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
const expectedNativeCaseEvidenceCaptureSourceSnapshotFiles = [
  "scripts/capture-native-case-evidence.ts",
  "scripts/native-manual-prompts.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/native-unblocker-report.json",
] as const;
const expectedNativeCaseEvidenceNegativeSourceSnapshotFiles = [
  "scripts/verify-native-case-evidence-negative.ts",
  "scripts/capture-native-case-evidence.ts",
  "scripts/native-manual-prompts.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/native-case-evidence-capture-report.json",
] as const;
const expectedNativeCaseEvidenceQueuePreflightSourceSnapshotFiles = [
  "scripts/verify-native-case-evidence-queue-preflight.ts",
  "scripts/capture-native-case-evidence.ts",
  "scripts/native-manual-prompts.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "package.json",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-case-evidence-capture-report.json",
] as const;
const expectedNativeNotesTemplateSourceSnapshotFiles = [
  "scripts/verify-native-notes-templates.ts",
  "scripts/nativeManualCompletionBoundary.ts",
  "scripts/capture-native-case-evidence.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/native-manual-prompts.ts",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/native-case-evidence-capture-report.json",
  "docs/test-cases/native-manual-result-draft-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
] as const;
const expectedNativeDeviceCaseIds = [
  "native-pattern-generated-grid",
  "native-pattern-downloaded-webp",
  "native-excel-import",
  "native-backup-import",
  "native-export-share-sheets",
  "native-runtime-responsiveness",
  "native-zoom-gesture",
  "human-visual-review",
] as const;
const expectedManualNativeFixtureIds = [
  "generated-grid-pattern",
  "pixelbeads-cute-cat-webp",
  "web-import-deltas",
  "web-missing-amount-deltas",
  "web-empty-deltas",
  "web-import-backup",
  "web-incomplete-backup",
  "web-missing-pattern-image-backup",
  "web-dirty-backup",
  "web-invalid-backup",
  "web-corrupt-manifest-backup",
  "web-missing-manifest-backup",
  "web-incompatible-backup",
  "saved-web-screenshots",
] as const;
const expectedManualNativeCategories = [
  "manual-visual-review",
  "native-backup",
  "native-export",
  "native-gesture",
  "native-inventory-import",
  "native-pattern-import",
  "native-responsiveness",
] as const;
const expectedNativeManualRunbookCaseCoverage = {
  "native-pattern-generated-grid": {
    category: "native-pattern-import",
    completionBlockersCoveredWhenPassed: [
      "方便使用：常用流程可快捷完成且状态清晰",
      "导入拼豆图纸并自动识别数量",
      "多次测试并保证功能正确性",
      "测试所有功能",
      "测试所有 UI",
      "测试用例尽可能覆盖",
    ],
    fixtureCount: 1,
    requiredEvidenceCount: 4,
    runbookOccurrences: 20,
  },
  "native-pattern-downloaded-webp": {
    category: "native-pattern-import",
    completionBlockersCoveredWhenPassed: [
      "方便使用：常用流程可快捷完成且状态清晰",
      "导入拼豆图纸并自动识别数量",
      "多次测试并保证功能正确性",
      "测试所有功能",
      "测试所有 UI",
      "测试用例尽可能覆盖",
    ],
    fixtureCount: 1,
    requiredEvidenceCount: 5,
    runbookOccurrences: 10,
  },
  "native-excel-import": {
    category: "native-inventory-import",
    completionBlockersCoveredWhenPassed: [
      "方便使用：常用流程可快捷完成且状态清晰",
      "多次测试并保证功能正确性",
      "测试所有功能",
      "测试所有 UI",
      "测试用例尽可能覆盖",
    ],
    fixtureCount: 3,
    requiredEvidenceCount: 6,
    runbookOccurrences: 16,
  },
  "native-backup-import": {
    category: "native-backup",
    completionBlockersCoveredWhenPassed: [
      "方便使用：常用流程可快捷完成且状态清晰",
      "支持导入导出账号内容",
      "多次测试并保证功能正确性",
      "测试所有功能",
      "测试所有 UI",
      "测试用例尽可能覆盖",
    ],
    fixtureCount: 8,
    requiredEvidenceCount: 11,
    runbookOccurrences: 31,
  },
  "native-export-share-sheets": {
    category: "native-export",
    completionBlockersCoveredWhenPassed: [
      "方便使用：常用流程可快捷完成且状态清晰",
      "支持导入导出账号内容",
      "多次测试并保证功能正确性",
      "测试所有功能",
      "测试所有 UI",
      "测试用例尽可能覆盖",
    ],
    fixtureCount: 0,
    requiredEvidenceCount: 6,
    runbookOccurrences: 16,
  },
  "native-runtime-responsiveness": {
    category: "native-responsiveness",
    completionBlockersCoveredWhenPassed: [
      "方便使用：常用流程可快捷完成且状态清晰",
      "使用功能按钮时不能无提示卡住，长操作完成时提示",
      "多次测试并保证功能正确性",
      "测试所有功能",
      "测试所有 UI",
      "测试用例尽可能覆盖",
    ],
    fixtureCount: 2,
    requiredEvidenceCount: 8,
    runbookOccurrences: 18,
  },
  "native-zoom-gesture": {
    category: "native-gesture",
    completionBlockersCoveredWhenPassed: [
      "方便使用：常用流程可快捷完成且状态清晰",
      "UI 符合现代审美且可读",
      "多次测试并保证功能正确性",
      "测试所有功能",
      "测试所有 UI",
      "测试用例尽可能覆盖",
    ],
    fixtureCount: 1,
    requiredEvidenceCount: 6,
    runbookOccurrences: 16,
  },
  "human-visual-review": {
    category: "manual-visual-review",
    completionBlockersCoveredWhenPassed: [
      "方便使用：常用流程可快捷完成且状态清晰",
      "UI 符合现代审美且可读",
      "多次测试并保证功能正确性",
      "测试所有功能",
      "测试所有 UI",
      "测试用例尽可能覆盖",
    ],
    fixtureCount: 1,
    requiredEvidenceCount: 8,
    runbookOccurrences: 9,
  },
} as const;
const expectedNativeManualRunbookDraftEvidenceCoverage = {
  "native-pattern-generated-grid": {
    evidenceCount: 21,
    baseEvidencePresent: true,
    caseSpecificEvidenceCount: 15,
  },
  "native-pattern-downloaded-webp": {
    evidenceCount: 21,
    baseEvidencePresent: true,
    caseSpecificEvidenceCount: 15,
  },
  "native-excel-import": {
    evidenceCount: 35,
    baseEvidencePresent: true,
    caseSpecificEvidenceCount: 29,
  },
  "native-backup-import": {
    evidenceCount: 70,
    baseEvidencePresent: true,
    caseSpecificEvidenceCount: 64,
  },
  "native-export-share-sheets": {
    evidenceCount: 35,
    baseEvidencePresent: true,
    caseSpecificEvidenceCount: 29,
  },
  "native-runtime-responsiveness": {
    evidenceCount: 31,
    baseEvidencePresent: true,
    caseSpecificEvidenceCount: 25,
  },
  "native-zoom-gesture": {
    evidenceCount: 35,
    baseEvidencePresent: true,
    caseSpecificEvidenceCount: 29,
  },
  "human-visual-review": {
    evidenceCount: 32,
    baseEvidencePresent: true,
    caseSpecificEvidenceCount: 1,
  },
} as const;
const expectedManualNativeEvidenceCounts = {
  "native-pattern-generated-grid": 30,
  "native-pattern-downloaded-webp": 30,
  "native-excel-import": 32,
  "native-backup-import": 30,
  "native-export-share-sheets": 30,
  "native-runtime-responsiveness": 31,
  "native-zoom-gesture": 30,
  "human-visual-review": 29,
} as const;
const expectedNativeManualExecutionQueueCaseMatrix = {
  "native-pattern-generated-grid": {
    category: "native-pattern-import",
    requiredEvidenceCount: 4,
    draftEvidenceCount: 21,
    presentEvidenceCount: 1,
    missingEvidenceCount: 20,
    missingRequiredEvidenceCount: 4,
    missingRequiredStepCount: 4,
    missingExpectedResultCount: 4,
    missingRequiredOutcomeNoteCount: 4,
    captureCommandCount: 2,
    captureManifestCommandCount: 2,
    captureManifestReadyCommandCount: 0,
    captureManifestNotReadyCommandCount: 2,
    captureManifestExpectedArtifactCount: 14,
    captureManifestPresentArtifactCount: 0,
    captureManifestMissingArtifactCount: 14,
  },
  "native-pattern-downloaded-webp": {
    category: "native-pattern-import",
    requiredEvidenceCount: 5,
    draftEvidenceCount: 21,
    presentEvidenceCount: 1,
    missingEvidenceCount: 20,
    missingRequiredEvidenceCount: 5,
    missingRequiredStepCount: 4,
    missingExpectedResultCount: 3,
    missingRequiredOutcomeNoteCount: 4,
    captureCommandCount: 2,
    captureManifestCommandCount: 2,
    captureManifestReadyCommandCount: 0,
    captureManifestNotReadyCommandCount: 2,
    captureManifestExpectedArtifactCount: 14,
    captureManifestPresentArtifactCount: 0,
    captureManifestMissingArtifactCount: 14,
  },
  "native-excel-import": {
    category: "native-inventory-import",
    requiredEvidenceCount: 6,
    draftEvidenceCount: 35,
    presentEvidenceCount: 1,
    missingEvidenceCount: 34,
    missingRequiredEvidenceCount: 6,
    missingRequiredStepCount: 8,
    missingExpectedResultCount: 6,
    missingRequiredOutcomeNoteCount: 7,
    captureCommandCount: 4,
    captureManifestCommandCount: 4,
    captureManifestReadyCommandCount: 0,
    captureManifestNotReadyCommandCount: 4,
    captureManifestExpectedArtifactCount: 28,
    captureManifestPresentArtifactCount: 0,
    captureManifestMissingArtifactCount: 28,
  },
  "native-backup-import": {
    category: "native-backup",
    requiredEvidenceCount: 11,
    draftEvidenceCount: 70,
    presentEvidenceCount: 1,
    missingEvidenceCount: 69,
    missingRequiredEvidenceCount: 11,
    missingRequiredStepCount: 12,
    missingExpectedResultCount: 12,
    missingRequiredOutcomeNoteCount: 14,
    captureCommandCount: 9,
    captureManifestCommandCount: 9,
    captureManifestReadyCommandCount: 0,
    captureManifestNotReadyCommandCount: 9,
    captureManifestExpectedArtifactCount: 63,
    captureManifestPresentArtifactCount: 0,
    captureManifestMissingArtifactCount: 63,
  },
  "native-export-share-sheets": {
    category: "native-export",
    requiredEvidenceCount: 6,
    draftEvidenceCount: 35,
    presentEvidenceCount: 1,
    missingEvidenceCount: 34,
    missingRequiredEvidenceCount: 6,
    missingRequiredStepCount: 5,
    missingExpectedResultCount: 3,
    missingRequiredOutcomeNoteCount: 5,
    captureCommandCount: 4,
    captureManifestCommandCount: 4,
    captureManifestReadyCommandCount: 0,
    captureManifestNotReadyCommandCount: 4,
    captureManifestExpectedArtifactCount: 28,
    captureManifestPresentArtifactCount: 0,
    captureManifestMissingArtifactCount: 28,
  },
  "native-runtime-responsiveness": {
    category: "native-responsiveness",
    requiredEvidenceCount: 8,
    draftEvidenceCount: 31,
    presentEvidenceCount: 1,
    missingEvidenceCount: 30,
    missingRequiredEvidenceCount: 8,
    missingRequiredStepCount: 4,
    missingExpectedResultCount: 4,
    missingRequiredOutcomeNoteCount: 3,
    captureCommandCount: 3,
    captureManifestCommandCount: 3,
    captureManifestReadyCommandCount: 0,
    captureManifestNotReadyCommandCount: 3,
    captureManifestExpectedArtifactCount: 24,
    captureManifestPresentArtifactCount: 0,
    captureManifestMissingArtifactCount: 24,
  },
  "native-zoom-gesture": {
    category: "native-gesture",
    requiredEvidenceCount: 6,
    draftEvidenceCount: 35,
    presentEvidenceCount: 1,
    missingEvidenceCount: 34,
    missingRequiredEvidenceCount: 6,
    missingRequiredStepCount: 5,
    missingExpectedResultCount: 3,
    missingRequiredOutcomeNoteCount: 4,
    captureCommandCount: 4,
    captureManifestCommandCount: 4,
    captureManifestReadyCommandCount: 0,
    captureManifestNotReadyCommandCount: 4,
    captureManifestExpectedArtifactCount: 28,
    captureManifestPresentArtifactCount: 0,
    captureManifestMissingArtifactCount: 28,
  },
  "human-visual-review": {
    category: "manual-visual-review",
    requiredEvidenceCount: 8,
    draftEvidenceCount: 32,
    presentEvidenceCount: 3,
    missingEvidenceCount: 29,
    missingRequiredEvidenceCount: 8,
    missingRequiredStepCount: 4,
    missingExpectedResultCount: 3,
    missingRequiredOutcomeNoteCount: 3,
    captureCommandCount: 3,
    captureManifestCommandCount: 3,
    captureManifestReadyCommandCount: 0,
    captureManifestNotReadyCommandCount: 3,
    captureManifestExpectedArtifactCount: 23,
    captureManifestPresentArtifactCount: 0,
    captureManifestMissingArtifactCount: 23,
  },
} as const;
const expectedNativeManualExecutionQueueTotals = Object.values(expectedNativeManualExecutionQueueCaseMatrix).reduce(
  (totals, matrix) => ({
    caseCount: totals.caseCount + 1,
    missingEvidence: totals.missingEvidence + matrix.missingEvidenceCount,
    missingRequiredEvidence: totals.missingRequiredEvidence + matrix.missingRequiredEvidenceCount,
    missingRequiredSteps: totals.missingRequiredSteps + matrix.missingRequiredStepCount,
    missingExpectedResults: totals.missingExpectedResults + matrix.missingExpectedResultCount,
    missingRequiredOutcomeNotes: totals.missingRequiredOutcomeNotes + matrix.missingRequiredOutcomeNoteCount,
    captureCommandCount: totals.captureCommandCount + matrix.captureCommandCount,
    nextActionCount: totals.nextActionCount + 1,
    captureManifestCommandCount: totals.captureManifestCommandCount + matrix.captureManifestCommandCount,
    captureManifestReadyCommandCount: totals.captureManifestReadyCommandCount + matrix.captureManifestReadyCommandCount,
    captureManifestNotReadyCommandCount: totals.captureManifestNotReadyCommandCount + matrix.captureManifestNotReadyCommandCount,
    captureManifestExpectedArtifactCount: totals.captureManifestExpectedArtifactCount + matrix.captureManifestExpectedArtifactCount,
    captureManifestPresentArtifactCount: totals.captureManifestPresentArtifactCount + matrix.captureManifestPresentArtifactCount,
    captureManifestMissingArtifactCount: totals.captureManifestMissingArtifactCount + matrix.captureManifestMissingArtifactCount,
  }),
  {
    caseCount: 0,
    missingEvidence: 0,
    missingRequiredEvidence: 0,
    missingRequiredSteps: 0,
    missingExpectedResults: 0,
    missingRequiredOutcomeNotes: 0,
    captureCommandCount: 0,
    nextActionCount: 0,
    captureManifestCommandCount: 0,
    captureManifestReadyCommandCount: 0,
    captureManifestNotReadyCommandCount: 0,
    captureManifestExpectedArtifactCount: 0,
    captureManifestPresentArtifactCount: 0,
    captureManifestMissingArtifactCount: 0,
  },
);
const expectedNativeManualResultCandidateInitDisallowedTargets = [
  {
    id: "reject-live-target",
    candidate: "docs/test-cases/manual-native-results.json",
    exitCode: 1,
  },
  {
    id: "reject-template-target",
    candidate: "docs/test-cases/manual-native-results.template.json",
    exitCode: 1,
  },
  {
    id: "reject-draft-target",
    candidate: "docs/test-cases/manual-native-results.device-draft.json",
    exitCode: 1,
  },
  {
    id: "reject-skeleton-target",
    candidate: "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
    exitCode: 1,
  },
] as const;
const expectedNativeDraftOutcomePromptPatterns: Record<(typeof expectedNativeDeviceCaseIds)[number], RegExp[]> = {
  "native-pattern-generated-grid": [/grid-color-count/i, /F2=40/, /B2=30/, /C5=15/, /busy state/i, /responsiveness/i],
  "native-pattern-downloaded-webp": [/WebP/, /picker/i, /success or failure/i, /no silent hang/i, /responsiveness/i],
  "native-excel-import": [
    /target inventory/i,
    /completion notice/i,
    /F2\s*\+11/,
    /B2\s*\+4/,
    /C5\s*-2/,
    /missing/i,
    /zero/i,
    /fractional/i,
    /B2\s*\+6/,
    /empty Excel/i,
    /DocumentPicker/i,
    /busy/i,
    /responsiveness/i,
  ],
  "native-backup-import": [
    /target account/i,
    /completion notice/i,
    /inventory or pattern/i,
    /isolated/i,
    /missing-pattern-image/i,
    /pattern detail/i,
    /zoom/i,
    /dirty backup/i,
    /filtered/i,
    /valid dirty backup pattern/i,
    /invalid non-ZIP backup/i,
    /corrupt-manifest backup/i,
    /missing-manifest backup/i,
    /incompatible-version backup/i,
    /incomplete backup/i,
    /unchanged/i,
  ],
  "native-export-share-sheets": [
    /inventory export/i,
    /backup export/i,
    /pattern export/i,
    /inventory export native share sheet/i,
    /backup export native share sheet/i,
    /pattern export native share sheet/i,
    /completion notice/i,
  ],
  "native-runtime-responsiveness": [/recognition/i, /backup import/i, /backup export/i, /busy state/i, /disabled/i, /delay|duration/i],
  "native-zoom-gesture": [/pinch zoom/i, /drag/i, /close control/i, /clipping or overlap/i],
  "human-visual-review": [/reviewer identity/i, /review date/i, /saved Web screenshots/i, /native inventory/i, /pattern detail/i, /account\/export/i, /clipping/i, /long-action state clarity/i],
};
const expectedVisualReviewScreenLabels = ["inventory", "pattern-detail", "account-export"] as const;
const expectedGeneratedGridEvidenceLabels = [
  "busy",
  "detail",
] as const;
const expectedDownloadedWebpEvidenceLabels = [
  "picker",
  "result",
] as const;
const expectedExcelImportEvidenceLabels = [
  "before",
  "after-main",
  "filtered-rows",
  "empty-failure",
] as const;
const expectedBackupImportEvidenceLabels = [
  "before",
  "after",
  "missing-image-warning",
  "dirty-sanitized",
  "invalid-nonzip",
  "corrupt-manifest",
  "missing-manifest",
  "incompatible-version",
  "incomplete-failure",
] as const;
const expectedExportShareSheetEvidenceLabels = [
  "inventory-share-sheet",
  "backup-share-sheet",
  "pattern-share-sheet",
  "completion",
] as const;
const expectedZoomGestureEvidenceLabels = [
  "viewer-open",
  "pinch-zoomed",
  "dragged-zoomed",
  "viewer-closed",
] as const;
const expectedNativeReadinessSourceSnapshotFiles = [
  "scripts/verify-native-readiness.ts",
  "package.json",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/android-emulator-probe-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-manual-result-candidate-init-report.json",
  "docs/test-cases/native-manual-result-entry-checklist-report.json",
] as const;
const expectedAndroidEmulatorProbeSourceSnapshotFiles = [
  "scripts/verify-android-emulator-probe.ts",
  "package.json",
] as const;
const expectedCompletionNoticeEvidence = [
  {
    id: "inventory-edit",
    action: "single, COCO-only, negative, and batch inventory edits",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "visible completion notice after inventory edit",
    reportCount: 2,
  },
  {
    id: "invalid-single-inventory-edit",
    action: "invalid single inventory edit",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "invalid single inventory edit shows failure notice and preserves inventory",
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
  },
  {
    id: "invalid-single-inventory-edit-input-preservation",
    action: "invalid single inventory edit input preservation",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "invalid single inventory edit preserves editable input without entering save busy state",
    reportCount: 2,
  },
  {
    id: "fractional-single-inventory-edit",
    action: "fractional single inventory edit",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "fractional single inventory amount is rejected without changing inventory",
    reportCount: 2,
  },
  {
    id: "fractional-batch-inventory-edit",
    action: "fractional batch inventory edit",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "fractional and zero batch row amounts are ignored without changing inventory",
    reportCount: 2,
  },
  {
    id: "invalid-batch-inventory-edit",
    action: "invalid batch inventory edit",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "invalid batch inventory edit shows actionable failure notice and preserves inventory",
    reportCount: 2,
  },
  {
    id: "invalid-batch-inventory-edit-input-preservation",
    action: "invalid batch inventory edit input preservation",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "invalid batch inventory edit preserves editable input without entering save busy state",
    reportCount: 2,
  },
  {
    id: "account-management",
    action: "account rename and delete",
    reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
    checkedItem: "visible completion notices after account rename and delete",
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
  },
  {
    id: "account-rename-clear-after-failure",
    action: "account rename input clear after failure",
    reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
    checkedItems: [
      "account rename name input can be cleared after save failure",
      "blank account rename keeps save action disabled with a reason label",
    ],
    reportCount: 2,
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
    reportCount: 2,
  },
  {
    id: "excel-import",
    action: "Excel inventory import",
    reports: ["desktop-excel-import-report.json", "mobile-excel-import-report.json"],
    checkedItem: "visible completion notice after Excel import",
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
  },
  {
    id: "pattern-actions",
    action: "pattern deduct, rollback, force deduct, export, and delete",
    reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
    checkedItem: "visible completion notices after pattern actions",
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
  },
  {
    id: "failed-pattern-rerun-recovery",
    action: "failed pattern re-recognition recovery",
    reports: ["desktop-failed-pattern-rerun-report.json", "mobile-failed-pattern-rerun-report.json"],
    checkedItems: [
      "failed pattern shows the recognition failure reason in the pattern card",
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
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
  },
  {
    id: "backup-import",
    action: "full backup import",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItem: "visible completion notice after backup import",
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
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
    reportCount: 2,
  },
  {
    id: "invalid-backup-import",
    action: "invalid full backup import",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItems: [
      "invalid backup import shows friendly failure notice and preserves account data",
      "invalid backup imports preserve active account data snapshot",
    ],
    reportCount: 2,
  },
  {
    id: "corrupt-backup-manifest-import",
    action: "backup import with corrupt manifest JSON",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItems: [
      "corrupt backup manifest shows friendly failure notice and preserves account data",
      "invalid backup imports preserve active account data snapshot",
    ],
    reportCount: 2,
  },
  {
    id: "missing-backup-manifest-import",
    action: "backup import with missing manifest",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItems: [
      "missing backup manifest shows failure notice and preserves account data",
      "invalid backup imports preserve active account data snapshot",
    ],
    reportCount: 2,
  },
  {
    id: "incompatible-backup-import",
    action: "backup import with incompatible manifest",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItems: [
      "incompatible backup manifest shows failure notice and preserves account data",
      "invalid backup imports preserve active account data snapshot",
    ],
    reportCount: 2,
  },
  {
    id: "incomplete-backup-import",
    action: "backup import with incomplete manifest data",
    reports: ["desktop-backup-import-report.json", "mobile-backup-import-report.json"],
    checkedItems: [
      "incomplete backup manifest shows failure notice and preserves account data",
      "invalid backup imports preserve active account data snapshot",
    ],
    reportCount: 2,
  },
];
const expectedBusyProtectedActionEvidence = [
  {
    id: "excel-import",
    action: "Excel inventory import",
    busyLabels: ["选择 Excel", "解析 Excel", "保存库存"],
    disabledControl: "从 Excel 导入增删记录",
    completionFeedback: "Excel 已导入",
    sourceCheckCount: 37,
  },
  {
    id: "pattern-import",
    action: "pattern image selection, preparation, and recognition",
    busyLabels: ["选择图纸", "准备图纸", "识别图纸"],
    disabledControl: "选择图片并识别",
    completionFeedback: "识别成功",
    sourceCheckCount: 29,
  },
  {
    id: "inventory-export",
    action: "inventory Excel export",
    busyLabels: ["导出库存", "生成库存表", "准备库存文件", "保存库存文件", "分享库存文件"],
    disabledControl: "导出库存 Excel",
    completionFeedback: "导出库存 Excel 完成",
    sourceCheckCount: 17,
  },
  {
    id: "inventory-mutating-actions",
    action: "single and batch inventory edits",
    busyLabels: ["保存库存", "选择 Excel", "选择备份", "选择图纸", "识别图纸"],
    disabledControl: "批量应用",
    completionFeedback: "库存已更新",
    sourceCheckCount: 129,
  },
  {
    id: "backup-export",
    action: "full account backup export",
    busyLabels: ["导出数据", "打包备份", "准备备份文件", "保存备份", "分享备份"],
    disabledControl: "导出完整数据备份",
    completionFeedback: "导出完整数据备份完成",
    sourceCheckCount: 21,
  },
  {
    id: "backup-import",
    action: "full account backup import",
    busyLabels: ["选择备份", "解析备份", "还原图纸", "保存数据"],
    disabledControl: "导入完整数据到当前账号",
    completionFeedback: "数据已导入",
    sourceCheckCount: 26,
  },
  {
    id: "pattern-export",
    action: "pattern workbook export",
    busyLabels: ["导出图纸", "生成图纸表", "准备图纸文件", "保存图纸文件", "分享图纸文件"],
    disabledControl: "accessibilityLabel={`${pattern.name} 导出`}",
    completionFeedback: "导出图纸 Excel 完成",
    sourceCheckCount: 14,
  },
  {
    id: "pattern-mutating-actions",
    action: "pattern deduct, rollback, and delete",
    busyLabels: ["准备明细", "准备扣减", "保存图纸", "选择 Excel", "选择备份", "选择图纸", "识别图纸"],
    disabledControl: "accessibilityLabel={`${pattern.name} 删除`}",
    completionFeedback: "图纸已删除",
    sourceCheckCount: 217,
  },
  {
    id: "account-mutating-actions",
    action: "account switch, rename, delete, and create",
    busyLabels: ["保存账号", "整理账号", "选择 Excel", "选择备份", "选择图纸", "识别图纸"],
    disabledControl: "创建并切换",
    completionFeedback: "账号已创建",
    sourceCheckCount: 124,
  },
];
const expectedBusyInteractionReportEvidence = [
  {
    id: "web-file-picker-busy-states",
    action: "Excel, backup, and pattern file-picker flows expose busy states before fixture selection completes",
    reports: ["desktop-busy-interactions-report.json", "mobile-busy-interactions-report.json"],
    checkedItems: [
      "Excel import shows busy live region before file selection completes",
      "single inventory save shows busy live region before local persistence completes",
      "busy live region is exposed as a progressbar",
      "busy live region includes a visible progress indicator",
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
    reportCount: 2,
  },
];
const expectedPersistenceReportEvidence = [
  {
    id: "web-reload-persistence-account-isolation",
    action: "Startup load failure recovers to an editable default account before inventory edits, created accounts, and imported patterns survive reload without leaking between accounts",
    reports: ["desktop-persistence-report.json", "mobile-persistence-report.json"],
    checkedItems: [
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
    reportCount: 2,
  },
];
const expectedTransientResetReportEvidence = [
  {
    id: "account-switch-transient-input-reset",
    action: "Account switching clears edit inputs and resets inventory and pattern filters before editing the next account",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItems: [
      "reselecting the active account preserves transient inventory inputs",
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
    ],
    reportCount: 2,
  },
];
const expectedAccessibilityStateEvidence = [
  {
    id: "startup-loading-live-region",
    requirement: "startup loading state is announced as progress feedback before local inventory is ready",
    sourceCheckCount: 5,
  },
  {
    id: "busy-live-region",
    requirement: "busy state is announced with visible progress feedback while long actions are running",
    sourceCheckCount: 9,
  },
  {
    id: "windowed-list-busy-action-labels",
    requirement: "windowed inventory, pattern, pattern-detail, and account list controls replace static paging text with visible busy text while global actions are running",
    sourceCheckCount: 17,
  },
  {
    id: "notice-live-region",
    requirement: "operation notices are announced and dismissible",
    sourceCheckCount: 8,
  },
  {
    id: "color-suggestion-menu",
    requirement: "color suggestion menus remain tappable without a full-screen modal intercepting later controls",
    sourceCheckCount: 17,
  },
  {
    id: "input-purpose-labels",
    requirement: "form inputs expose stable labels that describe their exact purpose instead of relying only on placeholders",
    sourceCheckCount: 11,
  },
  {
    id: "inventory-filter-labels",
    requirement: "inventory filter controls expose natural action labels without repeated wording",
    sourceCheckCount: 7,
  },
  {
    id: "pattern-filter-labels",
    requirement: "pattern filter controls expose natural action labels without repeated wording",
    sourceCheckCount: 8,
  },
  {
    id: "query-result-live-region",
    requirement: "query result changes are exposed through a named polite live region",
    sourceCheckCount: 5,
  },
];
const expectedFileTaskResponsivenessEvidence = [
  {
    id: "excel-parse",
    operation: "Excel import parses workbook rows through a yielding responsive parser after busy UI is visible",
    sourceFile: "src/lib/files.ts",
    sourceCheckCount: 5,
  },
  {
    id: "browser-download",
    operation: "browser export base64 conversion yields during large downloads",
    sourceFile: "src/lib/files.ts",
    sourceCheckCount: 3,
  },
  {
    id: "workbook-export",
    operation: "inventory and pattern workbook exports build rows in yielding responsive helpers",
    sourceFile: "src/lib/files.ts",
    sourceCheckCount: 10,
  },
  {
    id: "backup-zip",
    operation: "backup zip creation and parsing yield between heavy zip steps",
    sourceFile: "src/lib/files.ts",
    sourceCheckCount: 9,
  },
  {
    id: "backup-restore",
    operation: "backup import sanitizes rows and restores pattern images sequentially with UI yields",
    sourceFile: "App.tsx",
    sourceCheckCount: 9,
  },
  {
    id: "backup-sanitize",
    operation: "backup import cleans large inventory and pattern lists through a yielding responsive sanitizer",
    sourceFile: "src/lib/files.ts",
    sourceCheckCount: 8,
  },
  {
    id: "inventory-delta-apply",
    operation: "inventory edits, pattern deducts, rollbacks, and backup saves apply large delta lists through yielding responsive inventory helpers",
    sourceFile: "src/lib/inventory.ts",
    sourceCheckCount: 12,
  },
  {
    id: "pattern-list-update",
    operation: "pattern recognition, deduct, rollback, and delete saves update large pattern lists through yielding responsive helpers",
    sourceFile: "App.tsx",
    sourceCheckCount: 10,
  },
  {
    id: "backup-import-merge",
    operation: "backup import save preparation builds inventory deltas, merged pattern lists, and summary totals through yielding helpers",
    sourceFile: "App.tsx",
    sourceCheckCount: 11,
  },
  {
    id: "backup-export-summary",
    operation: "backup export completion totals are summarized after busy state through yielding helpers",
    sourceFile: "App.tsx",
    sourceCheckCount: 6,
  },
  {
    id: "startup-state-normalize",
    operation: "startup load normalizes large saved account, inventory, and pattern lists through yielding responsive helpers",
    sourceFile: "src/lib/storage.ts",
    sourceCheckCount: 8,
  },
];
const expectedLowStockTargetValidationEvidence = [
  {
    id: "low-stock-target-validation",
    requirement: "fractional or invalid low-stock replenishment target input shows an inline default-value hint",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "fractional low stock replenishment target shows default-value hint",
    sourceCheckCount: 18,
    reportCount: 2,
  },
  {
    id: "low-stock-threshold-copy",
    requirement: "threshold colors that already meet the replenishment target keep the replenishment action visible but disabled with no zero-replenishment copy",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "low stock warning keeps replenishment action visible and disabled when every threshold color is already at target",
    sourceCheckCount: 22,
    reportCount: 2,
  },
  {
    id: "account-low-stock-summary-copy",
    requirement: "account cards show target-reached low-stock summaries without zero-replenishment copy",
    reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
    checkedItem: "account list shows target-reached low-stock accounts without zero replenishment copy",
    sourceCheckCount: 8,
    reportCount: 2,
  },
  {
    id: "data-summary-copy",
    requirement: "data import/export summary cards render precomputed account, inventory, pattern, low-stock, and import-target copy",
    reports: [
      "desktop-report.json",
      "mobile-report.json",
      "desktop-backup-import-report.json",
      "mobile-backup-import-report.json",
    ],
    checkedItem:
      "data screen shows current export and import target account summary | data screen shows current account pattern readiness summary | data screen shows current account low-stock summary | data screen shows current export and import target account summary | data screen shows current account pattern readiness summary | data screen shows current account low-stock summary | data screen explains the active backup import target before file selection | data screen explains the active backup import target before file selection",
    sourceCheckCount: 17,
    absentSourceCheckCount: 5,
    reportCount: 4,
  },
  {
    id: "account-search-match-summary",
    requirement: "account search result cards explain whether the match came from the account name, inventory color, or pattern",
    reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
    checkedItem: "account search result cards show the matched account, inventory, or pattern source",
    sourceCheckCount: 11,
    reportCount: 2,
  },
  {
    id: "account-delete-guard-copy",
    requirement: "last remaining account delete controls explain why deletion is disabled",
    reports: ["desktop-account-management-report.json", "mobile-account-management-report.json"],
    checkedItem: "last remaining account delete explains why it is disabled and labels the retained account",
    sourceCheckCount: 3,
    reportCount: 2,
  },
  {
    id: "inventory-search-match-summary",
    requirement: "inventory search result swatches explain whether the match came from the MARD or COCO code",
    reports: ["desktop-direct-actions-report.json", "mobile-direct-actions-report.json"],
    checkedItem: "inventory search result swatches show the matched MARD or COCO source",
    sourceCheckCount: 14,
    reportCount: 2,
  },
  {
    id: "pattern-search-match-summary",
    requirement: "pattern search result cards explain whether the match came from the pattern name or a recognized color",
    reports: ["desktop-pattern-actions-report.json", "mobile-pattern-actions-report.json"],
    checkedItem: "pattern search result cards show the matched pattern name or color source",
    sourceCheckCount: 12,
    reportCount: 2,
  },
];
const expectedFeatureEntryEvidence = [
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
      "inventory list search can be cleared",
      "batch palette shortcut clears stale shared amount",
      "batch palette shortcut closes pending color suggestions",
      "batch palette shortcut notice summarizes inserted rows",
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
      "inventory swatch labels include current counts",
      "missing single inventory amount shows failure notice and preserves inventory",
      "invalid single inventory edit preserves editable input without entering save busy state",
      "invalid batch inventory edit preserves editable input without entering save busy state",
      "reselecting the active account preserves transient inventory inputs",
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
    ],
    screenshotCount: 2,
    reportCount: 4,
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
      "account search can be cleared",
      "blank account creation keeps create action disabled with a reason label",
      "duplicate account creation shows failure notice and preserves account list",
      "duplicate account rename shows failure notice and preserves account name",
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
      "account rename cancel button is disabled while local persistence is pending",
      "account rename name input is disabled during account rename save",
      "account rename clear button is disabled while local persistence is pending",
      "account rename clear button explains save busy state",
      "account search input is disabled during account save",
      "account search controls explain global busy state during account save",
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
      "account delete cancel button is disabled while local persistence is pending",
      "visible completion notices after account rename and delete",
    ],
    screenshotCount: 4,
    reportCount: 4,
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
      "query result shows low-stock status",
      "query result shows target-reached status without zero replenishment copy",
      "query result updates in a named live region",
      "query result shows related pattern demand",
      "query result shows selected color pattern demand and sufficiency",
      "query result shows when no active pattern needs the color",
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
    screenshotCount: 4,
    reportCount: 4,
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
      "pattern list search can be cleared",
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
    screenshotCount: 4,
    reportCount: 8,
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
      "inventory export completion summarizes exported colors and bead totals",
      "inventory export download failure shows error notice and clears busy state",
      "inventory export button recovers after download failure",
      "inventory export succeeds after download failure retry",
      "full backup download through UI",
      "full backup downloaded content contains account, inventory, pattern, and image",
      "full backup export completion summarizes inventory and pattern totals",
      "full backup export download failure shows error notice and clears busy state",
      "full backup export button recovers after download failure",
      "full backup export succeeds after download failure retry",
      "pattern workbook downloaded content matches selected pattern beads",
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
      "backup import completion summarizes imported inventory and pattern totals",
      "backup import completion names target account and merged totals",
      "backup import save failure restores account data and clears busy state",
      "backup import button recovers after save failure",
      "backup import succeeds after save failure retry",
      "backup import with missing pattern image keeps pattern, reports image recovery warning, and labels unavailable image actions",
      "dirty backup import sanitizes fractional, negative, and unknown inventory rows",
      "dirty backup import filters invalid pattern beads and empty patterns",
      "source account remains isolated after importing into the backup account",
    ],
    screenshotCount: 4,
    reportCount: 8,
  },
];
const expectedInteractionFeedbackContractIds = [
  "startup-load-failure-feedback",
  "busy-runner-contract",
  "windowed-list-busy-label-feedback",
  "notice-dismiss-feedback",
  "modal-close-busy-guards",
  "file-picker-cancel-feedback",
  "inventory-feedback",
  "excel-import-feedback",
  "pattern-import-feedback",
  "account-backup-feedback",
  "export-and-pattern-action-feedback",
] as const;
const expectedInteractionFeedbackContractEvidence = [
  {
    id: "startup-load-failure-feedback",
    sourceCheckCount: 22,
    reportEvidenceCount: 1,
    reportCount: 2,
    checkedItemCount: 7,
  },
  {
    id: "busy-runner-contract",
    sourceCheckCount: 161,
    reportEvidenceCount: 1,
    reportCount: 2,
    checkedItemCount: 7,
  },
  {
    id: "windowed-list-busy-label-feedback",
    sourceCheckCount: 22,
    reportEvidenceCount: 1,
    reportCount: 2,
    checkedItemCount: 1,
  },
  {
    id: "notice-dismiss-feedback",
    sourceCheckCount: 13,
    reportEvidenceCount: 2,
    reportCount: 4,
    checkedItemCount: 3,
  },
  {
    id: "modal-close-busy-guards",
    sourceCheckCount: 12,
    reportEvidenceCount: 2,
    reportCount: 4,
    checkedItemCount: 20,
  },
  {
    id: "file-picker-cancel-feedback",
    sourceCheckCount: 12,
    reportEvidenceCount: 1,
    reportCount: 2,
    checkedItemCount: 7,
  },
  {
    id: "inventory-feedback",
    sourceCheckCount: 88,
    reportEvidenceCount: 2,
    reportCount: 4,
    checkedItemCount: 58,
  },
  {
    id: "excel-import-feedback",
    sourceCheckCount: 22,
    reportEvidenceCount: 2,
    reportCount: 4,
    checkedItemCount: 11,
  },
  {
    id: "pattern-import-feedback",
    sourceCheckCount: 35,
    reportEvidenceCount: 3,
    reportCount: 6,
    checkedItemCount: 36,
  },
  {
    id: "account-backup-feedback",
    sourceCheckCount: 46,
    reportEvidenceCount: 3,
    reportCount: 6,
    checkedItemCount: 32,
  },
  {
    id: "export-and-pattern-action-feedback",
    sourceCheckCount: 171,
    reportEvidenceCount: 4,
    reportCount: 8,
    checkedItemCount: 119,
  },
] as const;
const expectedLongActionEntryPointIds = [
  "single-inventory-apply",
  "batch-inventory-apply",
  "batch-palette-fill",
  "low-stock-replenishment-fill",
  "data-overview-low-stock-fill",
  "account-card-low-stock-fill",
  "excel-import",
  "pattern-import",
  "filtered-pattern-shortage-fill",
  "pattern-detail-open",
  "pattern-deduct-entry",
  "pattern-shortage-fill",
  "pattern-rerun-recognition",
  "pattern-rollback",
  "pattern-export",
  "pattern-delete-entry",
  "pattern-delete-confirm",
  "inventory-export",
  "backup-export",
  "backup-import",
  "account-create",
  "account-switch",
  "account-rename-save",
  "account-delete-confirm",
] as const;
const expectedLongActionEntryPointEvidence = [
  { id: "single-inventory-apply", label: "应用单色库存", sourceCheckCount: 6, reportEvidenceCount: 2, reportCount: 4, checkedItemCount: 4 },
  { id: "batch-inventory-apply", label: "应用批量库存", sourceCheckCount: 7, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 2 },
  { id: "batch-palette-fill", label: "填入常用色卡到批量输入", sourceCheckCount: 10, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 2 },
  { id: "low-stock-replenishment-fill", label: "填入低库存补货到批量输入", sourceCheckCount: 10, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 4 },
  {
    id: "data-overview-low-stock-fill",
    label: "从数据概览填入低库存补货到批量输入",
    sourceCheckCount: 8,
    reportEvidenceCount: 2,
    reportCount: 4,
    checkedItemCount: 4,
  },
  {
    id: "account-card-low-stock-fill",
    label: "从账号卡片填入低库存补货到批量输入",
    sourceCheckCount: 12,
    reportEvidenceCount: 1,
    reportCount: 2,
    checkedItemCount: 3,
  },
  { id: "excel-import", label: "导入 Excel 库存增删记录", sourceCheckCount: 8, reportEvidenceCount: 2, reportCount: 4, checkedItemCount: 3 },
  { id: "pattern-import", label: "选择图纸图片并识别", sourceCheckCount: 8, reportEvidenceCount: 2, reportCount: 4, checkedItemCount: 3 },
  {
    id: "filtered-pattern-shortage-fill",
    label: "填入当前筛选图纸合并缺口到批量输入",
    sourceCheckCount: 12,
    reportEvidenceCount: 1,
    reportCount: 2,
    checkedItemCount: 4,
  },
  { id: "pattern-detail-open", label: "打开图纸明细", sourceCheckCount: 7, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 3 },
  { id: "pattern-deduct-entry", label: "图纸扣减入口", sourceCheckCount: 19, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 6 },
  { id: "pattern-shortage-fill", label: "填入图纸缺口到批量输入", sourceCheckCount: 8, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 4 },
  { id: "pattern-rerun-recognition", label: "图纸重新识别", sourceCheckCount: 14, reportEvidenceCount: 2, reportCount: 4, checkedItemCount: 22 },
  { id: "pattern-rollback", label: "图纸回退", sourceCheckCount: 13, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 8 },
  { id: "pattern-export", label: "图纸导出", sourceCheckCount: 7, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 2 },
  { id: "pattern-delete-entry", label: "图纸删除入口", sourceCheckCount: 6, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 2 },
  { id: "pattern-delete-confirm", label: "确认删除图纸", sourceCheckCount: 10, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 6 },
  { id: "inventory-export", label: "导出当前账号库存 Excel", sourceCheckCount: 10, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 2 },
  { id: "backup-export", label: "导出当前账号完整数据备份", sourceCheckCount: 10, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 2 },
  { id: "backup-import", label: "导入完整数据备份到当前账号", sourceCheckCount: 11, reportEvidenceCount: 2, reportCount: 4, checkedItemCount: 3 },
  { id: "account-create", label: "创建账号并切换", sourceCheckCount: 7, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 3 },
  { id: "account-switch", label: "切换账号", sourceCheckCount: 6, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 5 },
  { id: "account-rename-save", label: "保存重命名账号", sourceCheckCount: 7, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 6 },
  { id: "account-delete-confirm", label: "确认删除账号", sourceCheckCount: 10, reportEvidenceCount: 1, reportCount: 2, checkedItemCount: 7 },
] as const;

const requiredFiles = [
  "App.tsx",
  "package.json",
  "scripts/verify-completion-audit.ts",
  "src/lib/patternRecognition.ts",
  "src/lib/files.ts",
  "tests/web-ui.spec.ts",
  "scripts/verify-core.ts",
  "scripts/verify-recognition-responsiveness.ts",
  "scripts/verify-pattern-summary-performance.ts",
  "scripts/verify-inventory-summary-performance.ts",
  "scripts/verify-account-summary-performance.ts",
  "scripts/verify-local-audit.ts",
  "scripts/verify-qa-tooling.ts",
  "scripts/verify-web-ui-run.ts",
  "scripts/verify-ui-artifacts.ts",
  "scripts/verify-web-visual-review.ts",
  "scripts/verify-interaction-feedback.ts",
  "scripts/verify-interactive-accessibility.ts",
  "scripts/verify-test-evidence-integrity.ts",
  "scripts/verify-disabled-state-consistency.ts",
  "scripts/verify-text-input-disabled-consistency.ts",
  "scripts/verify-design-system.ts",
  "scripts/verify-native-contracts.ts",
  "scripts/verify-native-readiness.ts",
  "scripts/verify-native-file-helpers.ts",
  "scripts/verify-native-bundles.ts",
  "scripts/verify-native-launch-attempt.ts",
  "scripts/verify-native-unblocker.ts",
  "scripts/verify-native-device-evidence.ts",
  "scripts/native-manual-prompts.ts",
  "scripts/stage-native-fixtures.ts",
  "scripts/prepare-native-app-launch.ts",
  "scripts/capture-native-case-evidence.ts",
  "scripts/verify-native-case-evidence-negative.ts",
  "scripts/verify-native-case-evidence-queue-preflight.ts",
  "scripts/verify-native-manual-runbook.ts",
  "scripts/verify-native-manual-handoff.ts",
  "scripts/verify-native-manual-evidence-gaps.ts",
  "scripts/verify-native-manual-execution-queue.ts",
  "scripts/verify-native-manual-capture-commands.ts",
  "scripts/verify-native-manual-execution-queue-negative.ts",
  "scripts/verify-native-manual-next-actions.ts",
  "scripts/verify-native-manual-result-entry-checklist.ts",
  "scripts/verify-native-manual-result-readiness.ts",
  "scripts/verify-native-manual-result-readiness-negative.ts",
  "scripts/generate-native-manual-result-draft.ts",
  "scripts/apply-native-manual-results.ts",
  "scripts/verify-native-manual-result-apply-negative.ts",
  "scripts/nativeManualCaptureProvenance.ts",
  "scripts/nativeManualMediaEvidence.ts",
  "scripts/verify-native-manual-clean-state.ts",
  "scripts/verify-native-direct-build-attempt.ts",
  "scripts/verify-android-emulator-probe.ts",
  "scripts/verify-manual-plan.ts",
  "scripts/verify-manual-plan-negative.ts",
  "docs/verification.md",
  "docs/test-cases/core-report.json",
  "docs/test-cases/recognition-responsiveness-report.json",
  "docs/test-cases/pattern-summary-performance-report.json",
  "docs/test-cases/inventory-summary-performance-report.json",
  "docs/test-cases/account-summary-performance-report.json",
  "docs/test-cases/local-audit-report.json",
  "docs/test-cases/qa-tooling-report.json",
  "docs/test-cases/web-ui-run-report.json",
  "docs/test-cases/ui-artifact-report.json",
  "docs/test-cases/visual-review-report.json",
  "docs/test-cases/web-visual-review.json",
  "docs/test-cases/web-visual-review-report.json",
  "docs/test-cases/interaction-feedback-report.json",
  "docs/test-cases/interactive-accessibility-report.json",
  "docs/test-cases/test-evidence-integrity-report.json",
  "docs/test-cases/disabled-state-consistency-report.json",
  "docs/test-cases/text-input-disabled-consistency-report.json",
  "docs/test-cases/design-system-report.json",
  "docs/test-cases/native-contract-report.json",
  "docs/test-cases/native-readiness-report.json",
  "docs/test-cases/native-file-helper-report.json",
  "docs/test-cases/native-bundle-report.json",
  "docs/test-cases/native-launch-attempt-report.json",
  "docs/test-cases/native-unblocker-report.json",
  "docs/test-cases/native-device-evidence-report.json",
  "docs/test-cases/native-fixture-staging-report.json",
  "docs/test-cases/native-app-launch-prep-report.json",
  "docs/test-cases/native-case-evidence-capture-report.json",
  "docs/test-cases/native-case-evidence-negative-report.json",
  "docs/test-cases/native-case-evidence-queue-preflight-report.json",
  "docs/test-cases/native-manual-runbook.md",
  "docs/test-cases/native-manual-runbook-report.json",
  "docs/test-cases/native-manual-handoff-report.json",
  "docs/test-cases/native-manual-evidence-gaps-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-manual-capture-commands-report.json",
  "docs/test-cases/native-manual-capture-commands.sh",
  "docs/test-cases/native-manual-execution-queue-negative-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-manual-result-entry-checklist-report.json",
  "docs/test-cases/native-manual-result-entry-checklist.md",
  "docs/test-cases/native-manual-result-readiness-report.json",
  "docs/test-cases/native-manual-result-readiness-negative-report.json",
  "docs/test-cases/manual-native-results.device-draft.json",
  "docs/test-cases/native-manual-result-draft-report.json",
  "docs/test-cases/native-manual-result-apply-report.json",
  "docs/test-cases/native-manual-result-apply-negative-report.json",
  "docs/test-cases/native-manual-clean-state-report.json",
  "docs/test-cases/native-direct-build-attempt-report.json",
  "docs/test-cases/android-emulator-probe-report.json",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-results.template.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/manual-native-plan-negative-report.json",
  "docs/test-cases/ui/desktop-real-pattern-import-report.json",
  "docs/test-cases/ui/mobile-real-pattern-import-report.json",
  "docs/test-cases/patterns/pixelbeads-cute-cat.webp",
  "docs/test-cases/patterns/pixelbeads-cute-cat.json",
];
const auditInputSnapshotFiles = Array.from(new Set(requiredFiles));

requiredFiles.forEach((relativePath) => {
  assert(fileExists(relativePath), `${relativePath} is missing`);
});

const appSource = readText("App.tsx");
const webTestSource = readText("tests/web-ui.spec.ts");
const verificationDoc = readText("docs/verification.md");
const packageJson = JSON.parse(readText("package.json")) as PackageJson;
const localAuditReport = JSON.parse(readText("docs/test-cases/local-audit-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  steps: Array<{
    id: string;
    command: string;
    passed: boolean;
    reusedExistingArtifacts?: boolean;
    env?: Record<string, string>;
    stdoutTail: string[];
    requiredArtifacts: string[];
    missingArtifacts: string[];
  }>;
  intentionallyExcluded: Array<{ command: string; reason: string }>;
  limitation: string;
};
const qaToolingReport = JSON.parse(readText("docs/test-cases/qa-tooling-report.json")) as QaToolingReport;
const coreReport = JSON.parse(readText("docs/test-cases/core-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  commands: string[];
  cases: {
    inventory: string[];
    files: string[];
    storage: string[];
    recognition: string[];
  };
  artifacts: {
    generatedGridPattern: string;
    generatedVariableCellGridPattern: string;
    generatedSingleColorGridPattern: string;
    generatedTwoColorLegendPattern: string;
    generatedExtendedPrefixLegendPattern: string;
    generatedLegendPriorityPattern: string;
    generatedIncompleteLegendPattern: string;
    generatedZeroCountLegendPattern: string;
  };
  inventoryResults: {
    acceptedDeltaCount: number;
    ignoredInvalidDelta: boolean;
    rejectedFractionalDelta: boolean;
    rejectedZeroDelta: boolean;
    ignoredAppliedZeroDelta: boolean;
    responsiveApplyMatches: boolean;
    afterInitialDeltas: Record<string, number>;
    afterUpdateDeltas: Record<string, number>;
    naturalMardSort: string[];
    lowStockTieBreakSort: string[];
    patternShortageSort: string[];
    shortage: Array<{ mard: string; coco: string; available: number; missing: number }>;
  };
  fileResults: {
    inventoryWorkbook: {
      rowCount: number;
      firstRow: { mard: string; coco: string; count: number };
    };
    patternWorkbook: {
      rowCount: number;
      rowOrder: string[];
      firstRow: { mard: string; coco: string; count: number; color: string };
      patternDeltaSortOrder: string[];
      responsiveForcedDeductMatches: boolean;
    };
    backup: {
      schema: string;
      version: number;
      accountName: string;
      inventoryCount: number;
      patternCount: number;
      patternImagePath: string;
      patternImagePresent: boolean;
    };
    backupErrors: {
      invalidZip: string;
      corruptManifest: string;
      missingManifest: string;
      incompatibleManifest: string;
      incompleteManifest: string;
    };
    merge: {
      inventoryCount: number;
      patternCount: number;
      sanitizedInventory: Array<{ mard: string; coco: string; count: number }>;
      sanitizedPatternCount: number;
      sanitizedPatternBeads: Array<{
        id: string;
        status: string;
        recognitionStatus: string;
        recognition: { method?: string; confidence: string; note: string };
        deductedDeltas: Array<{ mard: string; coco: string; delta: number }>;
        beads: Array<{ mard: string; coco: string; count: number }>;
      }>;
    };
  };
  storageResults: {
    activeAccountId: string;
    accountIds: string[];
    dataAccountIds: string[];
    responsiveMatchesSync: boolean;
    emptyAccountData: { inventory: unknown[]; patterns: unknown[] };
    keptInventory: Array<{ mard: string; coco: string; count: number }>;
    keptPatterns: Array<{
      id: string;
      status: string;
      recognitionStatus: string;
      recognition: { method?: string; confidence: string; note: string };
      deductedDeltas: Array<{ mard: string; coco: string; delta: number }>;
      beads: Array<{ mard: string; coco: string; count: number }>;
    }>;
  };
  recognitionResults: {
    grid: {
      beads: Array<{ mard: string; coco: string; count: number; colorHex: string }>;
      method: string;
      confidence: string;
      note: string;
    };
    variableCellGrid: {
      beads: Array<{ mard: string; coco: string; count: number; colorHex: string }>;
      method: string;
      confidence: string;
      note: string;
    };
    singleColorGrid: {
      beads: Array<{ mard: string; coco: string; count: number; colorHex: string }>;
      method: string;
      confidence: string;
      note: string;
    };
    twoColorLegend: {
      beads: Array<{ mard: string; coco: string; count: number; colorHex: string }>;
      method: string;
      confidence: string;
      note: string;
    };
    extendedPrefixLegend: {
      beads: Array<{ mard: string; coco: string; count: number; colorHex: string }>;
      method: string;
      confidence: string;
      note: string;
    };
    legendPriority: {
      beads: Array<{ mard: string; coco: string; count: number; colorHex: string }>;
      method: string;
      confidence: string;
      note: string;
    };
    incompleteLegend: {
      error: string;
    };
    zeroCountLegend: {
      error: string;
    };
  };
};
const recognitionResponsivenessReport = JSON.parse(readText("docs/test-cases/recognition-responsiveness-report.json")) as {
  passed: boolean;
  sourceSnapshots: SourceSnapshot[];
  checks: Array<{
    id: string;
    requirement: string;
    snippetCount: number;
  }>;
  recognitionMethods: Record<string, string>;
  limitation: string;
};
const patternSummaryPerformanceReport = JSON.parse(readText("docs/test-cases/pattern-summary-performance-report.json")) as {
  passed: boolean;
  sourceSnapshots: SourceSnapshot[];
  checks: Array<{
    id: string;
    requirement: string;
    evidence: string[];
  }>;
  checkedSnippetCount: number;
  limitation: string;
};
const inventorySummaryPerformanceReport = JSON.parse(readText("docs/test-cases/inventory-summary-performance-report.json")) as {
  passed: boolean;
  sourceSnapshots: SourceSnapshot[];
  checks: Array<{
    id: string;
    requirement: string;
    evidence: string[];
  }>;
  checkedSnippetCount: number;
  limitation: string;
};
const accountSummaryPerformanceReport = JSON.parse(readText("docs/test-cases/account-summary-performance-report.json")) as {
  passed: boolean;
  sourceSnapshots: SourceSnapshot[];
  checks: Array<{
    id: string;
    requirement: string;
    evidence: string[];
  }>;
  checkedSnippetCount: number;
  limitation: string;
};
const uiArtifactReport = JSON.parse(readText("docs/test-cases/ui-artifact-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  screenshots: Array<{ file: string; project: string; view: string }>;
  reports: Array<{ file: string; project: string; kind: string }>;
  fixtures: Array<{ file: string; bytes: number }>;
  interactionEvidence: {
    completionNotices: Array<{
      id: string;
      action: string;
      reports: string[];
      checkedItem: string;
      reportCount: number;
    }>;
    busyProtectedActions: Array<{
      id: string;
      action: string;
      busyLabels: string[];
      disabledControl: string;
      completionFeedback: string;
      sourceCheckCount: number;
    }>;
    busyInteractionReports: Array<{
      id: string;
      action: string;
      reports: string[];
      checkedItems: string[];
      reportCount: number;
    }>;
    persistenceReports: Array<{
      id: string;
      action: string;
      reports: string[];
      checkedItems: string[];
      reportCount: number;
    }>;
    transientResetReports: Array<{
      id: string;
      action: string;
      reports: string[];
      checkedItems: string[];
      reportCount: number;
    }>;
    accessibilityStates: Array<{
      id: string;
      requirement: string;
      sourceCheckCount: number;
    }>;
    fileTaskResponsiveness: Array<{
      id: string;
      operation: string;
      sourceFile: string;
      sourceCheckCount: number;
    }>;
    lowStockTargetValidation: Array<{
      id: string;
      requirement: string;
      reports: string[];
      checkedItem: string;
      sourceCheckCount: number;
      reportCount: number;
    }>;
    featureEntries: Array<{
      id: string;
      requirement: string;
      screenshots: string[];
      reports: string[];
      checkedItems: string[];
      screenshotCount: number;
      reportCount: number;
    }>;
  };
  assertions: string[];
};
const webUiRunReport = JSON.parse(readText("docs/test-cases/web-ui-run-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  command: string;
  appUrl: string;
  passed: boolean;
  projectCount: number;
  titleCount: number;
  testCount: number;
  expectedProjects: string[];
  expectedTitles: string[];
  tests: Array<{ project: string; title: string; status: string; durationMs: number }>;
  limitation: string;
};
const visualReviewReport = JSON.parse(readText("docs/test-cases/visual-review-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  dimensionContracts: Record<string, { width: number; height: number; orientation: string }>;
  screenshots: Array<{
    file: string;
    project: string;
    view: string;
    width: number;
    height: number;
    sampledPixels: number;
    uniqueColorBuckets: number;
    nonWhiteRatio: number;
    darkPixelRatio: number;
    accentPixelRatio: number;
  }>;
  assertions: string[];
  limitation: string;
};
const webVisualReviewReport = JSON.parse(readText("docs/test-cases/web-visual-review-report.json")) as {
  passed: boolean;
  sourceSnapshots: SourceSnapshot[];
  review: {
    status: string;
    screenshotCount: number;
    evidenceCount: number;
    checkCount: number;
    checkNames: string[];
    issueCount: number;
  };
  verifiedEvidence: {
    uiScreenshots: number;
    automatedVisualScreenshots: number;
    desktopLayoutIssues: number;
    mobileLayoutIssues: number;
  };
  limitation: string;
};
const expectedWebVisualReviewChecks = [
  "visual hierarchy",
  "desktop and mobile coverage",
  "text fit and overlap",
  "visual substance",
  "workflow feedback",
] as const;
const interactionFeedbackReport = JSON.parse(readText("docs/test-cases/interaction-feedback-report.json")) as {
  passed: boolean;
  sourceSnapshots: SourceSnapshot[];
  summary: {
    contractCount: number;
    longActionEntryPointCount: number;
    sourceCheckCount: number;
    reportReferenceCount: number;
    checkedItemCount: number;
  };
  contracts: Array<{
    id: string;
    requirement: string;
    sourceCheckCount: number;
    reportEvidence: Array<{
      reports: string[];
      checkedItems: string[];
      reportCount: number;
    }>;
  }>;
  longActionEntryPoints: Array<{
    id: string;
    label: string;
    sourceCheckCount: number;
    reportEvidence: Array<{
      reports: string[];
      checkedItems: string[];
      reportCount: number;
    }>;
  }>;
  limitation: string;
};
const interactiveAccessibilityReport = JSON.parse(readText("docs/test-cases/interactive-accessibility-report.json")) as {
  passed: boolean;
  sourceSnapshots: SourceSnapshot[];
  checkedElementCount: number;
  counts: Record<string, number>;
  checkedElements: Array<{
    line: number;
    kind: string;
    label: string;
  }>;
  checkedDisabledPressableCount: number;
  checkedDisabledPressables: Array<{
    line: number;
    label: string;
    disabledCondition: string;
  }>;
  checkedEnabledPressableExceptionCount: number;
  checkedEnabledPressableExceptions: Array<{
    line: number;
    label: string;
    reason: string;
  }>;
  checkedModalCount: number;
  checkedModals: Array<{
    line: number;
    label: string;
  }>;
  checkedLiveRegionCount: number;
  checkedLiveRegions: Array<{
    line: number;
    label: string;
  }>;
  assertions: string[];
  limitation: string;
};
const testEvidenceIntegrityReport = JSON.parse(readText("docs/test-cases/test-evidence-integrity-report.json")) as {
  passed: boolean;
  sourceSnapshots: SourceSnapshot[];
  fileCount: number;
  countsByExtension: Record<string, number>;
  totalBytes: number;
  allowedEmptyFiles: string[];
  allowedInvalidSignatureFiles: string[];
  files: Array<{
    file: string;
    extension: string;
    bytes: number;
    sha256: string;
    allowedEmpty: boolean;
    allowedInvalidSignature: boolean;
  }>;
  assertions: string[];
  limitation: string;
};
const disabledStateConsistencyReport = JSON.parse(readText("docs/test-cases/disabled-state-consistency-report.json")) as {
  passed: boolean;
  sourceSnapshots: SourceSnapshot[];
  checkedControlCount: number;
  checkedControls: Array<{
    line: number;
    label: string;
    disabledCondition: string;
    kind: "complex" | "busy-only";
  }>;
  checkedControlBreakdown: {
    complex: number;
    busyOnly: number;
    dynamicTextColorExceptions: number;
  };
  dynamicTextColorExceptions: Array<{
    line: number;
    label: string;
    disabledCondition: string;
    kind: "complex" | "busy-only";
  }>;
  assertions: string[];
  limitation: string;
};
const textInputDisabledConsistencyReport = JSON.parse(readText("docs/test-cases/text-input-disabled-consistency-report.json")) as {
  passed: boolean;
  sourceSnapshots: SourceSnapshot[];
  checkedInputCount: number;
  checkedInputs: Array<{
    line: number;
    label: string;
    disabledCondition: string;
  }>;
  checkedColorCodeInputCount: number;
  checkedColorCodeInputs: Array<{
    line: number;
    label: string;
    disabledCondition: string;
  }>;
  colorCodeKeyboard: {
    type: string;
    inputCount: number;
  };
  numericKeyboard: {
    type: string;
    inputCount: number;
    inputLabels: string[];
  };
  assertions: string[];
  limitation: string;
};
const designSystemReport = JSON.parse(readText("docs/test-cases/design-system-report.json")) as {
  passed: boolean;
  sourceSnapshots: SourceSnapshot[];
  checks: {
    radius: {
      count: number;
      max: number;
    };
    typography: {
      count: number;
      max: number;
      viewportScaledFontSize: boolean;
      letterSpacingUsed: boolean;
    };
    palette: {
      uniqueHexColors: number;
      familyCounts: Record<string, number>;
      accentFamilies: string[];
    };
    stableDimensions: string[];
    readability: string[];
    layoutReports: Array<{
      file: string;
      project: string;
      issueCount: number;
    }>;
  };
  limitation: string;
};
const expectedDesignSystemRadius = {
  count: 39,
  max: 8,
} as const;
const expectedDesignSystemTypography = {
  count: 87,
  max: 28,
  viewportScaledFontSize: false,
  letterSpacingUsed: false,
} as const;
const expectedDesignSystemPalette = {
  uniqueHexColors: 62,
  familyCounts: {
    neutral: 28,
    green: 6,
    blue: 16,
    red: 3,
    amber: 7,
    mixed: 2,
  },
  accentFamilies: ["green", "blue", "red", "amber", "mixed"],
} as const;
const expectedDesignSystemStableDimensions = [
  "inventory grid uses width, minWidth, and aspectRatio",
  "pattern thumbnails use fixed width and height",
  "buttons and tabs keep explicit minHeight touch targets",
] as const;
const expectedDesignSystemReadability = [
  "inventory swatch text uses luminance-based text color",
  "inventory swatch labels use one-line fitting text",
  "desktop and mobile layout audit reports contain no issues",
] as const;
const nativeContractReport = JSON.parse(readText("docs/test-cases/native-contract-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  checkedCount: number;
  checks: Array<{ name: string; file: string; assertion: string; pass: boolean }>;
  limitation: string;
};
const nativeReadinessReport = JSON.parse(readText("docs/test-cases/native-readiness-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  automatedNativeReady: boolean;
  manualExpoStartReady: boolean;
  rerunGate: NativeRerunGate;
  readiness: {
    androidAutomatedReady: boolean;
    iosAutomatedReady: boolean;
    manualExpoStartReady: boolean;
  };
  commands: Record<
    string,
    {
      name?: string;
      available: boolean;
      path?: string;
      source?: "PATH" | "candidate";
      version?: string;
      note?: string;
    }
  >;
  adbDevices: {
    checked: boolean;
    connectedDeviceCount: number;
    devices: string[];
    note: string;
  };
  environment: {
    ANDROID_HOME: string;
    ANDROID_SDK_ROOT: string;
    HOME: string;
  };
  androidSdkCandidates: Array<{
    path: string;
    source: string;
    exists: boolean;
    adbExists: boolean;
    emulatorExists: boolean;
  }>;
  androidEmulatorProbe?: {
    passed: boolean;
    sdk: {
      adbExists: boolean;
      emulatorExists: boolean;
      localLibsPresent: boolean;
    };
    avd: {
      name: string;
      configExists: boolean;
      configSummary: {
        api: string;
        device: string;
      };
    };
    bootProbe: {
      attempted: boolean;
      reachedStartup: boolean;
      adbOnline?: boolean;
      systemBootCompleted?: boolean;
      bootCompleted: boolean;
      result: string;
    };
    limitation: string;
  };
  nativeManualStatus: {
    status: string;
    caseCount: number;
    manualCasesStillRequired: boolean;
    manualCompletionAchieved: boolean;
    missingEvidence: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
    captureCommandCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestMissingArtifactCount: number;
    captureManifestAllCommandsReady: boolean;
    suggestedCandidate: string;
    defaultCandidateExists: boolean;
    defaultSuggestedCandidateBlocked: boolean;
    rerunGate: NativeRerunGate;
  };
  recommendedNativeManualSession: {
    preflightCommand: string;
    recommendedConnectedDeviceSequence: string[];
    guardedAllInOneCommand: string;
    resultEntryChecklist: {
      command: string;
      markdown: string;
      report: string;
      purpose: string;
    };
    resultEntryCompletionBoundary: {
      isCompletionEvidence: boolean;
      resultEntryAidOnly: boolean;
      connectsToDevice: boolean;
      collectsNativeEvidence: boolean;
      createsOrAppliesCompletedCandidate: boolean;
      editsLiveManualResults: boolean;
      requiresRealNativeManualEvidence: boolean;
      blockedUntil: string;
    };
    candidateCommands: {
      initCommand: string;
      readinessCommand: string;
      applyCommand: string;
    };
  };
  blockers: Array<{ area: string; reason: string }>;
  limitation: string;
};
const nativeFileHelperReport = JSON.parse(readText("docs/test-cases/native-file-helper-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  checks: string[];
  results: {
    excelDeltas: Array<{ mard: string; coco: string; delta: number }>;
    missingAmountExcelDeltas: Array<{ mard: string; coco: string; delta: number }>;
    emptyExcelDeltaCount: number;
    encodedExcelDeltas: Array<{ mard: string; coco: string; delta: number }>;
    backup: {
      schema: string;
      version: number;
      inventoryCount: number;
      patternCount: number;
      patternImagePath: string;
    };
    encodedBackup: {
      schema: string;
      version: number;
      inventoryCount: number;
      patternCount: number;
    };
    missingPatternImageBackup: {
      schema: string;
      version: number;
      inventoryCount: number;
      patternCount: number;
      patternImagePath: string;
      storedPatternImagePresent: boolean;
    };
    dirtyBackup: {
      schema: string;
      version: number;
      rawInventory: Array<{ mard: string; coco: string; count: number }>;
      rawPatterns: Array<{
        name: string;
        beadCount: number;
        beads: Array<{ mard: string; coco: string; count: number }>;
      }>;
      sanitizedInventory: Array<{ mard: string; coco: string; count: number }>;
      sanitizedPatterns: Array<{
        name: string;
        beadCount: number;
        beads: Array<{ mard: string; coco: string; count: number }>;
      }>;
    };
    invalidBackupError: string;
    corruptManifestBackupError: string;
    missingManifestBackupError: string;
    incompatibleBackupError: string;
    incompleteBackupError: string;
  };
  limitation: string;
};
const nativeBundleReport = JSON.parse(readText("docs/test-cases/native-bundle-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  exports: Array<{
    platform: string;
    metadata: {
      bundler: string;
      bundle: string;
      assetCount: number;
    };
    bundle: {
      file: string;
      bytes: number;
    };
  }>;
  checks: string[];
  limitation: string;
};
const nativeLaunchAttemptReport = JSON.parse(readText("docs/test-cases/native-launch-attempt-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  sdk: {
    api30PlatformInstalled: boolean;
    api30SystemImageInstalled: boolean;
  };
  avd: {
    name: string;
    configExists: boolean;
    listed: boolean;
    configSummary: {
      api: string;
      device: string;
    };
  };
  observedAttempt: {
    bootEvidence: {
      sysBootCompleted: string;
      packageManagerPreflight: string;
    };
    expoEvidence: {
      startedMetro: boolean;
      reachedExpoGoFetch: boolean;
      installedOrOpenedApp: boolean;
      postLaunchPackageService: string;
      emulatorProcessFailure: string;
      result: string;
    };
  };
  directApkAttempt: {
    apk: {
      presentAtGeneration: boolean;
      bytes: number;
    };
    installEvidence: {
      result: string;
      packagePathPresent: boolean;
      packageDumpPresent: boolean;
      versionCodeTargetSdk: string;
    };
    launchEvidence: {
      pid: string;
      currentFocus: string;
      mainActivityVisible: boolean;
      mainActivityWindowPresent: boolean;
    };
    responsivenessEvidence: {
      processMarkedNotResponding: boolean;
      anrDialogFocused: boolean;
      jankyFramesLine: string;
      result: string;
    };
  };
  releaseApkAttempt: {
    apk: {
      presentAtGeneration: boolean;
      bytes: number;
    };
    installEvidence: {
      firstStreamedInstall: {
        result: string;
      };
      successfulInstall: {
        result: string;
      };
      packagePathPresent: boolean;
      packageDumpPresent: boolean;
      versionCodeTargetSdk: string;
    };
    launchEvidence: {
      pid: string;
      currentFocus: string;
      mainActivityVisible: boolean;
      mainActivityWindowPresent: boolean;
      reactNativeMainStarted: boolean;
    };
    responsivenessEvidence: {
      appProcessMarkedNotResponding: boolean;
      appHasShownUi: boolean;
      appForegroundActivities: boolean;
      systemUiMarkedNotResponding: boolean;
      systemAnrDialogFocused: boolean;
      appAnrDialogFocused: boolean;
      jankyFramesLine: string;
      result: string;
    };
  };
  api30DirectReleaseAttempt: {
    apk: {
      presentAtGeneration: boolean;
      bytes: number;
    };
    installEvidence: {
      pushedApk: boolean;
      result: string;
      packageServiceAfterInstall: string;
      deviceStateAfterInstall: string;
    };
    result: string;
  };
  x86OnlyReleaseAttempt: {
    apk: {
      presentAtGeneration: boolean;
      bytes: number;
    };
    buildEvidence: {
      buildSuccessful: boolean;
      abiFilterChanged: boolean;
      taskGraphIncludesX86OnlyNativeBuild: boolean;
    };
    deviceEvidenceAfterInstall: {
      adbState: string;
      sysBootCompleted: string;
    };
    installEvidence: {
      pushedApk: boolean;
      exitCode: number;
      result: string;
      packagePathPresent: boolean;
      packageDumpPresent: boolean;
    };
    launchEvidence: {
      monkeyExitCode: number;
      monkeyEventsInjected: number;
      mainActivityVisible: boolean;
    };
    responsivenessEvidence: {
      systemUiMarkedNotResponding: boolean;
      launcherMarkedNotResponding: boolean;
      launcherAnrDialogFocused: boolean;
      appGfxinfoResult: string;
      result: string;
    };
  };
  directStartAttempt: {
    installEvidence: {
      pushedApk: boolean;
      exitCode: number;
      packagePathPresent: boolean;
      packageDumpPresent: boolean;
      resolveActivity: boolean;
      sysBootCompletedAfterInstall: string;
    };
    launchEvidence: {
      exitCode: number;
      status: string;
      launchState: string;
      activity: string;
      totalTimeMs: number;
      displayedMainActivity: boolean;
      reactNativeMainStarted: boolean;
    };
    postLaunchEvidence: {
      mainActivityVisibleAfter45s: boolean;
      pidofExitCode: number;
      activityDumpTimedOut: boolean;
      gfxinfoTimedOut: boolean;
      activityServiceMissingInTopDump: boolean;
      systemUiAnrDialogPresent: boolean;
      launcherFocusedAfter45s: boolean;
      cpuPressureSaturated: boolean;
      appCpuObservedInAnr: boolean;
      result: string;
    };
  };
  optimizedDirectStartAttempt: {
    apk: {
      presentAtGeneration: boolean;
      bytes: number;
    };
    buildEvidence: {
      buildSuccessful: boolean;
      applicationId: string;
      variantName: string;
      versionCode: number;
      outputFile: string;
    };
    firstEmulatorAttempt: {
      exitedBeforeAdbDevice: boolean;
    };
    wipeAttempt: {
      exitedBeforeAdbDevice: boolean;
      missingLibX11Xcb: boolean;
    };
    localLibsAttempt: {
      ldLibraryPathIncludesX11Xcb: boolean;
      libX11XcbOpened: boolean;
      reachedAdbDevice: boolean;
      sysBootCompletedReached: boolean;
      sysBootCompletedStayedEmpty: boolean;
      finalAdbDevicesEmpty: boolean;
    };
    installEvidence: {
      exitCode: number;
      result: string;
      pushedApk: boolean;
    };
    result: string;
  };
  headlessDirectStartAttempt: {
    apk: {
      presentAtGeneration: boolean;
      bytes: number;
    };
    bootEvidence: {
      reachedAdbDevice: boolean;
      sysBootCompletedReached: boolean;
    };
    installEvidence: {
      pushedApk: boolean;
      exitCode: number;
      result: string;
      packagePathPresent: boolean;
      packageDumpPresent: boolean;
      resolveActivity: boolean;
      primaryCpuAbi: string;
    };
    launchEvidence: {
      exitCode: number;
      status: string;
      launchState: string;
      activity: string;
      totalTimeMs: number;
      mainActivityResumed: boolean;
      mainActivityVisible: boolean;
      firstWindowDrawn: boolean;
      pidofExitCode: number;
    };
    responsivenessEvidence: {
      jankyFramesLine: string;
      systemUiAnrWindowPresent: boolean;
      mediaProviderAnrLogPresent: boolean;
      appCpuObservedInAnr: boolean;
      finalAdbDevicePresentBeforeCleanup: boolean;
      result: string;
    };
  };
  headlessUiSmokeAttempt: {
    bootEvidence: {
      reachedAdbDevice: boolean;
      sysBootCompletedReached: boolean;
    };
    installEvidence: {
      pushedApk: boolean;
      installCompleted: boolean;
      result: string;
    };
    shellEvidence: {
      emulatorInternalSettingsTimedOut: boolean;
      emulatorInternalBroadcastTimedOut: boolean;
      statusCheckGetpropHung: boolean;
      cleanupSucceeded: boolean;
      noDeviceAfterCleanup: boolean;
      result: string;
    };
  };
  headlessPersistedUiProbeAttempt: {
    bootEvidence: {
      reachedAdbDevice: boolean;
      sysBootCompletedReached: boolean;
    };
    packageEvidence: {
      packagePersistedBeforeInstall: boolean;
      skippedInstallBecausePackageAlreadyPresent: boolean;
      packageStillPresentAfterSkippedInstall: boolean;
    };
    launchEvidence: {
      exitCode: number;
      errorType: string;
      errorMessage: string;
      appPidFound: boolean;
      pidofExitCode: number;
    };
    uiEvidence: {
      fallbackHomeVisible: boolean;
      mainActivityVisible: boolean;
      activityDumpTimedOut: boolean;
      gfxinfoTimedOut: boolean;
      uiautomatorExitCode: number;
      uiautomatorPullExitCode: number;
      screencapExitCode: number;
      screenshotBytes: number;
      finalAdbDevicePresent: boolean;
      result: string;
    };
  };
  headlessRecommendedUiProbeAttempt: {
    apk: {
      presentAtGeneration: boolean;
      bytes: number;
    };
    bootEvidence: {
      reachedAdbDevice: boolean;
      sawDeviceStateDuringBootPoll: boolean;
      sysBootCompletedReached: boolean;
      recommendedPortRangeUsed: boolean;
    };
    runtimeEvidence: {
      installAttempted: boolean;
      activityStartAttempted: boolean;
      uiEvidenceCaptured: boolean;
      result: string;
    };
  };
  headlessQuickUiCaptureAttempt: {
    apk: {
      bytes: number;
    };
    bootEvidence: {
      sysBootCompletedReached: boolean;
    };
    installEvidence: {
      pushedApk: boolean;
      exitCode: number;
      installCompleted: boolean;
    };
    launchEvidence: {
      exitCode: number;
      status: string;
      activity: string;
    };
    uiEvidence: {
      screencapExitCode: number;
      screenshotBytes: number;
      mostlyDark: boolean;
      result: string;
      png: {
        width: number;
        height: number;
      };
    };
  };
  checks: string[];
  limitation: string;
};
const nativeUnblockerReport = JSON.parse(readText("docs/test-cases/native-unblocker-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  currentEnvironment: {
    androidSdkRoot: string;
    adbExists: boolean;
    adbOnPath: boolean;
    recommendedAdbCommand: string;
    emulatorExists: boolean;
    avdmanagerExists: boolean;
    devKvmExists: boolean;
  };
  adb: {
    onlineDeviceCount: number;
    realOrStableDeviceAvailable: boolean;
  };
  avd: {
    configuredAvdCount: number;
    names: string[];
  };
  acceleration: {
    kvmUnavailable: boolean;
    hardwareAcceleratedEmulatorAvailable: boolean;
  };
  priorRuntimeEvidence: {
    packageReuseAlreadyTriedAndBlocked: boolean;
    packageReuseResult: string;
    quickCaptureAlreadyTriedAndBlocked: boolean;
    quickCaptureResult: string;
  };
  rerunGate: NativeRerunGate;
  assessment: {
    localUnblockerAvailable: boolean;
    result: string;
    reason: string;
  };
  limitation: string;
};
const nativeDeviceEvidenceReport = JSON.parse(readText("docs/test-cases/native-device-evidence-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  appSourceFingerprint: AppSourceFingerprint;
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  passed: boolean;
  status: "blocked" | "evidence_collected";
  rerunGate: NativeRerunGate;
  selectedSerial: string;
  adb: {
    adbExists: boolean;
    onlineDeviceCount: number;
  };
  app: {
    packageName: string;
    mainActivity: string;
    packageInstalled: boolean;
    mainActivityForeground: boolean;
  };
  evidenceArtifacts: Record<string, string>;
  caseNoteTemplates: Record<string, string>;
  screenshot?: {
    present: boolean;
    bytes: number;
    validPng?: boolean;
    width?: number;
    height?: number;
  };
  assessment: {
    deviceEvidenceReady: boolean;
    result: string;
    reason: string;
  };
  manualCasesStillRequired: boolean;
  limitation: string;
};
const nativeManualRunbookReport = JSON.parse(readText("docs/test-cases/native-manual-runbook-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  runbook: string;
  plan: string;
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  caseCount: number;
  fixtureCount: number;
  categories: string[];
  caseCoverage: Array<{
    id: string;
    category: string;
    completionBlockersCoveredWhenPassed: string[];
    fixtureCount: number;
    requiredEvidenceCount: number;
    runbookOccurrences: number;
  }>;
  verifiedReferences: {
    files: string[];
    fixturePaths: string[];
    commands: string[];
  };
  fixtureStaging: {
    file: string;
    deviceDirectory: string;
    fixturesReadyOnDevice: boolean;
    result: string;
  };
  appLaunchPrep: {
    file: string;
    apkPath: string;
    status: string;
    launchReady: boolean;
    result: string;
  };
  caseEvidenceCapture: {
    file: string;
    status: string;
    result: string;
    commandExamples: Record<string, string>;
    captureCommands: Record<string, string[]>;
    notesTemplates: Record<string, string>;
    capturedArtifacts: Record<string, string>;
  };
  draft: {
    evidenceCoverage: Array<{
      id: string;
      evidenceCount: number;
      baseEvidencePresent: boolean;
      caseSpecificEvidenceCount: number;
    }>;
  };
  evidenceGaps: {
    file: string;
    status: string;
    missingEvidence: number;
    caseCount: number;
    nextCommands: string[];
    manualCasesStillRequired: boolean;
  };
  rerunGate: NativeRerunGate;
  resultEntryChecklist: {
    file: string;
    report: string;
    command: string;
    completionBoundary: CompletionBoundary;
  };
  apply: {
    candidateInitReport: string;
    file: string;
    readinessReport: string;
    readinessNegativeReport: string;
    negativeReport: string;
    negativeCaseCount: number;
    status: "not_requested" | "rejected" | "applied";
    applied: boolean;
    target: string;
  };
  limitation: string;
};
const nativeManualHandoffReport = JSON.parse(readText("docs/test-cases/native-manual-handoff-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  rerunGate: NativeRerunGate;
  plan: {
    caseCount: number;
    requiredCaseCount: number;
    fixtureCount: number;
    caseIds: string[];
    requiredFixturePaths: string[];
  };
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  runbook: {
    file: string;
    report: string;
    requiredCommands: string[];
  };
  connectTarget: {
    sourceReport: string;
    phase: "connect-target";
    status: string;
    recommendedAdbCommand: string;
    recommendedAdbCommandSource: string;
    diagnosticAdbCommand: string;
    rerunGate: NativeRerunGate;
  };
  recommendedSession: NativeManualRecommendedSession;
  fixtureStaging: {
    result: string;
    manualCasesStillRequired: boolean;
  };
  appLaunchPrep: {
    packageName: string;
    mainActivity: string;
    result: string;
    manualCasesStillRequired: boolean;
  };
  caseEvidenceCapture: {
    result: string;
    manualCasesStillRequired: boolean;
    commandExamples: Record<string, string>;
    captureCommands: Record<string, string[]>;
    notesTemplates: Record<string, string>;
  };
  draft: {
    file: string;
    report: string;
    overallStatus: string;
    pending: number;
    passed: number;
    blocked: number;
    failed: number;
  };
  evidenceGaps: {
    file: string;
    status: string;
    missingEvidence: number;
    caseCount: number;
    nextCommands: string[];
    manualCasesStillRequired: boolean;
  };
  resultEntryChecklist: {
    file: string;
    report: string;
    sessionPreflightReport: string;
    command: string;
    status: string;
    caseCount: number;
    captureCommandCount: number;
    blockedResultEntryCaseCount: number;
    resultEntrySummary: {
      status: string;
      caseCount: number;
      pendingSkeletonCaseCount: number;
      blockedResultEntryCaseCount: number;
      requiredFieldCount: number;
      requiredEvidencePromptCount: number;
      requiredStepPromptCount: number;
      expectedResultPromptCount: number;
      requiredOutcomeNoteCount: number;
      completionBlockerReferenceCount: number;
      evidenceToListCount: number;
      queueArtifactEvidenceCount: number;
      captureManifestReadyCommandCount: number;
      captureManifestMissingArtifactCount: number;
      defaultCandidateExists: boolean;
    };
    suggestedCandidateFile: string;
    candidateCheckStatus: string;
    candidateCheckBlockedReason: string;
    requiredFieldsToUpdate: string[];
    completionBlockerCoverage: Array<{
      requirement: string;
      caseIds: string[];
      caseCount: number;
      readyCaseCount: number;
      blockedCaseCount: number;
      nextCaptureCommands: string[];
      candidateReadinessCommands: string[];
      candidateApplyCommands: string[];
    }>;
    manualCasesStillRequired: boolean;
    completionBoundary: CompletionBoundary;
  };
  apply: {
    candidateInitReport: string;
    file: string;
    readinessReport: string;
    readinessNegativeReport: string;
    negativeReport: string;
    status: "not_requested" | "rejected" | "applied";
    applied: boolean;
    target: string;
    rejectedCandidateCases: string[];
  };
  auditIntegration: {
    packageScript: string;
    evidenceGapScript: string;
    executionQueueScript: string;
    resultEntryChecklistScript: string;
    resultCandidateInitScript: string;
    resultCandidateInitVerifyScript: string;
    resultReadinessScript: string;
    resultReadinessNegativeScript: string;
    localAuditGapStep: string;
    localAuditExecutionQueueStep: string;
    localAuditResultEntryChecklistStep: string;
    localAuditResultCandidateInitStep: string;
    localAuditResultReadinessStep: string;
    localAuditResultReadinessNegativeStep: string;
    localAuditStep: string;
    completionAuditGapArtifact: string;
    completionAuditExecutionQueueArtifact: string;
    completionAuditResultEntryChecklistArtifact: string;
    completionAuditResultCandidateInitArtifact: string;
    completionAuditResultReadinessArtifact: string;
    completionAuditResultReadinessNegativeArtifact: string;
    completionAuditArtifact: string;
    completionAuditGapSnapshotKey: string;
    completionAuditExecutionQueueSnapshotKey: string;
    completionAuditResultEntryChecklistSnapshotKey: string;
    completionAuditResultCandidateInitSnapshotKey: string;
    completionAuditResultReadinessSnapshotKey: string;
    completionAuditResultReadinessNegativeSnapshotKey: string;
    completionAuditSnapshotKey: string;
  };
  caseHandoff: Array<{
    id: string;
    category: string;
    completionBlockersCoveredWhenPassed: string[];
    fixtureCount: number;
    requiredEvidenceCount: number;
    draftEvidenceCount: number;
    requiredEvidenceChecklistCount: number;
    requiredStepChecklistCount: number;
    expectedResultChecklistCount: number;
    captureCommand: string;
    captureCommands: string[];
    draftCaptureCommands: string[];
    notesTemplate: string;
  }>;
  limitation: string;
};
const nativeManualEvidenceGapsReport = JSON.parse(readText("docs/test-cases/native-manual-evidence-gaps-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  rerunGate: NativeRerunGate;
  plan: string;
  draft: string;
  caseCount: number;
  totals: {
    draftEvidence: number;
    presentEvidence: number;
    missingEvidence: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
    localFixtureFilesReady: number;
  };
  fixtureStaging: {
    file: string;
    status: string;
    result: string;
    deviceDirectory: string;
    fixturesReadyOnDevice: boolean;
  };
  appLaunchPrep: {
    file: string;
    status: string;
    result: string;
    packageName: string;
    mainActivity: string;
    launchReady: boolean;
  };
  caseEvidenceCapture: {
    file: string;
    result: string;
    commandExamples: Record<string, string>;
    captureCommands: Record<string, string[]>;
    notesTemplates: Record<string, string>;
  };
  caseGaps: Array<{
    id: string;
    category: string;
    requiredEvidenceCount: number;
    draftEvidenceCount: number;
    presentEvidenceCount: number;
    missingEvidenceCount: number;
    missingRequiredEvidence: Array<{ checklistItem: string; status: string }>;
    missingRequiredSteps: Array<{ checklistItem: string; status: string }>;
    missingExpectedResults: Array<{ checklistItem: string; status: string }>;
    missingRequiredOutcomeNotes: Array<{ checklistItem: string; status: string }>;
    nextCaptureCommand: string;
    notesTemplate: string;
    resultDraftStatus: string;
    readyForResultEntry: string;
  }>;
  resultEntryCompletionBoundary: CompletionBoundary;
  nextCommands: string[];
  manualCasesStillRequired: boolean;
  limitation: string;
};
const nativeManualExecutionQueueReport = JSON.parse(readText("docs/test-cases/native-manual-execution-queue-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  rerunGate: NativeRerunGate;
  plan: {
    file: string;
    caseCount: number;
    requiredCaseCount: number;
    caseIds: string[];
  };
  totals: {
    caseCount: number;
    missingEvidence: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
    captureCommandCount: number;
    nextActionCount: number;
  };
  allCaptureCommands: string[];
  captureEvidenceManifest: Record<
    string,
    Array<{
      command: string;
      label: string;
      expectedArtifacts: string[];
      presentArtifacts: string[];
      missingArtifacts: string[];
      ready: boolean;
    }>
  >;
  captureEvidenceManifestSummary: {
    commandCount: number;
    readyCommandCount: number;
    notReadyCommandCount: number;
    expectedArtifactCount: number;
    presentArtifactCount: number;
    missingArtifactCount: number;
    allCommandsReady: boolean;
  };
  nextActions: Array<{
    id: string;
    category: string;
    fixtureDetails: Array<{
      id: string;
      path: string;
      required: boolean;
      purpose: string;
    }>;
    fixtureStagingDetails: Array<{
      id: string;
      localPath: string;
      deviceFileName: string;
      purpose: string;
      present: boolean;
      bytes: number;
      sha256: string;
      devicePath: string;
    }>;
    missingEvidenceCount: number;
    missingRequiredEvidenceCount: number;
    missingRequiredStepCount: number;
    missingExpectedResultCount: number;
    missingRequiredOutcomeNoteCount: number;
    completionBlockersCoveredWhenPassed: string[];
    requiredEvidenceChecklist: string[];
    requiredStepChecklist: string[];
    expectedResultChecklist: string[];
    requiredOutcomeNotes: string[];
    allCaptureCommands: string[];
    captureEvidenceManifest: Array<{
      command: string;
      label: string;
      expectedArtifacts: string[];
      presentArtifacts: string[];
      missingArtifacts: string[];
      ready: boolean;
    }>;
    captureEvidenceManifestSummary: {
      commandCount: number;
      readyCommandCount: number;
      notReadyCommandCount: number;
      expectedArtifactCount: number;
      presentArtifactCount: number;
      missingArtifactCount: number;
      allCommandsReady: boolean;
    };
    nextCaptureCommand: string;
    notesTemplate: string;
    resultEntry: {
      liveResultFile: string;
      draftSourceFile: string;
      candidateSkeletonFile: string;
      suggestedCandidateFile: string;
      canonicalNotesFile: string;
      notesTemplate: string;
      statusWhenComplete: string;
      requiredFieldsToUpdate: string[];
      evidenceToList: string[];
      queueArtifactEvidence: string[];
      initializationCommand: string;
      readinessCommand: string;
      applyCommand: string;
    };
    readyForResultEntry: string;
  }>;
  preparationCommands: string[];
  executionChecklist: {
    file: string;
    captureCommandScript: string;
    lineCount: number;
    caseCount: number;
    missingEvidence: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
    captureCommandCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestMissingArtifactCount: number;
  };
  candidateSkeleton: {
    file: string;
    suggestedCandidateFile: string;
    liveResultFile: string;
    caseCount: number;
    pendingCount: number;
    evidenceCounts: Record<string, number>;
    captureCommandCounts: Record<string, number>;
    sha256: string;
    completionBoundary: string;
  };
  caseQueue: Array<{
    id: string;
    title: string;
    category: string;
    fixtures: string[];
    fixtureDetails: Array<{
      id: string;
      path: string;
      required: boolean;
      purpose: string;
    }>;
    fixtureStagingDetails: Array<{
      id: string;
      localPath: string;
      deviceFileName: string;
      purpose: string;
      present: boolean;
      bytes: number;
      sha256: string;
      devicePath: string;
    }>;
    requiredEvidenceCount: number;
    requiredEvidenceChecklist: string[];
    requiredStepChecklist: string[];
    expectedResultChecklist: string[];
    requiredOutcomeNotes: string[];
    draftEvidenceCount: number;
    presentEvidenceCount: number;
    missingEvidenceCount: number;
    missingRequiredEvidenceCount: number;
    missingRequiredStepCount: number;
    missingExpectedResultCount: number;
    missingRequiredOutcomeNoteCount: number;
    completionBlockersCoveredWhenPassed: string[];
    allCaptureCommands: string[];
    captureEvidenceManifest: Array<{
      command: string;
      label: string;
      expectedArtifacts: string[];
      presentArtifacts: string[];
      missingArtifacts: string[];
      ready: boolean;
    }>;
    captureEvidenceManifestSummary: {
      commandCount: number;
      readyCommandCount: number;
      notReadyCommandCount: number;
      expectedArtifactCount: number;
      presentArtifactCount: number;
      missingArtifactCount: number;
      allCommandsReady: boolean;
    };
    nextCaptureCommand: string;
    notesTemplate: string;
    resultEntry: {
      liveResultFile: string;
      draftSourceFile: string;
      candidateSkeletonFile: string;
      suggestedCandidateFile: string;
      canonicalNotesFile: string;
      notesTemplate: string;
      statusWhenComplete: string;
      requiredFieldsToUpdate: string[];
      evidenceToList: string[];
      queueArtifactEvidence: string[];
      initializationCommand: string;
      readinessCommand: string;
      applyCommand: string;
    };
    resultDraftStatus: string;
    readyForResultEntry: string;
  }>;
  resultEntryCompletionBoundary: CompletionBoundary;
  finalizationCommands: string[];
  manualCasesStillRequired: boolean;
  limitation: string;
};
const nativeManualExecutionQueueChecklist = readText("docs/test-cases/native-manual-execution-queue.md");
const nativeManualCaptureCommandScript = readText("docs/test-cases/native-manual-capture-commands.sh");
const nativeManualSessionScript = readText("docs/test-cases/native-manual-device-session.sh");
const nativeManualSessionFinalizeFunction =
  nativeManualSessionScript.match(/run_finalize\(\) \{\n(?<body>[\s\S]*?)\n\}/)?.groups?.body ?? "";
const nativeManualSessionAllPhase =
  nativeManualSessionScript.match(/\n  all\)\n(?<body>[\s\S]*?)\n    ;;/)?.groups?.body ?? "";
const nativeManualCaptureCommandsReport = JSON.parse(
  readText("docs/test-cases/native-manual-capture-commands-report.json"),
) as {
  sourceSnapshots: SourceSnapshot[];
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  rerunGate: NativeRerunGate;
  passed: boolean;
  status: string;
  script: {
    file: string;
    sha256: string;
    lineCount: number;
    defaultMode: string;
    executionGate: string;
    executionPreflightOnlyGate: string;
    perCaptureConfirmationGate: string;
    commandExecution: string;
    androidSdkPathBootstrap: {
      defaultAndroidSdkRoot: string;
      defaultPlatformToolsPath: string;
      behavior: string;
    };
    deviceEvidenceGate: string;
    deviceEvidenceReadyCheck: string;
    rerunGate: NativeRerunGate;
    filters: string[];
    captureProvenanceChecklist: string[];
  };
  caseCount: number;
  commandCount: number;
  videoCommandCount: number;
  caseCommandCounts: Array<{ id: string; commandCount: number }>;
  caseResultEntryGuidance: Array<{
    id: string;
    notesTemplate: string;
    canonicalNotesFile: string;
    suggestedCandidateFile: string;
    readyForResultEntry: string;
    candidateCheckStatus: string;
    candidateCheckBlockedReason: string;
    evidenceToListCount: number;
    queueArtifactEvidenceCount: number;
  }>;
  resultEntryCompletionBoundary: CompletionBoundary;
  filterExamples: Array<{ filter: string; expectedCommandCount: number }>;
  dryRunChecks: Array<{
    name: string;
    env: Record<string, string>;
    expectedMatchedCommandCount: number;
    exitCode: number;
    signal: NodeJS.Signals | null;
    rerunGatePrinted: boolean;
    repeatBlockedNativeAttemptsPrinted: boolean;
    rerunGateReasonPrinted: boolean;
    acceptableNewSignalsPrinted: boolean;
    provenanceChecklistPrinted: boolean;
    resultEntryGuidancePrinted: boolean;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  executionPreflightOnlyChecks: Array<{
    name: string;
    env: Record<string, string>;
    expectedMatchedCommandCount: number;
    exitCode: number;
    signal: NodeJS.Signals | null;
    matchedCommandCountReported: boolean;
    rerunGatePrinted: boolean;
    repeatBlockedNativeAttemptsPrinted: boolean;
    rerunGateReasonPrinted: boolean;
    acceptableNewSignalsPrinted: boolean;
    preflightStarted: boolean;
    stoppedBeforeAdbCapture: boolean;
    provenanceChecklistPrinted: boolean;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  zeroMatchDryRun: {
    env: Record<string, string>;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
  };
  invalidFilterChecks: Array<{
    name: string;
    env: Record<string, string>;
    expectedError: string;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  invalidGateChecks: Array<{
    name: string;
    env: Record<string, string>;
    expectedError: string;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  dependentGateChecks: Array<{
    name: string;
    env: Record<string, string>;
    expectedError: string;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  invalidCommandChecks: Array<{
    name: string;
    expectedError: string;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  firstCommand: string;
  lastCommand: string;
  assertions: string[];
  limitation: string;
};
const nativeManualSessionScriptReport = JSON.parse(
  readText("docs/test-cases/native-manual-session-script-report.json"),
) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  rerunGate: NativeRerunGate;
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  script: {
    file: string;
    sha256: string;
    lineCount: number;
    defaultMode: string;
    executionGate: string;
    phaseVariable: string;
    commandExecution: string;
    androidSdkPathBootstrap: {
      defaultAndroidSdkRoot: string;
      defaultPlatformToolsPath: string;
      behavior: string;
    };
    recommendedAdbCommand: string;
    recommendedAdbCommandSource: string;
    phases: string[];
    appSourceFingerprint: {
      algorithm: "sha256";
      value: string;
      files: string[];
    };
  };
  commandSummary: {
    prepareCommandCount: number;
    captureCommandCount: number;
    finalizationCommandCount: number;
    caseCount: number;
  };
  deviceReadinessSummary: {
    localUnblockerAvailable: boolean;
    onlineDeviceCount: number;
    deviceEvidenceStatus: string;
    fixtureStagingStatus: string;
    appLaunchPrepStatus: string;
    preflightCommand: string;
    captureDeviceEvidenceGate: string;
    captureDeviceEvidenceReadyCheck: string;
    rerunGate: NativeRerunGate;
  };
  resultEntrySummary: {
    status: string;
    caseCount: number;
    pendingSkeletonCaseCount: number;
    blockedResultEntryCaseCount: number;
    requiredFieldCount: number;
    requiredEvidencePromptCount: number;
    requiredStepPromptCount: number;
    expectedResultPromptCount: number;
    requiredOutcomeNoteCount: number;
    completionBlockerReferenceCount: number;
    evidenceToListCount: number;
    queueArtifactEvidenceCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestMissingArtifactCount: number;
    defaultCandidateExists: boolean;
  };
  resultEntryCompletionBoundary: CompletionBoundary;
  resultEntryCaseSummaries: Array<{
    id: string;
    nextCaptureCommand: string;
    notesTemplate: string;
    canonicalNotesFile: string;
    suggestedCandidateFile: string;
    readyForResultEntry: string;
    candidateCheckStatus: string;
    candidateCheckBlockedReason: string;
    evidenceToListCount: number;
    queueArtifactEvidenceCount: number;
    captureManifestMissingArtifactCount: number;
    initializationCommand: string;
    readinessCommand: string;
    applyCommand: string;
  }>;
  planSummaryLines: string[];
  dryRunChecks: Array<{
    name: string;
    exitCode: number | null;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  parserNegativeChecks: Array<{
    name: string;
    exitCode: number | null;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  assertions: string[];
  limitation: string;
};
const nativeManualSessionPreflightReport = JSON.parse(
  readText("docs/test-cases/native-manual-session-preflight-report.json"),
) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: "blocked_no_adb_device" | "device_connected_prepare_required" | "ready_for_native_manual_capture";
  rerunGate: NativeRerunGate;
  adb: {
    command: string;
    pathPrefix: string;
    usesBootstrappedPath: boolean;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
    devices: Array<{ serial: string; state: string; raw: string }>;
    onlineDeviceCount: number;
    reportCountsAligned: boolean;
  };
  gates: {
    sessionExecutionGate: string;
    sessionPhaseVariable: string;
    sessionPhases: string[];
    captureExecutionGate: string;
    capturePreflightGate: string;
    captureConfirmationGate: string;
    captureDeviceEvidenceGate: string;
    captureDeviceEvidenceReadyCheck: string;
  };
  androidSdkPathBootstrap: {
    sessionHelper: {
      defaultAndroidSdkRoot: string;
      defaultPlatformToolsPath: string;
      behavior: string;
    };
    captureHelper: {
      defaultAndroidSdkRoot: string;
      defaultPlatformToolsPath: string;
      behavior: string;
    };
    sessionShellContainsBootstrap: boolean;
    captureShellContainsBootstrap: boolean;
    bootstrappedAdbVersionProbe: {
      command: string;
      pathPrefix: string;
      exitCode: number | null;
      signal: NodeJS.Signals | null;
      stdoutTail: string[];
      stderrTail: string[];
      runnable: boolean;
    };
  };
  appSourceFingerprint: {
    algorithm: "sha256";
    value: string;
    files: string[];
    sourceReport: string;
    sessionScriptMatchesManualPlan: boolean;
    directBuildApkMatchesManualPlan: boolean;
    appLaunchPrepApkMatchesManualPlan: boolean;
    deviceEvidenceMatchesManualPlan: boolean;
  };
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  sessionCommands: {
    helper: {
      file: string;
      generatorCommand: string;
      preflightCommand: string;
      executionGate: string;
      phaseVariable: string;
      resultCandidateVariable: string;
      allPhaseFinalizationGate: string;
    };
    commands: Array<{
      phase: string;
      command: string;
      requiresConnectedDevice: boolean;
      purpose: string;
    }>;
    recommendedConnectedDeviceSequence: string[];
    guardedAllInOneCommand: string;
    dryRunCommands: string[];
    preflightCommand: string;
    resultEntryChecklist: {
      command: string;
      markdown: string;
      report: string;
      purpose: string;
    };
    limitation: string;
  };
  resultEntrySummary: {
    status: string;
    caseCount: number;
    pendingSkeletonCaseCount: number;
    blockedResultEntryCaseCount: number;
    requiredFieldCount: number;
    requiredEvidencePromptCount: number;
    requiredStepPromptCount: number;
    expectedResultPromptCount: number;
    requiredOutcomeNoteCount: number;
    completionBlockerReferenceCount: number;
    evidenceToListCount: number;
    queueArtifactEvidenceCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestMissingArtifactCount: number;
    defaultCandidateExists: boolean;
  };
  resultEntryCompletionBoundary: CompletionBoundary;
  resultCandidateSafety: {
    skeleton: {
      path: string;
      exists: boolean;
      bytes: number;
      sha256: string;
      status: string;
    };
    defaultCandidate: {
      path: string;
      existsInCleanStateReport: boolean;
      existsNow: boolean;
      mustRemainAbsentBeforeRealExecution: boolean;
    };
    commands: {
      initCommand: string;
      readinessCommand: string;
      applyCommand: string;
    };
    candidateCheckStatus: string;
    candidateCheckBlockedReason: string;
    requiresRealNativeExecution: boolean;
    requiresSeparateCompletedCandidate: boolean;
    requiresReadinessBeforeApply: boolean;
    notCompletionEvidence: boolean;
  };
  inputs: {
    apk: {
      path: string;
      applicationId: string;
      appSourceFingerprint: AppSourceFingerprint;
      appLaunchPrepSource: string;
      appLaunchPrepFingerprint: AppSourceFingerprint;
      presentInReport: boolean;
      presentNow: boolean;
      bytesInReport: number;
      bytesNow: number;
    };
    localFixtureCount: number;
    localFixtures: Array<{
      id: string;
      localPath: string;
      devicePath: string;
      presentInReport: boolean;
      presentNow: boolean;
      bytesInReport: number;
      bytesNow: number;
      sha256InReport: string;
      sha256Now: string;
    }>;
  };
  dependencyReports: {
    nextActions: {
      status: string;
      caseCount: number;
      captureCommandCount: number;
      missingEvidence: number;
      rerunGate: NativeRerunGate;
    };
    sessionScript: {
      file: string;
      sha256: string;
      lineCount: number;
      defaultMode: string;
      androidSdkPathBootstrap: {
        defaultAndroidSdkRoot: string;
        defaultPlatformToolsPath: string;
        behavior: string;
      };
      recommendedAdbCommand: string;
      recommendedAdbCommandSource: string;
      appSourceFingerprint: {
        algorithm: "sha256";
        value: string;
        files: string[];
      };
      prepareCommandCount: number;
      captureCommandCount: number;
      finalizationCommandCount: number;
      rerunGate: NativeRerunGate;
      resultEntrySummary: {
        status: string;
        caseCount: number;
        pendingSkeletonCaseCount: number;
        blockedResultEntryCaseCount: number;
        requiredFieldCount: number;
        requiredEvidencePromptCount: number;
        requiredStepPromptCount: number;
        expectedResultPromptCount: number;
        requiredOutcomeNoteCount: number;
        completionBlockerReferenceCount: number;
        evidenceToListCount: number;
        queueArtifactEvidenceCount: number;
        captureManifestReadyCommandCount: number;
        captureManifestMissingArtifactCount: number;
        defaultCandidateExists: boolean;
      };
      parserNegativeChecks: Array<{
        name: string;
        exitCode: number | null;
        stderrTail: string[];
      }>;
    };
    captureHelper: {
      file: string;
      defaultMode: string;
      androidSdkPathBootstrap: {
        defaultAndroidSdkRoot: string;
        defaultPlatformToolsPath: string;
        behavior: string;
      };
    };
    fixtureStaging: {
      status: string;
      fixturesReadyOnDevice: boolean;
      result: string;
    };
    appLaunchPrep: {
      status: string;
      launchReady: boolean;
      packageInstalled: boolean;
      mainActivityForeground: boolean;
      result: string;
    };
    deviceEvidence: {
      status: string;
      deviceEvidenceReady: boolean;
      result: string;
      appSourceFingerprint: AppSourceFingerprint;
    };
    cleanState: {
      defaultCandidateExists: boolean;
      knownTempEntryCount: number;
      residualTempEntryCount: number;
      readyForApply: boolean;
      applied: boolean;
      topLevelTempEntries: string[];
    };
  };
  nextAction: string;
  assertions: string[];
  manualCasesStillRequired: boolean;
  limitation: string;
};
const nativeManualSessionPreflightNegativeReport = JSON.parse(
  readText("docs/test-cases/native-manual-session-preflight-negative-report.json"),
) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  caseCount: number;
  cases: Array<{
    id: string;
    mutatedArtifact: string;
    expectedFailure: string;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
    passed: boolean;
  }>;
  restored: {
    sessionScript: boolean;
    sessionScriptReport: boolean;
    nextActionsReport: boolean;
    fixtureStagingReport: boolean;
    cleanStateReport: boolean;
    defaultCandidateAbsent: boolean;
  };
  finalPreflight: {
    exitCode: number | null;
    status: string;
    manualCasesStillRequired: boolean;
  };
  assertions: string[];
  limitation: string;
};
const nativeManualCandidateSkeleton = JSON.parse(
  readText("docs/test-cases/manual-native-results.completed-candidate.skeleton.json"),
) as {
  schemaVersion: number;
  updatedAt: string;
  summary: {
    overallStatus: string;
    completionClaim: string;
    testedBy: string;
    executionWindow: string;
    environments: string[];
  };
  results: Array<{
    caseId: string;
    status: string;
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
  }>;
};
const nativeManualExecutionQueueNegativeReport = JSON.parse(
  readText("docs/test-cases/native-manual-execution-queue-negative-report.json"),
) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  caseId: string;
  captureLabel: string;
  emptyArtifact: string;
  missingManifestArtifact: string;
  command: string;
  queueRun: {
    exitCode: number | null;
    signal: string | null;
    stdoutTail: string[];
    stderrTail: string[];
  };
  missingManifestRun: {
    exitCode: number | null;
    signal: string | null;
    stdoutTail: string[];
    stderrTail: string[];
  };
  preservedReports: Record<string, string>;
  assertions: string[];
  limitation: string;
};
const nativeManualResultCandidateInitReport = JSON.parse(
  readText("docs/test-cases/native-manual-result-candidate-init-report.json"),
) as {
  sourceSnapshots: SourceSnapshot[];
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  rerunGate: NativeRerunGate;
  passed: boolean;
  skeleton: string;
  suggestedCandidate: string;
  defaultCandidateExists: boolean;
  defaultSuggestedCandidateBlocked: boolean;
  defaultSuggestedCandidateBlockedReport: {
    candidate: string;
    rejectionReason: string;
  };
  createdTempCandidate: string;
  createdTempCandidateSha256: string;
  overwriteRejected: boolean;
  symlinkRejected: boolean;
  directoryRejected: boolean;
  disallowedTargetCases: Array<{
    id: string;
    candidate: string;
    exitCode: number | null;
    signal: string | null;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  candidateSafety: {
    skeletonOverallStatus: string;
    skeletonCompletionClaim: string;
    skeletonRequiredCaseCount: number;
    skeletonPendingCaseCount: number;
    skeletonTodoCount: number;
    createdCandidateIsSkeletonCopy: boolean;
    requiresRealNativeExecution: boolean;
    requiresTodoReplacement: boolean;
    requiresReadinessBeforeApply: boolean;
    notCompletionEvidence: boolean;
  };
  commands: {
    initCommand: string;
    readinessCommand: string;
    applyCommand: string;
  };
  limitation: string;
};
const nativeManualResultApplyReport = JSON.parse(readText("docs/test-cases/native-manual-result-apply-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: "not_requested" | "rejected" | "applied";
  applied: boolean;
  candidate: string | null;
  target: string;
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  rerunGate: NativeRerunGate;
  queue: {
    status: string;
    caseCount: number;
    missingEvidence: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
    captureCommandCount: number;
    nextActionCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestNotReadyCommandCount: number;
    captureManifestExpectedArtifactCount: number;
    captureManifestPresentArtifactCount: number;
    captureManifestMissingArtifactCount: number;
    queueCaptureManifestComplete: boolean;
    currentCaptureArtifactCount: number;
    currentMissingCaptureArtifactCount: number;
    currentMissingCaptureArtifacts: string[];
    queueCurrentCaptureArtifactsComplete: boolean;
    queueEvidenceComplete: boolean;
    blockedCases: Array<{
      id: string;
      missingEvidenceCount: number;
      missingRequiredEvidenceCount: number;
      missingRequiredStepCount: number;
      missingExpectedResultCount: number;
      missingRequiredOutcomeNoteCount: number;
      readyForResultEntry: string;
    }>;
    manualCasesStillRequired: boolean;
  };
  resultEntryCompletionBoundary: CompletionBoundary;
  validationCommand: string;
  applyCommand: string;
  limitation: string;
};
const nativeManualResultReadinessReport = JSON.parse(readText("docs/test-cases/native-manual-result-readiness-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: "not_requested" | "candidate_rejected" | "blocked_missing_queue_evidence" | "ready_for_apply";
  readyForApply: boolean;
  candidate: string | null;
  target: string;
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  rerunGate: NativeRerunGate;
  queue: {
    status: string;
    caseCount: number;
    missingEvidence: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
    captureCommandCount: number;
    nextActionCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestNotReadyCommandCount: number;
    captureManifestExpectedArtifactCount: number;
    captureManifestPresentArtifactCount: number;
    captureManifestMissingArtifactCount: number;
    queueCaptureManifestComplete: boolean;
    currentCaptureArtifactCount: number;
    currentMissingCaptureArtifactCount: number;
    currentMissingCaptureArtifacts: string[];
    queueCurrentCaptureArtifactsComplete: boolean;
    queueEvidenceComplete: boolean;
    blockedCases: Array<{
      id: string;
      missingEvidenceCount: number;
      missingRequiredEvidenceCount: number;
      missingRequiredStepCount: number;
      missingExpectedResultCount: number;
      missingRequiredOutcomeNoteCount: number;
      readyForResultEntry: string;
    }>;
    manualCasesStillRequired: boolean;
  };
  candidateChecks: Record<string, boolean | null>;
  resultEntryCompletionBoundary: CompletionBoundary;
  commands: {
    readinessCommand: string;
    validationCommand: string;
    applyCommand: string;
  };
  limitation: string;
};
const nativeManualResultReadinessNegativeReport = JSON.parse(readText("docs/test-cases/native-manual-result-readiness-negative-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  caseCount: number;
  sourceResults: string;
  liveResultSha256: string;
  cases: Array<{
    id: string;
    candidate: string;
    exitCode: number;
    signal: string | null;
    expectedError: string;
    matchedError: string;
    readinessStatus: string;
    stdoutTail: string[];
    stderrTail: string[];
    passed: boolean;
  }>;
  finalReadinessReport: string;
  limitation: string;
};
const nativeManualResultApplyNegativeReport = JSON.parse(readText("docs/test-cases/native-manual-result-apply-negative-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  caseCount: number;
  sourceResults: string;
  liveResultSha256: string;
  cases: Array<{
    id: string;
    candidate: string;
    exitCode: number;
    signal: string | null;
    expectedError: string;
    matchedError: string;
    stdoutTail: string[];
    stderrTail: string[];
    passed: boolean;
  }>;
  finalApplyReport: string;
  limitation: string;
};
const nativeManualCleanStateReport = JSON.parse(readText("docs/test-cases/native-manual-clean-state-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  defaultCandidate: {
    path: string;
    exists: boolean;
  };
  knownTempEntries: Array<{ path: string; exists: boolean }>;
  residualTempEntries: Array<{ path: string; type: string; bytes: number | null }>;
  guardrailReports: {
    candidateInit: {
      passed: boolean;
      suggestedCandidate: string;
      defaultCandidateExists: boolean;
    };
    readiness: {
      passed: boolean;
      status: "not_requested" | "candidate_rejected" | "blocked_missing_queue_evidence" | "ready_for_apply";
      readyForApply: boolean;
      candidate: string | null;
      queueEvidenceComplete: boolean;
      missingEvidence: number;
      captureManifestMissingArtifactCount: number;
      manualCasesStillRequired: boolean;
    };
    readinessNegative: {
      passed: boolean;
      caseCount: number;
    };
    apply: {
      passed: boolean;
      status: "not_requested" | "rejected" | "applied";
      applied: boolean;
      candidate: string | null;
      queueEvidenceComplete: boolean;
      missingEvidence: number;
      captureManifestMissingArtifactCount: number;
      manualCasesStillRequired: boolean;
    };
    applyNegative: {
      passed: boolean;
      caseCount: number;
    };
  };
  assertions: string[];
  limitation: string;
};
const nativeManualNextActionsReport = JSON.parse(readText("docs/test-cases/native-manual-next-actions-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
  };
  passed: boolean;
  status: string;
  rerunGate: NativeRerunGate;
  currentBlockers: {
    localUnblockerAvailable: boolean;
    onlineDeviceCount: number;
    deviceEvidenceStatus: string;
    fixtureStagingStatus: string;
    appLaunchPrepStatus: string;
    manualCasesStillRequired: boolean;
  };
  totals: {
    caseCount: number;
    missingEvidence: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
    captureCommandCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestMissingArtifactCount: number;
  };
  recommendedSession: NativeManualRecommendedSession;
  recommendedSequence: [
    {
      phase: "connect-target";
      status: string;
      detail: string;
      recommendedAdbCommand: string;
      recommendedAdbCommandSource: string;
      diagnosticAdbCommand: string;
      rerunGate: NativeRerunGate;
    },
    {
      phase: "prepare-device";
      commands: string[];
    },
    {
      phase: "capture-evidence";
      dryRunCommand: string;
      executionPreflightCommand: string;
      interactiveExecutionCommand: string;
      continuousExecutionCommand: string;
      deviceEvidenceGate: string;
      deviceEvidenceReadyCheck: string;
      filters: string[];
      captureProvenanceChecklist: string[];
      commandCount: number;
      cases: Array<{
        id: string;
        category: string;
        completionBlockersCoveredWhenPassed: string[];
        readyForResultEntry: string;
        missingEvidenceCount: number;
        missingRequiredEvidenceCount: number;
        missingRequiredStepCount: number;
        missingExpectedResultCount: number;
        missingRequiredOutcomeNoteCount: number;
        captureCommandCount: number;
        captureManifestMissingArtifactCount: number;
        nextCaptureCommand: string;
        nextCaptureLabel: string;
        allCaptureCommands: string[];
        notesTemplate: string;
      }>;
    },
    {
      phase: "record-and-apply-results";
      defaultCandidate: string;
      defaultCandidateExists: boolean;
      resultEntryChecklist: {
        command: string;
        markdown: string;
        report: string;
        purpose: string;
      };
      resultEntryCompletionBoundary: CompletionBoundary;
      finalizationCommands: string[];
    },
  ];
  assertions: string[];
  limitation: string;
};
const nativeManualResultEntryChecklistReport = JSON.parse(
  readText("docs/test-cases/native-manual-result-entry-checklist-report.json"),
) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: string;
  rerunGate: NativeRerunGate;
  appSourceFingerprint: {
    algorithm: "sha256";
    value: string;
    sourceReport: string;
    files: string[];
  };
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  completionBoundary: CompletionBoundary;
  summary: {
    status: string;
    caseCount: number;
    captureCommandCount: number;
    pendingSkeletonCaseCount: number;
    blockedResultEntryCaseCount: number;
    requiredFieldCount: number;
    requiredEvidencePromptCount: number;
    requiredStepPromptCount: number;
    expectedResultPromptCount: number;
    requiredOutcomeNoteCount: number;
    completionBlockerReferenceCount: number;
    evidenceToListCount: number;
    queueArtifactEvidenceCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestMissingArtifactCount: number;
    defaultCandidateExists: boolean;
    manualCasesStillRequired: boolean;
  };
  candidateFlow: {
    liveResultFile: string;
    draftSourceFile: string;
    candidateSkeletonFile: string;
    suggestedCandidateFile: string;
    defaultCandidateExists: boolean;
    candidateCheckStatus: string;
    candidateCheckBlockedReason: string;
    summaryRequirements: string[];
    requiredFieldsToUpdate: string[];
    initializationCommand: string;
    readinessCommand: string;
    applyCommand: string;
  };
  completionBlockerCoverage: Array<{
    requirement: string;
    caseIds: string[];
    caseCount: number;
    readyCaseCount: number;
    blockedCaseCount: number;
    nextCaptureCommands: string[];
    candidateReadinessCommands: string[];
    candidateApplyCommands: string[];
  }>;
  cases: Array<{
    id: string;
    title: string;
    category: string;
    completionBlockersCoveredWhenPassed: string[];
    candidateStatus: string;
    readyForResultEntry: string;
    missingEvidenceCount: number;
    missingRequiredEvidenceCount: number;
    missingRequiredStepCount: number;
    missingExpectedResultCount: number;
    missingRequiredOutcomeNoteCount: number;
    captureCommandCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestMissingArtifactCount: number;
    evidenceToListCount: number;
    queueArtifactEvidenceCount: number;
    canonicalNotesFile: string;
    notesTemplate: string;
    nextCaptureCommand: string;
    captureCommands: string[];
    candidateCheckStatus: string;
    candidateCheckBlockedReason: string;
    initializationCommand: string;
    readinessCommand: string;
    applyCommand: string;
    requiredFieldsToUpdate: string[];
    requiredEvidenceChecklist: string[];
    requiredStepChecklist: string[];
    expectedResultChecklist: string[];
    requiredOutcomeNotes: string[];
    evidenceToList: string[];
    queueArtifactEvidence: string[];
    notesReviewGuardrails: string[];
  }>;
  assertions: string[];
  limitation: string;
};
const nativeManualResultEntryChecklistText = readText("docs/test-cases/native-manual-result-entry-checklist.md");
const nativeFixtureStagingReport = JSON.parse(readText("docs/test-cases/native-fixture-staging-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: "blocked" | "staged";
  rerunGate: NativeRerunGate;
  adb: {
    adbExists: boolean;
    onlineDeviceCount: number;
    selectedSerial: string;
  };
  localFixtures: Array<{
    id: string;
    localPath: string;
    deviceFileName: string;
    purpose: string;
    devicePath: string;
    present: boolean;
    bytes: number;
    sha256: string;
  }>;
  deviceDirectory: string;
  pushResults: Array<{ id: string; devicePath: string; exitCode: number | null }>;
  assessment: {
    fixturesReadyOnDevice: boolean;
    result: string;
    reason: string;
  };
  manualCasesStillRequired: boolean;
  limitation: string;
};
const nativeAppLaunchPrepReport = JSON.parse(readText("docs/test-cases/native-app-launch-prep-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  status: "blocked" | "launched";
  rerunGate: NativeRerunGate;
  apk: {
    path: string;
    source: string;
    present: boolean;
    bytes: number;
    appSourceFingerprint: AppSourceFingerprint;
  };
  adb: {
    adbExists: boolean;
    onlineDeviceCount: number;
    selectedSerial: string;
  };
  app: {
    packageName: string;
    mainActivity: string;
    packageInstalled: boolean;
    mainActivityForeground: boolean;
  };
  evidenceArtifacts: Record<string, string>;
  screenshot?: {
    present: boolean;
    bytes: number;
    validPng?: boolean;
    width?: number;
    height?: number;
  };
  assessment: {
    launchReady: boolean;
    result: string;
    reason: string;
  };
  manualCasesStillRequired: boolean;
  limitation: string;
};
const nativeCaseEvidenceCaptureReport = JSON.parse(readText("docs/test-cases/native-case-evidence-capture-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  appSourceFingerprint: AppSourceFingerprint;
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  passed: boolean;
  status: "not_requested" | "blocked" | "captured";
  plan: string;
  caseCount: number;
  selectedCaseId: string;
  captureLabel: string;
  rerunGate: NativeRerunGate;
  adb: {
    adbExists: boolean;
    onlineDeviceCount: number;
    selectedSerial: string;
  };
  app: {
    packageName: string;
    packageInstalled: boolean;
    mainActivityForeground: boolean;
    focusArtifacts: string[];
  };
  commandExamples: Record<string, string>;
  captureCommands: Record<string, string[]>;
  notesTemplates: Record<string, string>;
  capturedArtifacts: Record<string, string>;
  screenshot?: {
    present: boolean;
    bytes: number;
    validPng?: boolean;
    width?: number;
    height?: number;
  };
  video?: {
    present: boolean;
    bytes: number;
    validMp4?: boolean;
  };
  assessment: {
    captureReady: boolean;
    result: string;
    reason: string;
  };
  manualCasesStillRequired: boolean;
  limitation: string;
};
const nativeCaseEvidenceNegativeReport = JSON.parse(readText("docs/test-cases/native-case-evidence-negative-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  caseCount: number;
  results: Array<{
    id: string;
    env: Record<string, string>;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    expectedError: string;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  preservedReport: {
    file: string;
    sha256: string;
    appSourceFingerprint: AppSourceFingerprint;
  };
  limitation: string;
};
const nativeCaseEvidenceQueuePreflightReport = JSON.parse(readText("docs/test-cases/native-case-evidence-queue-preflight-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  commandCount: number;
  videoCommandCount: number;
  caseCoverage: Array<{
    id: string;
    commandCount: number;
    passedCommandCount: number;
    videoCommandCount: number;
    commands: string[];
  }>;
  positiveResults: Array<{
    command: string;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  missingVideoResults: Array<{
    originalCommand: string;
    commandWithoutVideo: string;
    matchedError: string;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdoutTail: string[];
    stderrTail: string[];
  }>;
  rejectedCommandResults: Array<{
    name: string;
    command: string;
    matchedError: string;
  }>;
  preservedReport: {
    file: string;
    sha256: string;
    appSourceFingerprint: AppSourceFingerprint;
  };
  limitation: string;
};
const nativeNotesTemplateReport = JSON.parse(readText("docs/test-cases/native-notes-template-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  plan: string;
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  templateSource: string;
  draftSource: string;
  queueSource: string;
  totals: {
    caseCount: number;
    fixtureCount: number;
    completionBlockerReferenceCount: number;
    captureCommandCount: number;
    expectedArtifactPromptCount: number;
    requiredEvidenceCount: number;
    requiredStepCount: number;
    expectedResultCount: number;
    requiredOutcomeNoteCount: number;
    resultEntryEvidenceCount: number;
    resultEntryQueueArtifactEvidenceCount: number;
  };
  cases: Array<{
    id: string;
    notesTemplate: string;
    fixtureCount: number;
    completionBlockerReferenceCount: number;
    captureCommandCount: number;
    expectedArtifactPromptCount: number;
    requiredEvidenceCount: number;
    requiredStepCount: number;
    expectedResultCount: number;
    requiredOutcomeNoteCount: number;
    readyForResultEntry: string;
    canonicalNotesFile: string;
    suggestedCandidateFile: string;
    candidateInitializationCommand: string;
    candidateReadinessCommand: string;
    candidateApplyCommand: string;
    resultEntryEvidenceCount: number;
    resultEntryQueueArtifactEvidenceCount: number;
  }>;
  resultEntryCompletionBoundary: CompletionBoundary;
  limitation: string;
};
const nativeManualDraftReport = JSON.parse(readText("docs/test-cases/native-manual-result-draft-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  appSourceFingerprint: {
    algorithm: "sha256";
    value: string;
    files: string[];
  };
  manualPlanReport: {
    path: string;
    appSourceFingerprint: AppSourceFingerprint;
    appSourceFingerprintCurrent: boolean;
    sourceSnapshotsCurrent: boolean;
    manualCompletionAchieved: boolean;
  };
  passed: boolean;
  draft: string;
  template: string;
  plan: string;
  caseCount: number;
  resultStatus: {
    overallStatus: string;
    passed: number;
    pending: number;
    blocked: number;
    failed: number;
  };
  evidenceCounts: Record<string, number>;
  evidence: Record<string, string[]>;
  captureCommands: Record<string, string[]>;
  requiredEvidenceChecklist: Record<string, string[]>;
  requiredStepChecklist: Record<string, string[]>;
  expectedResultChecklist: Record<string, string[]>;
  requiredOutcomeNotes: Record<string, string[]>;
  observations: Record<string, string>;
  limitation: string;
};
const nativeDirectBuildAttemptReport = JSON.parse(readText("docs/test-cases/native-direct-build-attempt-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  disposablePrebuild: {
    androidDirPresent: boolean;
    wrapperPresent: boolean;
    gradleDistribution: string;
    applicationId: string;
  };
  observedAttempt: {
    prebuild: {
      exitCode: number;
      createdAndroidProject: boolean;
      generatedApplicationId: string;
    };
    gradleBuild: {
      exitCode: number;
      result: string;
      apk: {
        presentAtGeneration: boolean;
        bytes: number;
        appSourceFingerprint: AppSourceFingerprint;
        applicationId: string;
        outputFile: string;
      };
      buildLog: {
        buildSuccessful: boolean;
        completedAssembleDebug: boolean;
      };
      workaround: {
        gradleWrapperChangedInDisposableCopy: boolean;
        mavenMirrorsChangedInDisposableCopy: boolean;
      };
      networkProbe?: {
        redirectLocation: string;
        partialZipBytes: number;
      };
    };
    releaseGradleBuild: {
      exitCode: number;
      result: string;
      apk: {
        presentAtGeneration: boolean;
        bytes: number;
        appSourceFingerprint: AppSourceFingerprint;
        applicationId: string;
        variantName: string;
        outputFile: string;
      };
      buildLog: {
        buildSuccessful: boolean;
        completedAssembleRelease: boolean;
        createdEmbeddedJsBundle: boolean;
        expoExportEmbedCommand: boolean;
      };
    };
  };
  checks: string[];
  limitation: string;
};
const androidEmulatorProbeReport = JSON.parse(readText("docs/test-cases/android-emulator-probe-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  reusedExistingBootProbe?: boolean;
  refreshedAt?: string;
  sdk: {
    adbExists: boolean;
    emulatorExists: boolean;
    localLibsPresent: boolean;
  };
  avd: {
    name: string;
    configExists: boolean;
    configSummary: {
      api: string;
      device: string;
    };
  };
  bootProbe: {
    attempted: boolean;
    reachedStartup: boolean;
    adbOnline?: boolean;
    systemBootCompleted?: boolean;
    bootCompleted: boolean;
    result: string;
  };
  checks: string[];
  limitation: string;
};
const manualNativePlan = JSON.parse(readText("docs/test-cases/manual-native-plan.json")) as {
  fixtures: Array<{
    id: string;
    path: string;
    required: boolean;
    purpose: string;
  }>;
  cases: Array<{
    id: string;
    fixtures: string[];
    steps: string[];
    expectedResults: string[];
    requiredEvidence: string[];
  }>;
};
const manualFixtureById = new Map(manualNativePlan.fixtures.map((fixture) => [fixture.id, fixture]));
const expectedFixtureDetailsForCase = (caseId: string) => {
  const planCase = manualNativePlan.cases.find((manualCase) => manualCase.id === caseId);
  assert(planCase, `${caseId} manual plan case is missing`);
  return planCase.fixtures.map((fixtureId) => {
    const fixture = manualFixtureById.get(fixtureId);
    assert(fixture, `${caseId} manual plan fixture is missing catalog entry: ${fixtureId}`);
    return fixture;
  });
};
const assertNativeNotesTemplateFixtures = (caseId: string, label: string, templateText: string) => {
  const expectedFixtureDetails = expectedFixtureDetailsForCase(caseId);
  if (expectedFixtureDetails.length === 0) {
    assert(
      templateText.includes("- None required by this manual case."),
      `${label} must explicitly state when no fixture is required`,
    );
    return;
  }

  for (const fixture of expectedFixtureDetails) {
    assert(templateText.includes(fixture.id), `${label} is missing fixture id: ${fixture.id}`);
    assert(templateText.includes(fixture.path), `${label} is missing fixture path: ${fixture.path}`);
    assert(templateText.includes(fixture.purpose), `${label} is missing fixture purpose: ${fixture.id}`);
  }
};
const manualPlanReport = JSON.parse(readText("docs/test-cases/manual-native-plan-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  appSourceFingerprint: {
    algorithm: "sha256";
    value: string;
    files: string[];
  };
  manualCompletionAchieved: boolean;
  plan: {
    caseCount: number;
    requiredCaseCount: number;
    caseIds: string[];
    fixtureCount: number;
    fixtureIds: string[];
    categories: string[];
  };
  results: {
    overallStatus: string;
    passed: number;
    pending: number;
    blocked: number;
    failed: number;
    evidenceCounts: Record<string, number>;
    completionBlockersCoveredWhenPassed: Record<string, string[]>;
    expectedCompletionBlockersCoveredWhenPassed: Record<string, string[]>;
    requiredOutcomeNoteIds: Record<string, string[]>;
  };
  blockers: Array<{ caseId: string; status: string; evidenceCount: number; evidence: string[]; observations: string }>;
  limitation: string;
};
const manualPlanNegativeReport = JSON.parse(readText("docs/test-cases/manual-native-plan-negative-report.json")) as {
  sourceSnapshots: SourceSnapshot[];
  passed: boolean;
  sourceResults: string;
  caseCount: number;
  cases: Array<{
    id: string;
    fixture: string;
    exitCode: number;
    signal: string | null;
    expectedError: string;
    matchedError: string;
    stdoutTail: string[];
    stderrTail: string[];
    passed: boolean;
  }>;
  limitation: string;
};
const pixelbeadsPatternMetadata = JSON.parse(
  readText("docs/test-cases/patterns/pixelbeads-cute-cat.json"),
) as PixelbeadsPatternMetadata;
const webUiRunMatrixEvidence = `docs/test-cases/web-ui-run-report.json records a fresh ${webUiRunReport.testCount}-test desktop/mobile Playwright Web UI run`;

const expectedPixelbeadsCounts = [
  { mard: "H1", hex: "#FFFFFF", count: 209 },
  { mard: "M7", hex: "#B0A796", count: 170 },
  { mard: "H7", hex: "#010101", count: 160 },
  { mard: "H2", hex: "#FBFBFB", count: 52 },
  { mard: "E1", hex: "#F6D4CB", count: 21 },
  { mard: "G18", hex: "#FFE3D5", count: 20 },
  { mard: "M9", hex: "#A68862", count: 19 },
  { mard: "E14", hex: "#FAD4BF", count: 8 },
  { mard: "A23", hex: "#E4C8BA", count: 7 },
  { mard: "E16", hex: "#FBF4EC", count: 6 },
  { mard: "M4", hex: "#E0D4BC", count: 3 },
  { mard: "H19", hex: "#F2EEE5", count: 2 },
  { mard: "G21", hex: "#B38561", count: 1 },
  { mard: "H10", hex: "#EBEBEB", count: 1 },
  { mard: "H12", hex: "#FDF6EE", count: 1 },
];

assert.equal(localAuditReport.passed, true, "local audit report must pass");
assertSourceSnapshotsCurrent(
  "local audit report",
  localAuditReport.sourceSnapshots,
  expectedLocalAuditSourceSnapshotFiles,
);
assert.deepEqual(
  localAuditReport.steps.map((step) => ({ id: step.id, command: step.command })),
  [...expectedLocalAuditSteps],
  "local audit step command matrix changed unexpectedly",
);
assert.deepEqual(
  localAuditReport.steps.filter((step) => !step.passed),
  [],
  "local audit has failed steps",
);
const localAuditRequiredArtifactCount = localAuditReport.steps.reduce(
  (total, step) => total + step.requiredArtifacts.length,
  0,
);
const localAuditMissingArtifactCount = localAuditReport.steps.reduce(
  (total, step) => total + step.missingArtifacts.length,
  0,
);
assert(
  localAuditRequiredArtifactCount >= 50,
  "local audit must continue to track required artifacts for generated evidence steps",
);
assert.equal(localAuditMissingArtifactCount, 0, "local audit must not report missing required artifacts");
for (const step of localAuditReport.steps) {
  assert.deepEqual(step.missingArtifacts, [], `${step.id} local audit step must not report missing artifacts`);
  for (const artifact of step.requiredArtifacts) {
    assertArtifactReadyOrGeneratedByCompletionAudit(artifact, `${step.id} local audit required artifact`);
  }
}
assert(
  /reuses the existing Android emulator probe report/.test(localAuditReport.limitation) &&
    /does not replace Web Playwright reruns, native\/manual execution, or the final completion audit/.test(
      localAuditReport.limitation,
    ),
  "local audit limitation must stay explicit",
);
assert(
  /records optional QA tooling availability/.test(localAuditReport.limitation),
  "local audit limitation must mention optional QA tooling availability",
);
const assertLocalAuditNativeRerunGateOutput = (stepId: string) => {
  const step = localAuditReport.steps.find((candidate) => candidate.id === stepId);
  assert(step, `local audit must include ${stepId}`);
  assert.equal(step.passed, true, `local audit ${stepId} must pass`);
  assert(
    step.stdoutTail.some((line) => line.includes(`Native rerun gate: ${nativeUnblockerReport.rerunGate.status}`)) &&
      step.stdoutTail.some((line) =>
        line.includes(`Repeat blocked native attempts: ${String(nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts)}`),
      ) &&
      step.stdoutTail.some((line) => line.includes(`Native rerun gate reason: ${nativeUnblockerReport.rerunGate.reason}`)) &&
      step.stdoutTail.includes("Acceptable new native target signals:") &&
      nativeUnblockerReport.rerunGate.acceptableNewSignals.every((signal) => step.stdoutTail.includes(`- ${signal}`)),
    `local audit ${stepId} stdout must surface native rerun gate and acceptable new target signals`,
  );
};
assertLocalAuditNativeRerunGateOutput("native-device-evidence");
assertLocalAuditNativeRerunGateOutput("native-fixture-staging");
assertLocalAuditNativeRerunGateOutput("native-app-launch-prep");
const localQaToolingStep = localAuditReport.steps.find((step) => step.id === "qa-tooling");
assert(localQaToolingStep, "local audit must include QA tooling availability verification");
assert.equal(localQaToolingStep.passed, true, "local audit QA tooling availability verification must pass");
assertSourceSnapshotsCurrent("QA tooling report", qaToolingReport.sourceSnapshots, expectedQaToolingSourceSnapshotFiles);
assert.equal(qaToolingReport.passed, true, "QA tooling report must pass");
assert.equal(qaToolingReport.bytedcli.available, true, "QA tooling report must record bytedcli availability");
assert(
  qaToolingReport.bytedcli.pathSource === "PATH" || qaToolingReport.bytedcli.pathSource === "candidate",
  "QA tooling report must record whether bytedcli was found on PATH or via a known candidate path",
);
assert.deepEqual(
  qaToolingReport.aitest.expectedWorkflow,
  ["bytedcli aitest --help", "bytedcli aitest skill list"],
  "QA tooling report must keep the bytedcli aitest discovery workflow explicit",
);
assert.equal(qaToolingReport.aitest.available, false, "QA tooling report must preserve current aitest unavailability");
assert.equal(qaToolingReport.status, "aitest_unavailable", "QA tooling report status changed unexpectedly");
assert.equal(
  qaToolingReport.aitest.helpReturnedGenericBytedcli,
  true,
  "QA tooling report must capture that aitest help currently falls back to generic bytedcli help",
);
assert.equal(
  qaToolingReport.aitest.skillListRejectedAitest,
  true,
  "QA tooling report must capture that aitest skill list is currently rejected",
);
assert(
  /does not execute product test cases/.test(qaToolingReport.limitation) &&
    /must not be treated as completion evidence/.test(qaToolingReport.limitation),
  "QA tooling limitation must keep its evidence boundary explicit",
);
const localAndroidProbeStep = localAuditReport.steps.find((step) => step.id === "android-emulator-probe");
assert(localAndroidProbeStep, "local audit must include Android emulator probe evidence");
assert.equal(
  localAndroidProbeStep.env?.ANDROID_EMULATOR_PROBE_REUSE_EXISTING,
  "1",
  "local audit must run the Android emulator probe in explicit reuse mode instead of repeating the known no-KVM launch",
);
const localManualNegativeStep = localAuditReport.steps.find((step) => step.id === "manual-plan-negative");
assert(localManualNegativeStep, "local audit must include manual negative verification");
assert.equal(localManualNegativeStep.passed, true, "local audit manual negative verification must pass");
const localNativeResultApplyNegativeStep = localAuditReport.steps.find((step) => step.id === "native-result-apply-negative");
assert(localNativeResultApplyNegativeStep, "local audit must include native result apply negative verification");
assert.equal(localNativeResultApplyNegativeStep.passed, true, "local audit native result apply negative verification must pass");
const localNativeResultReadinessStep = localAuditReport.steps.find((step) => step.id === "native-result-readiness-noop");
assert(localNativeResultReadinessStep, "local audit must include native result readiness verification");
assert.equal(localNativeResultReadinessStep.passed, true, "local audit native result readiness verification must pass");
const localNativeResultReadinessNegativeStep = localAuditReport.steps.find((step) => step.id === "native-result-readiness-negative");
assert(localNativeResultReadinessNegativeStep, "local audit must include native result readiness negative verification");
assert.equal(localNativeResultReadinessNegativeStep.passed, true, "local audit native result readiness negative verification must pass");
assert(
  readText("scripts/verify-local-audit.ts").includes('assertUnique("local audit step ids"') &&
    readText("scripts/verify-local-audit.ts").includes("required artifacts`, step.requiredArtifacts") &&
    readText("scripts/verify-local-audit.ts").includes("assertRunnableStepCommands(steps)") &&
    readText("scripts/verify-local-audit.ts").includes("assertStepCommandScriptsAreSnapshotted(steps)"),
  "local audit must reject duplicate step ids, duplicate per-step artifacts, missing package scripts, and unsnapshotted step scripts",
);
const localInteractionFeedbackStep = localAuditReport.steps.find((step) => step.id === "interaction-feedback");
assert(localInteractionFeedbackStep, "local audit must include interaction feedback verification");
assert.equal(localInteractionFeedbackStep.passed, true, "local audit interaction feedback verification must pass");
const localInteractiveAccessibilityStep = localAuditReport.steps.find((step) => step.id === "interactive-accessibility");
assert(localInteractiveAccessibilityStep, "local audit must include interactive accessibility verification");
assert.equal(localInteractiveAccessibilityStep.passed, true, "local audit interactive accessibility verification must pass");
const localTestEvidenceIntegrityStep = localAuditReport.steps.find((step) => step.id === "test-evidence-integrity");
assert(localTestEvidenceIntegrityStep, "local audit must include test evidence integrity verification");
assert.equal(localTestEvidenceIntegrityStep.passed, true, "local audit test evidence integrity verification must pass");
const localDisabledStateConsistencyStep = localAuditReport.steps.find((step) => step.id === "disabled-state-consistency");
assert(localDisabledStateConsistencyStep, "local audit must include disabled-state consistency verification");
assert.equal(
  localDisabledStateConsistencyStep.passed,
  true,
  "local audit disabled-state consistency verification must pass",
);
const localTextInputDisabledConsistencyStep = localAuditReport.steps.find((step) => step.id === "text-input-disabled-consistency");
assert(localTextInputDisabledConsistencyStep, "local audit must include TextInput disabled-state consistency verification");
assert.equal(
  localTextInputDisabledConsistencyStep.passed,
  true,
  "local audit TextInput disabled-state consistency verification must pass",
);
const localDesignSystemStep = localAuditReport.steps.find((step) => step.id === "design-system");
assert(localDesignSystemStep, "local audit must include design system verification");
assert.equal(localDesignSystemStep.passed, true, "local audit design system verification must pass");
const localNativeManualHandoffStep = localAuditReport.steps.find((step) => step.id === "native-manual-handoff");
assert(localNativeManualHandoffStep, "local audit must include native manual handoff verification");
assert.equal(localNativeManualHandoffStep.passed, true, "local audit native manual handoff verification must pass");
const localNativeManualCaptureCommandsStep = localAuditReport.steps.find((step) => step.id === "native-manual-capture-commands");
assert(localNativeManualCaptureCommandsStep, "local audit must include native manual capture command script generation");
assert.equal(
  localNativeManualCaptureCommandsStep.passed,
  true,
  "local audit native manual capture command script generation must pass",
);
const localNativeManualEvidenceGapsStep = localAuditReport.steps.find((step) => step.id === "native-manual-evidence-gaps");
assert(localNativeManualEvidenceGapsStep, "local audit must include native manual evidence gap verification");
assert.equal(localNativeManualEvidenceGapsStep.passed, true, "local audit native manual evidence gap verification must pass");
assertLocalAuditNativeRerunGateOutput("native-manual-evidence-gaps");
const localNativeCaseEvidenceStep = localAuditReport.steps.find((step) => step.id === "native-case-evidence");
assert(localNativeCaseEvidenceStep, "local audit must include native case evidence capture");
assert.equal(localNativeCaseEvidenceStep.passed, true, "local audit native case evidence capture must pass");
assert.deepEqual(
  localNativeCaseEvidenceStep.env,
  { CASE_ID: "native-pattern-generated-grid", CAPTURE_LABEL: "busy" },
  "local audit native case evidence env changed unexpectedly",
);
assertLocalAuditNativeRerunGateOutput("native-case-evidence");
const localNativeNotesTemplateStep = localAuditReport.steps.find((step) => step.id === "native-notes-templates");
assert(localNativeNotesTemplateStep, "local audit must include native notes template verification");
assert.equal(localNativeNotesTemplateStep.passed, true, "local audit native notes template verification must pass");
const localNativeCaseEvidenceNegativeStep = localAuditReport.steps.find((step) => step.id === "native-case-evidence-negative");
assert(localNativeCaseEvidenceNegativeStep, "local audit must include native case evidence negative verification");
assert.equal(localNativeCaseEvidenceNegativeStep.passed, true, "local audit native case evidence negative verification must pass");
const localNativeCaseEvidenceQueuePreflightStep = localAuditReport.steps.find((step) => step.id === "native-case-evidence-queue-preflight");
assert(localNativeCaseEvidenceQueuePreflightStep, "local audit must include native case evidence queue preflight");
assert.equal(localNativeCaseEvidenceQueuePreflightStep.passed, true, "local audit native case evidence queue preflight must pass");
const localNativeManualExecutionQueueNegativeStep = localAuditReport.steps.find((step) => step.id === "native-manual-execution-queue-negative");
assert(localNativeManualExecutionQueueNegativeStep, "local audit must include native manual execution queue negative verification");
assert.equal(
  localNativeManualExecutionQueueNegativeStep.passed,
  true,
  "local audit native manual execution queue negative verification must pass",
);
const localNativeManualCleanStateStep = localAuditReport.steps.find((step) => step.id === "native-manual-clean-state");
assert(localNativeManualCleanStateStep, "local audit must include native manual clean-state verification");
assert.equal(
  localNativeManualCleanStateStep.passed,
  true,
  "local audit native manual clean-state verification must pass",
);
const localNativeManualNextActionsStep = localAuditReport.steps.find((step) => step.id === "native-manual-next-actions");
assert(localNativeManualNextActionsStep, "local audit must include native manual next-actions verification");
assert.equal(
  localNativeManualNextActionsStep.passed,
  true,
  "local audit native manual next-actions verification must pass",
);
const localNativeManualResultEntryChecklistStep = localAuditReport.steps.find(
  (step) => step.id === "native-manual-result-entry-checklist",
);
assert(localNativeManualResultEntryChecklistStep, "local audit must include native manual result-entry checklist verification");
assert.equal(
  localNativeManualResultEntryChecklistStep.passed,
  true,
  "local audit native manual result-entry checklist verification must pass",
);
assert(
  localAuditReport.intentionallyExcluded.some((item) => item.command === "npm run test:web") &&
    localAuditReport.intentionallyExcluded.some((item) => item.command === "native simulator or real-device manual execution"),
  "local audit must explicitly list excluded Web server and native/manual execution",
);
assertSourceSnapshotsCurrent("core report", coreReport.sourceSnapshots, expectedCoreSourceSnapshotFiles);
assert.deepEqual(coreReport.commands, ["npm run typecheck", "npm run test:core"], "core report commands changed unexpectedly");
assert.deepEqual(
  coreReport.cases.inventory,
  [
    "F2 +120 by MARD",
    "F08 +80 by COCO completion",
    "A5 -15 clamps at zero",
    "F2 0 is rejected as a no-op delta",
    "direct F2 0 apply leaves inventory records unchanged",
    "F2 -20 decrements existing stock",
    "B2 shortage is detected",
    "MARD suggestions, inventory, low-stock rows, and pattern shortages use natural prefix-number sorting",
  ],
  "core inventory case list changed unexpectedly",
);
assert.deepEqual(
  coreReport.cases.files,
  [
    "inventory workbook rows",
    "pattern workbook rows use natural MARD sorting",
    "pattern deduct deltas use natural MARD sorting",
    "backup zip manifest",
    "backup zip pattern image",
    "invalid backup zip error",
    "corrupt backup manifest error",
    "missing backup manifest error",
    "incompatible backup manifest error",
    "incomplete backup manifest error",
    "import merge",
    "responsive backup import sanitizer matches the sync sanitizer",
  ],
  "core file case list changed unexpectedly",
);
assert.deepEqual(
  coreReport.cases.storage,
  [
    "missing active account falls back to first visible account",
    "orphan account data is dropped during load normalization",
    "missing account data slots are recreated as empty inventory and pattern lists",
    "persisted inventory and pattern metadata are sanitized during load normalization",
    "responsive state normalization matches synchronous semantics",
  ],
  "core storage case list changed unexpectedly",
);
assert.deepEqual(
  coreReport.cases.recognition,
  [
    "generated 10x10 JPEG grid",
    "grid-color-count method",
    "F2=40, B2=30, C5=15",
    "white cells ignored",
    "non-29px rectangular grid cells counted by detected grid lines",
    "variable grid counts F2=36, B2=24, C5=12, H7=1",
    "one-cell rare colors are kept in grid recognition",
    "single-color grid counts H7=64",
    "generated two-color legend usage labels",
    "two-color legend counts F2=7, B2=3",
    "extended single-letter and ZG-series MARD legend prefixes are recognized",
    "extended-prefix legend counts A1=5, C5=4, ZG1=3, D4=2, ZG8=1",
    "generated complete legend usage labels",
    "legend-usage priority over conflicting grid counts",
    "legend counts F2=12, F3=8, F4=6, G1=4, H7=2",
    "incomplete legend usage fails instead of falling back to grid counts",
    "zero-count legend usage fails instead of saving no-op bead counts",
  ],
  "core recognition case list changed unexpectedly",
);
assert.equal(
  coreReport.artifacts.generatedGridPattern,
  "docs/test-cases/patterns/generated-grid-pattern.jpg",
  "core generated grid artifact path changed unexpectedly",
);
assert.equal(
  coreReport.artifacts.generatedVariableCellGridPattern,
  "docs/test-cases/patterns/generated-variable-cell-grid-pattern.jpg",
  "core generated variable-cell grid artifact path changed unexpectedly",
);
assert.equal(
  coreReport.artifacts.generatedSingleColorGridPattern,
  "docs/test-cases/patterns/generated-single-color-grid-pattern.jpg",
  "core generated single-color grid artifact path changed unexpectedly",
);
assert.equal(
  coreReport.artifacts.generatedTwoColorLegendPattern,
  "docs/test-cases/patterns/generated-two-color-legend-pattern.jpg",
  "core generated two-color legend artifact path changed unexpectedly",
);
assert.equal(
  coreReport.artifacts.generatedExtendedPrefixLegendPattern,
  "docs/test-cases/patterns/generated-extended-prefix-legend-pattern.jpg",
  "core generated extended-prefix legend artifact path changed unexpectedly",
);
assert.equal(
  coreReport.artifacts.generatedLegendPriorityPattern,
  "docs/test-cases/patterns/generated-legend-priority-pattern.jpg",
  "core generated legend artifact path changed unexpectedly",
);
assert.equal(
  coreReport.artifacts.generatedIncompleteLegendPattern,
  "docs/test-cases/patterns/generated-incomplete-legend-pattern.jpg",
  "core generated incomplete legend artifact path changed unexpectedly",
);
assert.equal(
  coreReport.artifacts.generatedZeroCountLegendPattern,
  "docs/test-cases/patterns/generated-zero-count-legend-pattern.jpg",
  "core generated zero-count legend artifact path changed unexpectedly",
);
assert(fileExists(coreReport.artifacts.generatedGridPattern), "core generated grid artifact is missing");
assert(fileExists(coreReport.artifacts.generatedVariableCellGridPattern), "core generated variable-cell grid artifact is missing");
assert(fileExists(coreReport.artifacts.generatedSingleColorGridPattern), "core generated single-color grid artifact is missing");
assert(fileExists(coreReport.artifacts.generatedTwoColorLegendPattern), "core generated two-color legend artifact is missing");
assert(fileExists(coreReport.artifacts.generatedExtendedPrefixLegendPattern), "core generated extended-prefix legend artifact is missing");
assert(fileExists(coreReport.artifacts.generatedLegendPriorityPattern), "core generated legend artifact is missing");
assert(fileExists(coreReport.artifacts.generatedIncompleteLegendPattern), "core generated incomplete legend artifact is missing");
assert(fileExists(coreReport.artifacts.generatedZeroCountLegendPattern), "core generated zero-count legend artifact is missing");
assert.equal(coreReport.inventoryResults.acceptedDeltaCount, 3, "core inventory accepted delta count changed unexpectedly");
assert.equal(coreReport.inventoryResults.ignoredInvalidDelta, true, "core inventory invalid-delta behavior changed unexpectedly");
assert.equal(coreReport.inventoryResults.rejectedFractionalDelta, true, "core inventory fractional-delta behavior changed unexpectedly");
assert.equal(coreReport.inventoryResults.rejectedZeroDelta, true, "core inventory zero-delta behavior changed unexpectedly");
assert.equal(coreReport.inventoryResults.ignoredAppliedZeroDelta, true, "core inventory direct zero-delta behavior changed unexpectedly");
assert.equal(coreReport.inventoryResults.responsiveApplyMatches, true, "core responsive inventory apply result changed unexpectedly");
assert.deepEqual(
  coreReport.inventoryResults.afterInitialDeltas,
  { F2: 120, B2: 80, A5: 0 },
  "core initial inventory counts changed unexpectedly",
);
assert.deepEqual(
  coreReport.inventoryResults.afterUpdateDeltas,
  { F2: 100, B2: 80, A5: 42 },
  "core updated inventory counts changed unexpectedly",
);
assert.deepEqual(
  coreReport.inventoryResults.naturalMardSort,
  ["A2", "A10", "ZG2", "ZG8"],
  "core natural MARD sort result changed unexpectedly",
);
assert.deepEqual(
  coreReport.inventoryResults.lowStockTieBreakSort,
  ["A2", "A10", "ZG2", "ZG8"],
  "core low-stock natural MARD tie-break sort result changed unexpectedly",
);
assert.deepEqual(
  coreReport.inventoryResults.patternShortageSort,
  ["A2", "A10", "ZG2", "ZG8"],
  "core pattern-shortage natural MARD sort result changed unexpectedly",
);
assert.deepEqual(
  coreReport.inventoryResults.shortage,
  [{ mard: "B2", coco: "F08", available: 80, missing: 20 }],
  "core shortage result changed unexpectedly",
);
assert.deepEqual(
  coreReport.fileResults.inventoryWorkbook,
  { rowCount: 2, firstRow: { mard: "F2", coco: "C02", count: 100 } },
  "core inventory workbook result changed unexpectedly",
);
assert.deepEqual(
  coreReport.fileResults.patternWorkbook,
  {
    rowCount: 2,
    rowOrder: ["B2", "F2"],
    firstRow: { mard: "B2", coco: "F08", count: 8, color: "#64F343" },
    patternDeltaSortOrder: ["B2", "F2"],
    responsiveForcedDeductMatches: true,
  },
  "core pattern workbook result changed unexpectedly",
);
assert.deepEqual(
  coreReport.fileResults.backup,
  {
    schema: "bead-count-backup",
    version: 1,
    accountName: "测试账号",
    inventoryCount: 2,
    patternCount: 1,
    patternImagePath: "patterns/pattern_test.jpg",
    patternImagePresent: true,
    missingImageExport: {
      patternCount: 2,
      missingImagePath: null,
      readableImagePath: "patterns/pattern_export_image_ok.jpg",
      readableImagePresent: true,
    },
    unsafeImageNameExport: {
      pattern_empty_name: "patterns/pattern_empty_name.jpg",
      pattern_dot_name: "patterns/pattern_dot_name.jpg",
      "...": "patterns/pattern.jpg",
    },
  },
  "core backup result changed unexpectedly",
);
assert.deepEqual(
  coreReport.fileResults.backupErrors,
  {
    invalidZip: "备份文件无法读取，请选择由本应用导出的完整备份 ZIP。",
    corruptManifest: "备份文件清单无法解析，请重新导出完整备份后再导入。",
    missingManifest: "备份文件缺少 bead-count-backup.json",
    incompatibleManifest: "备份文件格式不兼容",
    incompleteManifest: "备份文件内容不完整，请重新导出完整备份后再导入。",
  },
  "core backup parse error coverage changed unexpectedly",
);
assert.deepEqual(
  coreReport.fileResults.merge,
  {
    inventoryCount: 2,
    patternCount: 1,
    sanitizedInventory: [{ mard: "F2", coco: "C02", count: 5 }],
    sanitizedPatternCount: 2,
    sanitizedPatternBeads: [
      {
        id: "pattern_dirty",
        status: "deducted",
        recognitionStatus: "success",
        recognition: { confidence: "low", note: "历史图纸记录。" },
        deductedDeltas: [{ mard: "F2", coco: "C02", delta: -1 }],
        beads: [{ mard: "F2", coco: "C02", count: 2 }],
      },
      {
        id: "pattern_invalid_status",
        status: "available",
        recognitionStatus: "success",
        recognition: { method: "grid-color-count", confidence: "medium", note: "测试图纸。" },
        deductedDeltas: [],
        beads: [{ mard: "B2", coco: "F08", count: 4 }],
      },
    ],
    responsiveSanitizerMatches: true,
    invalidPayloadBecomesEmpty: true,
  },
  "core import merge result changed unexpectedly",
);
assert.deepEqual(
  coreReport.storageResults,
  {
    activeAccountId: "acct_keep",
    accountIds: ["acct_keep", "acct_empty"],
    dataAccountIds: ["acct_empty", "acct_keep"],
    responsiveMatchesSync: true,
    emptyAccountData: { inventory: [], patterns: [] },
    keptInventory: [{ mard: "F2", coco: "C02", count: 3 }],
    keptPatterns: [
      {
        id: "pattern_keep",
        status: "deducted",
        recognitionStatus: "success",
        recognition: { confidence: "low", note: "历史图纸记录。" },
        deductedDeltas: [{ mard: "F2", coco: "C02", delta: -1 }],
        beads: [{ mard: "F2", coco: "C02", count: 2 }],
      },
    ],
  },
  "core storage normalization result changed unexpectedly",
);
assert.equal(coreReport.recognitionResults.grid.method, "grid-color-count", "core grid recognition method changed unexpectedly");
assert.equal(coreReport.recognitionResults.grid.confidence, "medium", "core grid recognition confidence changed unexpectedly");
assert.deepEqual(
  coreReport.recognitionResults.grid.beads.map((bead) => [bead.mard, bead.coco, bead.count, bead.colorHex]),
  [
    ["F2", "C02", 40, "#F73D48"],
    ["B2", "F08", 30, "#64F343"],
    ["C5", "H07", 15, "#06ABE3"],
  ],
  "core grid recognition counts changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.variableCellGrid.method,
  "grid-color-count",
  "core variable-cell grid recognition method changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.variableCellGrid.confidence,
  "medium",
  "core variable-cell grid recognition confidence changed unexpectedly",
);
assert.deepEqual(
  coreReport.recognitionResults.variableCellGrid.beads.map((bead) => [bead.mard, bead.coco, bead.count, bead.colorHex]),
  [
    ["F2", "C02", 36, "#F73D48"],
    ["B2", "F08", 24, "#64F343"],
    ["C5", "H07", 12, "#06ABE3"],
    ["H7", "B09", 1, "#010101"],
  ],
  "core variable-cell grid recognition counts changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.singleColorGrid.method,
  "grid-color-count",
  "core single-color grid recognition method changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.singleColorGrid.confidence,
  "medium",
  "core single-color grid recognition confidence changed unexpectedly",
);
assert.deepEqual(
  coreReport.recognitionResults.singleColorGrid.beads.map((bead) => [bead.mard, bead.coco, bead.count, bead.colorHex]),
  [["H7", "B09", 64, "#010101"]],
  "core single-color grid recognition counts changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.twoColorLegend.method,
  "legend-usage",
  "core two-color legend recognition method changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.twoColorLegend.confidence,
  "high",
  "core two-color legend recognition confidence changed unexpectedly",
);
assert.deepEqual(
  coreReport.recognitionResults.twoColorLegend.beads.map((bead) => [bead.mard, bead.coco, bead.count, bead.colorHex]),
  [
    ["F2", "C02", 7, "#F73D48"],
    ["B2", "F08", 3, "#64F343"],
  ],
  "core two-color legend recognition counts changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.extendedPrefixLegend.method,
  "legend-usage",
  "core extended-prefix legend recognition method changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.extendedPrefixLegend.confidence,
  "high",
  "core extended-prefix legend recognition confidence changed unexpectedly",
);
assert.deepEqual(
  coreReport.recognitionResults.extendedPrefixLegend.beads.map((bead) => [bead.mard, bead.coco, bead.count, bead.colorHex]),
  [
    ["A1", "E02", 5, "#FAF5CD"],
    ["C5", "H07", 4, "#06ABE3"],
    ["ZG1", "GB01", 3, "#DAABB3"],
    ["D4", "H20", 2, "#162C7E"],
    ["ZG8", "GB08", 1, "#AB91C0"],
  ],
  "core extended-prefix legend recognition counts changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.legendPriority.method,
  "legend-usage",
  "core legend recognition method changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.legendPriority.confidence,
  "high",
  "core legend recognition confidence changed unexpectedly",
);
assert.deepEqual(
  coreReport.recognitionResults.legendPriority.beads.map((bead) => [bead.mard, bead.coco, bead.count, bead.colorHex]),
  [
    ["F2", "C02", 12, "#F73D48"],
    ["F3", "C03", 8, "#EF4D3E"],
    ["F4", "C06", 6, "#F92B40"],
    ["G1", "Z02", 4, "#FFE4D3"],
    ["H7", "B09", 2, "#010101"],
  ],
  "core legend recognition counts changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.incompleteLegend.error,
  "图纸色号栏识别不完整：检测到 2 个色号标签，成功读取 1 个。为避免错误扣减，未保存本次结果。请放大或裁正图纸后重试。",
  "core incomplete legend recognition error changed unexpectedly",
);
assert.equal(
  coreReport.recognitionResults.zeroCountLegend.error,
  "图纸色号栏识别不完整：检测到 2 个色号标签，成功读取 1 个。为避免错误扣减，未保存本次结果。请放大或裁正图纸后重试。",
  "core zero-count legend recognition error changed unexpectedly",
);
assert.equal(recognitionResponsivenessReport.passed, true, "recognition responsiveness report must pass");
assertSourceSnapshotsCurrent(
  "recognition responsiveness report",
  recognitionResponsivenessReport.sourceSnapshots,
  expectedRecognitionResponsivenessSourceSnapshotFiles,
);
assert.deepEqual(
  recognitionResponsivenessReport.checks.map((check) => check.id),
  [
    "shared-yield-primitive",
    "palette-loop-yields",
    "legend-component-yields",
    "grid-cell-yields",
    "body-scan-yields",
    "app-recognition-phase-feedback",
  ],
  "recognition responsiveness check list changed unexpectedly",
);
assert.deepEqual(
  Object.fromEntries(
    recognitionResponsivenessReport.checks.map((check) => [
      check.id,
      {
        requirement: check.requirement,
        snippetCount: check.snippetCount,
      },
    ]),
  ),
  expectedRecognitionResponsivenessMatrix,
  "recognition responsiveness requirement and snippet matrix changed unexpectedly",
);
assert.deepEqual(
  recognitionResponsivenessReport.recognitionMethods,
  {
    grid: "grid-color-count",
    variableCellGrid: "grid-color-count",
    singleColorGrid: "grid-color-count",
    twoColorLegend: "legend-usage",
    extendedPrefixLegend: "legend-usage",
    legendPriority: "legend-usage",
  },
  "recognition responsiveness method matrix changed unexpectedly",
);
assert(
  /does not measure native frame timing or replace real-device responsiveness observation/.test(
    recognitionResponsivenessReport.limitation,
  ),
  "recognition responsiveness limitation must keep native runtime gap explicit",
);
assert.equal(patternSummaryPerformanceReport.passed, true, "pattern summary performance report must pass");
assertSourceSnapshotsCurrent(
  "pattern summary performance report",
  patternSummaryPerformanceReport.sourceSnapshots,
  expectedPatternSummaryPerformanceSourceSnapshotFiles,
);
assert.deepEqual(
  patternSummaryPerformanceReport.checks.map((check) => check.id),
  [
    "inventory-count-map",
    "single-pattern-summary-pass",
    "active-account-summary-reuse",
    "active-pattern-filter-map-reuse",
    "account-list-summary-reuse",
    "behavior-pinned-by-web-tests",
    "precomputed-pattern-disabled-states",
    "synchronous-pattern-window-reset",
  ],
  "pattern summary performance check list changed unexpectedly",
);
assert.deepEqual(
  {
    checkedSnippetCount: patternSummaryPerformanceReport.checkedSnippetCount,
    checks: Object.fromEntries(
      patternSummaryPerformanceReport.checks.map((check) => [
        check.id,
        {
          requirement: check.requirement,
          evidenceCount: check.evidence.length,
        },
      ]),
    ),
  },
  expectedPatternSummaryPerformanceMatrix,
  "pattern summary performance matrix changed unexpectedly",
);
assert(
  /does not measure native frame timing or replace real-device responsiveness observation/.test(
    patternSummaryPerformanceReport.limitation,
  ),
  "pattern summary performance limitation must keep native runtime gap explicit",
);
assert.equal(inventorySummaryPerformanceReport.passed, true, "inventory summary performance report must pass");
assertSourceSnapshotsCurrent(
  "inventory summary performance report",
  inventorySummaryPerformanceReport.sourceSnapshots,
  expectedInventorySummaryPerformanceSourceSnapshotFiles,
);
assert.deepEqual(
  inventorySummaryPerformanceReport.checks.map((check) => check.id),
  [
    "single-inventory-summary-pass",
    "mapped-inventory-preview-counts",
    "low-stock-action-reuse",
    "export-total-reuse",
    "verifier-contracts-updated",
    "precomputed-inventory-disabled-states",
    "synchronous-inventory-window-reset",
  ],
  "inventory summary performance check list changed unexpectedly",
);
assert.deepEqual(
  {
    checkedSnippetCount: inventorySummaryPerformanceReport.checkedSnippetCount,
    checks: Object.fromEntries(
      inventorySummaryPerformanceReport.checks.map((check) => [
        check.id,
        {
          requirement: check.requirement,
          evidenceCount: check.evidence.length,
        },
      ]),
    ),
  },
  expectedInventorySummaryPerformanceMatrix,
  "inventory summary performance matrix changed unexpectedly",
);
assert(
  /does not measure native frame timing or replace real-device responsiveness observation/.test(
    inventorySummaryPerformanceReport.limitation,
  ),
  "inventory summary performance limitation must keep native runtime gap explicit",
);
assert.equal(accountSummaryPerformanceReport.passed, true, "account summary performance report must pass");
assertSourceSnapshotsCurrent(
  "account summary performance report",
  accountSummaryPerformanceReport.sourceSnapshots,
  expectedAccountSummaryPerformanceSourceSnapshotFiles,
);
assert.deepEqual(
  accountSummaryPerformanceReport.checks.map((check) => check.id),
  [
    "single-account-card-summary-helper",
    "memoized-account-card-summaries",
    "render-scan-regression-removed",
    "account-list-windowing",
    "pattern-verifier-updated",
    "synchronous-account-window-reset",
  ],
  "account summary performance check list changed unexpectedly",
);
assert.deepEqual(
  {
    checkedSnippetCount: accountSummaryPerformanceReport.checkedSnippetCount,
    checks: Object.fromEntries(
      accountSummaryPerformanceReport.checks.map((check) => [
        check.id,
        {
          requirement: check.requirement,
          evidenceCount: check.evidence.length,
        },
      ]),
    ),
  },
  expectedAccountSummaryPerformanceMatrix,
  "account summary performance matrix changed unexpectedly",
);
assert(
  /does not measure native frame timing or replace real-device responsiveness observation/.test(
    accountSummaryPerformanceReport.limitation,
  ),
  "account summary performance limitation must keep native runtime gap explicit",
);
assert.equal(
  uiArtifactReport.screenshots.length,
  expectedUiScreenshotIds.length,
  "UI artifact report screenshot count changed unexpectedly",
);
assert.equal(
  uiArtifactReport.reports.length,
  expectedUiReportIds.length,
  "UI artifact report report count changed unexpectedly",
);
assertSourceSnapshotsCurrent(
  "UI artifact report",
  uiArtifactReport.sourceSnapshots,
  expectedUiArtifactSourceSnapshotFiles,
);
assertSourceSnapshotsCurrent(
  "Web UI run report",
  webUiRunReport.sourceSnapshots,
  expectedWebUiRunSourceSnapshotFiles,
);
assert.equal(webUiRunReport.passed, true, "Web UI run report must pass");
assert.equal(webUiRunReport.command, "npx playwright test --reporter=json", "Web UI run command changed unexpectedly");
assert.match(webUiRunReport.appUrl, /^https?:\/\//, "Web UI run report must record APP_URL");
assert.deepEqual(webUiRunReport.expectedProjects.sort(), [...expectedUiProjects].sort(), "Web UI run project list changed unexpectedly");
assert.deepEqual(
  webUiRunReport.expectedTitles.sort(),
  [...expectedWebUiRunTitles].sort(),
  "Web UI run title list changed unexpectedly",
);
assert.equal(webUiRunReport.titleCount, expectedWebUiRunTitles.length, "Web UI run title count changed unexpectedly");
assert.equal(webUiRunReport.projectCount, expectedUiProjects.length, "Web UI run project count changed unexpectedly");
assert.equal(webUiRunReport.testCount, expectedUiProjects.length * expectedWebUiRunTitles.length, "Web UI run test count changed unexpectedly");
assert.deepEqual(
  webUiRunReport.tests.filter((test) => test.status !== "passed"),
  [],
  "Web UI run report has non-passed tests",
);
assert(
  webUiRunReport.tests.every((test) => expectedUiProjects.includes(test.project as (typeof expectedUiProjects)[number])),
  "Web UI run report contains an unexpected project",
);
assert(webUiRunReport.tests.every((test) => test.durationMs > 0), "Web UI run report must include positive durations");
assert(
  /does not execute native picker, share-sheet, gesture, or real-device visual review cases/.test(webUiRunReport.limitation),
  "Web UI run limitation must keep native/manual gap explicit",
);
assert.equal(interactionFeedbackReport.passed, true, "interaction feedback report must pass");
assertSourceSnapshotsCurrent(
  "interaction feedback report",
  interactionFeedbackReport.sourceSnapshots,
  expectedInteractionFeedbackSourceSnapshotFiles,
);
const interactionFeedbackComputedSummary = {
  contractCount: interactionFeedbackReport.contracts.length,
  longActionEntryPointCount: interactionFeedbackReport.longActionEntryPoints.length,
  sourceCheckCount:
    interactionFeedbackReport.contracts.reduce((total, contract) => total + contract.sourceCheckCount, 0) +
    interactionFeedbackReport.longActionEntryPoints.reduce((total, entryPoint) => total + entryPoint.sourceCheckCount, 0),
  reportReferenceCount:
    interactionFeedbackReport.contracts.reduce(
      (total, contract) => total + contract.reportEvidence.reduce((itemTotal, evidence) => itemTotal + evidence.reportCount, 0),
      0,
    ) +
    interactionFeedbackReport.longActionEntryPoints.reduce(
      (total, entryPoint) => total + entryPoint.reportEvidence.reduce((itemTotal, evidence) => itemTotal + evidence.reportCount, 0),
      0,
    ),
  checkedItemCount:
    interactionFeedbackReport.contracts.reduce(
      (total, contract) => total + contract.reportEvidence.reduce((itemTotal, evidence) => itemTotal + evidence.checkedItems.length, 0),
      0,
    ) +
    interactionFeedbackReport.longActionEntryPoints.reduce(
      (total, entryPoint) =>
        total + entryPoint.reportEvidence.reduce((itemTotal, evidence) => itemTotal + evidence.checkedItems.length, 0),
      0,
    ),
};
assert.deepEqual(
  interactionFeedbackReport.summary,
  interactionFeedbackComputedSummary,
  "interaction feedback summary must match contract and long-action details",
);
assert.deepEqual(
  interactionFeedbackReport.contracts.map((contract) => contract.id),
  [...expectedInteractionFeedbackContractIds],
  "interaction feedback contract list changed unexpectedly",
);
assert.deepEqual(
  interactionFeedbackReport.contracts.map((contract) => ({
    id: contract.id,
    sourceCheckCount: contract.sourceCheckCount,
    reportEvidenceCount: contract.reportEvidence.length,
    reportCount: contract.reportEvidence.reduce((total, evidence) => total + evidence.reportCount, 0),
    checkedItemCount: contract.reportEvidence.reduce((total, evidence) => total + evidence.checkedItems.length, 0),
  })),
  [...expectedInteractionFeedbackContractEvidence],
  "interaction feedback contract evidence matrix changed unexpectedly",
);
for (const contract of interactionFeedbackReport.contracts) {
  assert(contract.requirement.length > 0, `${contract.id} must describe its feedback requirement`);
  for (const evidence of contract.reportEvidence) {
    assert.equal(evidence.reportCount, evidence.reports.length, `${contract.id} report evidence count changed unexpectedly`);
    for (const report of evidence.reports) {
      assert(fileExists(path.join("docs/test-cases/ui", report)), `${contract.id} saved UI report is missing: ${report}`);
    }
  }
}
assert.deepEqual(
  interactionFeedbackReport.longActionEntryPoints.map((entryPoint) => entryPoint.id),
  [...expectedLongActionEntryPointIds],
  "interaction feedback long-action entry point list changed unexpectedly",
);
assert.deepEqual(
  interactionFeedbackReport.longActionEntryPoints.map((entryPoint) => ({
    id: entryPoint.id,
    label: entryPoint.label,
    sourceCheckCount: entryPoint.sourceCheckCount,
    reportEvidenceCount: entryPoint.reportEvidence.length,
    reportCount: entryPoint.reportEvidence.reduce((total, evidence) => total + evidence.reportCount, 0),
    checkedItemCount: entryPoint.reportEvidence.reduce((total, evidence) => total + evidence.checkedItems.length, 0),
  })),
  [...expectedLongActionEntryPointEvidence],
  "interaction feedback long-action entry point evidence matrix changed unexpectedly",
);
for (const entryPoint of interactionFeedbackReport.longActionEntryPoints) {
  assert(entryPoint.label.length > 0, `${entryPoint.id} must describe the long-action control label`);
  assert(
    entryPoint.sourceCheckCount >= 6,
    `${entryPoint.id} must include source checks for disabled state, accessibility busy state, and guarded handler`,
  );
  assert(entryPoint.reportEvidence.length > 0, `${entryPoint.id} must include saved UI report evidence`);
  for (const evidence of entryPoint.reportEvidence) {
    assert.equal(
      evidence.reportCount,
      evidence.reports.length,
      `${entryPoint.id} report evidence count changed unexpectedly`,
    );
    assert(evidence.reports.length > 0, `${entryPoint.id} must reference saved UI reports`);
    assert(evidence.checkedItems.length > 0, `${entryPoint.id} must reference checked report items`);
    for (const report of evidence.reports) {
      assert(fileExists(path.join("docs/test-cases/ui", report)), `${entryPoint.id} saved UI report is missing: ${report}`);
    }
  }
}
assert(
  /does not execute native picker, share-sheet, gesture, or real-device responsiveness cases/.test(
    interactionFeedbackReport.limitation,
  ),
  "interaction feedback limitation must keep native/manual gap explicit",
);
assert.equal(interactiveAccessibilityReport.passed, true, "interactive accessibility report must pass");
assertSourceSnapshotsCurrent(
  "interactive accessibility report",
  interactiveAccessibilityReport.sourceSnapshots,
  expectedInteractiveAccessibilitySourceSnapshotFiles,
);
assert(
  interactiveAccessibilityReport.checkedElementCount === interactiveAccessibilityReport.checkedElements.length,
  "interactive accessibility report count must match checked elements",
);
assert.deepEqual(
  {
    Pressable: interactiveAccessibilityReport.counts.Pressable,
    TextInput: interactiveAccessibilityReport.counts.TextInput,
    Image: interactiveAccessibilityReport.counts.Image,
    ActivityIndicator: interactiveAccessibilityReport.counts.ActivityIndicator,
    progressbar: interactiveAccessibilityReport.counts.progressbar,
  },
  expectedInteractiveAccessibilityCounts,
  "interactive accessibility element type counts changed unexpectedly",
);
assert.deepEqual(
  {
    checkedElementCount: interactiveAccessibilityReport.checkedElementCount,
    checkedDisabledPressableCount: interactiveAccessibilityReport.checkedDisabledPressableCount,
    checkedEnabledPressableExceptionCount: interactiveAccessibilityReport.checkedEnabledPressableExceptionCount,
    checkedModalCount: interactiveAccessibilityReport.checkedModalCount,
    checkedLiveRegionCount: interactiveAccessibilityReport.checkedLiveRegionCount,
  },
  expectedInteractiveAccessibilityMatrix,
  "interactive accessibility coverage matrix changed unexpectedly",
);
assert(
  interactiveAccessibilityReport.checkedDisabledPressableCount ===
    interactiveAccessibilityReport.checkedDisabledPressables.length,
  "interactive accessibility report disabled Pressable count must match checked disabled controls",
);
assert.equal(
  interactiveAccessibilityReport.checkedEnabledPressableExceptionCount,
  expectedInteractiveAccessibilityMatrix.checkedEnabledPressableExceptionCount,
  "interactive accessibility report must keep the enabled-only Pressable exception explicit",
);
assert.equal(
  interactiveAccessibilityReport.checkedEnabledPressableExceptionCount,
  interactiveAccessibilityReport.checkedEnabledPressableExceptions.length,
  "interactive accessibility report enabled-only exception count must match checked exceptions",
);
assert(
  interactiveAccessibilityReport.checkedEnabledPressableExceptions.every((exception) =>
    /ColorCodeInput suggestion options/.test(exception.reason),
  ),
  "interactive accessibility report enabled-only exception must stay limited to ColorCodeInput suggestions",
);
assert.equal(
  interactiveAccessibilityReport.checkedModalCount,
  expectedInteractiveAccessibilityMatrix.checkedModalCount,
  "interactive accessibility report must cover every app modal",
);
assert.equal(
  interactiveAccessibilityReport.checkedModalCount,
  interactiveAccessibilityReport.checkedModals.length,
  "interactive accessibility report modal count must match checked modals",
);
assert.equal(
  interactiveAccessibilityReport.checkedLiveRegionCount,
  interactiveAccessibilityReport.checkedLiveRegions.length,
  "interactive accessibility report live-region count must match checked live regions",
);
assert.deepEqual(
  interactiveAccessibilityReport.checkedLiveRegions.map((region) => region.label),
  [...expectedInteractiveAccessibilityLiveRegionLabels],
  "interactive accessibility live-region label list changed unexpectedly",
);
assert.deepEqual(
  interactiveAccessibilityReport.assertions,
  [...expectedInteractiveAccessibilityAssertions],
  "interactive accessibility label, role, and progress assertion list changed unexpectedly",
);
assert(
  /does not replace native screen-reader or device accessibility testing/.test(interactiveAccessibilityReport.limitation),
  "interactive accessibility limitation must keep native/accessibility gap explicit",
);
assert.equal(testEvidenceIntegrityReport.passed, true, "test evidence integrity report must pass");
assertSourceSnapshotsCurrent(
  "test evidence integrity report",
  testEvidenceIntegrityReport.sourceSnapshots,
  expectedTestEvidenceIntegritySourceSnapshotFiles,
);
assert.equal(
  testEvidenceIntegrityReport.fileCount,
  Object.values(expectedTestEvidenceCountsByExtension).reduce((total, count) => total + count, 0),
  "test evidence integrity report file count changed unexpectedly",
);
assert.equal(
  testEvidenceIntegrityReport.fileCount,
  testEvidenceIntegrityReport.files.length,
  "test evidence integrity report file count must match listed files",
);
assert(testEvidenceIntegrityReport.totalBytes > 0, "test evidence integrity report must include total bytes");
assert.deepEqual(
  testEvidenceIntegrityReport.countsByExtension,
  expectedTestEvidenceCountsByExtension,
  "test evidence integrity report extension matrix changed unexpectedly",
);
const actualAllowedEmptyEvidenceFiles = testEvidenceIntegrityReport.files
  .filter((file) => file.allowedEmpty)
  .map((file) => file.file)
  .sort();
assert.deepEqual(
  testEvidenceIntegrityReport.allowedEmptyFiles,
  actualAllowedEmptyEvidenceFiles,
  "test evidence integrity report allowed empty files must match listed file metadata",
);
assert.deepEqual(
  testEvidenceIntegrityReport.allowedEmptyFiles,
  [...expectedAllowedEmptyEvidenceFiles],
  "test evidence integrity report allowed empty file list changed unexpectedly",
);
assert(
  testEvidenceIntegrityReport.files.every((file) => file.bytes > 0 || file.allowedEmpty),
  "test evidence integrity report must only allow empty files when explicitly marked",
);
const actualAllowedInvalidSignatureEvidenceFiles = testEvidenceIntegrityReport.files
  .filter((file) => file.allowedInvalidSignature)
  .map((file) => file.file)
  .sort();
assert.deepEqual(
  testEvidenceIntegrityReport.allowedInvalidSignatureFiles,
  actualAllowedInvalidSignatureEvidenceFiles,
  "test evidence integrity report allowed invalid signature files must match listed file metadata",
);
assert.deepEqual(
  testEvidenceIntegrityReport.allowedInvalidSignatureFiles,
  ["docs/test-cases/ui/web-invalid-backup.zip"],
  "test evidence integrity report must only allow the intentional invalid backup negative fixture to skip ZIP signature validation",
);
assert.deepEqual(
  testEvidenceIntegrityReport.assertions,
  [...expectedTestEvidenceIntegrityAssertions],
  "test evidence integrity report assertion list changed unexpectedly",
);
assert(
  /does not execute native\/manual workflows/.test(testEvidenceIntegrityReport.limitation),
  "test evidence integrity limitation must keep native/manual gap explicit",
);
assert.equal(disabledStateConsistencyReport.passed, true, "disabled-state consistency report must pass");
assertSourceSnapshotsCurrent(
  "disabled-state consistency report",
  disabledStateConsistencyReport.sourceSnapshots,
  expectedDisabledStateConsistencySourceSnapshotFiles,
);
assert.equal(
  disabledStateConsistencyReport.checkedControlCount,
  expectedDisabledStateConsistencyBreakdown.complex + expectedDisabledStateConsistencyBreakdown.busyOnly,
  "disabled-state consistency report checked control count changed unexpectedly",
);
assert.equal(
  disabledStateConsistencyReport.checkedControlCount,
  disabledStateConsistencyReport.checkedControls.length,
  "disabled-state consistency report count must match checked controls",
);
assert.equal(
  disabledStateConsistencyReport.checkedControlBreakdown.complex +
    disabledStateConsistencyReport.checkedControlBreakdown.busyOnly,
  disabledStateConsistencyReport.checkedControlCount,
  "disabled-state consistency report breakdown must add up to checked controls",
);
assert.deepEqual(
  disabledStateConsistencyReport.checkedControlBreakdown,
  expectedDisabledStateConsistencyBreakdown,
  "disabled-state consistency report control breakdown changed unexpectedly",
);
assert.equal(
  disabledStateConsistencyReport.checkedControlBreakdown.dynamicTextColorExceptions,
  disabledStateConsistencyReport.dynamicTextColorExceptions.length,
  "disabled-state consistency report dynamic-text exception count must match exception list",
);
assert.equal(
  disabledStateConsistencyReport.checkedControlBreakdown.dynamicTextColorExceptions,
  expectedDisabledStateConsistencyBreakdown.dynamicTextColorExceptions,
  "disabled-state consistency report should only allow the inventory swatch dynamic text-color exception",
);
assert.deepEqual(
  disabledStateConsistencyReport.assertions,
  [...expectedDisabledStateConsistencyAssertions],
  "disabled-state consistency assertion list changed unexpectedly",
);
assert(
  /does not execute native touch handling or replace device accessibility review/.test(
    disabledStateConsistencyReport.limitation,
  ),
  "disabled-state consistency limitation must keep native/accessibility gap explicit",
);
assert.equal(textInputDisabledConsistencyReport.passed, true, "TextInput disabled-state consistency report must pass");
assertSourceSnapshotsCurrent(
  "TextInput disabled-state consistency report",
  textInputDisabledConsistencyReport.sourceSnapshots,
  expectedTextInputDisabledConsistencySourceSnapshotFiles,
);
assert.deepEqual(
  {
    checkedInputCount: textInputDisabledConsistencyReport.checkedInputCount,
    checkedColorCodeInputCount: textInputDisabledConsistencyReport.checkedColorCodeInputCount,
  },
  expectedTextInputDisabledConsistencyMatrix,
  "TextInput disabled-state consistency coverage matrix changed unexpectedly",
);
assert.equal(
  textInputDisabledConsistencyReport.checkedInputCount,
  textInputDisabledConsistencyReport.checkedInputs.length,
  "TextInput disabled-state consistency report count must match checked inputs",
);
assert.equal(
  textInputDisabledConsistencyReport.checkedColorCodeInputCount,
  expectedTextInputDisabledConsistencyMatrix.checkedColorCodeInputCount,
  "TextInput disabled-state consistency report must check all ColorCodeInput call sites",
);
assert.equal(
  textInputDisabledConsistencyReport.checkedColorCodeInputCount,
  textInputDisabledConsistencyReport.checkedColorCodeInputs.length,
  "TextInput disabled-state consistency report count must match checked ColorCodeInput call sites",
);
assert.deepEqual(
  textInputDisabledConsistencyReport.colorCodeKeyboard,
  { type: "numbers-and-punctuation", inputCount: 2 },
  "TextInput disabled-state consistency report must pin ColorCodeInput keyboard ergonomics",
);
assert.deepEqual(
  textInputDisabledConsistencyReport.numericKeyboard,
  {
    type: "numbers-and-punctuation",
    inputCount: 3,
    inputLabels: ["单色增删数量", "批量同增删数量", "低库存补货目标"],
  },
  "TextInput disabled-state consistency report must pin signed numeric input keyboard ergonomics",
);
assert.deepEqual(
  textInputDisabledConsistencyReport.assertions,
  [...expectedTextInputDisabledConsistencyAssertions],
  "TextInput disabled-state consistency assertion list changed unexpectedly",
);
assert(
  /does not execute native keyboard focus or device accessibility review/.test(
    textInputDisabledConsistencyReport.limitation,
  ),
  "TextInput disabled-state consistency limitation must keep native/accessibility gap explicit",
);
assert.equal(designSystemReport.passed, true, "design system report must pass");
assertSourceSnapshotsCurrent(
  "design system report",
  designSystemReport.sourceSnapshots,
  expectedDesignSystemSourceSnapshotFiles,
);
assert.deepEqual(
  designSystemReport.checks.radius,
  expectedDesignSystemRadius,
  "design system radius matrix changed unexpectedly",
);
assert.deepEqual(
  designSystemReport.checks.typography,
  expectedDesignSystemTypography,
  "design system typography matrix changed unexpectedly",
);
assert.deepEqual(
  designSystemReport.checks.palette,
  expectedDesignSystemPalette,
  "design system palette matrix changed unexpectedly",
);
assert.deepEqual(
  designSystemReport.checks.stableDimensions,
  [...expectedDesignSystemStableDimensions],
  "design system stable-dimension checks changed unexpectedly",
);
assert.deepEqual(
  designSystemReport.checks.readability,
  [...expectedDesignSystemReadability],
  "design system readability checks changed unexpectedly",
);
assert.deepEqual(
  designSystemReport.checks.layoutReports.map((report) => report.issueCount),
  [0, 0],
  "design system layout reports must have no issues",
);
assert(
  /does not replace native screen review or final human visual judgment/.test(designSystemReport.limitation),
  "design system limitation must keep native/manual visual gap explicit",
);
assert.equal(
  visualReviewReport.screenshots.length,
  expectedUiScreenshotIds.length,
  "visual review report screenshot count changed unexpectedly",
);
assertSourceSnapshotsCurrent(
  "visual review report",
  visualReviewReport.sourceSnapshots,
  ["scripts/verify-visual-review.ts", "tests/web-ui.spec.ts", "playwright.config.ts"],
);
assert.deepEqual(
  visualReviewReport.dimensionContracts,
  {
    desktop: { width: 1280, height: 900, orientation: "landscape" },
    mobile: { width: 1081, height: 1999, orientation: "portrait" },
  },
  "visual review dimension contracts changed unexpectedly",
);
const actualUiScreenshotIds = uiArtifactReport.screenshots.map((screenshot) => `${screenshot.project}-${screenshot.view}`).sort();
const actualUiReportIds = uiArtifactReport.reports.map((report) => `${report.project}-${report.kind}`).sort();
const actualVisualReviewScreenshotIds = visualReviewReport.screenshots
  .map((screenshot) => `${screenshot.project}-${screenshot.view}`)
  .sort();
assert.deepEqual(actualUiScreenshotIds, [...expectedUiScreenshotIds].sort(), "UI artifact screenshot matrix changed unexpectedly");
assert.deepEqual(actualUiReportIds, [...expectedUiReportIds].sort(), "UI artifact report matrix changed unexpectedly");
assert.deepEqual(
  uiArtifactReport.interactionEvidence.completionNotices,
  expectedCompletionNoticeEvidence,
  "UI completion-notice evidence matrix changed unexpectedly",
);
assert.deepEqual(
  uiArtifactReport.interactionEvidence.busyProtectedActions,
  expectedBusyProtectedActionEvidence,
  "UI busy-protected action evidence matrix changed unexpectedly",
);
assert.deepEqual(
  uiArtifactReport.interactionEvidence.busyInteractionReports,
  expectedBusyInteractionReportEvidence,
  "UI busy interaction report evidence matrix changed unexpectedly",
);
assert.deepEqual(
  uiArtifactReport.interactionEvidence.persistenceReports,
  expectedPersistenceReportEvidence,
  "UI persistence report evidence matrix changed unexpectedly",
);
assert.deepEqual(
  uiArtifactReport.interactionEvidence.transientResetReports,
  expectedTransientResetReportEvidence,
  "UI transient reset evidence matrix changed unexpectedly",
);
assert.deepEqual(
  uiArtifactReport.interactionEvidence.accessibilityStates,
  expectedAccessibilityStateEvidence,
  "UI accessible state evidence matrix changed unexpectedly",
);
assert.deepEqual(
  uiArtifactReport.interactionEvidence.fileTaskResponsiveness,
  expectedFileTaskResponsivenessEvidence,
  "UI file-task responsiveness evidence matrix changed unexpectedly",
);
assert.deepEqual(
  uiArtifactReport.interactionEvidence.lowStockTargetValidation,
  expectedLowStockTargetValidationEvidence,
  "UI low-stock target validation evidence matrix changed unexpectedly",
);
assert.deepEqual(
  uiArtifactReport.interactionEvidence.featureEntries,
  expectedFeatureEntryEvidence,
  "UI feature-entry evidence matrix changed unexpectedly",
);
assert.deepEqual(
  uiArtifactReport.assertions,
  [...expectedUiArtifactAssertions],
  "UI artifact report assertion list changed unexpectedly",
);
assert.deepEqual(
  uiArtifactReport.fixtures,
  [...expectedUiFixtureMatrix],
  "UI artifact fixture matrix changed unexpectedly",
);
assert.deepEqual(
  actualVisualReviewScreenshotIds,
  [...expectedUiScreenshotIds].sort(),
  "visual review screenshot matrix changed unexpectedly",
);
assert.deepEqual(
  visualReviewReport.screenshots.map((screenshot) => ({
    project: screenshot.project,
    width: screenshot.width,
    height: screenshot.height,
  })),
  expectedUiProjects.flatMap((project) =>
    expectedUiViews.map(() => ({
      project,
      width: visualReviewReport.dimensionContracts[project].width,
      height: visualReviewReport.dimensionContracts[project].height,
    })),
  ),
  "visual review screenshot dimensions changed unexpectedly",
);
assert.deepEqual(
  visualReviewReport.assertions,
  [...expectedVisualReviewAssertions],
  "visual review assertion list changed unexpectedly",
);
assert.deepEqual(
  visualReviewReport.screenshots.map((screenshot) => ({
    id: `${screenshot.project}-${screenshot.view}`,
    sampledPixels: screenshot.sampledPixels > 5000,
    uniqueColorBuckets: screenshot.uniqueColorBuckets >= 12,
    nonWhiteRatio: screenshot.nonWhiteRatio >= 0.08,
    darkPixelRatio: screenshot.darkPixelRatio >= 0.002,
    accentPixelRatio: screenshot.accentPixelRatio >= 0.002,
  })),
  expectedUiProjects.flatMap((project) =>
    expectedUiViews.map((view) => ({
      id: `${project}-${view}`,
      sampledPixels: true,
      uniqueColorBuckets: true,
      nonWhiteRatio: true,
      darkPixelRatio: true,
      accentPixelRatio: true,
    })),
  ),
  "visual review screenshot pixel-substance checks changed unexpectedly",
);
assert(
  /does not replace final human visual judgment/.test(visualReviewReport.limitation),
  "visual review limitation must stay explicit",
);
assert.equal(webVisualReviewReport.passed, true, "web visual review report must pass");
assertSourceSnapshotsCurrent(
  "web visual review report",
  webVisualReviewReport.sourceSnapshots,
  expectedWebVisualReviewSourceSnapshotFiles,
);
assert.equal(webVisualReviewReport.review.status, "passed", "web visual review must pass");
assert.equal(
  webVisualReviewReport.review.screenshotCount,
  expectedUiScreenshotIds.length,
  "web visual review must cover all saved screenshots",
);
assert.equal(webVisualReviewReport.review.evidenceCount, 4, "web visual review evidence count changed unexpectedly");
assert.equal(
  webVisualReviewReport.review.checkCount,
  expectedWebVisualReviewChecks.length,
  "web visual review check count changed unexpectedly",
);
assert.deepEqual(
  webVisualReviewReport.review.checkNames,
  [...expectedWebVisualReviewChecks],
  "web visual review check matrix changed unexpectedly",
);
assert.equal(webVisualReviewReport.review.issueCount, 0, "web visual review must not have unresolved issues");
assert.equal(webVisualReviewReport.verifiedEvidence.desktopLayoutIssues, 0, "desktop layout issues remain");
assert.equal(webVisualReviewReport.verifiedEvidence.mobileLayoutIssues, 0, "mobile layout issues remain");
assert(
  /does not replace native screen review/.test(webVisualReviewReport.limitation),
  "web visual review limitation must keep native review gap explicit",
);
assert.equal(nativeContractReport.checkedCount, 14, "native contract check count changed unexpectedly");
assertSourceSnapshotsCurrent(
  "native contract report",
  nativeContractReport.sourceSnapshots,
  expectedNativeContractSourceSnapshotFiles,
);
assert.deepEqual(
  nativeContractReport.checks.map((check) => ({
    name: check.name,
    file: check.file,
    assertion: check.assertion,
    pass: check.pass,
  })),
  [...expectedNativeContractChecks],
  "native contract check matrix changed unexpectedly",
);
assert(
  /does not replace simulator or real-device/.test(nativeContractReport.limitation),
  "native contract limitation must stay explicit",
);
assert(
  /mirrors the current native\/manual execution queue/.test(nativeReadinessReport.limitation) &&
    /does not execute picker, share-sheet, gesture, responsiveness, or visual-review cases/.test(
      nativeReadinessReport.limitation,
    ),
  "native readiness limitation must stay explicit",
);
assert.equal(nativeFileHelperReport.passed, true, "native file helper report must pass");
assertSourceSnapshotsCurrent(
  "native file helper report",
  nativeFileHelperReport.sourceSnapshots,
  expectedNativeFileHelperSourceSnapshotFiles,
);
assert.deepEqual(
  nativeFileHelperReport.checks,
  [...expectedNativeFileHelperChecks],
  "native file helper check matrix changed unexpectedly",
);
assert.deepEqual(
  nativeFileHelperReport.results.excelDeltas.map((delta) => [delta.mard, delta.coco, delta.delta]),
  [
    ["F2", "C02", 11],
    ["B2", "F08", 4],
    ["C5", "H07", -2],
  ],
  "native file helper Excel deltas changed unexpectedly",
);
assert.deepEqual(
  nativeFileHelperReport.results.missingAmountExcelDeltas,
  [{ mard: "B2", coco: "F08", delta: 6 }],
  "native file helper missing-amount Excel deltas changed unexpectedly",
);
assert.equal(nativeFileHelperReport.results.emptyExcelDeltaCount, 0, "native file helper empty Excel fixture should parse no rows");
assert.deepEqual(
  nativeFileHelperReport.results.encodedExcelDeltas,
  nativeFileHelperReport.results.excelDeltas,
  "native file helper encoded Excel URI should parse the same deltas as the base fixture",
);
assert.equal(nativeFileHelperReport.results.backup.schema, "bead-count-backup", "native file helper backup schema mismatch");
assert.equal(nativeFileHelperReport.results.backup.inventoryCount, 2, "native file helper backup inventory mismatch");
assert.equal(nativeFileHelperReport.results.backup.patternCount, 1, "native file helper backup pattern mismatch");
assert.deepEqual(
  nativeFileHelperReport.results.encodedBackup,
  {
    schema: "bead-count-backup",
    version: nativeFileHelperReport.results.backup.version,
    inventoryCount: nativeFileHelperReport.results.backup.inventoryCount,
    patternCount: nativeFileHelperReport.results.backup.patternCount,
  },
  "native file helper encoded backup URI should parse the same manifest shape as the base fixture",
);
assert.equal(
  nativeFileHelperReport.results.missingPatternImageBackup.schema,
  "bead-count-backup",
  "native file helper missing-pattern-image backup schema mismatch",
);
assert.equal(
  nativeFileHelperReport.results.missingPatternImageBackup.inventoryCount,
  1,
  "native file helper missing-pattern-image backup inventory mismatch",
);
assert.equal(
  nativeFileHelperReport.results.missingPatternImageBackup.patternCount,
  1,
  "native file helper missing-pattern-image backup pattern mismatch",
);
assert.equal(
  nativeFileHelperReport.results.missingPatternImageBackup.storedPatternImagePresent,
  false,
  "native file helper missing-pattern-image backup should not contain the referenced image file",
);
assert.equal(
  nativeFileHelperReport.results.dirtyBackup.schema,
  "bead-count-backup",
  "native file helper dirty backup schema mismatch",
);
assert.deepEqual(
  nativeFileHelperReport.results.dirtyBackup.rawInventory,
  [
    { mard: "F2", coco: "C02", count: 5 },
    { mard: "A5", coco: "D03", count: 0.5 },
    { mard: "C5", coco: "H07", count: -3 },
    { mard: "UNKNOWN", coco: "", count: 12 },
  ],
  "native file helper dirty backup raw inventory changed unexpectedly",
);
assert.deepEqual(
  nativeFileHelperReport.results.dirtyBackup.sanitizedInventory,
  [{ mard: "F2", coco: "C02", count: 5 }],
  "native file helper dirty backup inventory sanitization changed unexpectedly",
);
assert.deepEqual(
  nativeFileHelperReport.results.dirtyBackup.sanitizedPatterns,
  [{ name: "脏备份图纸", beadCount: 1, beads: [{ mard: "F2", coco: "C02", count: 2 }] }],
  "native file helper dirty backup pattern sanitization changed unexpectedly",
);
assert.equal(
  nativeFileHelperReport.results.invalidBackupError,
  "备份文件无法读取，请选择由本应用导出的完整备份 ZIP。",
  "native file helper invalid backup error changed unexpectedly",
);
assert.equal(
  nativeFileHelperReport.results.corruptManifestBackupError,
  "备份文件清单无法解析，请重新导出完整备份后再导入。",
  "native file helper corrupt manifest backup error changed unexpectedly",
);
assert.equal(
  nativeFileHelperReport.results.missingManifestBackupError,
  "备份文件缺少 bead-count-backup.json",
  "native file helper missing manifest backup error changed unexpectedly",
);
assert.equal(
  nativeFileHelperReport.results.incompatibleBackupError,
  "备份文件格式不兼容",
  "native file helper incompatible backup error changed unexpectedly",
);
assert.equal(
  nativeFileHelperReport.results.incompleteBackupError,
  "备份文件内容不完整，请重新导出完整备份后再导入。",
  "native file helper incomplete backup error changed unexpectedly",
);
assert(
  /does not execute the OS DocumentPicker, FileSystem module, or share sheet/.test(nativeFileHelperReport.limitation),
  "native file helper limitation must keep device gap explicit",
);
assertSourceSnapshotsCurrent(
  "native bundle report",
  nativeBundleReport.sourceSnapshots,
  expectedNativeBundleSourceSnapshotFiles,
);
assert.equal(nativeBundleReport.passed, true, "native bundle report must pass");
assert.deepEqual(
  nativeBundleReport.exports.map((item) => item.platform).sort(),
  ["android", "ios"],
  "native bundle report must include Android and iOS",
);
assert.deepEqual(
  nativeBundleReport.checks,
  [...expectedNativeBundleChecks],
  "native bundle check matrix changed unexpectedly",
);
for (const exportedBundle of nativeBundleReport.exports) {
  assert.equal(exportedBundle.metadata.bundler, "metro", `${exportedBundle.platform} bundle must use Metro`);
  assert(
    exportedBundle.metadata.bundle.includes(`/${exportedBundle.platform}/`),
    `${exportedBundle.platform} bundle metadata path should be platform-specific`,
  );
  assert.equal(exportedBundle.bundle.file, exportedBundle.metadata.bundle, `${exportedBundle.platform} bundle path mismatch`);
  assert(exportedBundle.bundle.bytes > 100 * 1024, `${exportedBundle.platform} bundle is unexpectedly small`);
}
assert(
  /does not install or launch the app/.test(nativeBundleReport.limitation),
  "native bundle limitation must keep runtime execution gap explicit",
);
assertSourceSnapshotsCurrent(
  "native launch attempt report",
  nativeLaunchAttemptReport.sourceSnapshots,
  expectedNativeLaunchAttemptSourceSnapshotFiles,
);
assert.equal(nativeLaunchAttemptReport.passed, true, "native launch attempt report must pass");
assert.equal(nativeLaunchAttemptReport.sdk.api30PlatformInstalled, true, "native launch attempt must record API 30 platform");
assert.equal(nativeLaunchAttemptReport.sdk.api30SystemImageInstalled, true, "native launch attempt must record API 30 system image");
assert.equal(nativeLaunchAttemptReport.avd.name, "bead_count_api30_light", "native launch attempt AVD name changed unexpectedly");
assert.equal(nativeLaunchAttemptReport.avd.configExists, true, "native launch attempt must find API 30 AVD config");
assert.equal(nativeLaunchAttemptReport.avd.listed, true, "native launch attempt AVD must be listed");
assert.equal(nativeLaunchAttemptReport.observedAttempt.bootEvidence.sysBootCompleted, "1", "native launch attempt must record boot-completed emulator state");
assert.equal(nativeLaunchAttemptReport.observedAttempt.expoEvidence.startedMetro, true, "native launch attempt must record Expo Metro startup");
assert.equal(nativeLaunchAttemptReport.observedAttempt.expoEvidence.reachedExpoGoFetch, true, "native launch attempt must record Expo Go fetch step");
assert.equal(nativeLaunchAttemptReport.observedAttempt.expoEvidence.installedOrOpenedApp, false, "native launch attempt must not claim app launch");
assert.equal(
  nativeLaunchAttemptReport.observedAttempt.expoEvidence.result,
  "emulator_crashed_during_expo_go_fetch",
  "native launch attempt result changed unexpectedly",
);
assert.equal(nativeLaunchAttemptReport.directApkAttempt.apk.presentAtGeneration, true, "direct APK launch report must record generated APK");
assert(nativeLaunchAttemptReport.directApkAttempt.apk.bytes > 100 * 1024 * 1024, "direct APK launch report APK is unexpectedly small");
assert.equal(nativeLaunchAttemptReport.directApkAttempt.installEvidence.result, "Success", "direct APK install must succeed");
assert.equal(nativeLaunchAttemptReport.directApkAttempt.installEvidence.packagePathPresent, true, "direct APK package path must be recorded");
assert.equal(nativeLaunchAttemptReport.directApkAttempt.installEvidence.packageDumpPresent, true, "direct APK package dump must be recorded");
assert.equal(
  nativeLaunchAttemptReport.directApkAttempt.launchEvidence.mainActivityVisible,
  true,
  "direct APK MainActivity must be visible in activity dump",
);
assert.equal(
  nativeLaunchAttemptReport.directApkAttempt.launchEvidence.mainActivityWindowPresent,
  true,
  "direct APK MainActivity window must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.directApkAttempt.responsivenessEvidence.processMarkedNotResponding,
  true,
  "direct APK ANR process evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.directApkAttempt.responsivenessEvidence.anrDialogFocused,
  true,
  "direct APK ANR dialog evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.directApkAttempt.responsivenessEvidence.result,
  "launched_but_native_runtime_not_responsive",
  "direct APK runtime result changed unexpectedly",
);
assert.equal(nativeLaunchAttemptReport.releaseApkAttempt.apk.presentAtGeneration, true, "release APK launch report must record generated APK");
assert(nativeLaunchAttemptReport.releaseApkAttempt.apk.bytes > 50 * 1024 * 1024, "release APK launch report APK is unexpectedly small");
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.installEvidence.firstStreamedInstall.result,
  "cmd: Failure calling service package: Broken pipe (32)",
  "release APK streamed install blocker evidence changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.installEvidence.successfulInstall.result,
  "Success",
  "release APK install must succeed with no-streaming",
);
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.installEvidence.packagePathPresent,
  true,
  "release APK package path must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.installEvidence.packageDumpPresent,
  true,
  "release APK package dump must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.launchEvidence.mainActivityVisible,
  true,
  "release APK MainActivity must be visible in activity dump",
);
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.launchEvidence.mainActivityWindowPresent,
  true,
  "release APK MainActivity window must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.launchEvidence.reactNativeMainStarted,
  true,
  "release APK must record ReactNativeJS main startup",
);
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.responsivenessEvidence.appProcessMarkedNotResponding,
  false,
  "release app process should not be marked mNotResponding in captured evidence",
);
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.responsivenessEvidence.appHasShownUi,
  true,
  "release app hasShownUi evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.responsivenessEvidence.systemUiMarkedNotResponding,
  true,
  "release systemui ANR process evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.responsivenessEvidence.systemAnrDialogFocused,
  true,
  "release systemui ANR dialog evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.releaseApkAttempt.responsivenessEvidence.result,
  "release_started_main_but_native_interaction_blocked_by_emulator_system_anr",
  "release APK runtime result changed unexpectedly",
);
assert.equal(nativeLaunchAttemptReport.api30DirectReleaseAttempt.apk.presentAtGeneration, true, "API 30 direct release report must record generated APK");
assert(nativeLaunchAttemptReport.api30DirectReleaseAttempt.apk.bytes > 50 * 1024 * 1024, "API 30 direct release APK is unexpectedly small");
assert.equal(
  nativeLaunchAttemptReport.api30DirectReleaseAttempt.installEvidence.pushedApk,
  true,
  "API 30 direct release APK push evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.api30DirectReleaseAttempt.installEvidence.result,
  "cmd: Failure calling service package: Broken pipe (32)",
  "API 30 direct release install failure changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.api30DirectReleaseAttempt.installEvidence.packageServiceAfterInstall,
  "missing",
  "API 30 package service failure must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.api30DirectReleaseAttempt.result,
  "api30_release_install_broke_package_service_before_launch",
  "API 30 direct release result changed unexpectedly",
);
assert.equal(nativeLaunchAttemptReport.x86OnlyReleaseAttempt.apk.presentAtGeneration, true, "x86_64 release report must record generated APK");
assert(nativeLaunchAttemptReport.x86OnlyReleaseAttempt.apk.bytes > 20 * 1024 * 1024, "x86_64 release APK is unexpectedly small");
assert(nativeLaunchAttemptReport.x86OnlyReleaseAttempt.apk.bytes < 40 * 1024 * 1024, "x86_64 release APK is unexpectedly large");
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.buildEvidence.buildSuccessful,
  true,
  "x86_64 release build success must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.buildEvidence.abiFilterChanged,
  true,
  "x86_64 release ABI filter evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.buildEvidence.taskGraphIncludesX86OnlyNativeBuild,
  true,
  "x86_64 release native build task evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.deviceEvidenceAfterInstall.adbState,
  "device",
  "x86_64 release API 35 adb state must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.deviceEvidenceAfterInstall.sysBootCompleted,
  "1",
  "x86_64 release API 35 boot evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.installEvidence.pushedApk,
  true,
  "x86_64 release APK push evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.installEvidence.result,
  "timed_out_after_push",
  "x86_64 release install result changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.installEvidence.packagePathPresent,
  true,
  "x86_64 release package path must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.installEvidence.packageDumpPresent,
  true,
  "x86_64 release package dump must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.launchEvidence.monkeyExitCode,
  0,
  "x86_64 release monkey launch command must return successfully",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.launchEvidence.monkeyEventsInjected,
  1,
  "x86_64 release monkey launch event must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.launchEvidence.mainActivityVisible,
  false,
  "x86_64 release attempt must not claim MainActivity visibility",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.responsivenessEvidence.systemUiMarkedNotResponding,
  true,
  "x86_64 release systemui ANR process evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.responsivenessEvidence.launcherMarkedNotResponding,
  true,
  "x86_64 release launcher ANR process evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.responsivenessEvidence.launcherAnrDialogFocused,
  true,
  "x86_64 release launcher ANR dialog evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.x86OnlyReleaseAttempt.responsivenessEvidence.result,
  "x86_release_installed_but_launcher_system_anr_prevented_app_foreground_validation",
  "x86_64 release runtime result changed unexpectedly",
);
assert.equal(nativeLaunchAttemptReport.directStartAttempt.installEvidence.pushedApk, true, "direct-start APK push evidence must be recorded");
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.installEvidence.packagePathPresent,
  true,
  "direct-start package path must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.installEvidence.packageDumpPresent,
  true,
  "direct-start package dump must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.installEvidence.resolveActivity,
  true,
  "direct-start MainActivity resolve evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.installEvidence.sysBootCompletedAfterInstall,
  "1",
  "direct-start boot-completed evidence must be recorded",
);
assert.equal(nativeLaunchAttemptReport.directStartAttempt.launchEvidence.exitCode, 0, "direct am start command must return successfully");
assert.equal(nativeLaunchAttemptReport.directStartAttempt.launchEvidence.status, "ok", "direct am start status changed unexpectedly");
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.launchEvidence.activity,
  "com.anonymous.bead_count/.MainActivity",
  "direct am start activity mismatch",
);
assert(
  nativeLaunchAttemptReport.directStartAttempt.launchEvidence.totalTimeMs > 30000,
  "direct am start should record slow startup timing",
);
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.launchEvidence.displayedMainActivity,
  true,
  "direct-start displayed MainActivity evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.launchEvidence.reactNativeMainStarted,
  true,
  "direct-start ReactNativeJS main evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.postLaunchEvidence.mainActivityVisibleAfter45s,
  false,
  "direct-start must not claim MainActivity stayed visible",
);
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.postLaunchEvidence.activityDumpTimedOut,
  true,
  "direct-start activity dump timeout evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.postLaunchEvidence.gfxinfoTimedOut,
  true,
  "direct-start gfxinfo timeout evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.postLaunchEvidence.systemUiAnrDialogPresent,
  true,
  "direct-start systemui ANR evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.directStartAttempt.postLaunchEvidence.result,
  "direct_am_start_reached_rn_main_but_runtime_services_timed_out",
  "direct-start runtime result changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.apk.presentAtGeneration,
  true,
  "optimized x86_64 direct-start report must record generated APK",
);
assert(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.apk.bytes > 20 * 1024 * 1024,
  "optimized x86_64 direct-start APK is unexpectedly small",
);
assert(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.apk.bytes < 40 * 1024 * 1024,
  "optimized x86_64 direct-start APK is unexpectedly large",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.buildEvidence.buildSuccessful,
  true,
  "optimized x86_64 release build success must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.buildEvidence.applicationId,
  "com.anonymous.bead_count",
  "optimized x86_64 release applicationId mismatch",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.buildEvidence.variantName,
  "release",
  "optimized x86_64 release variant mismatch",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.firstEmulatorAttempt.exitedBeforeAdbDevice,
  true,
  "optimized first emulator attempt must record exit before adb device",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.wipeAttempt.missingLibX11Xcb,
  true,
  "optimized wipe retry must record missing libX11-xcb.so.1",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.localLibsAttempt.ldLibraryPathIncludesX11Xcb,
  true,
  "optimized local-libs retry must include libx11-xcb1 path",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.localLibsAttempt.libX11XcbOpened,
  true,
  "optimized local-libs retry must record libX11-xcb.so.1 loading",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.localLibsAttempt.reachedAdbDevice,
  true,
  "optimized local-libs retry must reach adb device once",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.localLibsAttempt.sysBootCompletedReached,
  false,
  "optimized local-libs retry must not claim stable sys.boot_completed",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.localLibsAttempt.sysBootCompletedStayedEmpty,
  true,
  "optimized local-libs retry must record empty sys.boot_completed polling",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.localLibsAttempt.finalAdbDevicesEmpty,
  true,
  "optimized local-libs retry must record final adb device disappearance",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.installEvidence.pushedApk,
  false,
  "optimized direct-start install must not claim APK push",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.installEvidence.exitCode,
  255,
  "optimized direct-start install exit code changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.installEvidence.result,
  "device_not_found_before_install",
  "optimized direct-start install result changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.optimizedDirectStartAttempt.result,
  "optimized_x86_release_built_but_emulator_unstable_before_install",
  "optimized direct-start runtime result changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.apk.presentAtGeneration,
  true,
  "headless direct-start report must record generated optimized APK",
);
assert(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.apk.bytes > 20 * 1024 * 1024,
  "headless direct-start APK is unexpectedly small",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.bootEvidence.reachedAdbDevice,
  true,
  "headless direct-start adb device evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.bootEvidence.sysBootCompletedReached,
  true,
  "headless direct-start boot completion evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.installEvidence.pushedApk,
  true,
  "headless direct-start APK push evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.installEvidence.exitCode,
  0,
  "headless direct-start install exit code changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.installEvidence.result,
  "Success",
  "headless direct-start install result changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.installEvidence.packagePathPresent,
  true,
  "headless direct-start package path must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.installEvidence.packageDumpPresent,
  true,
  "headless direct-start package dump must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.installEvidence.resolveActivity,
  true,
  "headless direct-start MainActivity resolve evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.installEvidence.primaryCpuAbi,
  "x86_64",
  "headless direct-start primary ABI changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.launchEvidence.exitCode,
  0,
  "headless direct-start am start must return successfully",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.launchEvidence.status,
  "ok",
  "headless direct-start am start status changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.launchEvidence.activity,
  "com.anonymous.bead_count/.MainActivity",
  "headless direct-start activity mismatch",
);
assert(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.launchEvidence.totalTimeMs > 10000,
  "headless direct-start should record slow startup timing",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.launchEvidence.mainActivityResumed,
  true,
  "headless direct-start resumed MainActivity evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.launchEvidence.mainActivityVisible,
  true,
  "headless direct-start visible MainActivity evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.launchEvidence.firstWindowDrawn,
  true,
  "headless direct-start firstWindowDrawn evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.launchEvidence.pidofExitCode,
  0,
  "headless direct-start pidof evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.responsivenessEvidence.jankyFramesLine,
  "Janky frames: 7 (100.00%)",
  "headless direct-start jank evidence changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.responsivenessEvidence.systemUiAnrWindowPresent,
  true,
  "headless direct-start systemui ANR evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.responsivenessEvidence.appCpuObservedInAnr,
  true,
  "headless direct-start app CPU observation must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessDirectStartAttempt.responsivenessEvidence.result,
  "headless_direct_start_reached_foreground_mainactivity_but_janky_under_system_anr_pressure",
  "headless direct-start runtime result changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessUiSmokeAttempt.bootEvidence.sysBootCompletedReached,
  true,
  "headless UI smoke boot completion evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessUiSmokeAttempt.installEvidence.pushedApk,
  true,
  "headless UI smoke APK push evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessUiSmokeAttempt.installEvidence.installCompleted,
  false,
  "headless UI smoke must not claim install completion",
);
assert.equal(
  nativeLaunchAttemptReport.headlessUiSmokeAttempt.shellEvidence.emulatorInternalSettingsTimedOut,
  true,
  "headless UI smoke emulator adb shell timeout evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessUiSmokeAttempt.shellEvidence.statusCheckGetpropHung,
  true,
  "headless UI smoke getprop hang evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessUiSmokeAttempt.shellEvidence.cleanupSucceeded,
  true,
  "headless UI smoke cleanup evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessUiSmokeAttempt.shellEvidence.result,
  "headless_ui_smoke_blocked_by_unstable_adb_shell_after_boot_and_apk_push",
  "headless UI smoke result changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.bootEvidence.sysBootCompletedReached,
  true,
  "headless persisted UI probe boot completion evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.packageEvidence.packagePersistedBeforeInstall,
  true,
  "headless persisted UI probe package persistence evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.packageEvidence.skippedInstallBecausePackageAlreadyPresent,
  true,
  "headless persisted UI probe skipped-install evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.launchEvidence.exitCode,
  1,
  "headless persisted UI probe am start exit code changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.launchEvidence.errorType,
  "3",
  "headless persisted UI probe am start error type changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.launchEvidence.appPidFound,
  false,
  "headless persisted UI probe must not claim app pid evidence",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.uiEvidence.fallbackHomeVisible,
  true,
  "headless persisted UI probe FallbackHome evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.uiEvidence.mainActivityVisible,
  false,
  "headless persisted UI probe must not claim MainActivity visibility",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.uiEvidence.gfxinfoTimedOut,
  true,
  "headless persisted UI probe gfxinfo timeout evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.uiEvidence.uiautomatorExitCode,
  137,
  "headless persisted UI probe UIAutomator blocker evidence changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.uiEvidence.screencapExitCode,
  0,
  "headless persisted UI probe screencap evidence must be recorded",
);
assert(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.uiEvidence.screenshotBytes > 1024,
  "headless persisted UI probe screenshot evidence must be non-empty",
);
assert.equal(
  nativeLaunchAttemptReport.headlessPersistedUiProbeAttempt.uiEvidence.result,
  "persisted_package_probe_captured_system_screenshot_but_activity_start_failed",
  "headless persisted UI probe result changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessRecommendedUiProbeAttempt.apk.presentAtGeneration,
  true,
  "headless recommended-port probe must record generated optimized APK",
);
assert.equal(
  nativeLaunchAttemptReport.headlessRecommendedUiProbeAttempt.apk.bytes,
  28519447,
  "headless recommended-port probe APK size evidence changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessRecommendedUiProbeAttempt.bootEvidence.reachedAdbDevice,
  true,
  "headless recommended-port probe adb wait evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessRecommendedUiProbeAttempt.bootEvidence.sawDeviceStateDuringBootPoll,
  true,
  "headless recommended-port probe early device-state evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessRecommendedUiProbeAttempt.bootEvidence.sysBootCompletedReached,
  false,
  "headless recommended-port probe must not claim boot completion",
);
assert.equal(
  nativeLaunchAttemptReport.headlessRecommendedUiProbeAttempt.bootEvidence.recommendedPortRangeUsed,
  true,
  "headless recommended-port probe must record recommended port usage",
);
assert.equal(
  nativeLaunchAttemptReport.headlessRecommendedUiProbeAttempt.runtimeEvidence.installAttempted,
  false,
  "headless recommended-port probe must not claim install attempt",
);
assert.equal(
  nativeLaunchAttemptReport.headlessRecommendedUiProbeAttempt.runtimeEvidence.activityStartAttempted,
  false,
  "headless recommended-port probe must not claim activity start attempt",
);
assert.equal(
  nativeLaunchAttemptReport.headlessRecommendedUiProbeAttempt.runtimeEvidence.uiEvidenceCaptured,
  false,
  "headless recommended-port probe must not claim UI evidence capture",
);
assert.equal(
  nativeLaunchAttemptReport.headlessRecommendedUiProbeAttempt.runtimeEvidence.result,
  "recommended_port_probe_boot_incomplete_before_install_or_ui_capture",
  "headless recommended-port probe result changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.apk.bytes,
  28519447,
  "headless quick UI capture APK size evidence changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.bootEvidence.sysBootCompletedReached,
  true,
  "headless quick UI capture boot-completed evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.installEvidence.pushedApk,
  true,
  "headless quick UI capture APK push evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.installEvidence.exitCode,
  124,
  "headless quick UI capture install timeout evidence changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.installEvidence.installCompleted,
  false,
  "headless quick UI capture must not claim install completion",
);
assert.equal(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.launchEvidence.exitCode,
  0,
  "headless quick UI capture am start evidence must be recorded",
);
assert.equal(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.launchEvidence.status,
  "ok",
  "headless quick UI capture am start status changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.launchEvidence.activity,
  "com.anonymous.bead_count/.MainActivity",
  "headless quick UI capture activity evidence changed unexpectedly",
);
assert.equal(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.uiEvidence.screencapExitCode,
  0,
  "headless quick UI capture screencap evidence must be recorded",
);
assert.equal(nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.uiEvidence.png.width, 720, "quick UI screenshot width mismatch");
assert.equal(nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.uiEvidence.png.height, 1280, "quick UI screenshot height mismatch");
assert(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.uiEvidence.screenshotBytes > 1024,
  "headless quick UI capture screenshot must be non-empty",
);
assert.equal(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.uiEvidence.mostlyDark,
  true,
  "headless quick UI capture screenshot classification changed; review whether native UI is now usable",
);
assert.equal(
  nativeLaunchAttemptReport.headlessQuickUiCaptureAttempt.uiEvidence.result,
  "start_ok_screenshot_captured_but_not_usable_app_ui",
  "headless quick UI capture result changed unexpectedly",
);
assert(
  /later headless API 35 direct-start retry installed the optimized APK/.test(nativeLaunchAttemptReport.limitation) &&
    /persisted-package probe found the APK still visible/.test(nativeLaunchAttemptReport.limitation) &&
    /recommended-port probe on emulator-5582/.test(nativeLaunchAttemptReport.limitation) &&
    /quick UI capture retry reached sys.boot_completed=1/.test(nativeLaunchAttemptReport.limitation),
  "native launch attempt limitation must keep runtime validation gap explicit",
);
assertSourceSnapshotsCurrent(
  "native unblocker report",
  nativeUnblockerReport.sourceSnapshots,
  expectedNativeUnblockerSourceSnapshotFiles,
);
assert.equal(nativeUnblockerReport.passed, true, "native unblocker report must pass");
assert.equal(nativeUnblockerReport.currentEnvironment.adbExists, true, "native unblocker report must find adb");
assert(
  nativeUnblockerReport.currentEnvironment.recommendedAdbCommand.endsWith("/platform-tools/adb"),
  "native unblocker report must expose the fixed adb command",
);
assert.equal(nativeUnblockerReport.currentEnvironment.emulatorExists, true, "native unblocker report must find emulator");
assert.equal(nativeUnblockerReport.currentEnvironment.avdmanagerExists, true, "native unblocker report must find avdmanager");
assert(
  nativeUnblockerReport.avd.configuredAvdCount >= 1,
  "native unblocker report must record configured AVDs",
);
assert.equal(
  nativeUnblockerReport.adb.realOrStableDeviceAvailable,
  nativeUnblockerReport.adb.onlineDeviceCount > 0,
  "native unblocker adb availability aggregate must match online device count",
);
assert.equal(
  nativeUnblockerReport.acceleration.hardwareAcceleratedEmulatorAvailable,
  false,
  "native unblocker report should not claim hardware-accelerated emulator availability on this host",
);
assert.equal(
  nativeUnblockerReport.acceleration.kvmUnavailable,
  true,
  "native unblocker report must record missing KVM/hardware acceleration",
);
assert.equal(
  nativeUnblockerReport.priorRuntimeEvidence.packageReuseAlreadyTriedAndBlocked,
  true,
  "native unblocker report must record persisted package reuse blocker evidence",
);
assert.equal(
  nativeUnblockerReport.priorRuntimeEvidence.quickCaptureAlreadyTriedAndBlocked,
  true,
  "native unblocker report must record quick capture blocker evidence",
);
assert.equal(
  nativeUnblockerReport.rerunGate.hasOnlineAdbDevice,
  nativeUnblockerReport.adb.onlineDeviceCount > 0,
  "native unblocker rerun gate must mirror online adb availability",
);
assert.equal(
  nativeUnblockerReport.rerunGate.hasHardwareAcceleratedEmulator,
  nativeUnblockerReport.acceleration.hardwareAcceleratedEmulatorAvailable,
  "native unblocker rerun gate must mirror emulator acceleration availability",
);
assert.equal(
  nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  nativeUnblockerReport.assessment.localUnblockerAvailable,
  "native unblocker rerun gate must mirror local unblocker availability",
);
assert.equal(
  nativeUnblockerReport.rerunGate.status,
  "blocked_until_new_native_target_signal",
  "native unblocker rerun gate must block repeated attempts until a new native target signal exists",
);
assert.equal(
  nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native unblocker rerun gate must not permit repeating blocked attempts on this host",
);
assert(
  nativeUnblockerReport.rerunGate.acceptableNewSignals.some((signal) => /adb device/.test(signal)) &&
    nativeUnblockerReport.rerunGate.acceptableNewSignals.some((signal) => /\/dev\/kvm|KVM/.test(signal)) &&
    nativeUnblockerReport.rerunGate.acceptableNewSignals.some((signal) => /stable simulator/.test(signal)),
  "native unblocker rerun gate must list the acceptable new target signals",
);
assert(
  /Do not repeat prior blocked/.test(nativeUnblockerReport.rerunGate.reason),
  "native unblocker rerun gate must make the no-rerun boundary explicit",
);
assert.equal(
  nativeUnblockerReport.assessment.localUnblockerAvailable,
  false,
  "native unblocker report must not claim a current local native unblocker",
);
assert.equal(
  nativeUnblockerReport.assessment.result,
  "no_current_local_native_unblocker_available",
  "native unblocker assessment result changed unexpectedly",
);
assert(
  /does not launch the app/.test(nativeUnblockerReport.limitation),
  "native unblocker limitation must keep runtime validation gap explicit",
);
const nativeRerunGateOutputFiles = [
  ...collectNativeRerunGateOutputFiles("scripts"),
  ...collectNativeRerunGateOutputFiles(path.join("docs", "test-cases")),
];
assert.deepEqual(
  nativeRerunGateOutputFiles.filter((relativePath) => !readText(relativePath).includes("Acceptable new native target signals:")),
  [],
  "every native rerun gate script or handoff document must also expose acceptable new native target signals",
);
assert(
  nativeRerunGateOutputFiles.includes("scripts/verify-native-manual-evidence-gaps.ts") &&
    nativeRerunGateOutputFiles.includes("docs/test-cases/native-manual-runbook.md") &&
    nativeRerunGateOutputFiles.includes("scripts/capture-native-case-evidence.ts"),
  "native rerun gate output scan must cover representative script, runbook, and case capture entry points",
);
const nativeRerunGateStdoutTailGaps = readdirSync(ARTIFACT_DIR)
  .filter((entry) => entry.endsWith(".json"))
  .flatMap((entry) => {
    const relativePath = path.join("docs", "test-cases", entry);
    return collectNativeRerunGateStdoutTailGaps(parseJsonArtifact(relativePath), relativePath, [
      "Acceptable new native target signals:",
      ...nativeUnblockerReport.rerunGate.acceptableNewSignals.map((signal) => `- ${signal}`),
    ]);
  });
assert.deepEqual(
  nativeRerunGateStdoutTailGaps,
  [],
  "saved stdoutTail evidence with native rerun gates must include acceptable new native target signals",
);
const nativeAcceptableSignalMismatches = readdirSync(ARTIFACT_DIR)
  .filter((entry) => entry.endsWith(".json"))
  .flatMap((entry) => {
    const relativePath = path.join("docs", "test-cases", entry);
    return collectNativeAcceptableSignalMismatches(
      parseJsonArtifact(relativePath),
      relativePath,
      nativeUnblockerReport.rerunGate.acceptableNewSignals,
    );
  });
assert.deepEqual(
  nativeAcceptableSignalMismatches,
  [],
  "saved acceptableNewSignals arrays must match the canonical native unblocker signal list",
);
const nativeRerunGateMismatches = readdirSync(ARTIFACT_DIR)
  .filter((entry) => entry.endsWith(".json"))
  .flatMap((entry) => {
    const relativePath = path.join("docs", "test-cases", entry);
    return collectNativeRerunGateMismatches(
      parseJsonArtifact(relativePath),
      relativePath,
      nativeUnblockerReport.rerunGate,
    );
  });
assert.deepEqual(
  nativeRerunGateMismatches,
  [],
  "saved native rerunGate objects must match the canonical native unblocker rerun gate",
);
const expectedIncompleteNativeCompletionClaims = {
  applied: [false],
  completionAchieved: [false],
  isCompletionEvidence: [false],
  manualCasesStillRequired: [true],
  manualCompletionAchieved: [false, null],
  notCompletionEvidence: [true],
  readyForApply: [false],
  requiresRealNativeManualEvidence: [true],
};
const nativeCompletionClaimMismatches = manualPlanReport.manualCompletionAchieved
  ? []
  : readdirSync(ARTIFACT_DIR)
      .filter((entry) => entry.endsWith(".json"))
      .flatMap((entry) => {
        const relativePath = path.join("docs", "test-cases", entry);
        return collectNativeCompletionClaimMismatches(
          parseJsonArtifact(relativePath),
          relativePath,
          expectedIncompleteNativeCompletionClaims,
        );
      });
assert.deepEqual(
  nativeCompletionClaimMismatches,
  [],
  "saved native/manual completion claim fields must remain incomplete until native/manual completion is achieved",
);
const sourceSnapshotAuditInputFiles = readdirSync(ARTIFACT_DIR)
  .filter((entry) => entry.endsWith(".json") && entry !== path.basename(OUTPUT_PATH))
  .map((entry) => path.join("docs", "test-cases", entry));
const sourceSnapshotAuditArrays = sourceSnapshotAuditInputFiles.flatMap((relativePath) =>
  collectSourceSnapshotAuditArrays(parseJsonArtifact(relativePath), relativePath),
);
const sourceSnapshotAuditMismatches = sourceSnapshotAuditInputFiles.flatMap((relativePath) =>
  collectSourceSnapshotAuditMismatches(parseJsonArtifact(relativePath), relativePath),
);
assert(
  sourceSnapshotAuditArrays.length >= 50,
  "recursive source snapshot audit must cover the current generated report set",
);
assert(
  sourceSnapshotAuditArrays.reduce((total, item) => total + item.count, 0) >= 400,
  "recursive source snapshot audit must cover the current generated report source hashes",
);
assert.deepEqual(
  sourceSnapshotAuditMismatches,
  [],
  "all saved report sourceSnapshots must point to existing files with current sha256 hashes",
);
assertSourceSnapshotsCurrent(
  "native device evidence report",
  nativeDeviceEvidenceReport.sourceSnapshots,
  expectedNativeDeviceEvidenceSourceSnapshotFiles,
);
assert.equal(nativeDeviceEvidenceReport.passed, true, "native device evidence report must pass");
assert.deepEqual(
  nativeDeviceEvidenceReport.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native device evidence report app source fingerprint must match manual plan report",
);
assert.deepEqual(
  nativeDeviceEvidenceReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native device evidence report must expose the current manual plan report gate",
);
assert.equal(nativeDeviceEvidenceReport.adb.adbExists, true, "native device evidence report must find adb");
assert.equal(
  nativeDeviceEvidenceReport.app.packageName,
  "com.anonymous.bead_count",
  "native device evidence package name changed unexpectedly",
);
assert.equal(
  nativeDeviceEvidenceReport.app.mainActivity,
  "com.anonymous.bead_count/.MainActivity",
  "native device evidence main activity changed unexpectedly",
);
assert(nativeDeviceEvidenceReport.evidenceArtifacts.adbDevices, "native device evidence must save adb device output");
assert.deepEqual(
  nativeDeviceEvidenceReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native device evidence rerun gate must match native unblocker report",
);
assert.equal(
  nativeDeviceEvidenceReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native device evidence report must preserve the blocked native rerun gate",
);
assert.equal(
  Object.keys(nativeDeviceEvidenceReport.caseNoteTemplates).length,
  expectedNativeDeviceCaseIds.length,
  "native device evidence must expose a notes template for every manual/native case",
);
for (const caseId of expectedNativeDeviceCaseIds) {
  const templatePath = nativeDeviceEvidenceReport.caseNoteTemplates[caseId];
  assert(templatePath, `native device evidence is missing notes template for ${caseId}`);
  assert(
    templatePath.endsWith(`${caseId}-notes.template.txt`),
    `${caseId} notes template must remain clearly separate from passed notes evidence`,
  );
  assert(fileExists(templatePath), `${caseId} notes template file is missing`);
  const nativeDeviceTemplateText = readText(templatePath);
  assertNativeNotesTemplateGuidance(`${caseId} notes template`, nativeDeviceTemplateText);
  assertNativeNotesTemplateFixtures(caseId, `${caseId} notes template`, nativeDeviceTemplateText);
}
assert.equal(
  nativeDeviceEvidenceReport.manualCasesStillRequired,
  true,
  "native device evidence collection must not replace manual native cases",
);
if (nativeDeviceEvidenceReport.status === "evidence_collected") {
  assert(nativeDeviceEvidenceReport.selectedSerial, "native device evidence must record selected serial");
  assert.equal(nativeDeviceEvidenceReport.app.packageInstalled, true, "native device evidence must record installed app");
  assert.equal(
    nativeDeviceEvidenceReport.app.mainActivityForeground,
    true,
    "native device evidence must record foreground app state before collection can be used",
  );
  assert.equal(
    nativeDeviceEvidenceReport.assessment.deviceEvidenceReady,
    true,
    "native device evidence must only be ready when app foreground and screenshot evidence are substantive",
  );
  assert(nativeDeviceEvidenceReport.screenshot?.present, "native device evidence must save a screenshot");
  assert.equal(nativeDeviceEvidenceReport.screenshot.validPng, true, "native device screenshot must be valid PNG");
  assert((nativeDeviceEvidenceReport.screenshot.width ?? 0) > 0, "native device screenshot width must be positive");
  assert((nativeDeviceEvidenceReport.screenshot.height ?? 0) > 0, "native device screenshot height must be positive");
  assert.equal(
    nativeDeviceEvidenceReport.assessment.result,
    "native_device_evidence_collected_manual_cases_still_required",
    "native device collected result changed unexpectedly",
  );
} else {
  assert(
    [
      "no_adb_device_online_for_native_device_evidence",
      "adb_device_online_but_app_package_not_installed",
      "adb_device_online_but_app_not_foreground",
      "adb_device_online_but_screenshot_invalid",
    ].includes(nativeDeviceEvidenceReport.assessment.result),
    "native device evidence blocker result changed unexpectedly",
  );
  assert.equal(
    nativeDeviceEvidenceReport.assessment.deviceEvidenceReady,
    false,
    "blocked native device evidence must not be marked ready",
  );
}
assert(
  /does not execute the manual native picker/.test(nativeDeviceEvidenceReport.limitation),
  "native device evidence limitation must keep manual execution gap explicit",
);
assertSourceSnapshotsCurrent(
  "native fixture staging report",
  nativeFixtureStagingReport.sourceSnapshots,
  expectedNativeFixtureStagingSourceSnapshotFiles,
);
assert.equal(nativeFixtureStagingReport.passed, true, "native fixture staging report must pass");
assert.deepEqual(
  nativeFixtureStagingReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native fixture staging rerun gate must match native unblocker report",
);
assert.equal(
  nativeFixtureStagingReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native fixture staging must preserve the blocked native rerun gate",
);
assert.equal(
  nativeFixtureStagingReport.deviceDirectory,
  "/sdcard/Download/bead-count-test-fixtures",
  "native fixture staging device directory changed unexpectedly",
);
assert.deepEqual(
  nativeFixtureStagingReport.localFixtures.map((fixture) => fixture.id),
  [
    "generated-grid-pattern",
    "pixelbeads-cute-cat-webp",
    "web-import-deltas",
    "web-missing-amount-deltas",
    "web-empty-deltas",
    "web-import-backup",
    "web-incomplete-backup",
    "web-missing-pattern-image-backup",
    "web-dirty-backup",
    "web-invalid-backup",
    "web-corrupt-manifest-backup",
    "web-missing-manifest-backup",
    "web-incompatible-backup",
  ],
  "native fixture staging must cover the picker and backup fixtures",
);
for (const fixture of nativeFixtureStagingReport.localFixtures) {
  assert(fileExists(fixture.localPath), `${fixture.id} local staging fixture is missing`);
  assert(fixture.present, `${fixture.id} staging fixture must be marked present`);
  assert(fixture.bytes > 0, `${fixture.id} staging fixture must be non-empty`);
  assert.equal(fixture.sha256, sha256File(fixture.localPath), `${fixture.id} staging fixture hash is stale`);
  assert(
    fixture.devicePath.startsWith(`${nativeFixtureStagingReport.deviceDirectory}/`),
    `${fixture.id} staging fixture must target the staging directory`,
  );
}
assert.equal(
  nativeFixtureStagingReport.manualCasesStillRequired,
  true,
  "native fixture staging must not replace manual native cases",
);
assert(
  /does not execute native picker/.test(nativeFixtureStagingReport.limitation),
  "native fixture staging limitation must keep manual execution gap explicit",
);
if (nativeFixtureStagingReport.status === "staged") {
  assert(nativeFixtureStagingReport.adb.selectedSerial, "staged native fixtures must record selected serial");
  assert.equal(
    nativeFixtureStagingReport.assessment.fixturesReadyOnDevice,
    true,
    "staged native fixtures must be marked ready on device",
  );
  assert.equal(
    nativeFixtureStagingReport.pushResults.length,
    nativeFixtureStagingReport.localFixtures.length,
    "staged native fixtures must include every push result",
  );
} else {
  assert.equal(
    nativeFixtureStagingReport.assessment.fixturesReadyOnDevice,
    false,
    "blocked native fixture staging must not be marked ready",
  );
}
assertSourceSnapshotsCurrent(
  "native app launch prep report",
  nativeAppLaunchPrepReport.sourceSnapshots,
  expectedNativeAppLaunchPrepSourceSnapshotFiles,
);
assert.equal(nativeAppLaunchPrepReport.passed, true, "native app launch prep report must pass");
assert.equal(nativeAppLaunchPrepReport.adb.adbExists, true, "native app launch prep must find adb");
assert.equal(nativeAppLaunchPrepReport.app.packageName, "com.anonymous.bead_count", "native app launch prep package changed unexpectedly");
assert.equal(
  nativeAppLaunchPrepReport.app.mainActivity,
  "com.anonymous.bead_count/.MainActivity",
  "native app launch prep activity changed unexpectedly",
);
assert(nativeAppLaunchPrepReport.apk.path.length > 0, "native app launch prep must expose APK path");
assert.deepEqual(
  nativeAppLaunchPrepReport.apk.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native app launch prep APK fingerprint must match manual plan app source fingerprint",
);
assert.deepEqual(
  nativeAppLaunchPrepReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native app launch prep rerun gate must match native unblocker report",
);
assert.equal(
  nativeAppLaunchPrepReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native app launch prep report must preserve the blocked native rerun gate",
);
assert(nativeAppLaunchPrepReport.evidenceArtifacts.adbDevices, "native app launch prep must save adb devices output");
assert.equal(
  nativeAppLaunchPrepReport.manualCasesStillRequired,
  true,
  "native app launch prep must not replace manual native cases",
);
assert(
  /does not execute native picker/.test(nativeAppLaunchPrepReport.limitation) &&
    /must not be treated as completion evidence/.test(nativeAppLaunchPrepReport.limitation),
  "native app launch prep limitation must keep manual execution gap explicit",
);
if (nativeAppLaunchPrepReport.status === "launched") {
  assert(nativeAppLaunchPrepReport.adb.selectedSerial, "launched native app prep must record selected serial");
  assert.equal(nativeAppLaunchPrepReport.app.packageInstalled, true, "launched native app prep must install package");
  assert.equal(nativeAppLaunchPrepReport.app.mainActivityForeground, true, "launched native app prep must foreground app");
  assert.equal(nativeAppLaunchPrepReport.assessment.launchReady, true, "launched native app prep must be ready");
  assert(nativeAppLaunchPrepReport.screenshot?.present, "launched native app prep must save a screenshot");
  assert.equal(nativeAppLaunchPrepReport.screenshot.validPng, true, "launched native app prep screenshot must be valid PNG");
  assert((nativeAppLaunchPrepReport.screenshot.width ?? 0) > 0, "launched native app prep screenshot width must be positive");
  assert((nativeAppLaunchPrepReport.screenshot.height ?? 0) > 0, "launched native app prep screenshot height must be positive");
} else {
  assert.equal(
    nativeAppLaunchPrepReport.assessment.launchReady,
    false,
    "blocked native app launch prep must not be marked ready",
  );
  assert(
    [
      "apk_missing_for_native_app_launch",
      "no_adb_device_online_for_native_app_launch",
      "adb_device_online_but_install_failed",
      "adb_device_online_but_app_not_foreground_after_launch",
      "adb_device_online_but_launch_screenshot_invalid",
    ].includes(nativeAppLaunchPrepReport.assessment.result),
    "blocked native app launch prep result changed unexpectedly",
  );
}
assertSourceSnapshotsCurrent(
  "native case evidence capture report",
  nativeCaseEvidenceCaptureReport.sourceSnapshots,
  expectedNativeCaseEvidenceCaptureSourceSnapshotFiles,
);
assert.equal(nativeCaseEvidenceCaptureReport.passed, true, "native case evidence capture report must pass");
assert.deepEqual(
  nativeCaseEvidenceCaptureReport.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native case evidence capture report app source fingerprint must match manual plan report",
);
assert.deepEqual(
  nativeCaseEvidenceCaptureReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native case evidence capture report must expose the current manual plan report gate",
);
assert.equal(
  nativeCaseEvidenceCaptureReport.plan,
  "docs/test-cases/manual-native-plan.json",
  "native case evidence capture plan path changed unexpectedly",
);
assert.equal(
  nativeCaseEvidenceCaptureReport.caseCount,
  manualPlanReport.plan.requiredCaseCount,
  "native case evidence capture case count must match manual plan",
);
assert.deepEqual(
  nativeCaseEvidenceCaptureReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native case evidence capture rerun gate must match native unblocker report",
);
assert.equal(
  nativeCaseEvidenceCaptureReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native case evidence capture must preserve the blocked native rerun gate",
);
assert.equal(nativeCaseEvidenceCaptureReport.adb.adbExists, true, "native case evidence capture must find adb");
assert.equal(
  nativeCaseEvidenceCaptureReport.manualCasesStillRequired,
  true,
  "native case evidence capture must not replace manual native cases",
);
assert(
  /does not execute native picker/.test(nativeCaseEvidenceCaptureReport.limitation) &&
    /never marks manual-native-results\.json cases as passed/.test(nativeCaseEvidenceCaptureReport.limitation),
  "native case evidence capture limitation must keep manual execution gap explicit",
);
const nativeCaseEvidenceCaptureSource = readText("scripts/capture-native-case-evidence.ts");
assert(
  nativeCaseEvidenceCaptureSource.includes("CAPTURE_VIDEO") &&
    nativeCaseEvidenceCaptureSource.includes("CAPTURE_VIDEO_SECONDS") &&
    nativeCaseEvidenceCaptureSource.includes('"shell", "screenrecord", "--time-limit"') &&
    nativeCaseEvidenceCaptureSource.includes("runCommand(ADB") &&
    nativeCaseEvidenceCaptureSource.includes("pullExitCode") &&
    nativeCaseEvidenceCaptureSource.includes("videoIsSubstantive"),
  "native case evidence capture helper must support optional adb screenrecord evidence with pull status and MP4 validation",
);
assert(
  nativeCaseEvidenceCaptureSource.includes("buildArtifactStem") &&
    nativeCaseEvidenceCaptureSource.includes('label.startsWith("native-visual-review-") ? label') &&
    nativeCaseEvidenceCaptureSource.includes("visual-review capture label must map to the draft evidence filename stem"),
  "native case evidence capture helper must write visual-review artifacts with the draft evidence filename stems",
);
assert(
  nativeCaseEvidenceCaptureSource.includes("unknown CAPTURE_LABEL for") &&
    nativeCaseEvidenceCaptureSource.includes("Valid labels:") &&
    nativeCaseEvidenceCaptureSource.includes("validLabels.includes(captureLabel)") &&
    nativeCaseEvidenceCaptureSource.includes("CAPTURE_VIDEO=1 is required for") &&
    nativeCaseEvidenceCaptureSource.includes("captureCommandNeedsVideo(selectedCaseId, captureLabel)") &&
    nativeCaseEvidenceCaptureSource.includes("CAPTURE_VALIDATE_ONLY") &&
    nativeCaseEvidenceCaptureSource.includes("process.exit(0)") &&
    nativeCaseEvidenceCaptureSource.includes("Native rerun gate:") &&
    nativeCaseEvidenceCaptureSource.includes("Repeat blocked native attempts:") &&
    nativeCaseEvidenceCaptureSource.includes("Native rerun gate reason:"),
  "native case evidence capture helper must reject capture labels outside the generated manual execution queue, require video capture for screenrecord labels, support adb-free parameter preflight, and print the native rerun gate",
);
for (const caseId of expectedNativeDeviceCaseIds) {
  assert(
    nativeCaseEvidenceCaptureReport.commandExamples[caseId]?.includes(`CASE_ID=${caseId}`),
    `${caseId} native case capture command must set CASE_ID`,
  );
  assert(
    nativeCaseEvidenceCaptureReport.commandExamples[caseId]?.includes("npm run test:native-case-evidence"),
    `${caseId} native case capture command must use the npm script`,
  );
  assert.deepEqual(
    nativeCaseEvidenceCaptureReport.captureCommands[caseId],
    nativeManualDraftReport.captureCommands[caseId],
    `${caseId} native case capture commands must match generated draft commands`,
  );
  assert(
    nativeCaseEvidenceCaptureReport.captureCommands[caseId]?.includes(nativeCaseEvidenceCaptureReport.commandExamples[caseId]),
    `${caseId} native case capture command example must come from the full command list`,
  );
  for (const command of nativeCaseEvidenceCaptureReport.captureCommands[caseId] ?? []) {
    assert(command.includes(`CASE_ID=${caseId}`), `${caseId} native case full capture command must set CASE_ID`);
    assert(command.includes("CAPTURE_LABEL="), `${caseId} native case full capture command must set CAPTURE_LABEL`);
    assert(command.includes("npm run test:native-case-evidence"), `${caseId} native case full capture command must use the npm script`);
  }
  if (caseId === "native-runtime-responsiveness" || caseId === "human-visual-review") {
    assert(
      nativeCaseEvidenceCaptureReport.commandExamples[caseId]?.includes("CAPTURE_VIDEO=1"),
      `${caseId} native case capture command must include optional video capture example`,
    );
  }
  assert(
    nativeCaseEvidenceCaptureReport.notesTemplates[caseId]?.includes(`${caseId}`),
    `${caseId} native case capture report must expose a notes template path`,
  );
  assert(
    nativeCaseEvidenceCaptureReport.notesTemplates[caseId]?.startsWith("docs/test-cases/native-device-evidence/"),
    `${caseId} native case capture notes template must be repo-relative`,
  );
  assert(
    nativeCaseEvidenceCaptureReport.notesTemplates[caseId]?.endsWith(`${caseId}-notes.template.txt`),
    `${caseId} native case capture notes template must stay separate from passed notes evidence`,
  );
  assert(
    fileExists(nativeCaseEvidenceCaptureReport.notesTemplates[caseId]),
    `${caseId} native case capture notes template must exist`,
  );
  const nativeCaseTemplateText = readText(nativeCaseEvidenceCaptureReport.notesTemplates[caseId]);
  assertNativeNotesTemplateGuidance(`${caseId} native case capture notes template`, nativeCaseTemplateText);
  assertNativeNotesTemplateFixtures(caseId, `${caseId} native case capture notes template`, nativeCaseTemplateText);
  assert(
    nativeCaseTemplateText.includes(`${caseId}-notes.txt`),
    `${caseId} native case capture notes template must point to passed notes evidence`,
  );
}
assertSourceSnapshotsCurrent(
  "native notes template report",
  nativeNotesTemplateReport.sourceSnapshots,
  expectedNativeNotesTemplateSourceSnapshotFiles,
);
assert.equal(nativeNotesTemplateReport.passed, true, "native notes template report must pass");
assert.deepEqual(
  nativeNotesTemplateReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native notes template report must expose the current manual plan report gate",
);
assert.equal(nativeNotesTemplateReport.plan, "docs/test-cases/manual-native-plan.json", "native notes template report plan path changed unexpectedly");
assert.equal(
  nativeNotesTemplateReport.templateSource,
  "docs/test-cases/native-case-evidence-capture-report.json",
  "native notes template report template source changed unexpectedly",
);
assert.equal(
  nativeNotesTemplateReport.draftSource,
  "docs/test-cases/native-manual-result-draft-report.json",
  "native notes template report draft source changed unexpectedly",
);
assert.equal(
  nativeNotesTemplateReport.queueSource,
  "docs/test-cases/native-manual-execution-queue-report.json",
  "native notes template report queue source changed unexpectedly",
);
assert.equal(
  nativeNotesTemplateReport.totals.caseCount,
  expectedNativeDeviceCaseIds.length,
  "native notes template report must cover every native/manual case",
);
assert.equal(
  nativeNotesTemplateReport.totals.requiredEvidenceCount,
  manualNativePlan.cases.reduce((total, manualCase) => total + manualCase.requiredEvidence.length, 0),
  "native notes template report required evidence total must match manual plan",
);
assert.equal(
  nativeNotesTemplateReport.totals.completionBlockerReferenceCount,
  nativeManualExecutionQueueReport.caseQueue.reduce(
    (total, queueCase) => total + queueCase.completionBlockersCoveredWhenPassed.length,
    0,
  ),
  "native notes template report completion blocker reference total must match execution queue",
);
assert.equal(
  nativeNotesTemplateReport.totals.captureCommandCount,
  nativeManualExecutionQueueReport.allCaptureCommands.length,
  "native notes template report capture command total must match execution queue",
);
assert.equal(
  nativeNotesTemplateReport.totals.expectedArtifactPromptCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.expectedArtifactCount,
  "native notes template report expected artifact prompt total must match execution queue manifest",
);
assert.equal(
  nativeNotesTemplateReport.totals.requiredStepCount,
  manualNativePlan.cases.reduce((total, manualCase) => total + manualCase.steps.length, 0),
  "native notes template report step total must match manual plan",
);
assert.equal(
  nativeNotesTemplateReport.totals.expectedResultCount,
  manualNativePlan.cases.reduce((total, manualCase) => total + manualCase.expectedResults.length, 0),
  "native notes template report expected-result total must match manual plan",
);
assert.equal(
  nativeNotesTemplateReport.totals.requiredOutcomeNoteCount,
  Object.values(nativeManualDraftReport.requiredOutcomeNotes).reduce((total, prompts) => total + prompts.length, 0),
  "native notes template report outcome-note total must match native draft prompts",
);
assert.equal(
  nativeNotesTemplateReport.totals.resultEntryEvidenceCount,
  nativeManualExecutionQueueReport.caseQueue.reduce((total, queueCase) => total + queueCase.resultEntry.evidenceToList.length, 0),
  "native notes template report result-entry evidence total must match execution queue",
);
assert.equal(
  nativeNotesTemplateReport.totals.resultEntryQueueArtifactEvidenceCount,
  nativeManualExecutionQueueReport.caseQueue.reduce(
    (total, queueCase) => total + queueCase.resultEntry.queueArtifactEvidence.length,
    0,
  ),
  "native notes template report result-entry queue artifact total must match execution queue",
);
assert.deepEqual(
  nativeNotesTemplateReport.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native notes template result-entry boundary must match the shared result-entry checklist boundary",
);
assert.equal(
  nativeNotesTemplateReport.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native notes template result-entry boundary must not claim completion evidence",
);
assert.deepEqual(
  nativeNotesTemplateReport.cases.map((templateCase) => ({
    id: templateCase.id,
    notesTemplate: templateCase.notesTemplate,
    completionBlockerReferenceCount: templateCase.completionBlockerReferenceCount,
    requiredEvidenceCount: templateCase.requiredEvidenceCount,
    captureCommandCount: templateCase.captureCommandCount,
    expectedArtifactPromptCount: templateCase.expectedArtifactPromptCount,
    requiredStepCount: templateCase.requiredStepCount,
    expectedResultCount: templateCase.expectedResultCount,
    requiredOutcomeNoteCount: templateCase.requiredOutcomeNoteCount,
    readyForResultEntry: templateCase.readyForResultEntry,
    canonicalNotesFile: templateCase.canonicalNotesFile,
    suggestedCandidateFile: templateCase.suggestedCandidateFile,
    candidateInitializationCommand: templateCase.candidateInitializationCommand,
    candidateReadinessCommand: templateCase.candidateReadinessCommand,
    candidateApplyCommand: templateCase.candidateApplyCommand,
    resultEntryEvidenceCount: templateCase.resultEntryEvidenceCount,
    resultEntryQueueArtifactEvidenceCount: templateCase.resultEntryQueueArtifactEvidenceCount,
  })),
  manualNativePlan.cases.map((manualCase) => ({
    id: manualCase.id,
    notesTemplate: nativeCaseEvidenceCaptureReport.notesTemplates[manualCase.id],
    completionBlockerReferenceCount:
      nativeManualExecutionQueueReport.caseQueue.find((queueCase) => queueCase.id === manualCase.id)
        ?.completionBlockersCoveredWhenPassed.length ?? 0,
    requiredEvidenceCount: manualCase.requiredEvidence.length,
    captureCommandCount: nativeManualExecutionQueueReport.caseQueue.find((queueCase) => queueCase.id === manualCase.id)?.allCaptureCommands.length ?? 0,
    expectedArtifactPromptCount:
      nativeManualExecutionQueueReport.caseQueue
        .find((queueCase) => queueCase.id === manualCase.id)
        ?.captureEvidenceManifest.reduce((total, entry) => total + entry.expectedArtifacts.length, 0) ?? 0,
    requiredStepCount: manualCase.steps.length,
    expectedResultCount: manualCase.expectedResults.length,
    requiredOutcomeNoteCount: nativeManualDraftReport.requiredOutcomeNotes[manualCase.id]?.length ?? 0,
    readyForResultEntry:
      nativeManualExecutionQueueReport.caseQueue.find((queueCase) => queueCase.id === manualCase.id)?.readyForResultEntry ?? "",
    canonicalNotesFile:
      nativeManualExecutionQueueReport.caseQueue.find((queueCase) => queueCase.id === manualCase.id)?.resultEntry
        .canonicalNotesFile ?? "",
    suggestedCandidateFile:
      nativeManualExecutionQueueReport.caseQueue.find((queueCase) => queueCase.id === manualCase.id)?.resultEntry
        .suggestedCandidateFile ?? "",
    candidateInitializationCommand:
      nativeManualExecutionQueueReport.caseQueue.find((queueCase) => queueCase.id === manualCase.id)?.resultEntry
        .initializationCommand ?? "",
    candidateReadinessCommand:
      nativeManualExecutionQueueReport.caseQueue.find((queueCase) => queueCase.id === manualCase.id)?.resultEntry
        .readinessCommand ?? "",
    candidateApplyCommand:
      nativeManualExecutionQueueReport.caseQueue.find((queueCase) => queueCase.id === manualCase.id)?.resultEntry.applyCommand ?? "",
    resultEntryEvidenceCount:
      nativeManualExecutionQueueReport.caseQueue.find((queueCase) => queueCase.id === manualCase.id)?.resultEntry.evidenceToList
        .length ?? 0,
    resultEntryQueueArtifactEvidenceCount:
      nativeManualExecutionQueueReport.caseQueue.find((queueCase) => queueCase.id === manualCase.id)?.resultEntry
        .queueArtifactEvidence.length ?? 0,
  })),
  "native notes template report per-case prompt counts must match manual plan and draft prompts",
);
for (const templateCase of nativeNotesTemplateReport.cases) {
  const queueCase = nativeManualExecutionQueueReport.caseQueue.find((item) => item.id === templateCase.id);
  assert(queueCase, `${templateCase.id} native notes template report must match an execution queue case`);
  const templateText = readText(templateCase.notesTemplate);
  const representativeCaptureCommand = nativeCaseEvidenceCaptureReport.commandExamples[templateCase.id];
  assert(representativeCaptureCommand, `${templateCase.id} native case capture report must include a representative command example`);
  assert(
    templateText.includes("Representative capture command:") &&
      templateText.includes("All capture commands for this case:") &&
      templateText.includes("Expected capture artifacts by label:") &&
      templateText.includes(queueCase.nextCaptureCommand),
    `${templateCase.id} native notes template must include execution command guidance`,
  );
  assert(
    queueCase.completionBlockersCoveredWhenPassed.length > 0,
    `${templateCase.id} native notes template queue must expose completion blocker coverage`,
  );
  assert.equal(
    templateCase.completionBlockerReferenceCount,
    queueCase.completionBlockersCoveredWhenPassed.length,
    `${templateCase.id} native notes template report completion blocker count must match execution queue`,
  );
  assert.deepEqual(
    extractListAfterLine(templateText, "Completion blockers covered when passed:"),
    queueCase.completionBlockersCoveredWhenPassed,
    `${templateCase.id} native notes template completion blockers must match execution queue`,
  );
  assert.equal(
    lineAfterHeader(templateText, "Representative capture command:"),
    `- ${representativeCaptureCommand}`,
    `${templateCase.id} native notes template representative command must match the capture report command example`,
  );
  assert(
    queueCase.allCaptureCommands.includes(representativeCaptureCommand),
    `${templateCase.id} native notes template representative command must come from all capture commands`,
  );
  assert(
    templateText.includes(`Capture label: ${captureLabelFromCommand(representativeCaptureCommand)}`),
    `${templateCase.id} native notes template capture label must match its representative command`,
  );
  const expectedCandidateBlockedReason = `Candidate init, readiness, and apply are blocked for ${templateCase.id} until every listed capture artifact exists and ${queueCase.resultEntry.canonicalNotesFile} is completed.`;
  assert(
    templateText.includes(`- Notes template: ${queueCase.resultEntry.notesTemplate}`),
    `${templateCase.id} native notes template must include result-entry notes template`,
  );
  assert(
    templateText.includes(`- Canonical notes file: ${queueCase.resultEntry.canonicalNotesFile}`),
    `${templateCase.id} native notes template must include canonical notes file`,
  );
  assert(
    templateText.includes(`- Suggested completed candidate: ${queueCase.resultEntry.suggestedCandidateFile}`),
    `${templateCase.id} native notes template must include suggested candidate`,
  );
  assert(
    templateText.includes(`- Live results target: ${queueCase.resultEntry.liveResultFile}`),
    `${templateCase.id} native notes template must include live result target`,
  );
  assert(
    templateText.includes(`- Ready for result entry: ${queueCase.readyForResultEntry}`),
    `${templateCase.id} native notes template must include result-entry readiness status`,
  );
  assert(
    templateText.includes("- Candidate checks: blocked_missing_evidence_files"),
    `${templateCase.id} native notes template must include candidate check status`,
  );
  assert(
    templateText.includes(`- Candidate blocked reason: ${expectedCandidateBlockedReason}`),
    `${templateCase.id} native notes template must include candidate blocked reason`,
  );
  assert(
    templateText.includes(`- Candidate initialization command: ${queueCase.resultEntry.initializationCommand}`),
    `${templateCase.id} native notes template must include candidate initialization command`,
  );
  assert(
    templateText.includes(`- Candidate readiness command: ${queueCase.resultEntry.readinessCommand}`),
    `${templateCase.id} native notes template must include candidate readiness command`,
  );
  assert(
    templateText.includes(`- Candidate apply command: ${queueCase.resultEntry.applyCommand}`),
    `${templateCase.id} native notes template must include candidate apply command`,
  );
  assert(
    templateText.includes(`- Evidence entries to list in candidate: ${queueCase.resultEntry.evidenceToList.length}`),
    `${templateCase.id} native notes template must include result-entry evidence count`,
  );
  assert(
    templateText.includes(`- Queue artifact evidence entries: ${queueCase.resultEntry.queueArtifactEvidence.length}`),
    `${templateCase.id} native notes template must include queue artifact evidence count`,
  );
  assert.deepEqual(
    extractIndentedListAfterLine(templateText, "- Candidate evidence files:"),
    queueCase.resultEntry.evidenceToList,
    `${templateCase.id} native notes template candidate evidence files must match execution queue`,
  );
  assert.deepEqual(
    extractIndentedListAfterLine(templateText, "- Queue artifact evidence files:"),
    queueCase.resultEntry.queueArtifactEvidence,
    `${templateCase.id} native notes template queue artifact files must match execution queue`,
  );
  for (const command of queueCase.allCaptureCommands) {
    assert(templateText.includes(command), `${templateCase.id} native notes template is missing capture command: ${command}`);
  }
  for (const entry of queueCase.captureEvidenceManifest) {
    assert(templateText.includes(`- ${entry.label}:`), `${templateCase.id} native notes template is missing artifact label: ${entry.label}`);
    assertUnique(`${templateCase.id}/${entry.label} native notes template queue expected artifacts`, entry.expectedArtifacts);
    const templateArtifacts = extractTemplateArtifactsForLabel(templateText, entry.label);
    assert(templateArtifacts.length > 0, `${templateCase.id}/${entry.label} native notes template must list expected artifacts`);
    assertUnique(`${templateCase.id}/${entry.label} native notes template artifact prompts`, templateArtifacts);
    assert.deepEqual(
      templateArtifacts,
      entry.expectedArtifacts,
      `${templateCase.id}/${entry.label} native notes template artifact prompts must match queue manifest`,
    );
    for (const artifact of entry.expectedArtifacts) {
      assert(templateText.includes(artifact), `${templateCase.id} native notes template is missing expected artifact: ${artifact}`);
    }
  }
}
assert(
  /notes template coverage/.test(nativeNotesTemplateReport.limitation) &&
    /does not execute native picker/.test(nativeNotesTemplateReport.limitation) &&
    /prompts rather than completion evidence/.test(nativeNotesTemplateReport.limitation),
  "native notes template report limitation must keep prompt and native-execution boundaries explicit",
);
if (nativeCaseEvidenceCaptureReport.status === "captured") {
  assert(
    expectedNativeDeviceCaseIds.includes(nativeCaseEvidenceCaptureReport.selectedCaseId as (typeof expectedNativeDeviceCaseIds)[number]),
    "captured native case evidence must use a known case id",
  );
  assert(nativeCaseEvidenceCaptureReport.adb.selectedSerial, "captured native case evidence must record selected serial");
  assert.equal(
    nativeCaseEvidenceCaptureReport.app.packageInstalled,
    true,
    "captured native case evidence must record installed app",
  );
  assert.equal(
    nativeCaseEvidenceCaptureReport.app.mainActivityForeground,
    true,
    "captured native case evidence must record foreground app",
  );
  assert.equal(
    nativeCaseEvidenceCaptureReport.app.focusArtifacts.length,
    2,
    "captured native case evidence must include focus and activity artifacts",
  );
  assert(nativeCaseEvidenceCaptureReport.screenshot?.present, "captured native case evidence must save a screenshot");
  assert.equal(nativeCaseEvidenceCaptureReport.screenshot.validPng, true, "captured native case screenshot must be valid PNG");
  assert((nativeCaseEvidenceCaptureReport.screenshot.width ?? 0) > 0, "captured native case screenshot width must be positive");
  assert((nativeCaseEvidenceCaptureReport.screenshot.height ?? 0) > 0, "captured native case screenshot height must be positive");
  assert(
    nativeCaseEvidenceCaptureReport.capturedArtifacts.notesTemplate,
    "captured native case evidence must include notes template artifact",
  );
  if (nativeCaseEvidenceCaptureReport.video) {
    assert(nativeCaseEvidenceCaptureReport.video.present, "captured native case video evidence must save an MP4");
    assert.equal(nativeCaseEvidenceCaptureReport.video.validMp4, true, "captured native case video must be a valid MP4");
    assert(nativeCaseEvidenceCaptureReport.video.bytes > 1024, "captured native case video must be substantive");
    assert(
      nativeCaseEvidenceCaptureReport.capturedArtifacts.videoStatus,
      "captured native case video evidence must include screenrecord status artifact",
    );
  }
} else {
  assert.equal(
    nativeCaseEvidenceCaptureReport.assessment.captureReady,
    false,
    "uncaptured native case evidence must not be marked ready",
  );
  assert(
    [
      "no_case_selected_for_native_case_capture",
      "no_adb_device_online_for_native_case_capture",
      "adb_device_online_but_app_package_not_installed_for_case_capture",
      "adb_device_online_but_app_not_foreground_for_case_capture",
      "adb_device_online_but_case_screenshot_invalid",
    ].includes(nativeCaseEvidenceCaptureReport.assessment.result),
    "uncaptured native case evidence result changed unexpectedly",
  );
}
assertSourceSnapshotsCurrent(
  "native case evidence negative report",
  nativeCaseEvidenceNegativeReport.sourceSnapshots,
  expectedNativeCaseEvidenceNegativeSourceSnapshotFiles,
);
assert.equal(nativeCaseEvidenceNegativeReport.passed, true, "native case evidence negative report must pass");
assert.equal(nativeCaseEvidenceNegativeReport.caseCount, 5, "native case evidence negative report must cover all invalid parameter cases");
assert.deepEqual(
  nativeCaseEvidenceNegativeReport.results.map((result) => result.id),
  [
    "reject-unknown-case-id",
    "reject-unknown-label-for-known-case",
    "reject-sanitized-unknown-label-for-known-case",
    "reject-missing-video-flag-for-runtime-screenrecord",
    "reject-missing-video-flag-for-visual-review-screenrecord",
  ],
  "native case evidence negative report case ids changed unexpectedly",
);
assert.deepEqual(
  nativeCaseEvidenceNegativeReport.results.map((result) => result.exitCode === 0),
  [false, false, false, false, false],
  "native case evidence negative report must reject every invalid parameter case",
);
for (const result of nativeCaseEvidenceNegativeReport.results) {
  assert.equal(result.exitCode, 1, `${result.id} native case evidence negative case must exit with code 1`);
  assert.equal(result.signal, null, `${result.id} native case evidence negative case must exit without a signal`);
  assert(
    result.stdoutTail.some((line) => line.includes("test:native-case-evidence")),
    `${result.id} native case evidence negative case must record native-case-evidence command stdout`,
  );
  assert(result.expectedError.length > 0, `${result.id} native case evidence negative case must record its expected error`);
  const expectedErrorPattern = new RegExp(result.expectedError.replace(/^\/|\/$/g, ""));
  assert(
    result.stderrTail.some((line) => expectedErrorPattern.test(line)),
    `${result.id} native case evidence negative case must record the expected rejection stderr`,
  );
  assert(
    result.stderrTail.some((line) => line.includes("Node.js")),
    `${result.id} native case evidence negative case must record rejecting process stderr`,
  );
}
assert(
  nativeCaseEvidenceNegativeReport.results.some((result) =>
    result.stderrTail.some((line) => /unknown CASE_ID: unknown-native-case/.test(line)),
  ),
  "native case evidence negative report must prove unknown CASE_ID is rejected",
);
assert(
  nativeCaseEvidenceNegativeReport.results.some((result) =>
    result.stderrTail.some((line) => /unknown CAPTURE_LABEL for native-pattern-generated-grid: snapshot/.test(line)),
  ),
  "native case evidence negative report must prove unknown CAPTURE_LABEL is rejected",
);
assert(
  nativeCaseEvidenceNegativeReport.results.some((result) =>
    result.stderrTail.some((line) => /unknown CAPTURE_LABEL for native-pattern-generated-grid: not-a-real-label/.test(line)),
  ),
  "native case evidence negative report must prove sanitized unknown CAPTURE_LABEL is rejected",
);
assert(
  nativeCaseEvidenceNegativeReport.results.some((result) =>
    result.stderrTail.some((line) => /CAPTURE_VIDEO=1 is required for native-runtime-responsiveness\/backup-export/.test(line)),
  ),
  "native case evidence negative report must prove runtime screenrecord labels require CAPTURE_VIDEO=1",
);
assert(
  nativeCaseEvidenceNegativeReport.results.some((result) =>
    result.stderrTail.some((line) => /CAPTURE_VIDEO=1 is required for human-visual-review\/native-visual-review-account-export/.test(line)),
  ),
  "native case evidence negative report must prove visual-review screenrecord labels require CAPTURE_VIDEO=1",
);
assert.equal(
  nativeCaseEvidenceNegativeReport.preservedReport.file,
  "docs/test-cases/native-case-evidence-capture-report.json",
  "native case evidence negative report must preserve the capture report path",
);
assert.equal(
  nativeCaseEvidenceNegativeReport.preservedReport.sha256,
  sha256File("docs/test-cases/native-case-evidence-capture-report.json"),
  "native case evidence negative report preserved report hash must match the current capture report",
);
assert.deepEqual(
  nativeCaseEvidenceNegativeReport.preservedReport.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native case evidence negative report preserved app source fingerprint must match manual plan report",
);
assert(
  /only checks native case evidence capture parameter validation/.test(nativeCaseEvidenceNegativeReport.limitation) &&
    /does not execute native picker/.test(nativeCaseEvidenceNegativeReport.limitation),
  "native case evidence negative report limitation must keep native execution boundary explicit",
);
assertSourceSnapshotsCurrent(
  "native case evidence queue preflight report",
  nativeCaseEvidenceQueuePreflightReport.sourceSnapshots,
  expectedNativeCaseEvidenceQueuePreflightSourceSnapshotFiles,
);
assert.equal(nativeCaseEvidenceQueuePreflightReport.passed, true, "native case evidence queue preflight report must pass");
assert.equal(
  nativeCaseEvidenceQueuePreflightReport.commandCount,
  nativeManualExecutionQueueReport.totals.captureCommandCount,
  "native case evidence queue preflight must validate every queue capture command",
);
assert.deepEqual(
  nativeCaseEvidenceQueuePreflightReport.positiveResults.map((result) => result.command),
  nativeManualExecutionQueueReport.allCaptureCommands,
  "native case evidence queue preflight command order must match execution queue",
);
assert.deepEqual(
  nativeCaseEvidenceQueuePreflightReport.caseCoverage.map((coverage) => ({
    id: coverage.id,
    commandCount: coverage.commandCount,
    passedCommandCount: coverage.passedCommandCount,
    videoCommandCount: coverage.videoCommandCount,
    commands: coverage.commands,
  })),
  nativeManualExecutionQueueReport.caseQueue.map((manualCase) => ({
    id: manualCase.id,
    commandCount: manualCase.allCaptureCommands.length,
    passedCommandCount: manualCase.allCaptureCommands.length,
    videoCommandCount: manualCase.allCaptureCommands.filter((command) => command.includes(" CAPTURE_VIDEO=1 ")).length,
    commands: manualCase.allCaptureCommands,
  })),
  "native case evidence queue preflight must cover every native/manual case with the same command distribution as the execution queue",
);
assert.deepEqual(
  nativeCaseEvidenceQueuePreflightReport.positiveResults.map((result) => result.exitCode),
  nativeManualExecutionQueueReport.allCaptureCommands.map(() => 0),
  "native case evidence queue preflight must pass every generated capture command",
);
for (const result of nativeCaseEvidenceQueuePreflightReport.positiveResults) {
  const caseId = caseIdFromCommand(result.command);
  const label = captureLabelFromCommand(result.command);
  assert.equal(result.signal, null, `${caseId}/${label} native case preflight must exit without a signal`);
  assert(
    result.stdoutTail.some((line) => line.includes("test:native-case-evidence")),
    `${caseId}/${label} native case preflight must record native-case-evidence command stdout`,
  );
  assert(
    result.stdoutTail.some((line) => line.includes(`Native case evidence capture parameters valid: ${caseId}/${label}.`)),
    `${caseId}/${label} native case preflight must record the validated case and capture label`,
  );
  assert(
    result.stdoutTail.some((line) => line.includes(`Native rerun gate: ${nativeUnblockerReport.rerunGate.status}`)),
    `${caseId}/${label} native case preflight must record the native rerun gate`,
  );
  assert(
    result.stdoutTail.some((line) =>
      line.includes(`Repeat blocked native attempts: ${String(nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts)}`),
    ),
    `${caseId}/${label} native case preflight must record whether blocked native attempts may repeat`,
  );
  assert(
    result.stdoutTail.some((line) => line.includes(`Native rerun gate reason: ${nativeUnblockerReport.rerunGate.reason}`)),
    `${caseId}/${label} native case preflight must record the native rerun gate reason`,
  );
  assert(
    result.stdoutTail.includes("Acceptable new native target signals:") &&
      nativeUnblockerReport.rerunGate.acceptableNewSignals.every((signal) => result.stdoutTail.includes(`- ${signal}`)),
    `${caseId}/${label} native case preflight must record acceptable new native target signals`,
  );
  assert.deepEqual(result.stderrTail, [], `${caseId}/${label} native case preflight must not record stderr`);
}
assert.equal(
  nativeCaseEvidenceQueuePreflightReport.videoCommandCount,
  2,
  "native case evidence queue preflight must cover both required screenrecord commands",
);
assert.equal(
  nativeCaseEvidenceQueuePreflightReport.missingVideoResults.length,
  nativeCaseEvidenceQueuePreflightReport.videoCommandCount,
  "native case evidence queue preflight must include one missing-video negative check per screenrecord command",
);
assert(
  nativeCaseEvidenceQueuePreflightReport.missingVideoResults.every((result) => result.exitCode !== 0),
  "native case evidence queue preflight missing-video checks must fail",
);
assert(
  nativeCaseEvidenceQueuePreflightReport.missingVideoResults.every((result) =>
    /CAPTURE_VIDEO=1 is required for/.test(result.matchedError),
  ),
  "native case evidence queue preflight missing-video checks must expose the required-video error",
);
for (const result of nativeCaseEvidenceQueuePreflightReport.missingVideoResults) {
  const caseId = caseIdFromCommand(result.originalCommand);
  const label = captureLabelFromCommand(result.originalCommand);
  assert(result.originalCommand.includes(" CAPTURE_VIDEO=1 "), `${caseId}/${label} original command must require video`);
  assert.equal(
    result.commandWithoutVideo,
    result.originalCommand.replace(" CAPTURE_VIDEO=1", ""),
    `${caseId}/${label} missing-video command must remove only CAPTURE_VIDEO=1`,
  );
  assert.equal(result.exitCode, 1, `${caseId}/${label} missing-video preflight must exit with code 1`);
  assert.equal(result.signal, null, `${caseId}/${label} missing-video preflight must exit without a signal`);
  assert(
    result.matchedError.includes(`CAPTURE_VIDEO=1 is required for ${caseId}/${label}`),
    `${caseId}/${label} missing-video preflight must record the exact required-video error`,
  );
  assert(
    result.stdoutTail.some((line) => line.includes("test:native-case-evidence")),
    `${caseId}/${label} missing-video preflight must record native-case-evidence command stdout`,
  );
  assert(
    result.stderrTail.some((line) => line.includes("Node.js")),
    `${caseId}/${label} missing-video preflight must record rejecting process stderr`,
  );
}
assert.deepEqual(
  nativeCaseEvidenceQueuePreflightReport.rejectedCommandResults.map((result) => result.name),
  [
    "unknown-env-assignment",
    "duplicate-env-assignment",
    "unsupported-command-body",
    "malformed-env-assignment",
    "invalid-capture-video",
    "embedded-validate-only",
    "missing-capture-label",
    "missing-case-id",
  ],
  "native case evidence queue preflight rejected command checks changed unexpectedly",
);
const rejectedCaptureCommandByName = new Map(
  nativeCaseEvidenceQueuePreflightReport.rejectedCommandResults.map((result) => [result.name, result]),
);
assert(
  rejectedCaptureCommandByName.get("unknown-env-assignment")?.command.startsWith("UNEXPECTED_ENV=1 "),
  "native case evidence queue preflight must exercise an unknown env assignment",
);
assert(
  rejectedCaptureCommandByName.get("unknown-env-assignment")?.matchedError.includes(
    "capture command env assignment is not allowed: UNEXPECTED_ENV",
  ),
  "native case evidence queue preflight must reject unknown env assignments before execution",
);
assert(
  rejectedCaptureCommandByName.get("duplicate-env-assignment")?.command.includes("CASE_ID=duplicate CASE_ID="),
  "native case evidence queue preflight must exercise a duplicate env assignment",
);
assert(
  rejectedCaptureCommandByName.get("duplicate-env-assignment")?.matchedError.includes(
    "capture command env assignment is duplicated: CASE_ID",
  ),
  "native case evidence queue preflight must reject duplicated env assignments before execution",
);
assert(
  rejectedCaptureCommandByName.get("unsupported-command-body")?.command.includes(" npm run test:local-audit"),
  "native case evidence queue preflight must exercise an unsupported command body",
);
assert(
  rejectedCaptureCommandByName
    .get("unsupported-command-body")
    ?.matchedError.includes("unexpected capture command body:"),
  "native case evidence queue preflight must reject unsupported command bodies before execution",
);
assert(
  rejectedCaptureCommandByName.get("malformed-env-assignment")?.command.includes("CAPTURE_LABEL=busy/snapshot"),
  "native case evidence queue preflight must exercise a malformed env assignment value",
);
assert(
  rejectedCaptureCommandByName
    .get("malformed-env-assignment")
    ?.matchedError.includes("capture command env assignment must be a simple KEY=value token:"),
  "native case evidence queue preflight must reject malformed env assignments before execution",
);
assert(
  rejectedCaptureCommandByName.get("invalid-capture-video")?.command.includes(" CAPTURE_VIDEO=0 "),
  "native case evidence queue preflight must exercise an invalid CAPTURE_VIDEO value",
);
assert(
  rejectedCaptureCommandByName
    .get("invalid-capture-video")
    ?.matchedError.includes("capture command CAPTURE_VIDEO must be 1:"),
  "native case evidence queue preflight must reject invalid CAPTURE_VIDEO before execution",
);
assert(
  rejectedCaptureCommandByName.get("embedded-validate-only")?.command.startsWith("CAPTURE_VALIDATE_ONLY=1 "),
  "native case evidence queue preflight must exercise embedded CAPTURE_VALIDATE_ONLY",
);
assert(
  rejectedCaptureCommandByName
    .get("embedded-validate-only")
    ?.matchedError.includes("capture command must not include CAPTURE_VALIDATE_ONLY:"),
  "native case evidence queue preflight must reject embedded CAPTURE_VALIDATE_ONLY before execution",
);
assert(
  !rejectedCaptureCommandByName.get("missing-capture-label")?.command.includes("CAPTURE_LABEL="),
  "native case evidence queue preflight must exercise a missing CAPTURE_LABEL assignment",
);
assert(
  rejectedCaptureCommandByName
    .get("missing-capture-label")
    ?.matchedError.includes("capture command must include CAPTURE_LABEL:"),
  "native case evidence queue preflight must reject missing CAPTURE_LABEL before execution",
);
assert(
  !rejectedCaptureCommandByName.get("missing-case-id")?.command.includes("CASE_ID="),
  "native case evidence queue preflight must exercise a missing CASE_ID assignment",
);
assert(
  rejectedCaptureCommandByName.get("missing-case-id")?.matchedError.includes("capture command must include CASE_ID:"),
  "native case evidence queue preflight must reject missing CASE_ID before execution",
);
assert.equal(
  nativeCaseEvidenceQueuePreflightReport.preservedReport.file,
  "docs/test-cases/native-case-evidence-capture-report.json",
  "native case evidence queue preflight must preserve the capture report path",
);
assert.equal(
  nativeCaseEvidenceQueuePreflightReport.preservedReport.sha256,
  sha256File("docs/test-cases/native-case-evidence-capture-report.json"),
  "native case evidence queue preflight preserved report hash must match the current capture report",
);
assert.deepEqual(
  nativeCaseEvidenceQueuePreflightReport.preservedReport.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native case evidence queue preflight preserved app source fingerprint must match manual plan report",
);
assert(
  /CAPTURE_VALIDATE_ONLY=1/.test(nativeCaseEvidenceQueuePreflightReport.limitation) &&
    /does not execute adb capture/.test(nativeCaseEvidenceQueuePreflightReport.limitation),
  "native case evidence queue preflight limitation must keep adb and manual execution boundary explicit",
);
assertSourceSnapshotsCurrent(
  "native manual runbook report",
  nativeManualRunbookReport.sourceSnapshots,
  expectedNativeManualRunbookSourceSnapshotFiles,
);
assert.equal(nativeManualRunbookReport.passed, true, "native manual runbook report must pass");
assert.deepEqual(
  nativeManualRunbookReport.rerunGate,
  nativeManualNextActionsReport.recommendedSequence[0].rerunGate,
  "native manual runbook report must expose the next-actions rerun gate",
);
assert.deepEqual(
  nativeManualRunbookReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual runbook report rerun gate must match native unblocker",
);
assert.equal(
  nativeManualRunbookReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual runbook report must not permit repeating blocked native attempts without a new target signal",
);
const nativeManualRunbookText = readText("docs/test-cases/native-manual-runbook.md");
assert(
  nativeManualRunbookText.includes("- Acceptable new native target signals:") &&
    nativeUnblockerReport.rerunGate.acceptableNewSignals.every((signal) =>
      nativeManualRunbookText.includes(`  - ${signal}`),
    ),
  "native manual runbook markdown must surface acceptable new native target signals as an explicit list",
);
assert.deepEqual(
  nativeManualRunbookReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native manual runbook report must expose the current manual plan report gate",
);
assert.equal(
  nativeManualRunbookReport.runbook,
  "docs/test-cases/native-manual-runbook.md",
  "native manual runbook path changed unexpectedly",
);
assert.equal(
  nativeManualRunbookReport.plan,
  "docs/test-cases/manual-native-plan.json",
  "native manual runbook plan path changed unexpectedly",
);
assert.equal(
  nativeManualRunbookReport.caseCount,
  manualPlanReport.plan.caseCount,
  "native manual runbook case count must match manual plan report",
);
assert.equal(
  nativeManualRunbookReport.fixtureCount,
  manualPlanReport.plan.fixtureCount,
  "native manual runbook fixture count must match manual plan report",
);
assert.deepEqual(
  nativeManualRunbookReport.categories,
  manualPlanReport.plan.categories,
  "native manual runbook categories must match manual plan report",
);
assert.equal(
  nativeManualRunbookReport.caseCoverage.length,
  manualPlanReport.plan.requiredCaseCount,
  "native manual runbook must include every required manual case",
);
assert.deepEqual(
  Object.fromEntries(
    nativeManualRunbookReport.caseCoverage.map((manualCase) => [
      manualCase.id,
      {
        category: manualCase.category,
        completionBlockersCoveredWhenPassed: manualCase.completionBlockersCoveredWhenPassed,
        fixtureCount: manualCase.fixtureCount,
        requiredEvidenceCount: manualCase.requiredEvidenceCount,
        runbookOccurrences: manualCase.runbookOccurrences,
      },
    ]),
  ),
  expectedNativeManualRunbookCaseCoverage,
  "native manual runbook case coverage matrix changed unexpectedly",
);
assert.equal(
  nativeManualRunbookReport.draft.evidenceCoverage.length,
  manualPlanReport.plan.requiredCaseCount,
  "native manual draft evidence coverage must include every required manual case",
);
assert.deepEqual(
  Object.fromEntries(
    nativeManualRunbookReport.draft.evidenceCoverage.map((draftCase) => [
      draftCase.id,
      {
        evidenceCount: draftCase.evidenceCount,
        baseEvidencePresent: draftCase.baseEvidencePresent,
        caseSpecificEvidenceCount: draftCase.caseSpecificEvidenceCount,
      },
    ]),
  ),
  expectedNativeManualRunbookDraftEvidenceCoverage,
  "native manual draft evidence coverage matrix changed unexpectedly",
);
assert(
  nativeManualRunbookReport.verifiedReferences.commands.includes("npm run test:native-device-evidence") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("adb devices -l") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("npm run test:native-fixture-staging") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("npm run test:native-app-launch-prep") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("npm run test:native-case-evidence") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("npm run test:native-manual-evidence-gaps") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("npm run test:native-manual-result-entry-checklist") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes(
      "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init",
    ) &&
    nativeManualRunbookReport.verifiedReferences.commands.includes(
      "MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-readiness",
    ) &&
    nativeManualRunbookReport.verifiedReferences.commands.includes(
      "MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-apply",
    ) &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("npm run test:native-result-readiness") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("npm run test:native-result-readiness-negative") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("npm run test:native-result-apply-negative") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("npm run test:native-manual-handoff") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("npm run test:completion-audit") &&
    nativeManualRunbookReport.verifiedReferences.commands.includes("git diff --check"),
  "native manual runbook must include required final verification commands",
);
assert(
  nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/manual-native-results.json") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-manual-result-candidate-init-report.json") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-manual-result-apply-report.json") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-manual-result-readiness-report.json") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-manual-result-readiness-negative-report.json") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-manual-result-apply-negative-report.json") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-device-evidence/") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-fixture-staging-report.json") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-app-launch-prep-report.json") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-case-evidence-capture-report.json") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-manual-evidence-gaps-report.json") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-manual-result-entry-checklist.md") &&
    nativeManualRunbookReport.verifiedReferences.files.includes("docs/test-cases/native-manual-result-entry-checklist-report.json"),
  "native manual runbook must reference result and evidence locations",
);
assert.deepEqual(
  nativeManualRunbookReport.resultEntryChecklist,
  {
    file: "docs/test-cases/native-manual-result-entry-checklist.md",
    report: "docs/test-cases/native-manual-result-entry-checklist-report.json",
    command: "npm run test:native-manual-result-entry-checklist",
    completionBoundary: nativeManualResultEntryChecklistReport.completionBoundary,
  },
  "native manual runbook report must expose the result-entry checklist artifacts",
);
assert.equal(
  nativeManualRunbookReport.resultEntryChecklist.completionBoundary.isCompletionEvidence,
  false,
  "native manual runbook must not treat result-entry checklist as completion evidence",
);
assert.equal(
  nativeManualRunbookReport.fixtureStaging.file,
  "docs/test-cases/native-fixture-staging-report.json",
  "native manual runbook must expose fixture staging report",
);
assert.equal(
  nativeManualRunbookReport.fixtureStaging.deviceDirectory,
  nativeFixtureStagingReport.deviceDirectory,
  "native manual runbook fixture staging directory mismatch",
);
assert.equal(
  nativeManualRunbookReport.appLaunchPrep.file,
  "docs/test-cases/native-app-launch-prep-report.json",
  "native manual runbook must expose app launch prep report",
);
assert.equal(
  nativeManualRunbookReport.appLaunchPrep.result,
  nativeAppLaunchPrepReport.assessment.result,
  "native manual runbook app launch prep result mismatch",
);
assert.equal(
  nativeManualRunbookReport.caseEvidenceCapture.file,
  "docs/test-cases/native-case-evidence-capture-report.json",
  "native manual runbook must expose case evidence capture report",
);
assert.equal(
  nativeManualRunbookReport.caseEvidenceCapture.result,
  nativeCaseEvidenceCaptureReport.assessment.result,
  "native manual runbook case evidence capture result mismatch",
);
assert.equal(
  nativeManualRunbookReport.evidenceGaps.file,
  "docs/test-cases/native-manual-evidence-gaps-report.json",
  "native manual runbook must expose evidence gap report",
);
assert.equal(
  nativeManualRunbookReport.evidenceGaps.status,
  nativeManualEvidenceGapsReport.status,
  "native manual runbook evidence gap status mismatch",
);
assert.equal(
  nativeManualRunbookReport.evidenceGaps.missingEvidence,
  nativeManualEvidenceGapsReport.totals.missingEvidence,
  "native manual runbook evidence gap missing evidence count mismatch",
);
assert.equal(
  nativeManualRunbookReport.evidenceGaps.manualCasesStillRequired,
  true,
  "native manual runbook evidence gap summary must keep manual cases required",
);
assert.equal(
  nativeManualRunbookReport.apply.candidateInitReport,
  "docs/test-cases/native-manual-result-candidate-init-report.json",
  "native manual runbook must expose result candidate init report",
);
assert.equal(
  nativeManualRunbookReport.apply.file,
  "docs/test-cases/native-manual-result-apply-report.json",
  "native manual runbook must expose result apply report",
);
assert.equal(
  nativeManualRunbookReport.apply.readinessReport,
  "docs/test-cases/native-manual-result-readiness-report.json",
  "native manual runbook must expose result readiness report",
);
assert.equal(
  nativeManualRunbookReport.apply.readinessNegativeReport,
  "docs/test-cases/native-manual-result-readiness-negative-report.json",
  "native manual runbook must expose result readiness negative report",
);
assert.equal(
  nativeManualRunbookReport.apply.negativeReport,
  "docs/test-cases/native-manual-result-apply-negative-report.json",
  "native manual runbook must expose result apply negative report",
);
assert.equal(
  nativeManualRunbookReport.apply.negativeCaseCount,
  nativeManualResultApplyNegativeReport.caseCount,
  "native manual runbook result apply negative coverage count changed unexpectedly",
);
assert.equal(nativeManualRunbookReport.apply.status, nativeManualResultApplyReport.status, "native manual runbook apply status mismatch");
assert.equal(
  nativeManualRunbookReport.apply.applied,
  nativeManualResultApplyReport.applied,
  "native manual runbook apply result mismatch",
);
assert.equal(
  nativeManualRunbookReport.apply.target,
  "docs/test-cases/manual-native-results.json",
  "native manual runbook apply target changed unexpectedly",
);
for (const caseId of expectedNativeDeviceCaseIds) {
  assert(
    nativeManualRunbookReport.caseEvidenceCapture.commandExamples[caseId]?.includes(`CASE_ID=${caseId}`),
    `${caseId} runbook report must expose native case capture command`,
  );
  assert.deepEqual(
    nativeManualRunbookReport.caseEvidenceCapture.captureCommands[caseId],
    nativeCaseEvidenceCaptureReport.captureCommands[caseId],
    `${caseId} runbook report must expose full native case capture commands`,
  );
  assert(
    nativeManualRunbookReport.caseEvidenceCapture.notesTemplates[caseId]?.includes(`${caseId}`),
    `${caseId} runbook report must expose native case notes template`,
  );
  assert(
    nativeManualRunbookReport.caseEvidenceCapture.notesTemplates[caseId]?.startsWith("docs/test-cases/native-device-evidence/"),
    `${caseId} runbook report notes template must be repo-relative`,
  );
  assert(
    nativeManualRunbookReport.caseEvidenceCapture.notesTemplates[caseId]?.endsWith(`${caseId}-notes.template.txt`),
    `${caseId} runbook report notes template must stay separate from passed notes evidence`,
  );
  assert(fileExists(nativeManualRunbookReport.caseEvidenceCapture.notesTemplates[caseId]), `${caseId} runbook report notes template must exist`);
  assertNativeNotesTemplateGuidance(
    `${caseId} runbook report notes template`,
    readText(nativeManualRunbookReport.caseEvidenceCapture.notesTemplates[caseId]),
  );
  assertNativeNotesTemplateFixtures(
    caseId,
    `${caseId} runbook report notes template`,
    readText(nativeManualRunbookReport.caseEvidenceCapture.notesTemplates[caseId]),
  );
  if (caseId === "native-runtime-responsiveness" || caseId === "human-visual-review") {
    assert(
      nativeManualRunbookReport.caseEvidenceCapture.commandExamples[caseId]?.includes("CAPTURE_VIDEO=1"),
      `${caseId} runbook report must expose optional video capture command`,
    );
  }
}
assert(
  /does not execute native picker, share-sheet, gesture, responsiveness, or visual-review cases/.test(
    nativeManualRunbookReport.limitation,
  ),
  "native manual runbook limitation must keep manual execution gap explicit",
);
assertSourceSnapshotsCurrent(
  "native manual evidence gap report",
  nativeManualEvidenceGapsReport.sourceSnapshots,
  expectedNativeManualEvidenceGapsSourceSnapshotFiles,
);
assert.equal(nativeManualEvidenceGapsReport.passed, true, "native manual evidence gap report must pass");
assert.deepEqual(
  nativeManualEvidenceGapsReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual evidence gap rerun gate must match native unblocker report",
);
assert.equal(
  nativeManualEvidenceGapsReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual evidence gap report must preserve the blocked native rerun gate",
);
assert.equal(
  nativeManualEvidenceGapsReport.plan,
  "docs/test-cases/manual-native-plan.json",
  "native manual evidence gap report plan path changed unexpectedly",
);
assert.equal(
  nativeManualEvidenceGapsReport.draft,
  "docs/test-cases/manual-native-results.device-draft.json",
  "native manual evidence gap report draft path changed unexpectedly",
);
assert.equal(
  nativeManualEvidenceGapsReport.caseCount,
  manualPlanReport.plan.requiredCaseCount,
  "native manual evidence gap report case count must match manual plan",
);
assert.equal(
  nativeManualEvidenceGapsReport.manualCasesStillRequired,
  true,
  "native manual evidence gap report must keep manual cases required",
);
assert.deepEqual(
  nativeManualEvidenceGapsReport.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native manual evidence gap result-entry boundary must match the shared result-entry checklist boundary",
);
assert.equal(
  nativeManualEvidenceGapsReport.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native manual evidence gap result-entry boundary must not claim completion evidence",
);
const expectedNativeManualEvidenceGapTotals = Object.values(expectedNativeManualExecutionQueueCaseMatrix).reduce(
  (totals, matrix) => ({
    draftEvidence: totals.draftEvidence + matrix.draftEvidenceCount,
    presentEvidence: totals.presentEvidence + matrix.presentEvidenceCount,
    missingEvidence: totals.missingEvidence + matrix.missingEvidenceCount,
    missingRequiredEvidence: totals.missingRequiredEvidence + matrix.missingRequiredEvidenceCount,
    missingRequiredSteps: totals.missingRequiredSteps + matrix.missingRequiredStepCount,
    missingExpectedResults: totals.missingExpectedResults + matrix.missingExpectedResultCount,
    missingRequiredOutcomeNotes: totals.missingRequiredOutcomeNotes + matrix.missingRequiredOutcomeNoteCount,
  }),
  {
    draftEvidence: 0,
    presentEvidence: 0,
    missingEvidence: 0,
    missingRequiredEvidence: 0,
    missingRequiredSteps: 0,
    missingExpectedResults: 0,
    missingRequiredOutcomeNotes: 0,
  },
);
assert.deepEqual(
  {
    draftEvidence: nativeManualEvidenceGapsReport.totals.draftEvidence,
    presentEvidence: nativeManualEvidenceGapsReport.totals.presentEvidence,
    missingEvidence: nativeManualEvidenceGapsReport.totals.missingEvidence,
    missingRequiredEvidence: nativeManualEvidenceGapsReport.totals.missingRequiredEvidence,
    missingRequiredSteps: nativeManualEvidenceGapsReport.totals.missingRequiredSteps,
    missingExpectedResults: nativeManualEvidenceGapsReport.totals.missingExpectedResults,
    missingRequiredOutcomeNotes: nativeManualEvidenceGapsReport.totals.missingRequiredOutcomeNotes,
  },
  expectedNativeManualEvidenceGapTotals,
  "native manual evidence gap totals changed unexpectedly",
);
assert.equal(
  nativeManualEvidenceGapsReport.fixtureStaging.result,
  nativeFixtureStagingReport.assessment.result,
  "native manual evidence gap fixture staging result mismatch",
);
assert.equal(
  nativeManualEvidenceGapsReport.appLaunchPrep.result,
  nativeAppLaunchPrepReport.assessment.result,
  "native manual evidence gap app launch prep result mismatch",
);
assert.equal(
  nativeManualEvidenceGapsReport.caseEvidenceCapture.result,
  nativeCaseEvidenceCaptureReport.assessment.result,
  "native manual evidence gap case capture result mismatch",
);
assert.deepEqual(
  nativeManualEvidenceGapsReport.caseEvidenceCapture.captureCommands,
  nativeCaseEvidenceCaptureReport.captureCommands,
  "native manual evidence gap report case capture commands mismatch",
);
assert.deepEqual(
  nativeManualEvidenceGapsReport.caseGaps.map((caseGap) => caseGap.id),
  [...expectedNativeDeviceCaseIds],
  "native manual evidence gap report must preserve required case order",
);
for (const caseGap of nativeManualEvidenceGapsReport.caseGaps) {
  const requiredCase = nativeManualRunbookReport.caseCoverage.find((manualCase) => manualCase.id === caseGap.id);
  assert(requiredCase, `${caseGap.id} evidence gap entry must match manual plan`);
  const expectedCaseMatrix =
    expectedNativeManualExecutionQueueCaseMatrix[caseGap.id as keyof typeof expectedNativeManualExecutionQueueCaseMatrix];
  assert(expectedCaseMatrix, `${caseGap.id} evidence gap must have an expected case matrix`);
  assert.equal(caseGap.category, expectedCaseMatrix.category, `${caseGap.id} evidence gap category changed unexpectedly`);
  assert.equal(
    caseGap.requiredEvidenceCount,
    expectedCaseMatrix.requiredEvidenceCount,
    `${caseGap.id} evidence gap required evidence count changed unexpectedly`,
  );
  assert.equal(
    caseGap.draftEvidenceCount,
    expectedCaseMatrix.draftEvidenceCount,
    `${caseGap.id} evidence gap draft evidence count changed unexpectedly`,
  );
  assert.equal(
    caseGap.presentEvidenceCount,
    expectedCaseMatrix.presentEvidenceCount,
    `${caseGap.id} evidence gap present evidence count changed unexpectedly`,
  );
  assert.equal(
    caseGap.missingEvidenceCount,
    expectedCaseMatrix.missingEvidenceCount,
    `${caseGap.id} evidence gap missing evidence count changed unexpectedly`,
  );
  assert.equal(caseGap.resultDraftStatus, "pending", `${caseGap.id} evidence gap draft status must remain pending`);
  assert(
    caseGap.nextCaptureCommand.includes(`CASE_ID=${caseGap.id}`) &&
      caseGap.nextCaptureCommand.includes("npm run test:native-case-evidence"),
    `${caseGap.id} evidence gap must expose a next capture command`,
  );
  assert.equal(
    caseGap.notesTemplate,
    `docs/test-cases/native-device-evidence/${caseGap.id}-notes.template.txt`,
    `${caseGap.id} evidence gap notes template mismatch`,
  );
  assert.equal(
    caseGap.missingRequiredEvidence.length,
    expectedCaseMatrix.missingRequiredEvidenceCount,
    `${caseGap.id} evidence gap missing required evidence count changed unexpectedly`,
  );
  const planCase = manualNativePlan.cases.find((manualCase) => manualCase.id === caseGap.id);
  assert(planCase, `${caseGap.id} evidence gap entry must match manual plan`);
  assert.equal(
    caseGap.missingRequiredSteps.length,
    expectedCaseMatrix.missingRequiredStepCount,
    `${caseGap.id} evidence gap missing required step count changed unexpectedly`,
  );
  assert.equal(
    caseGap.missingExpectedResults.length,
    expectedCaseMatrix.missingExpectedResultCount,
    `${caseGap.id} evidence gap missing expected result count changed unexpectedly`,
  );
  assert.equal(
    caseGap.missingRequiredOutcomeNotes.length,
    expectedCaseMatrix.missingRequiredOutcomeNoteCount,
    `${caseGap.id} evidence gap missing required outcome-note count changed unexpectedly`,
  );
  assert.equal(
    caseGap.missingRequiredEvidence.length,
    requiredCase.requiredEvidenceCount,
    `${caseGap.id} evidence gap must expose every required evidence prompt`,
  );
  assert.equal(
    caseGap.missingRequiredSteps.length,
    planCase.steps.length,
    `${caseGap.id} evidence gap must expose every required step prompt`,
  );
  assert.equal(
    caseGap.missingExpectedResults.length,
    planCase.expectedResults.length,
    `${caseGap.id} evidence gap must expose every expected result prompt`,
  );
  assert.equal(
    caseGap.missingRequiredOutcomeNotes.length,
    nativeManualDraftReport.requiredOutcomeNotes[caseGap.id]?.length,
    `${caseGap.id} evidence gap must expose every required outcome-note prompt`,
  );
  assert(
    caseGap.missingRequiredEvidence.every((item, index) => item.checklistItem.startsWith(`E${index + 1}: `)),
    `${caseGap.id} evidence gap required evidence prompts must keep E-number prefixes`,
  );
  assert(
    caseGap.missingRequiredSteps.every((item, index) => item.checklistItem.startsWith(`S${index + 1}: `)),
    `${caseGap.id} evidence gap required step prompts must keep S-number prefixes`,
  );
  assert(
    caseGap.missingExpectedResults.every((item, index) => item.checklistItem.startsWith(`R${index + 1}: `)),
    `${caseGap.id} evidence gap expected result prompts must keep R-number prefixes`,
  );
  assert(
    caseGap.missingRequiredOutcomeNotes.every((item, index) => item.checklistItem.startsWith(`Q${index + 1}: `)),
    `${caseGap.id} evidence gap required outcome prompts must keep Q-number prefixes`,
  );
}
assert(
  nativeManualEvidenceGapsReport.nextCommands.includes("npm run test:native-manual-evidence-gaps") &&
    nativeManualEvidenceGapsReport.nextCommands.includes(
      "MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-apply",
    ),
  "native manual evidence gap report must expose rerun and safe apply commands",
);
const nativeManualNextCaseActions = nativeManualEvidenceGapsReport.caseGaps.map((caseGap) => ({
  id: caseGap.id,
  category: caseGap.category,
  missingEvidenceCount: caseGap.missingEvidenceCount,
  missingRequiredEvidenceCount: caseGap.missingRequiredEvidence.length,
  missingRequiredStepCount: caseGap.missingRequiredSteps.length,
  missingExpectedResultCount: caseGap.missingExpectedResults.length,
  missingRequiredOutcomeNoteCount: caseGap.missingRequiredOutcomeNotes.length,
  nextCaptureCommand: caseGap.nextCaptureCommand,
  notesTemplate: caseGap.notesTemplate,
  readyForResultEntry: caseGap.readyForResultEntry,
}));
assert.equal(
  nativeManualNextCaseActions.length,
  nativeManualEvidenceGapsReport.caseCount,
  "native manual next-case action count must match gap report",
);
assert.deepEqual(
  nativeManualNextCaseActions.map((action) => action.id),
  [...expectedNativeDeviceCaseIds],
  "native manual next-case actions must preserve required case order",
);
for (const action of nativeManualNextCaseActions) {
  const caseGap = nativeManualEvidenceGapsReport.caseGaps.find((gap) => gap.id === action.id);
  assert(caseGap, `${action.id} next-case action must match an evidence gap`);
  assert.equal(action.missingEvidenceCount, caseGap.missingEvidenceCount, `${action.id} next-case missing evidence mismatch`);
  assert.equal(
    action.missingRequiredEvidenceCount,
    caseGap.missingRequiredEvidence.length,
    `${action.id} next-case required evidence mismatch`,
  );
  assert.equal(
    action.missingRequiredStepCount,
    caseGap.missingRequiredSteps.length,
    `${action.id} next-case required step mismatch`,
  );
  assert.equal(
    action.missingExpectedResultCount,
    caseGap.missingExpectedResults.length,
    `${action.id} next-case expected result mismatch`,
  );
  assert.equal(
    action.missingRequiredOutcomeNoteCount,
    caseGap.missingRequiredOutcomeNotes.length,
    `${action.id} next-case outcome-note mismatch`,
  );
  assert(action.nextCaptureCommand.includes(`CASE_ID=${action.id}`), `${action.id} next-case command must include CASE_ID`);
  assert.equal(action.readyForResultEntry, "missing_evidence_files", `${action.id} next-case action must remain blocked by missing files`);
}
assert(
  /does not execute native picker/.test(nativeManualEvidenceGapsReport.limitation) &&
    /does not edit manual-native-results\.json/.test(nativeManualEvidenceGapsReport.limitation) &&
    /must not be treated as completion evidence/.test(nativeManualEvidenceGapsReport.limitation),
  "native manual evidence gap limitation must keep completion boundary explicit",
);
assertSourceSnapshotsCurrent(
  "native manual execution queue report",
  nativeManualExecutionQueueReport.sourceSnapshots,
  expectedNativeManualExecutionQueueSourceSnapshotFiles,
);
assert.equal(nativeManualExecutionQueueReport.passed, true, "native manual execution queue report must pass");
assert.deepEqual(
  nativeManualExecutionQueueReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual execution queue rerun gate must match native unblocker report",
);
assert.equal(
  nativeManualExecutionQueueReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual execution queue report must preserve the blocked native rerun gate",
);
assert.equal(
  nativeManualExecutionQueueReport.status,
  nativeManualEvidenceGapsReport.status,
  "native manual execution queue status must match evidence gaps",
);
assert.equal(
  nativeManualExecutionQueueReport.plan.file,
  "docs/test-cases/manual-native-plan.json",
  "native manual execution queue plan path changed unexpectedly",
);
assert.equal(
  nativeManualExecutionQueueReport.plan.requiredCaseCount,
  manualPlanReport.plan.requiredCaseCount,
  "native manual execution queue required case count must match manual plan",
);
assert.deepEqual(
  nativeManualExecutionQueueReport.plan.caseIds,
  [...expectedNativeDeviceCaseIds],
  "native manual execution queue must preserve required case order",
);
assert.deepEqual(
  nativeManualExecutionQueueReport.totals,
  {
    caseCount: expectedNativeManualExecutionQueueTotals.caseCount,
    missingEvidence: expectedNativeManualExecutionQueueTotals.missingEvidence,
    missingRequiredEvidence: expectedNativeManualExecutionQueueTotals.missingRequiredEvidence,
    missingRequiredSteps: expectedNativeManualExecutionQueueTotals.missingRequiredSteps,
    missingExpectedResults: expectedNativeManualExecutionQueueTotals.missingExpectedResults,
    missingRequiredOutcomeNotes: expectedNativeManualExecutionQueueTotals.missingRequiredOutcomeNotes,
    captureCommandCount: expectedNativeManualExecutionQueueTotals.captureCommandCount,
    nextActionCount: expectedNativeManualExecutionQueueTotals.nextActionCount,
  },
  "native manual execution queue totals changed unexpectedly",
);
assert.equal(
  nativeManualExecutionQueueReport.totals.caseCount,
  nativeManualEvidenceGapsReport.caseCount,
  "native manual execution queue case count must match gap report",
);
assert.equal(
  nativeManualExecutionQueueReport.totals.missingEvidence,
  nativeManualEvidenceGapsReport.totals.missingEvidence,
  "native manual execution queue missing evidence total must match gap report",
);
assert.equal(
  nativeManualExecutionQueueReport.totals.missingRequiredEvidence,
  nativeManualEvidenceGapsReport.totals.missingRequiredEvidence,
  "native manual execution queue missing E prompt total must match gap report",
);
assert.equal(
  nativeManualExecutionQueueReport.totals.missingRequiredSteps,
  nativeManualEvidenceGapsReport.totals.missingRequiredSteps,
  "native manual execution queue missing S prompt total must match gap report",
);
assert.equal(
  nativeManualExecutionQueueReport.totals.missingExpectedResults,
  nativeManualEvidenceGapsReport.totals.missingExpectedResults,
  "native manual execution queue missing R prompt total must match gap report",
);
assert.equal(
  nativeManualExecutionQueueReport.totals.missingRequiredOutcomeNotes,
  nativeManualEvidenceGapsReport.totals.missingRequiredOutcomeNotes,
  "native manual execution queue missing Q prompt total must match gap report",
);
assert.equal(
  nativeManualExecutionQueueReport.totals.nextActionCount,
  nativeManualExecutionQueueReport.nextActions.length,
  "native manual execution queue next action count must match case queue",
);
assert.equal(
  nativeManualExecutionQueueReport.allCaptureCommands.length,
  nativeManualExecutionQueueReport.totals.captureCommandCount,
  "native manual execution queue all-capture command list must match queue total",
);
assert.deepEqual(
  nativeManualExecutionQueueReport.allCaptureCommands,
  nativeManualExecutionQueueReport.caseQueue.flatMap((queueCase) => queueCase.allCaptureCommands),
  "native manual execution queue all-capture command list must flatten case commands in order",
);
assert.deepEqual(
  nativeManualExecutionQueueReport.allCaptureCommands,
  Object.values(nativeManualExecutionQueueReport.captureEvidenceManifest)
    .flatMap((entries) => entries.map((entry) => entry.command)),
  "native manual execution queue capture evidence manifest must cover every capture command in order",
);
const nativeManualCaptureManifestEntries = Object.values(nativeManualExecutionQueueReport.captureEvidenceManifest).flat();
assertUnique("native manual execution queue capture commands", nativeManualExecutionQueueReport.allCaptureCommands);
assertUnique(
  "native manual execution queue capture command case/label pairs",
  nativeManualExecutionQueueReport.allCaptureCommands.map(
    (command) => `${caseIdFromCommand(command)}/${captureLabelFromCommand(command)}`,
  ),
);
for (const [caseId, entries] of Object.entries(nativeManualExecutionQueueReport.captureEvidenceManifest)) {
  assert(
    expectedNativeDeviceCaseIds.includes(caseId as (typeof expectedNativeDeviceCaseIds)[number]),
    `native manual execution queue manifest has unexpected case id: ${caseId}`,
  );
  for (const entry of entries) {
    assert.equal(caseIdFromCommand(entry.command), caseId, `${caseId} capture manifest command CASE_ID mismatch`);
    assert.equal(captureLabelFromCommand(entry.command), entry.label, `${caseId} capture manifest command label mismatch`);
  }
}
for (const entry of nativeManualCaptureManifestEntries) {
  const currentPresentArtifacts = entry.expectedArtifacts.filter((artifact) => artifactReadyInRepo(artifact));
  const currentMissingArtifacts = entry.expectedArtifacts.filter((artifact) => !artifactReadyInRepo(artifact));
  assert.deepEqual(
    entry.presentArtifacts,
    currentPresentArtifacts,
    "native manual execution queue top-level capture manifest present artifacts must match current non-empty files",
  );
  assert.deepEqual(
    entry.missingArtifacts,
    currentMissingArtifacts,
    "native manual execution queue top-level capture manifest missing artifacts must include absent, non-file, or empty current artifacts",
  );
}
assert.equal(
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.commandCount,
  nativeManualCaptureManifestEntries.length,
  "native manual execution queue capture manifest summary command count must match manifest entries",
);
assert.deepEqual(
  {
    commandCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.commandCount,
    readyCommandCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount,
    notReadyCommandCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.notReadyCommandCount,
    expectedArtifactCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.expectedArtifactCount,
    presentArtifactCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.presentArtifactCount,
    missingArtifactCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
    allCommandsReady: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.allCommandsReady,
  },
  {
    commandCount: expectedNativeManualExecutionQueueTotals.captureManifestCommandCount,
    readyCommandCount: expectedNativeManualExecutionQueueTotals.captureManifestReadyCommandCount,
    notReadyCommandCount: expectedNativeManualExecutionQueueTotals.captureManifestNotReadyCommandCount,
    expectedArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestExpectedArtifactCount,
    presentArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestPresentArtifactCount,
    missingArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestMissingArtifactCount,
    allCommandsReady: expectedNativeManualExecutionQueueTotals.captureManifestMissingArtifactCount === 0,
  },
  "native manual execution queue capture manifest summary changed unexpectedly",
);
assert.equal(
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.commandCount,
  nativeManualExecutionQueueReport.totals.captureCommandCount,
  "native manual execution queue capture manifest summary command count must match capture command total",
);
assert.equal(
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount,
  nativeManualCaptureManifestEntries.filter((entry) => entry.ready).length,
  "native manual execution queue capture manifest summary ready count must match entries",
);
assert.equal(
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.notReadyCommandCount,
  nativeManualCaptureManifestEntries.filter((entry) => !entry.ready).length,
  "native manual execution queue capture manifest summary not-ready count must match entries",
);
assert.equal(
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.expectedArtifactCount,
  nativeManualCaptureManifestEntries.reduce((total, entry) => total + entry.expectedArtifacts.length, 0),
  "native manual execution queue capture manifest summary expected artifact count must match entries",
);
assert.equal(
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.presentArtifactCount,
  nativeManualCaptureManifestEntries.reduce((total, entry) => total + entry.presentArtifacts.length, 0),
  "native manual execution queue capture manifest summary present artifact count must match entries",
);
assert.equal(
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
  nativeManualCaptureManifestEntries.reduce((total, entry) => total + entry.missingArtifacts.length, 0),
  "native manual execution queue capture manifest summary missing artifact count must match entries",
);
assert.equal(
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount +
    nativeManualExecutionQueueReport.captureEvidenceManifestSummary.notReadyCommandCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.commandCount,
  "native manual execution queue capture manifest ready and not-ready counts must partition commands",
);
assert.equal(
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.presentArtifactCount +
    nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.expectedArtifactCount,
  "native manual execution queue capture manifest present and missing artifact counts must partition expected artifacts",
);
assert.equal(
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.allCommandsReady,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount === 0,
  "native manual execution queue capture manifest all-ready flag must match missing artifact count",
);
assert(
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.notReadyCommandCount > 0 &&
    nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount > 0,
  "native manual execution queue capture manifest summary must keep native/manual artifact gaps visible",
);
assert.equal(
  nativeManualExecutionQueueReport.nextActions.length,
  nativeManualExecutionQueueReport.caseQueue.length,
  "native manual execution queue next actions must cover every case",
);
assert.deepEqual(
  nativeManualExecutionQueueReport.nextActions.map(
    ({
      fixtureDetails,
      fixtureStagingDetails,
      requiredEvidenceChecklist,
      requiredStepChecklist,
      expectedResultChecklist,
      requiredOutcomeNotes,
      allCaptureCommands,
      captureEvidenceManifest,
      captureEvidenceManifestSummary,
      resultEntry,
      ...action
    }) => action,
  ),
  nativeManualNextCaseActions.map((nextAction) => {
    const queueCase = nativeManualExecutionQueueReport.caseQueue.find((manualCase) => manualCase.id === nextAction.id);
    assert(queueCase, `${nextAction.id} native manual execution queue next action must match a queue case`);
    return {
      ...nextAction,
      completionBlockersCoveredWhenPassed: queueCase.completionBlockersCoveredWhenPassed,
    };
  }),
  "native manual execution queue next actions must match evidence gap next-case actions",
);
assert.equal(
  nativeManualExecutionQueueReport.totals.captureCommandCount,
  expectedNativeManualExecutionQueueTotals.captureCommandCount,
  "native manual execution queue capture command total changed unexpectedly",
);
assert(
  nativeManualExecutionQueueReport.preparationCommands.includes("npm run test:native-device-evidence") &&
    nativeManualExecutionQueueReport.preparationCommands.includes("npm run test:native-manual-evidence-gaps"),
  "native manual execution queue must expose preparation commands",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.file,
  "docs/test-cases/native-manual-execution-queue.md",
  "native manual execution queue checklist path changed unexpectedly",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.captureCommandScript,
  "docs/test-cases/native-manual-capture-commands.sh",
  "native manual execution queue capture command script path changed unexpectedly",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.caseCount,
  nativeManualExecutionQueueReport.caseQueue.length,
  "native manual execution queue checklist case count must match case queue",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.missingEvidence,
  nativeManualExecutionQueueReport.totals.missingEvidence,
  "native manual execution queue checklist missing evidence total must match queue total",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.missingRequiredEvidence,
  nativeManualExecutionQueueReport.totals.missingRequiredEvidence,
  "native manual execution queue checklist missing E prompt total must match queue total",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.missingRequiredSteps,
  nativeManualExecutionQueueReport.totals.missingRequiredSteps,
  "native manual execution queue checklist missing S prompt total must match queue total",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.missingExpectedResults,
  nativeManualExecutionQueueReport.totals.missingExpectedResults,
  "native manual execution queue checklist missing R prompt total must match queue total",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.missingRequiredOutcomeNotes,
  nativeManualExecutionQueueReport.totals.missingRequiredOutcomeNotes,
  "native manual execution queue checklist missing Q prompt total must match queue total",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.captureCommandCount,
  nativeManualExecutionQueueReport.totals.captureCommandCount,
  "native manual execution queue checklist capture command count must match queue total",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.captureManifestReadyCommandCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount,
  "native manual execution queue checklist ready command count must match manifest summary",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.captureManifestMissingArtifactCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
  "native manual execution queue checklist missing artifact count must match manifest summary",
);
assert.deepEqual(
  {
    caseCount: nativeManualExecutionQueueReport.executionChecklist.caseCount,
    missingEvidence: nativeManualExecutionQueueReport.executionChecklist.missingEvidence,
    missingRequiredEvidence: nativeManualExecutionQueueReport.executionChecklist.missingRequiredEvidence,
    missingRequiredSteps: nativeManualExecutionQueueReport.executionChecklist.missingRequiredSteps,
    missingExpectedResults: nativeManualExecutionQueueReport.executionChecklist.missingExpectedResults,
    missingRequiredOutcomeNotes: nativeManualExecutionQueueReport.executionChecklist.missingRequiredOutcomeNotes,
    captureCommandCount: nativeManualExecutionQueueReport.executionChecklist.captureCommandCount,
    captureManifestReadyCommandCount: nativeManualExecutionQueueReport.executionChecklist.captureManifestReadyCommandCount,
    captureManifestMissingArtifactCount: nativeManualExecutionQueueReport.executionChecklist.captureManifestMissingArtifactCount,
  },
  {
    caseCount: expectedNativeManualExecutionQueueTotals.caseCount,
    missingEvidence: expectedNativeManualExecutionQueueTotals.missingEvidence,
    missingRequiredEvidence: expectedNativeManualExecutionQueueTotals.missingRequiredEvidence,
    missingRequiredSteps: expectedNativeManualExecutionQueueTotals.missingRequiredSteps,
    missingExpectedResults: expectedNativeManualExecutionQueueTotals.missingExpectedResults,
    missingRequiredOutcomeNotes: expectedNativeManualExecutionQueueTotals.missingRequiredOutcomeNotes,
    captureCommandCount: expectedNativeManualExecutionQueueTotals.captureCommandCount,
    captureManifestReadyCommandCount: expectedNativeManualExecutionQueueTotals.captureManifestReadyCommandCount,
    captureManifestMissingArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestMissingArtifactCount,
  },
  "native manual execution queue checklist summary changed unexpectedly",
);
assert.equal(
  nativeManualExecutionQueueReport.executionChecklist.lineCount,
  nativeManualExecutionQueueChecklist.trimEnd().split(/\r?\n/).length,
  "native manual execution queue checklist line count is stale",
);
assert.equal(
  nativeManualExecutionQueueReport.candidateSkeleton.file,
  "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
  "native manual execution queue candidate skeleton path changed unexpectedly",
);
assert.equal(
  nativeManualExecutionQueueReport.candidateSkeleton.suggestedCandidateFile,
  "docs/test-cases/manual-native-results.completed-candidate.json",
  "native manual execution queue candidate skeleton suggested target mismatch",
);
assert.equal(
  nativeManualExecutionQueueReport.candidateSkeleton.liveResultFile,
  "docs/test-cases/manual-native-results.json",
  "native manual execution queue candidate skeleton live target mismatch",
);
assert.equal(
  nativeManualExecutionQueueReport.candidateSkeleton.caseCount,
  nativeManualExecutionQueueReport.caseQueue.length,
  "native manual execution queue candidate skeleton case count must match queue",
);
assert.equal(
  nativeManualExecutionQueueReport.candidateSkeleton.pendingCount,
  nativeManualExecutionQueueReport.caseQueue.length,
  "native manual execution queue candidate skeleton must keep every case pending",
);
assert.equal(
  nativeManualExecutionQueueReport.candidateSkeleton.sha256,
  sha256File(nativeManualExecutionQueueReport.candidateSkeleton.file),
  "native manual execution queue candidate skeleton hash is stale",
);
assert.equal(nativeManualCandidateSkeleton.schemaVersion, 1, "native manual candidate skeleton schema version mismatch");
assert.equal(nativeManualCandidateSkeleton.summary.overallStatus, "pending", "native manual candidate skeleton summary must stay pending");
assert(
  /Candidate skeleton only/.test(nativeManualCandidateSkeleton.summary.completionClaim) &&
    /not execution evidence/.test(nativeManualCandidateSkeleton.summary.completionClaim) &&
    /must not be applied as-is/.test(nativeManualCandidateSkeleton.summary.completionClaim),
  "native manual candidate skeleton must keep completion boundary explicit",
);
assert.deepEqual(
  nativeManualCandidateSkeleton.results.map((result) => result.caseId),
  nativeManualExecutionQueueReport.caseQueue.map((queueCase) => queueCase.id),
  "native manual candidate skeleton case order must match queue",
);
assert.deepEqual(
  nativeManualCandidateSkeleton.results.map((result) => result.status),
  nativeManualExecutionQueueReport.caseQueue.map(() => "pending"),
  "native manual candidate skeleton must not mark cases executed",
);
assert(
  nativeManualExecutionQueueChecklist.includes("# Native Manual Execution Queue") &&
    nativeManualExecutionQueueChecklist.includes("## Next Actions") &&
    nativeManualExecutionQueueChecklist.includes("## Preparation") &&
    nativeManualExecutionQueueChecklist.includes("## All Capture Commands") &&
    nativeManualExecutionQueueChecklist.includes("Run this full command list after preparation") &&
    nativeManualExecutionQueueChecklist.includes("per-case commands are also repeated inside `Next Actions`") &&
    nativeManualExecutionQueueChecklist.includes("bash docs/test-cases/native-manual-capture-commands.sh") &&
    nativeManualExecutionQueueChecklist.includes(
      "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 bash docs/test-cases/native-manual-capture-commands.sh",
    ) &&
    nativeManualExecutionQueueChecklist.includes(
      "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 bash docs/test-cases/native-manual-capture-commands.sh",
    ) &&
    nativeManualExecutionQueueChecklist.includes("each capture pauses for screen confirmation before adb runs") &&
    nativeManualExecutionQueueChecklist.includes("CAPTURE_CASE_ID=<case-id>") &&
    nativeManualExecutionQueueChecklist.includes("CAPTURE_LABEL_FILTER=<label>") &&
    nativeManualExecutionQueueChecklist.includes("the command set you preflight is the command set you capture") &&
    nativeManualExecutionQueueChecklist.includes(
      "RUN_NATIVE_CAPTURE_COMMANDS=1 bash docs/test-cases/native-manual-capture-commands.sh",
    ) &&
    nativeManualExecutionQueueChecklist.includes("available for continuous execution only after the device flow has already been confirmed screen by screen") &&
    nativeManualExecutionQueueChecklist.includes("## Fixture Staging") &&
    nativeManualExecutionQueueChecklist.includes(`Fixture staging status: ${nativeFixtureStagingReport.status}`) &&
    nativeManualExecutionQueueChecklist.includes(`Device fixture directory: ${nativeFixtureStagingReport.deviceDirectory}`) &&
    nativeManualExecutionQueueChecklist.includes("## Result Entry Summary") &&
    nativeManualExecutionQueueChecklist.includes(
      "initialize `docs/test-cases/manual-native-results.completed-candidate.json` with `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`",
    ) &&
    nativeManualExecutionQueueChecklist.includes("Replace every TODO with observed results") &&
    nativeManualExecutionQueueChecklist.includes("The live `manual-native-results.json` file is only written by the apply helper after validation") &&
    nativeManualExecutionQueueChecklist.includes("## Cases") &&
    nativeManualExecutionQueueChecklist.includes("## Finalization") &&
    nativeManualExecutionQueueChecklist.includes(`Missing evidence files: ${nativeManualExecutionQueueReport.totals.missingEvidence}`) &&
    nativeManualExecutionQueueChecklist.includes(`Missing E prompts: ${nativeManualExecutionQueueReport.totals.missingRequiredEvidence}`) &&
    nativeManualExecutionQueueChecklist.includes(`Missing S prompts: ${nativeManualExecutionQueueReport.totals.missingRequiredSteps}`) &&
    nativeManualExecutionQueueChecklist.includes(`Missing R prompts: ${nativeManualExecutionQueueReport.totals.missingExpectedResults}`) &&
    nativeManualExecutionQueueChecklist.includes(`Missing Q prompts: ${nativeManualExecutionQueueReport.totals.missingRequiredOutcomeNotes}`) &&
    nativeManualExecutionQueueChecklist.includes(
      `Capture manifest ready commands: ${nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount}/${nativeManualExecutionQueueReport.captureEvidenceManifestSummary.commandCount}`,
    ) &&
    nativeManualExecutionQueueChecklist.includes(
      `Capture manifest missing artifacts: ${nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount}`,
    ) &&
    nativeManualExecutionQueueChecklist.includes(`Native rerun gate: ${nativeUnblockerReport.rerunGate.status}`) &&
    nativeManualExecutionQueueChecklist.includes(
      `Repeat blocked native attempts: ${String(nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts)}`,
    ) &&
    nativeManualExecutionQueueChecklist.includes(`Native rerun gate reason: ${nativeUnblockerReport.rerunGate.reason}`) &&
    nativeUnblockerReport.rerunGate.acceptableNewSignals.every((signal) =>
      nativeManualExecutionQueueChecklist.includes(`- ${signal}`),
    ) &&
    nativeManualExecutionQueueChecklist.includes("must not be treated as completion evidence") &&
    nativeManualExecutionQueueChecklist.includes("MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-apply"),
  "native manual execution queue checklist must preserve preparation, case, finalization, rerun-gate signal, and boundary sections",
);
assert(
  nativeManualExecutionQueueReport.finalizationCommands.includes(
    "MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-readiness",
  ) &&
    nativeManualExecutionQueueReport.finalizationCommands.includes(
    "MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-apply",
  ) &&
    nativeManualExecutionQueueReport.finalizationCommands.includes("npm run test:completion-audit"),
  "native manual execution queue must expose result-apply and completion-audit finalization commands",
);
assert.equal(
  nativeManualExecutionQueueReport.manualCasesStillRequired,
  true,
  "native manual execution queue must keep manual cases required",
);
assert.deepEqual(
  nativeManualExecutionQueueReport.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native manual execution queue result-entry boundary must match the shared result-entry checklist boundary",
);
assert.equal(
  nativeManualExecutionQueueReport.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native manual execution queue result-entry boundary must not claim completion evidence",
);
for (const queueCase of nativeManualExecutionQueueReport.caseQueue) {
  const expectedCaseMatrix =
    expectedNativeManualExecutionQueueCaseMatrix[queueCase.id as keyof typeof expectedNativeManualExecutionQueueCaseMatrix];
  assert(expectedCaseMatrix, `${queueCase.id} execution queue matrix is missing`);
  assert.deepEqual(
    {
      category: queueCase.category,
      requiredEvidenceCount: queueCase.requiredEvidenceCount,
      draftEvidenceCount: queueCase.draftEvidenceCount,
      presentEvidenceCount: queueCase.presentEvidenceCount,
      missingEvidenceCount: queueCase.missingEvidenceCount,
      missingRequiredEvidenceCount: queueCase.missingRequiredEvidenceCount,
      missingRequiredStepCount: queueCase.missingRequiredStepCount,
      missingExpectedResultCount: queueCase.missingExpectedResultCount,
      missingRequiredOutcomeNoteCount: queueCase.missingRequiredOutcomeNoteCount,
      captureCommandCount: queueCase.allCaptureCommands.length,
      captureManifestCommandCount: queueCase.captureEvidenceManifestSummary.commandCount,
      captureManifestReadyCommandCount: queueCase.captureEvidenceManifestSummary.readyCommandCount,
      captureManifestNotReadyCommandCount: queueCase.captureEvidenceManifestSummary.notReadyCommandCount,
      captureManifestExpectedArtifactCount: queueCase.captureEvidenceManifestSummary.expectedArtifactCount,
      captureManifestPresentArtifactCount: queueCase.captureEvidenceManifestSummary.presentArtifactCount,
      captureManifestMissingArtifactCount: queueCase.captureEvidenceManifestSummary.missingArtifactCount,
    },
    expectedCaseMatrix,
    `${queueCase.id} execution queue evidence and capture matrix changed unexpectedly`,
  );
  const caseGap = nativeManualEvidenceGapsReport.caseGaps.find((gap) => gap.id === queueCase.id);
  const handoffCase = nativeManualHandoffReport.caseHandoff.find((handoff) => handoff.id === queueCase.id);
  const nextAction = nativeManualExecutionQueueReport.nextActions.find((action) => action.id === queueCase.id);
  const planCase = manualNativePlan.cases.find((manualCase) => manualCase.id === queueCase.id);
  assert(caseGap, `${queueCase.id} execution queue entry must match evidence gap`);
  assert(handoffCase, `${queueCase.id} execution queue entry must match handoff`);
  assert(nextAction, `${queueCase.id} execution queue entry must have a next action`);
  assert(planCase, `${queueCase.id} execution queue entry must match manual plan`);
  assert.equal(queueCase.category, caseGap.category, `${queueCase.id} execution queue category mismatch`);
  assert.deepEqual(queueCase.fixtures, planCase.fixtures, `${queueCase.id} execution queue fixture ids must match manual plan`);
  const expectedFixtureDetails = planCase.fixtures.map((fixtureId) => {
    const fixture = manualNativePlan.fixtures.find((planFixture) => planFixture.id === fixtureId);
    assert(fixture, `${queueCase.id} manual plan fixture is missing catalog entry: ${fixtureId}`);
    return fixture;
  });
  const expectedFixtureStagingDetails = planCase.fixtures.flatMap((fixtureId) => {
    const fixture = nativeFixtureStagingReport.localFixtures.find((stagedFixture) => stagedFixture.id === fixtureId);
    return fixture ? [fixture] : [];
  });
  assert.deepEqual(queueCase.fixtureDetails, expectedFixtureDetails, `${queueCase.id} execution queue fixture details must match manual plan`);
  assert.deepEqual(nextAction.fixtureDetails, expectedFixtureDetails, `${queueCase.id} next action fixture details must match manual plan`);
  assert.deepEqual(
    queueCase.fixtureStagingDetails,
    expectedFixtureStagingDetails,
    `${queueCase.id} execution queue fixture staging details must match staging report`,
  );
  assert.deepEqual(
    nextAction.fixtureStagingDetails,
    expectedFixtureStagingDetails,
    `${queueCase.id} next action fixture staging details must match staging report`,
  );
  for (const stagedFixture of queueCase.fixtureStagingDetails) {
    assert.equal(stagedFixture.localPath, manualNativePlan.fixtures.find((fixture) => fixture.id === stagedFixture.id)?.path, `${queueCase.id} staged fixture local path mismatch`);
    assert(stagedFixture.present, `${queueCase.id} staged fixture must be present: ${stagedFixture.id}`);
    assert(stagedFixture.bytes > 0, `${queueCase.id} staged fixture must be non-empty: ${stagedFixture.id}`);
    assert.equal(stagedFixture.sha256, sha256File(stagedFixture.localPath), `${queueCase.id} staged fixture hash must match local file: ${stagedFixture.id}`);
    assert(
      stagedFixture.devicePath.startsWith(`${nativeFixtureStagingReport.deviceDirectory}/`),
      `${queueCase.id} staged fixture device path must use fixture staging directory: ${stagedFixture.id}`,
    );
  }
  assert.deepEqual(
    nextAction.requiredEvidenceChecklist,
    queueCase.requiredEvidenceChecklist,
    `${queueCase.id} next action required evidence checklist must match queue case`,
  );
  assert.deepEqual(
    nextAction.requiredStepChecklist,
    queueCase.requiredStepChecklist,
    `${queueCase.id} next action required step checklist must match queue case`,
  );
  assert.deepEqual(
    nextAction.expectedResultChecklist,
    queueCase.expectedResultChecklist,
    `${queueCase.id} next action expected result checklist must match queue case`,
  );
  assert.deepEqual(
    nextAction.requiredOutcomeNotes,
    queueCase.requiredOutcomeNotes,
    `${queueCase.id} next action required outcome notes must match queue case`,
  );
  assert.deepEqual(
    nextAction.allCaptureCommands,
    queueCase.allCaptureCommands,
    `${queueCase.id} next action all capture commands must match queue case`,
  );
  assert.deepEqual(
    nextAction.captureEvidenceManifest,
    queueCase.captureEvidenceManifest,
    `${queueCase.id} next action capture evidence manifest must match queue case`,
  );
  assert.deepEqual(
    nextAction.captureEvidenceManifestSummary,
    queueCase.captureEvidenceManifestSummary,
    `${queueCase.id} next action capture evidence manifest summary must match queue case`,
  );
  assert(nextAction.requiredEvidenceChecklist.length > 0, `${queueCase.id} next action must expose required evidence checklist`);
  assert(nextAction.requiredStepChecklist.length > 0, `${queueCase.id} next action must expose required step checklist`);
  assert(nextAction.expectedResultChecklist.length > 0, `${queueCase.id} next action must expose expected result checklist`);
  assert(nextAction.requiredOutcomeNotes.length > 0, `${queueCase.id} next action must expose outcome notes`);
  assert(nextAction.allCaptureCommands.length > 0, `${queueCase.id} next action must expose all capture commands`);
  assert.equal(
    nextAction.captureEvidenceManifest.length,
    nextAction.allCaptureCommands.length,
    `${queueCase.id} next action capture manifest must cover all commands`,
  );
  assert.equal(
    nextAction.captureEvidenceManifestSummary.commandCount,
    nextAction.allCaptureCommands.length,
    `${queueCase.id} next action capture manifest summary must cover all commands`,
  );
  assert.equal(queueCase.requiredEvidenceCount, caseGap.requiredEvidenceCount, `${queueCase.id} execution queue required evidence mismatch`);
  assert.equal(queueCase.draftEvidenceCount, caseGap.draftEvidenceCount, `${queueCase.id} execution queue draft evidence mismatch`);
  assert.equal(queueCase.presentEvidenceCount, caseGap.presentEvidenceCount, `${queueCase.id} execution queue present evidence mismatch`);
  assert.equal(queueCase.missingEvidenceCount, caseGap.missingEvidenceCount, `${queueCase.id} execution queue missing evidence mismatch`);
  assert.equal(
    queueCase.missingRequiredEvidenceCount,
    caseGap.missingRequiredEvidence.length,
    `${queueCase.id} execution queue required prompt mismatch`,
  );
  assert.equal(
    queueCase.missingRequiredStepCount,
    caseGap.missingRequiredSteps.length,
    `${queueCase.id} execution queue step prompt mismatch`,
  );
  assert.equal(
    queueCase.missingExpectedResultCount,
    caseGap.missingExpectedResults.length,
    `${queueCase.id} execution queue expected result prompt mismatch`,
  );
  assert.equal(
    queueCase.missingRequiredOutcomeNoteCount,
    caseGap.missingRequiredOutcomeNotes.length,
    `${queueCase.id} execution queue required outcome-note prompt mismatch`,
  );
  assert.deepEqual(
    queueCase.requiredStepChecklist,
    planCase.steps.map((step, index) => `S${index + 1}: ${step}`),
    `${queueCase.id} execution queue required step checklist must match manual plan`,
  );
  assert.deepEqual(
    queueCase.expectedResultChecklist,
    planCase.expectedResults.map((expectedResult, index) => `R${index + 1}: ${expectedResult}`),
    `${queueCase.id} execution queue expected result checklist must match manual plan`,
  );
  assert.equal(
    nextAction.missingRequiredStepCount,
    queueCase.missingRequiredStepCount,
    `${queueCase.id} next action step prompt count must match queue case`,
  );
  assert.equal(
    nextAction.missingExpectedResultCount,
    queueCase.missingExpectedResultCount,
    `${queueCase.id} next action expected result prompt count must match queue case`,
  );
  assert.equal(
    nextAction.missingRequiredOutcomeNoteCount,
    queueCase.missingRequiredOutcomeNoteCount,
    `${queueCase.id} next action outcome-note prompt count must match queue case`,
  );
  assert.deepEqual(queueCase.allCaptureCommands, handoffCase.draftCaptureCommands, `${queueCase.id} execution queue capture commands mismatch`);
  assert.deepEqual(
    queueCase.captureEvidenceManifest,
    nativeManualExecutionQueueReport.captureEvidenceManifest[queueCase.id],
    `${queueCase.id} execution queue case manifest must match top-level manifest`,
  );
  assert.equal(
    queueCase.captureEvidenceManifest.length,
    queueCase.allCaptureCommands.length,
    `${queueCase.id} execution queue capture manifest must cover every command`,
  );
  assert.equal(
    queueCase.captureEvidenceManifestSummary.commandCount,
    queueCase.captureEvidenceManifest.length,
    `${queueCase.id} execution queue case manifest summary command count must match entries`,
  );
  assert.equal(
    queueCase.captureEvidenceManifestSummary.readyCommandCount,
    queueCase.captureEvidenceManifest.filter((entry) => entry.ready).length,
    `${queueCase.id} execution queue case manifest summary ready count must match entries`,
  );
  assert.equal(
    queueCase.captureEvidenceManifestSummary.notReadyCommandCount,
    queueCase.captureEvidenceManifest.filter((entry) => !entry.ready).length,
    `${queueCase.id} execution queue case manifest summary not-ready count must match entries`,
  );
  assert.equal(
    queueCase.captureEvidenceManifestSummary.expectedArtifactCount,
    queueCase.captureEvidenceManifest.reduce((total, entry) => total + entry.expectedArtifacts.length, 0),
    `${queueCase.id} execution queue case manifest summary expected artifact count must match entries`,
  );
  assert.equal(
    queueCase.captureEvidenceManifestSummary.presentArtifactCount,
    queueCase.captureEvidenceManifest.reduce((total, entry) => total + entry.presentArtifacts.length, 0),
    `${queueCase.id} execution queue case manifest summary present artifact count must match entries`,
  );
  assert.equal(
    queueCase.captureEvidenceManifestSummary.missingArtifactCount,
    queueCase.captureEvidenceManifest.reduce((total, entry) => total + entry.missingArtifacts.length, 0),
    `${queueCase.id} execution queue case manifest summary missing artifact count must match entries`,
  );
  assert.equal(
    queueCase.captureEvidenceManifestSummary.readyCommandCount + queueCase.captureEvidenceManifestSummary.notReadyCommandCount,
    queueCase.captureEvidenceManifestSummary.commandCount,
    `${queueCase.id} execution queue case manifest summary ready and not-ready counts must partition commands`,
  );
  assert.equal(
    queueCase.captureEvidenceManifestSummary.presentArtifactCount + queueCase.captureEvidenceManifestSummary.missingArtifactCount,
    queueCase.captureEvidenceManifestSummary.expectedArtifactCount,
    `${queueCase.id} execution queue case manifest summary present and missing artifacts must partition expected artifacts`,
  );
  assert.equal(
    queueCase.captureEvidenceManifestSummary.allCommandsReady,
    queueCase.captureEvidenceManifestSummary.missingArtifactCount === 0,
    `${queueCase.id} execution queue case manifest summary all-ready flag must match missing artifacts`,
  );
  assert.equal(queueCase.nextCaptureCommand, caseGap.nextCaptureCommand, `${queueCase.id} execution queue next command mismatch`);
  assert.equal(queueCase.notesTemplate, caseGap.notesTemplate, `${queueCase.id} execution queue notes template mismatch`);
  assert.equal(queueCase.readyForResultEntry, caseGap.readyForResultEntry, `${queueCase.id} execution queue readiness mismatch`);
  assert.equal(nextAction.nextCaptureCommand, queueCase.nextCaptureCommand, `${queueCase.id} next action command must match queue case`);
  assert(
    nextAction.allCaptureCommands.includes(nextAction.nextCaptureCommand),
    `${queueCase.id} next action first missing command must come from all capture commands`,
  );
  assert.equal(nextAction.notesTemplate, queueCase.notesTemplate, `${queueCase.id} next action notes template must match queue case`);
  assert.deepEqual(nextAction.resultEntry, queueCase.resultEntry, `${queueCase.id} next action result entry must match queue case`);
  const expectedCanonicalNotesFile = queueCase.notesTemplate.replace("-notes.template.txt", "-notes.txt");
  assert.equal(queueCase.resultEntry.liveResultFile, "docs/test-cases/manual-native-results.json", `${queueCase.id} result entry live target mismatch`);
  assert.equal(
    queueCase.resultEntry.draftSourceFile,
    "docs/test-cases/manual-native-results.device-draft.json",
    `${queueCase.id} result entry draft source mismatch`,
  );
  assert.equal(
    queueCase.resultEntry.candidateSkeletonFile,
    "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
    `${queueCase.id} result entry candidate skeleton mismatch`,
  );
  assert.equal(
    queueCase.resultEntry.suggestedCandidateFile,
    "docs/test-cases/manual-native-results.completed-candidate.json",
    `${queueCase.id} result entry suggested candidate mismatch`,
  );
  assert.equal(queueCase.resultEntry.statusWhenComplete, "passed", `${queueCase.id} result entry completed status mismatch`);
  assert.equal(queueCase.resultEntry.notesTemplate, queueCase.notesTemplate, `${queueCase.id} result entry notes template mismatch`);
  assert.equal(queueCase.resultEntry.canonicalNotesFile, expectedCanonicalNotesFile, `${queueCase.id} result entry canonical notes mismatch`);
  assert(queueCase.resultEntry.evidenceToList.includes(expectedCanonicalNotesFile), `${queueCase.id} result entry must list canonical notes evidence`);
  assert.deepEqual(
    queueCase.resultEntry.queueArtifactEvidence,
    queueCase.captureEvidenceManifest.flatMap((entry) => entry.expectedArtifacts),
    `${queueCase.id} result entry queue artifact evidence must match capture manifest artifacts`,
  );
  for (const artifact of queueCase.resultEntry.queueArtifactEvidence) {
    assert(queueCase.resultEntry.evidenceToList.includes(artifact), `${queueCase.id} result entry evidence must include queue artifact: ${artifact}`);
  }
  for (const requiredField of [
    "status",
    "tester",
    "executedAt",
    "environment",
    "evidence",
    "captureCommands",
    "requiredEvidenceChecklist",
    "requiredStepChecklist",
    "expectedResultChecklist",
    "requiredOutcomeNotes",
    "observations",
  ]) {
    assert(
      queueCase.resultEntry.requiredFieldsToUpdate.includes(requiredField),
      `${queueCase.id} result entry required fields must include ${requiredField}`,
    );
  }
  assert(
    queueCase.resultEntry.initializationCommand ===
      "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init" &&
      queueCase.resultEntry.readinessCommand ===
      "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness" &&
      queueCase.resultEntry.applyCommand ===
        "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply",
    `${queueCase.id} result entry candidate validation commands mismatch`,
  );
  const skeletonResult = nativeManualCandidateSkeleton.results.find((result) => result.caseId === queueCase.id);
  assert(skeletonResult, `${queueCase.id} candidate skeleton result is missing`);
  assert.equal(skeletonResult.status, "pending", `${queueCase.id} candidate skeleton must remain pending`);
  assert(/\bTODO\b/.test(skeletonResult.observations), `${queueCase.id} candidate skeleton observations must keep TODO placeholder`);
  assert(
    skeletonResult.observations.includes(queueCase.resultEntry.canonicalNotesFile) &&
      skeletonResult.observations.includes(queueCase.resultEntry.suggestedCandidateFile),
    `${queueCase.id} candidate skeleton observations must point to canonical notes and suggested candidate`,
  );
  assert.deepEqual(skeletonResult.evidence, queueCase.resultEntry.evidenceToList, `${queueCase.id} candidate skeleton evidence must match queue result entry`);
  assert.deepEqual(skeletonResult.captureCommands, queueCase.allCaptureCommands, `${queueCase.id} candidate skeleton capture commands must match queue`);
  assert.deepEqual(
    skeletonResult.requiredEvidenceChecklist,
    queueCase.requiredEvidenceChecklist,
    `${queueCase.id} candidate skeleton evidence checklist must match queue`,
  );
  assert.deepEqual(
    skeletonResult.requiredStepChecklist,
    queueCase.requiredStepChecklist,
    `${queueCase.id} candidate skeleton step checklist must match queue`,
  );
  assert.deepEqual(
    skeletonResult.expectedResultChecklist,
    queueCase.expectedResultChecklist,
    `${queueCase.id} candidate skeleton expected-result checklist must match queue`,
  );
  assert.deepEqual(
    skeletonResult.requiredOutcomeNotes,
    queueCase.requiredOutcomeNotes,
    `${queueCase.id} candidate skeleton outcome notes must match queue`,
  );
  assert.equal(
    nativeManualExecutionQueueReport.candidateSkeleton.evidenceCounts[queueCase.id],
    skeletonResult.evidence.length,
    `${queueCase.id} candidate skeleton evidence count is stale`,
  );
  assert.equal(
    nativeManualExecutionQueueReport.candidateSkeleton.captureCommandCounts[queueCase.id],
    skeletonResult.captureCommands.length,
    `${queueCase.id} candidate skeleton capture command count is stale`,
  );
  assert(
    nativeManualExecutionQueueChecklist.includes(`### ${nativeManualExecutionQueueReport.caseQueue.indexOf(queueCase) + 1}. ${queueCase.id}`) &&
      nativeManualExecutionQueueChecklist.includes(`${nativeManualExecutionQueueReport.caseQueue.indexOf(queueCase) + 1}. ${queueCase.id}`) &&
      nativeManualExecutionQueueChecklist.includes(`- First missing capture: \`${queueCase.nextCaptureCommand}\``) &&
      nativeManualExecutionQueueChecklist.includes(
        `- Capture manifest: ${queueCase.captureEvidenceManifestSummary.readyCommandCount}/${queueCase.captureEvidenceManifestSummary.commandCount} ready, ${queueCase.captureEvidenceManifestSummary.missingArtifactCount} missing artifacts`,
      ) &&
      nativeManualExecutionQueueChecklist.includes("   - Capture commands:") &&
      nativeManualExecutionQueueChecklist.includes("   - Capture artifact status:") &&
      nativeManualExecutionQueueChecklist.includes(
        `Capture manifest ready: ${queueCase.captureEvidenceManifestSummary.readyCommandCount}/${queueCase.captureEvidenceManifestSummary.commandCount}`,
      ) &&
      nativeManualExecutionQueueChecklist.includes(
        `Capture manifest missing artifacts: ${queueCase.captureEvidenceManifestSummary.missingArtifactCount}`,
      ) &&
      nativeManualExecutionQueueChecklist.includes(`First capture command: \`${queueCase.nextCaptureCommand}\``) &&
      nativeManualExecutionQueueChecklist.includes(`Notes template: \`${queueCase.notesTemplate}\``) &&
      nativeManualExecutionQueueChecklist.includes(`Candidate skeleton: \`${queueCase.resultEntry.candidateSkeletonFile}\``) &&
      nativeManualExecutionQueueChecklist.includes(`Canonical notes: \`${queueCase.resultEntry.canonicalNotesFile}\``) &&
      nativeManualExecutionQueueChecklist.includes(`Result candidate: \`${queueCase.resultEntry.suggestedCandidateFile}\``) &&
      nativeManualExecutionQueueChecklist.includes(`\`${queueCase.resultEntry.initializationCommand}\``) &&
      nativeManualExecutionQueueChecklist.includes(`Evidence entries to list: ${queueCase.resultEntry.evidenceToList.length}`) &&
      nativeManualExecutionQueueChecklist.includes(`Queue artifacts to list: ${queueCase.resultEntry.queueArtifactEvidence.length}`) &&
      nativeManualExecutionQueueChecklist.includes("   - Required evidence:") &&
      nativeManualExecutionQueueChecklist.includes("   - Steps to execute:") &&
      nativeManualExecutionQueueChecklist.includes("   - Expected results:") &&
      nativeManualExecutionQueueChecklist.includes("   - Outcome notes to fill:"),
    `${queueCase.id} execution queue checklist entry is missing or stale`,
  );
  for (const fixture of expectedFixtureDetails) {
    assert(
      nativeManualExecutionQueueChecklist.includes(`${fixture.id}: ${fixture.path}`) &&
        nativeManualExecutionQueueChecklist.includes(fixture.purpose),
      `${queueCase.id} execution queue checklist is missing fixture detail: ${fixture.id}`,
    );
  }
  for (const stagedFixture of expectedFixtureStagingDetails) {
    assert(
      nativeManualExecutionQueueChecklist.includes(`${stagedFixture.id}: ${stagedFixture.devicePath}`) &&
        nativeManualExecutionQueueChecklist.includes(`${stagedFixture.bytes} bytes`) &&
        nativeManualExecutionQueueChecklist.includes(stagedFixture.sha256),
      `${queueCase.id} execution queue checklist is missing fixture staging detail: ${stagedFixture.id}`,
    );
  }
  for (const command of queueCase.allCaptureCommands) {
    assert(nativeManualExecutionQueueChecklist.includes(command), `${queueCase.id} execution queue checklist is missing capture command`);
  }
  for (const entry of queueCase.captureEvidenceManifest) {
    const currentPresentArtifacts = entry.expectedArtifacts.filter((artifact) => artifactReadyInRepo(artifact));
    const currentMissingArtifacts = entry.expectedArtifacts.filter((artifact) => !artifactReadyInRepo(artifact));
    assert(
      queueCase.allCaptureCommands.includes(entry.command),
      `${queueCase.id} execution queue capture manifest command must come from capture commands`,
    );
    assert(entry.expectedArtifacts.length >= 4, `${queueCase.id} execution queue capture manifest must list expected artifacts`);
    assert.equal(
      entry.ready,
      entry.missingArtifacts.length === 0,
      `${queueCase.id} execution queue capture manifest ready flag must match missing artifacts`,
    );
    assert.deepEqual(
      [...entry.presentArtifacts, ...entry.missingArtifacts],
      entry.expectedArtifacts,
      `${queueCase.id} execution queue capture manifest present and missing artifacts must partition expected artifacts`,
    );
    assert.deepEqual(
      entry.presentArtifacts,
      currentPresentArtifacts,
      `${queueCase.id} execution queue capture manifest present artifacts must match current non-empty files`,
    );
    assert.deepEqual(
      entry.missingArtifacts,
      currentMissingArtifacts,
      `${queueCase.id} execution queue capture manifest missing artifacts must include absent, non-file, or empty current artifacts`,
    );
    assert(
      entry.missingArtifacts.length > 0,
      `${queueCase.id} execution queue capture manifest must keep missing artifacts explicit until native/manual execution completes`,
    );
    assert(
      entry.expectedArtifacts.some((artifact) => artifact.endsWith(".png") || artifact.endsWith(".mp4")),
      `${queueCase.id} execution queue capture manifest must include media evidence`,
    );
    assert(
      entry.expectedArtifacts.some((artifact) => artifact.endsWith("-screenshot-status.txt") || artifact.endsWith("-screenrecord-status.txt")),
      `${queueCase.id} execution queue capture manifest must include media status evidence`,
    );
    assert(
      entry.expectedArtifacts.some((artifact) => artifact.endsWith("-ui.xml")),
      `${queueCase.id} execution queue capture manifest must include UI XML evidence`,
    );
    assert(
      entry.expectedArtifacts.some((artifact) => artifact.endsWith("-ui-hierarchy-status.txt")),
      `${queueCase.id} execution queue capture manifest must include UI hierarchy status evidence`,
    );
    assert(
      entry.expectedArtifacts.some((artifact) => artifact.endsWith("-capture-provenance.txt")),
      `${queueCase.id} execution queue capture manifest must include capture provenance evidence`,
    );
    assert(nativeManualExecutionQueueChecklist.includes(`- Command: \`${entry.command}\``), `${queueCase.id} checklist is missing manifest command`);
    assert(nativeManualExecutionQueueChecklist.includes(`- Ready: ${entry.ready ? "yes" : "no"}`), `${queueCase.id} checklist is missing manifest readiness`);
    assert(nativeManualExecutionQueueChecklist.includes("- Missing artifacts:"), `${queueCase.id} checklist is missing manifest missing-artifacts section`);
    for (const artifact of entry.expectedArtifacts) {
      assert(nativeManualExecutionQueueChecklist.includes(artifact), `${queueCase.id} checklist is missing manifest artifact: ${artifact}`);
    }
  }
  for (const stepPrompt of queueCase.requiredStepChecklist) {
    assert(nativeManualExecutionQueueChecklist.includes(stepPrompt), `${queueCase.id} execution queue checklist is missing step prompt`);
  }
  for (const resultPrompt of queueCase.expectedResultChecklist) {
    assert(nativeManualExecutionQueueChecklist.includes(resultPrompt), `${queueCase.id} execution queue checklist is missing expected result prompt`);
  }
  for (const evidencePrompt of queueCase.requiredEvidenceChecklist) {
    assert(nativeManualExecutionQueueChecklist.includes(evidencePrompt), `${queueCase.id} execution queue checklist is missing evidence prompt`);
  }
  for (const outcomeNote of queueCase.requiredOutcomeNotes) {
    assert(nativeManualExecutionQueueChecklist.includes(outcomeNote), `${queueCase.id} execution queue checklist is missing outcome note`);
  }
}
for (const command of nativeManualExecutionQueueReport.allCaptureCommands) {
  assert(nativeManualExecutionQueueChecklist.includes(command), `execution queue all-capture section is missing command: ${command}`);
}
assert(
  /does not execute native picker/.test(nativeManualExecutionQueueReport.limitation) &&
    /does not edit manual-native-results\.json/.test(nativeManualExecutionQueueReport.limitation) &&
    /must not be treated as completion evidence/.test(nativeManualExecutionQueueReport.limitation),
  "native manual execution queue limitation must keep completion boundary explicit",
);
assertSourceSnapshotsCurrent(
  "native manual capture commands report",
  nativeManualCaptureCommandsReport.sourceSnapshots,
  expectedNativeManualCaptureCommandsSourceSnapshotFiles,
);
assert.equal(nativeManualCaptureCommandsReport.passed, true, "native manual capture commands report must pass");
assert.deepEqual(
  nativeManualCaptureCommandsReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native manual capture commands report must expose the current manual plan report gate",
);
assert.equal(
  nativeManualCaptureCommandsReport.status,
  nativeManualExecutionQueueReport.status,
  "native manual capture commands status must match execution queue",
);
assert.equal(
  nativeManualCaptureCommandsReport.script.file,
  nativeManualExecutionQueueReport.executionChecklist.captureCommandScript,
  "native manual capture command script path must match execution queue",
);
assert.equal(
  nativeManualCaptureCommandsReport.script.sha256,
  createHash("sha256").update(nativeManualCaptureCommandScript).digest("hex"),
  "native manual capture command script hash is stale",
);
assert.equal(
  nativeManualCaptureCommandsReport.script.lineCount,
  nativeManualCaptureCommandScript.trimEnd().split(/\r?\n/).length,
  "native manual capture command script line count is stale",
);
assert.equal(nativeManualCaptureCommandsReport.script.defaultMode, "dry-run", "native manual capture script must default to dry-run");
assert.equal(
  nativeManualCaptureCommandsReport.script.executionGate,
  "RUN_NATIVE_CAPTURE_COMMANDS=1",
  "native manual capture script execution gate changed unexpectedly",
);
assert.equal(
  nativeManualCaptureCommandsReport.script.executionPreflightOnlyGate,
  "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1",
  "native manual capture script execution preflight-only gate changed unexpectedly",
);
assert.equal(
  nativeManualCaptureCommandsReport.script.perCaptureConfirmationGate,
  "RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1",
  "native manual capture script per-capture confirmation gate changed unexpectedly",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.script.androidSdkPathBootstrap,
  {
    defaultAndroidSdkRoot: "/data00/home/liucaiyu/Android/Sdk",
    defaultPlatformToolsPath: "/data00/home/liucaiyu/Android/Sdk/platform-tools",
    behavior:
      "preserve caller-provided ANDROID_SDK_ROOT/ANDROID_HOME when set, otherwise default to the local SDK and prepend platform-tools to PATH if present",
  },
  "native manual capture script Android SDK PATH bootstrap changed unexpectedly",
);
assert.equal(
  nativeManualCaptureCommandsReport.script.deviceEvidenceGate,
  "npm run test:native-device-evidence",
  "native manual capture script device evidence gate changed unexpectedly",
);
assert.equal(
  nativeManualCaptureCommandsReport.script.deviceEvidenceReadyCheck,
  "docs/test-cases/native-device-evidence-report.json assessment.deviceEvidenceReady",
  "native manual capture script device evidence readiness check changed unexpectedly",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.script.rerunGate,
  nativeManualNextActionsReport.recommendedSequence[0].rerunGate,
  "native manual capture script rerun gate must match next-actions connect-target gate",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.rerunGate,
  nativeManualCaptureCommandsReport.script.rerunGate,
  "native manual capture commands top-level rerun gate must mirror script rerun gate",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.script.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual capture script rerun gate must match native unblocker report",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual capture commands top-level rerun gate must match native unblocker report",
);
assert.equal(
  nativeManualCaptureCommandsReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual capture script must preserve the blocked native rerun gate",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.script.filters,
  ["CAPTURE_CASE_ID", "CAPTURE_LABEL_FILTER"],
  "native manual capture script filters changed unexpectedly",
);
const expectedNativeManualCaptureProvenanceChecklist = [
  "1. Confirm ANDROID_SERIAL or the selected adb serial matches the device used for every artifact.",
  "2. Confirm com.anonymous.bead_count is installed and foregrounded on the exact screen/action state for this capture.",
  "3. Confirm the capture label matches the current manual step and expected artifact list before pressing Enter.",
  "4. After capture, copy concrete observations into the canonical case notes file, not the notes template.",
  "5. Canonical notes must include App source fingerprint, Evidence reviewed, and Reviewed evidence files for the captured artifacts.",
  "6. Run native result readiness before apply; capture output alone is not completion evidence.",
] as const;
assert.deepEqual(
  nativeManualCaptureCommandsReport.script.captureProvenanceChecklist,
  [...expectedNativeManualCaptureProvenanceChecklist],
  "native manual capture script provenance checklist changed unexpectedly",
);
for (const checklistItem of expectedNativeManualCaptureProvenanceChecklist) {
  assert(
    nativeManualCaptureCommandScript.includes(checklistItem),
    `native manual capture command script must print provenance checklist item: ${checklistItem}`,
  );
}
assert.equal(
  nativeManualCaptureCommandsReport.caseCount,
  nativeManualExecutionQueueReport.totals.caseCount,
  "native manual capture command case count must match execution queue",
);
assert.equal(
  nativeManualCaptureCommandsReport.commandCount,
  nativeManualExecutionQueueReport.totals.captureCommandCount,
  "native manual capture command count must match execution queue",
);
assert.equal(
  nativeManualCaptureCommandsReport.videoCommandCount,
  nativeManualExecutionQueueReport.allCaptureCommands.filter((command) => command.includes(" CAPTURE_VIDEO=1 ")).length,
  "native manual capture command video count must match execution queue",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.caseCommandCounts,
  nativeManualExecutionQueueReport.caseQueue.map((queueCase) => ({
    id: queueCase.id,
    commandCount: queueCase.allCaptureCommands.length,
  })),
  "native manual capture command per-case counts must match execution queue",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.caseResultEntryGuidance,
  nativeManualExecutionQueueReport.caseQueue.map((queueCase) => ({
    id: queueCase.id,
    notesTemplate: queueCase.notesTemplate,
    canonicalNotesFile: queueCase.resultEntry.canonicalNotesFile,
    suggestedCandidateFile: queueCase.resultEntry.suggestedCandidateFile,
    readyForResultEntry: queueCase.readyForResultEntry,
    candidateCheckStatus: "blocked_missing_evidence_files",
    candidateCheckBlockedReason: `Candidate init, readiness, and apply are blocked for ${queueCase.id} until every listed capture artifact exists and ${queueCase.resultEntry.canonicalNotesFile} is completed.`,
    evidenceToListCount: queueCase.resultEntry.evidenceToList.length,
    queueArtifactEvidenceCount: queueCase.resultEntry.queueArtifactEvidence.length,
  })),
  "native manual capture command result-entry guidance must match execution queue",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native manual capture command result-entry boundary must match the shared result-entry checklist boundary",
);
assert.equal(
  nativeManualCaptureCommandsReport.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native manual capture command result-entry boundary must not claim completion evidence",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.filterExamples,
  [
    { filter: "CAPTURE_CASE_ID=native-backup-import", expectedCommandCount: 9 },
    { filter: "CAPTURE_LABEL_FILTER=backup-export", expectedCommandCount: 1 },
    {
      filter: "CAPTURE_CASE_ID=native-runtime-responsiveness CAPTURE_LABEL_FILTER=backup-export",
      expectedCommandCount: 1,
    },
  ],
  "native manual capture command filter examples changed unexpectedly",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.dryRunChecks.map((check) => ({
    name: check.name,
    env: check.env,
    expectedMatchedCommandCount: check.expectedMatchedCommandCount,
    exitCode: check.exitCode,
  })),
  [
    {
      name: "all commands dry run",
      env: {},
      expectedMatchedCommandCount: nativeManualExecutionQueueReport.totals.captureCommandCount,
      exitCode: 0,
    },
    {
      name: "case filter dry run",
      env: { CAPTURE_CASE_ID: "native-backup-import" },
      expectedMatchedCommandCount: 9,
      exitCode: 0,
    },
    {
      name: "label filter dry run",
      env: { CAPTURE_LABEL_FILTER: "backup-export" },
      expectedMatchedCommandCount: 1,
      exitCode: 0,
    },
    {
      name: "case and label filter dry run",
      env: { CAPTURE_CASE_ID: "native-runtime-responsiveness", CAPTURE_LABEL_FILTER: "backup-export" },
      expectedMatchedCommandCount: 1,
      exitCode: 0,
    },
  ],
  "native manual capture command dry-run checks changed unexpectedly",
);
for (const check of nativeManualCaptureCommandsReport.dryRunChecks) {
  assert.equal(check.signal, null, `${check.name} must exit without a signal`);
  assert(
    check.stdoutTail.some((line) => line.includes("Native/manual capture command list finished")),
    `${check.name} must finish in dry-run mode without adb capture`,
  );
  assert(
    check.stdoutTail.some((line) => line.includes(`Matched command count: ${check.expectedMatchedCommandCount}`)),
    `${check.name} must report matched command count ${check.expectedMatchedCommandCount}`,
  );
  assert.equal(check.rerunGatePrinted, true, `${check.name} must print the native rerun gate`);
  assert.equal(
    check.repeatBlockedNativeAttemptsPrinted,
    true,
    `${check.name} must print whether blocked native attempts may repeat`,
  );
  assert.equal(check.rerunGateReasonPrinted, true, `${check.name} must print the native rerun gate reason`);
  assert(
    check.provenanceChecklistPrinted,
    `${check.name} must surface capture provenance guidance in dry-run mode`,
  );
  assert(
    check.resultEntryGuidancePrinted,
    `${check.name} must surface case-specific result-entry guidance in dry-run mode`,
  );
  assert.deepEqual(check.stderrTail, [], `${check.name} must not write stderr`);
}
assert.deepEqual(
  nativeManualCaptureCommandsReport.executionPreflightOnlyChecks.map((check) => ({
    name: check.name,
    env: check.env,
    expectedMatchedCommandCount: check.expectedMatchedCommandCount,
    exitCode: check.exitCode,
  })),
  [
    {
      name: "case filter execution preflight only",
      env: {
        RUN_NATIVE_CAPTURE_COMMANDS: "1",
        RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY: "1",
        CAPTURE_CASE_ID: "native-backup-import",
      },
      expectedMatchedCommandCount: 9,
      exitCode: 0,
    },
    {
      name: "case and label execution preflight only",
      env: {
        RUN_NATIVE_CAPTURE_COMMANDS: "1",
        RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY: "1",
        CAPTURE_CASE_ID: "native-runtime-responsiveness",
        CAPTURE_LABEL_FILTER: "backup-export",
      },
      expectedMatchedCommandCount: 1,
      exitCode: 0,
    },
  ],
  "native manual capture command execution preflight-only checks changed unexpectedly",
);
for (const check of nativeManualCaptureCommandsReport.executionPreflightOnlyChecks) {
  assert.equal(check.signal, null, `${check.name} must exit without a signal`);
  assert.equal(check.matchedCommandCountReported, true, `${check.name} must report matched command count`);
  assert.equal(check.rerunGatePrinted, true, `${check.name} must print the native rerun gate`);
  assert.equal(
    check.repeatBlockedNativeAttemptsPrinted,
    true,
    `${check.name} must print whether blocked native attempts may repeat`,
  );
  assert.equal(check.rerunGateReasonPrinted, true, `${check.name} must print the native rerun gate reason`);
  assert.equal(check.preflightStarted, true, `${check.name} must preflight matched commands before adb-backed execution`);
  assert.equal(check.stoppedBeforeAdbCapture, true, `${check.name} must stop before adb capture in preflight-only mode`);
  assert(
    check.provenanceChecklistPrinted,
    `${check.name} must surface capture provenance guidance before execution preflight`,
  );
  assert(
    check.stdoutTail.some((line) => line.includes("test:native-case-evidence")),
    `${check.name} must run native case evidence parameter preflight`,
  );
  assert(
    check.stdoutTail.some((line) => line.includes("Native/manual capture preflight finished without executing adb capture")),
    `${check.name} must record that adb capture was not executed`,
  );
  assert.deepEqual(check.stderrTail, [], `${check.name} must not write stderr`);
}
assert.deepEqual(
  nativeManualCaptureCommandsReport.zeroMatchDryRun.env,
  { CAPTURE_CASE_ID: "not-a-native-manual-case" },
  "native manual capture zero-match dry-run filter changed unexpectedly",
);
assert.notEqual(nativeManualCaptureCommandsReport.zeroMatchDryRun.exitCode, 0, "native manual capture zero-match dry run must fail");
assert.equal(
  nativeManualCaptureCommandsReport.zeroMatchDryRun.signal,
  null,
  "native manual capture zero-match dry run must exit without a signal",
);
assert(
  nativeManualCaptureCommandsReport.zeroMatchDryRun.stdoutTail.some((line) => line.includes("Matched command count: 0")),
  "native manual capture zero-match dry run must report zero matched commands",
);
assert(
  nativeManualCaptureCommandsReport.zeroMatchDryRun.stderrTail.some((line) =>
    line.includes("No native/manual capture commands matched filters"),
  ),
  "native manual capture zero-match dry run must explain the filter mismatch",
);
assert.deepEqual(
  nativeManualCaptureCommandsReport.invalidFilterChecks.map((check) => ({
    name: check.name,
    env: check.env,
    expectedError: check.expectedError,
    exitCode: check.exitCode,
  })),
  [
    {
      name: "invalid case filter dry run",
      env: { CAPTURE_CASE_ID: "native/backup-import" },
      expectedError: "Native/manual capture filter must be a simple value: CAPTURE_CASE_ID=native/backup-import",
      exitCode: 1,
    },
    {
      name: "invalid label filter dry run",
      env: { CAPTURE_LABEL_FILTER: "backup/export" },
      expectedError: "Native/manual capture filter must be a simple value: CAPTURE_LABEL_FILTER=backup/export",
      exitCode: 1,
    },
  ],
  "native manual capture invalid filter checks changed unexpectedly",
);
for (const check of nativeManualCaptureCommandsReport.invalidFilterChecks) {
  assert.equal(check.signal, null, `${check.name} must exit without a signal`);
  assert.deepEqual(check.stdoutTail, [], `${check.name} must fail before printing capture commands`);
  assert(
    check.stderrTail.some((line) => line.includes(check.expectedError)),
    `${check.name} must explain the invalid filter value`,
  );
}
assert.deepEqual(
  nativeManualCaptureCommandsReport.invalidGateChecks.map((check) => ({
    name: check.name,
    env: check.env,
    expectedError: check.expectedError,
    exitCode: check.exitCode,
  })),
  [
    {
      name: "invalid execution gate dry run",
      env: { RUN_NATIVE_CAPTURE_COMMANDS: "true" },
      expectedError: "Native/manual capture gate must be unset, 0, or 1: RUN_NATIVE_CAPTURE_COMMANDS=true",
      exitCode: 1,
    },
    {
      name: "invalid preflight gate dry run",
      env: { RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY: "true" },
      expectedError: "Native/manual capture gate must be unset, 0, or 1: RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=true",
      exitCode: 1,
    },
    {
      name: "invalid confirmation gate dry run",
      env: { RUN_NATIVE_CAPTURE_CONFIRM_EACH: "true" },
      expectedError: "Native/manual capture gate must be unset, 0, or 1: RUN_NATIVE_CAPTURE_CONFIRM_EACH=true",
      exitCode: 1,
    },
  ],
  "native manual capture invalid gate checks changed unexpectedly",
);
for (const check of nativeManualCaptureCommandsReport.invalidGateChecks) {
  assert.equal(check.signal, null, `${check.name} must exit without a signal`);
  assert.deepEqual(check.stdoutTail, [], `${check.name} must fail before printing capture commands`);
  assert(
    check.stderrTail.some((line) => line.includes(check.expectedError)),
    `${check.name} must explain the invalid gate value`,
  );
}
assert.deepEqual(
  nativeManualCaptureCommandsReport.dependentGateChecks.map((check) => ({
    name: check.name,
    env: check.env,
    expectedError: check.expectedError,
    exitCode: check.exitCode,
  })),
  [
    {
      name: "preflight gate without execution gate",
      env: { RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY: "1" },
      expectedError: "RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 requires RUN_NATIVE_CAPTURE_COMMANDS=1",
      exitCode: 1,
    },
    {
      name: "confirmation gate without execution gate",
      env: { RUN_NATIVE_CAPTURE_CONFIRM_EACH: "1" },
      expectedError: "RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 requires RUN_NATIVE_CAPTURE_COMMANDS=1",
      exitCode: 1,
    },
  ],
  "native manual capture dependent gate checks changed unexpectedly",
);
for (const check of nativeManualCaptureCommandsReport.dependentGateChecks) {
  assert.equal(check.signal, null, `${check.name} must exit without a signal`);
  assert.deepEqual(check.stdoutTail, [], `${check.name} must fail before printing capture commands`);
  assert(
    check.stderrTail.some((line) => line.includes(check.expectedError)),
    `${check.name} must explain the missing execution gate`,
  );
}
assert.deepEqual(
  nativeManualCaptureCommandsReport.invalidCommandChecks.map((check) => ({
    name: check.name,
    expectedError: check.expectedError,
    exitCode: check.exitCode,
  })),
  [
    {
      name: "invalid embedded capture video",
      expectedError: "Capture command CAPTURE_VIDEO must be 1:",
      exitCode: 1,
    },
    {
      name: "embedded validate-only in queued command",
      expectedError: "Capture command must not include CAPTURE_VALIDATE_ONLY:",
      exitCode: 1,
    },
  ],
  "native manual capture invalid queued-command checks changed unexpectedly",
);
for (const check of nativeManualCaptureCommandsReport.invalidCommandChecks) {
  assert.equal(check.signal, null, `${check.name} must exit without a signal`);
  assert(
    !check.stdoutTail.some((line) => line.includes("Native/manual capture preflight finished without executing adb capture.")),
    `${check.name} must not report successful execution preflight`,
  );
  assert(
    check.stderrTail.some((line) => line.includes(check.expectedError)),
    `${check.name} must explain the invalid queued command`,
  );
}
assert.equal(
  nativeManualCaptureCommandsReport.firstCommand,
  nativeManualExecutionQueueReport.allCaptureCommands[0],
  "native manual capture command first command mismatch",
);
assert.equal(
  nativeManualCaptureCommandsReport.lastCommand,
  nativeManualExecutionQueueReport.allCaptureCommands[nativeManualExecutionQueueReport.allCaptureCommands.length - 1],
  "native manual capture command last command mismatch",
);
assert(
  nativeManualCaptureCommandScript.includes("RUN_NATIVE_CAPTURE_COMMANDS:-0") &&
    nativeManualCaptureCommandScript.includes("Dry run: set RUN_NATIVE_CAPTURE_COMMANDS=1") &&
    nativeManualCaptureCommandScript.includes("CAPTURE_CASE_ID") &&
    nativeManualCaptureCommandScript.includes("CAPTURE_LABEL_FILTER") &&
    nativeManualCaptureCommandScript.includes("validate_filters") &&
    nativeManualCaptureCommandScript.includes("Native/manual capture filter must be a simple value") &&
    nativeManualCaptureCommandScript.includes("validate_gate_values") &&
    nativeManualCaptureCommandScript.includes("Native/manual capture gate must be unset, 0, or 1") &&
    nativeManualCaptureCommandScript.includes("RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 requires RUN_NATIVE_CAPTURE_COMMANDS=1") &&
    nativeManualCaptureCommandScript.includes("RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 requires RUN_NATIVE_CAPTURE_COMMANDS=1") &&
    nativeManualCaptureCommandScript.includes("Capture command CAPTURE_VIDEO must be 1") &&
    nativeManualCaptureCommandScript.includes("Capture command must not include CAPTURE_VALIDATE_ONLY") &&
    nativeManualCaptureCommandScript.includes("matches_filter") &&
    nativeManualCaptureCommandScript.includes("run_or_print") &&
    nativeManualCaptureCommandScript.includes("allowed_capture_env_name") &&
    nativeManualCaptureCommandScript.includes("run_capture_command") &&
    nativeManualCaptureCommandScript.includes('env "${env_args[@]}" npm run test:native-case-evidence') &&
    !nativeManualCaptureCommandScript.includes('bash -lc "$command"') &&
    nativeManualCaptureCommandScript.includes("Matched command count: $MATCHED_COMMAND_COUNT") &&
    nativeManualCaptureCommandScript.includes("MATCHED_COMMAND_COUNT=$((MATCHED_COMMAND_COUNT + 1))") &&
    nativeManualCaptureCommandScript.includes("MATCHED_COMMANDS") &&
    nativeManualCaptureCommandScript.includes("preflight_matched_commands") &&
    nativeManualCaptureCommandScript.includes("execute_matched_commands") &&
    nativeManualCaptureCommandScript.includes("RUN_NATIVE_CAPTURE_CONFIRM_EACH") &&
    nativeManualCaptureCommandScript.includes("Ready to capture:") &&
    nativeManualCaptureCommandScript.includes("CAPTURE_VALIDATE_ONLY=1") &&
    nativeManualCaptureCommandScript.includes("RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY") &&
    nativeManualCaptureCommandScript.includes("ensure_device_evidence_ready") &&
    nativeManualCaptureCommandScript.includes("npm run test:native-device-evidence") &&
    nativeManualCaptureCommandScript.includes("deviceEvidenceReady") &&
    nativeManualCaptureCommandScript.includes(`Native rerun gate: ${nativeManualNextActionsReport.recommendedSequence[0].rerunGate.status}`) &&
    nativeManualCaptureCommandScript.includes(
      `Repeat blocked native attempts: ${String(
        nativeManualNextActionsReport.recommendedSequence[0].rerunGate.shouldRepeatBlockedNativeAttempts,
      )}`,
    ) &&
    nativeManualCaptureCommandScript.includes(
      `Native rerun gate reason: ${nativeManualNextActionsReport.recommendedSequence[0].rerunGate.reason}`,
    ) &&
    nativeManualNextActionsReport.recommendedSequence[0].rerunGate.acceptableNewSignals.every((signal) =>
      nativeManualCaptureCommandScript.includes(`- ${signal}`),
    ) &&
    nativeManualCaptureCommandsReport.dryRunChecks.every((check) => check.acceptableNewSignalsPrinted === true) &&
    nativeManualCaptureCommandsReport.executionPreflightOnlyChecks.every(
      (check) => check.acceptableNewSignalsPrinted === true,
    ) &&
    nativeManualCaptureCommandScript.includes('ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-/data00/home/liucaiyu/Android/Sdk}"') &&
    nativeManualCaptureCommandScript.includes('ANDROID_HOME="${ANDROID_HOME:-$ANDROID_SDK_ROOT}"') &&
    nativeManualCaptureCommandScript.includes('export PATH="$ANDROID_SDK_ROOT/platform-tools:${PATH:-}"') &&
    nativeManualCaptureCommandScript.includes("Native device evidence is not ready before capture") &&
    nativeManualCaptureCommandScript.includes("No native/manual capture commands matched filters") &&
    nativeManualCaptureCommandScript.includes("Capture provenance checklist") &&
    nativeManualCaptureCommandScript.includes("Canonical notes: docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt") &&
    nativeManualCaptureCommandScript.includes("Candidate checks: blocked_missing_evidence_files") &&
    nativeManualCaptureCommandScript.includes("Evidence paths to list after capture:") &&
    nativeManualCaptureCommandScript.includes("Queue artifact paths expected from capture:") &&
    nativeManualCaptureCommandScript.includes("selected adb serial matches the device used for every artifact") &&
    nativeManualCaptureCommandScript.includes("com.anonymous.bead_count is installed and foregrounded") &&
    nativeManualCaptureCommandScript.includes("canonical case notes file") &&
    nativeManualCaptureCommandScript.includes("capture output alone is not completion evidence") &&
    nativeManualCaptureCommandScript.includes("manual-native-results.json") &&
    nativeManualCaptureCommandScript.includes("must not be treated as completion evidence"),
  "native manual capture command script must be dry-run gated, filterable, preflighted, zero-match guarded, and keep completion boundary explicit",
);
for (const command of nativeManualExecutionQueueReport.allCaptureCommands) {
  assert(nativeManualCaptureCommandScript.includes(command), `native manual capture command script is missing queue command: ${command}`);
}
assert.deepEqual(
  nativeManualCaptureCommandsReport.assertions,
  [...expectedNativeManualCaptureCommandAssertions],
  "native manual capture command assertion list changed unexpectedly",
);
assert(
  /does not execute adb capture/.test(nativeManualCaptureCommandsReport.limitation) &&
    /does not edit manual-native-results\.json/.test(nativeManualCaptureCommandsReport.limitation) &&
    /must not be treated as completion evidence/.test(nativeManualCaptureCommandsReport.limitation),
  "native manual capture commands limitation must keep completion boundary explicit",
);
assertSourceSnapshotsCurrent(
  "native manual session script report",
  nativeManualSessionScriptReport.sourceSnapshots,
  expectedNativeManualSessionScriptSourceSnapshotFiles,
);
assert.equal(nativeManualSessionScriptReport.passed, true, "native manual session script report must pass");
assert.equal(
  nativeManualSessionScriptReport.status,
  nativeManualNextActionsReport.status,
  "native manual session script status must match next-actions report",
);
assert.equal(
  nativeManualSessionScriptReport.script.file,
  "docs/test-cases/native-manual-device-session.sh",
  "native manual session script path changed unexpectedly",
);
assert.equal(
  nativeManualSessionScriptReport.script.sha256,
  createHash("sha256").update(nativeManualSessionScript).digest("hex"),
  "native manual session script hash is stale",
);
assert.equal(
  nativeManualSessionScriptReport.script.lineCount,
  nativeManualSessionScript.split(/\r?\n/).length,
  "native manual session script line count is stale",
);
assert.equal(nativeManualSessionScriptReport.script.defaultMode, "plan-only", "native manual session script must default to plan-only");
assert.equal(
  nativeManualSessionScriptReport.script.executionGate,
  "RUN_NATIVE_SESSION=1",
  "native manual session script execution gate changed unexpectedly",
);
assert.equal(
  nativeManualSessionScriptReport.script.phaseVariable,
  "NATIVE_SESSION_PHASE",
  "native manual session script phase variable changed unexpectedly",
);
assert.deepEqual(
  nativeManualSessionScriptReport.script.androidSdkPathBootstrap,
  {
    defaultAndroidSdkRoot: "/data00/home/liucaiyu/Android/Sdk",
    defaultPlatformToolsPath: "/data00/home/liucaiyu/Android/Sdk/platform-tools",
    behavior:
      "preserve caller-provided ANDROID_SDK_ROOT/ANDROID_HOME when set, otherwise default to the local SDK and prepend platform-tools to PATH if present",
  },
  "native manual session script Android SDK PATH bootstrap changed unexpectedly",
);
assert.deepEqual(
  {
    command: nativeManualSessionScriptReport.script.recommendedAdbCommand,
    source: nativeManualSessionScriptReport.script.recommendedAdbCommandSource,
  },
  {
    command: "adb",
    source: "bootstrapped Android SDK platform-tools PATH",
  },
  "native manual session script must recommend adb through the bootstrapped Android SDK PATH",
);
assert.deepEqual(
  nativeManualSessionScriptReport.script.phases,
  ["plan", "prepare", "capture-dry-run", "capture-preflight", "capture-interactive", "capture-continuous", "finalize", "all"],
  "native manual session script phase list changed unexpectedly",
);
assert.deepEqual(
  nativeManualSessionScriptReport.script.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native manual session script app source fingerprint must mirror the manual plan report",
);
assert.deepEqual(
  nativeManualSessionScriptReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native manual session script must expose the current manual plan report gate",
);
assert.deepEqual(
  nativeManualSessionScriptReport.commandSummary,
  {
    prepareCommandCount: nativeManualNextActionsReport.recommendedSequence[1].commands.length,
    captureCommandCount: nativeManualCaptureCommandsReport.commandCount,
    finalizationCommandCount: nativeManualNextActionsReport.recommendedSequence[3].finalizationCommands.length,
    caseCount: nativeManualNextActionsReport.totals.caseCount,
  },
  "native manual session script command summary must mirror next-actions and capture-helper reports",
);
assert.deepEqual(
  nativeManualSessionScriptReport.deviceReadinessSummary,
  {
    localUnblockerAvailable: nativeManualNextActionsReport.currentBlockers.localUnblockerAvailable,
    onlineDeviceCount: nativeManualNextActionsReport.currentBlockers.onlineDeviceCount,
    deviceEvidenceStatus: nativeManualNextActionsReport.currentBlockers.deviceEvidenceStatus,
    fixtureStagingStatus: nativeManualNextActionsReport.currentBlockers.fixtureStagingStatus,
    appLaunchPrepStatus: nativeManualNextActionsReport.currentBlockers.appLaunchPrepStatus,
    preflightCommand: nativeManualNextActionsReport.recommendedSession.preflightCommand,
    captureDeviceEvidenceGate: nativeManualCaptureCommandsReport.script.deviceEvidenceGate,
    captureDeviceEvidenceReadyCheck: nativeManualCaptureCommandsReport.script.deviceEvidenceReadyCheck,
    rerunGate: nativeManualNextActionsReport.recommendedSequence[0].rerunGate,
  },
  "native manual session script device-readiness summary must mirror next-actions and capture-helper gates",
);
assert.deepEqual(
  nativeManualSessionScriptReport.rerunGate,
  nativeManualSessionScriptReport.deviceReadinessSummary.rerunGate,
  "native manual session script top-level rerun gate must mirror device-readiness summary",
);
assert.deepEqual(
  nativeManualSessionScriptReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual session script top-level rerun gate must mirror the canonical unblocker report",
);
assert.equal(
  nativeManualSessionScriptReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual session script must preserve the blocked native rerun gate",
);
assert.deepEqual(
  nativeManualSessionScriptReport.resultEntrySummary,
  {
    status: nativeManualResultEntryChecklistReport.status,
    caseCount: nativeManualResultEntryChecklistReport.summary.caseCount,
    pendingSkeletonCaseCount: nativeManualResultEntryChecklistReport.summary.pendingSkeletonCaseCount,
    blockedResultEntryCaseCount: nativeManualResultEntryChecklistReport.summary.blockedResultEntryCaseCount,
    requiredFieldCount: nativeManualResultEntryChecklistReport.summary.requiredFieldCount,
    requiredEvidencePromptCount: nativeManualResultEntryChecklistReport.summary.requiredEvidencePromptCount,
    requiredStepPromptCount: nativeManualResultEntryChecklistReport.summary.requiredStepPromptCount,
    expectedResultPromptCount: nativeManualResultEntryChecklistReport.summary.expectedResultPromptCount,
    requiredOutcomeNoteCount: nativeManualResultEntryChecklistReport.summary.requiredOutcomeNoteCount,
    completionBlockerReferenceCount: nativeManualResultEntryChecklistReport.summary.completionBlockerReferenceCount,
    evidenceToListCount: nativeManualResultEntryChecklistReport.summary.evidenceToListCount,
    queueArtifactEvidenceCount: nativeManualResultEntryChecklistReport.summary.queueArtifactEvidenceCount,
    captureManifestReadyCommandCount: nativeManualResultEntryChecklistReport.summary.captureManifestReadyCommandCount,
    captureManifestMissingArtifactCount: nativeManualResultEntryChecklistReport.summary.captureManifestMissingArtifactCount,
    defaultCandidateExists: nativeManualResultEntryChecklistReport.summary.defaultCandidateExists,
  },
  "native manual session script result-entry summary must mirror the result-entry checklist report",
);
assert.deepEqual(
  nativeManualSessionScriptReport.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native manual session script result-entry completion boundary must mirror the result-entry checklist report",
);
assert.equal(
  nativeManualSessionScriptReport.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native manual session script must not treat result-entry checklist as completion evidence",
);
assert.deepEqual(
  nativeManualSessionScriptReport.resultEntryCaseSummaries,
  nativeManualResultEntryChecklistReport.cases.map((manualCase) => ({
    id: manualCase.id,
    completionBlockersCoveredWhenPassed: manualCase.completionBlockersCoveredWhenPassed,
    nextCaptureCommand: manualCase.nextCaptureCommand,
    notesTemplate: manualCase.notesTemplate,
    canonicalNotesFile: manualCase.canonicalNotesFile,
    suggestedCandidateFile: nativeManualResultEntryChecklistReport.candidateFlow.suggestedCandidateFile,
    readyForResultEntry: manualCase.readyForResultEntry,
    candidateCheckStatus: manualCase.candidateCheckStatus,
    candidateCheckBlockedReason: manualCase.candidateCheckBlockedReason,
    evidenceToListCount: manualCase.evidenceToListCount,
    queueArtifactEvidenceCount: manualCase.queueArtifactEvidenceCount,
    captureManifestMissingArtifactCount: manualCase.captureManifestMissingArtifactCount,
    initializationCommand: manualCase.initializationCommand,
    readinessCommand: manualCase.readinessCommand,
    applyCommand: manualCase.applyCommand,
  })),
  "native manual session script result-entry case summaries must mirror the result-entry checklist report",
);
assert.deepEqual(
  nativeManualSessionScriptReport.dryRunChecks.map((check) => ({ name: check.name, exitCode: check.exitCode })),
  [
    { name: "plan", exitCode: 0 },
    { name: "capture-dry-run", exitCode: 0 },
    { name: "capture-preflight-gated-dry-run", exitCode: 0 },
    { name: "capture-interactive-gated-dry-run", exitCode: 0 },
    { name: "finalize-dry-run", exitCode: 0 },
    { name: "finalize-missing-candidate", exitCode: 1 },
    { name: "all-dry-run", exitCode: 0 },
    { name: "all-missing-finalize-confirmation", exitCode: 1 },
    { name: "unknown-phase", exitCode: 1 },
  ],
  "native manual session script dry-run checks changed unexpectedly",
);
assert(
  nativeManualSessionScript.includes("NATIVE_SESSION_PHASE=prepare") &&
    nativeManualSessionScript.includes("MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json") &&
    nativeManualSessionScript.includes(
      `Current app source fingerprint (${manualPlanReport.appSourceFingerprint.algorithm}): ${manualPlanReport.appSourceFingerprint.value}`,
    ) &&
    nativeManualSessionScript.includes(`App source fingerprint files: ${manualPlanReport.appSourceFingerprint.files.join(", ")}`) &&
    nativeManualSessionScript.includes(
      `Device-readiness blockers: device_evidence=${nativeManualNextActionsReport.currentBlockers.deviceEvidenceStatus}, fixture_staging=${nativeManualNextActionsReport.currentBlockers.fixtureStagingStatus}, app_launch=${nativeManualNextActionsReport.currentBlockers.appLaunchPrepStatus}`,
    ) &&
    nativeManualSessionScript.includes(`Native rerun gate: ${nativeManualNextActionsReport.recommendedSequence[0].rerunGate.status}`) &&
    nativeManualSessionScript.includes(
      `Repeat blocked native attempts: ${String(nativeManualNextActionsReport.recommendedSequence[0].rerunGate.shouldRepeatBlockedNativeAttempts)}`,
    ) &&
    nativeManualSessionScript.includes(`Native rerun gate reason: ${nativeManualNextActionsReport.recommendedSequence[0].rerunGate.reason}`) &&
    nativeManualNextActionsReport.recommendedSequence[0].rerunGate.acceptableNewSignals.every((signal) =>
      nativeManualSessionScript.includes(`- ${signal}`),
    ) &&
    nativeManualSessionScript.includes(`Session preflight gate: ${nativeManualNextActionsReport.recommendedSession.preflightCommand}`) &&
    nativeManualSessionScript.includes(`Capture device-evidence gate: ${nativeManualCaptureCommandsReport.script.deviceEvidenceGate}`) &&
    nativeManualSessionScript.includes(
      `Capture device-evidence ready check: ${nativeManualCaptureCommandsReport.script.deviceEvidenceReadyCheck}`,
    ) &&
    nativeManualSessionScript.includes("Result-entry required evidence prompts: 54") &&
    nativeManualSessionScript.includes("Result-entry required step prompts: 46") &&
    nativeManualSessionScript.includes("Result-entry expected result prompts: 38") &&
    nativeManualSessionScript.includes("Result-entry required outcome notes: 44") &&
    nativeManualSessionScript.includes("Result-entry missing capture artifacts: 222") &&
    nativeManualSessionScript.includes("Result-entry case handoff:") &&
    nativeManualSessionScriptReport.resultEntryCaseSummaries.every(
      (manualCase) =>
        nativeManualSessionScript.includes(`Case: ${manualCase.id}`) &&
        nativeManualSessionScript.includes(`Next capture: ${manualCase.nextCaptureCommand}`) &&
        nativeManualSessionScript.includes(`Notes template: ${manualCase.notesTemplate}`) &&
        nativeManualSessionScript.includes(`Canonical notes: ${manualCase.canonicalNotesFile}`) &&
        nativeManualSessionScript.includes(`Suggested completed candidate: ${manualCase.suggestedCandidateFile}`) &&
        nativeManualSessionScript.includes(`Candidate init: ${manualCase.initializationCommand}`) &&
        nativeManualSessionScript.includes(`Candidate readiness: ${manualCase.readinessCommand}`) &&
        nativeManualSessionScript.includes(`Candidate apply: ${manualCase.applyCommand}`),
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.some((line) =>
      line.includes("MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json"),
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.some((line) =>
      line.includes("Result-entry required evidence prompts: 54"),
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.some((line) =>
      line.includes("Result-entry missing capture artifacts: 222"),
    ) &&
    nativeManualSessionScriptReport.resultEntryCaseSummaries
      .slice(-3)
      .every((manualCase) =>
        nativeManualSessionScriptReport.planSummaryLines.some((line) => line.includes(`Case: ${manualCase.id}`)),
      ),
  "native manual session script plan must print phase examples with the result candidate placeholder, result-entry prompt counts, and case handoff",
);
assert(
  nativeManualSessionScriptReport.planSummaryLines.includes("Native/manual status: missing_native_manual_evidence") &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      "Recommended adb command: adb (resolved from bootstrapped Android SDK platform-tools PATH)",
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      `Current app source fingerprint (${manualPlanReport.appSourceFingerprint.algorithm}): ${manualPlanReport.appSourceFingerprint.value}`,
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      `App source fingerprint files: ${manualPlanReport.appSourceFingerprint.files.join(", ")}`,
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      `Device-readiness blockers: device_evidence=${nativeManualNextActionsReport.currentBlockers.deviceEvidenceStatus}, fixture_staging=${nativeManualNextActionsReport.currentBlockers.fixtureStagingStatus}, app_launch=${nativeManualNextActionsReport.currentBlockers.appLaunchPrepStatus}`,
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      `Native rerun gate: ${nativeManualNextActionsReport.recommendedSequence[0].rerunGate.status}`,
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      `Repeat blocked native attempts: ${String(nativeManualNextActionsReport.recommendedSequence[0].rerunGate.shouldRepeatBlockedNativeAttempts)}`,
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      `Native rerun gate reason: ${nativeManualNextActionsReport.recommendedSequence[0].rerunGate.reason}`,
    ) &&
    nativeManualNextActionsReport.recommendedSequence[0].rerunGate.acceptableNewSignals.every((signal) =>
      nativeManualSessionScriptReport.planSummaryLines.includes(`- ${signal}`),
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      `Session preflight gate: ${nativeManualNextActionsReport.recommendedSession.preflightCommand}`,
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      `Capture device-evidence gate: ${nativeManualCaptureCommandsReport.script.deviceEvidenceGate}`,
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      `Capture device-evidence ready check: ${nativeManualCaptureCommandsReport.script.deviceEvidenceReadyCheck}`,
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      "  NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes("Result-entry required evidence prompts: 54") &&
    nativeManualSessionScriptReport.planSummaryLines.includes("Result-entry required step prompts: 46") &&
    nativeManualSessionScriptReport.planSummaryLines.includes("Result-entry expected result prompts: 38") &&
    nativeManualSessionScriptReport.planSummaryLines.includes("Result-entry required outcome notes: 44") &&
    nativeManualSessionScriptReport.planSummaryLines.includes("Result-entry missing capture artifacts: 222") &&
    nativeManualSessionScriptReport.planSummaryLines.includes("Result-entry case handoff:") &&
    nativeManualSessionScriptReport.resultEntryCaseSummaries.every(
      (manualCase) =>
        nativeManualSessionScriptReport.planSummaryLines.includes(`  Case: ${manualCase.id}`) &&
        nativeManualSessionScriptReport.planSummaryLines.includes(`    Next capture: ${manualCase.nextCaptureCommand}`) &&
        nativeManualSessionScriptReport.planSummaryLines.includes(`    Notes template: ${manualCase.notesTemplate}`) &&
        nativeManualSessionScriptReport.planSummaryLines.includes(`    Canonical notes: ${manualCase.canonicalNotesFile}`) &&
        nativeManualSessionScriptReport.planSummaryLines.includes(
          `    Suggested completed candidate: ${manualCase.suggestedCandidateFile}`,
        ) &&
        nativeManualSessionScriptReport.planSummaryLines.includes(`    Candidate init: ${manualCase.initializationCommand}`) &&
        nativeManualSessionScriptReport.planSummaryLines.includes(`    Candidate readiness: ${manualCase.readinessCommand}`) &&
        nativeManualSessionScriptReport.planSummaryLines.includes(`    Candidate apply: ${manualCase.applyCommand}`),
    ) &&
    nativeManualSessionScriptReport.planSummaryLines.includes("Capture filters are passed through to the capture helper: CAPTURE_CASE_ID and CAPTURE_LABEL_FILTER.") &&
    nativeManualSessionScriptReport.planSummaryLines.includes("Capture provenance checklist:") &&
    nativeManualSessionScriptReport.planSummaryLines.includes(
      "6. Run native result readiness before apply; capture output alone is not completion evidence.",
    ),
  "native manual session script report must preserve full plan output lines for result candidate, result-entry prompt counts, and case handoff",
);
for (const checklistItem of nativeManualCaptureCommandsReport.script.captureProvenanceChecklist) {
  assert(
    nativeManualSessionScript.includes(checklistItem),
    `native manual session script plan must include capture provenance checklist item: ${checklistItem}`,
  );
}
assert(
  nativeManualSessionScriptReport.dryRunChecks
    .find((check) => check.name === "plan")
    ?.stdoutTail.some((line) => line.includes("capture output alone is not completion evidence")),
  "native manual session script plan dry-run must print capture provenance checklist guidance",
);
assert(
  nativeManualSessionScriptReport.dryRunChecks
    .find((check) => check.name === "capture-dry-run")
    ?.stdoutTail.some((line) => line.includes(`Matched command count: ${nativeManualCaptureCommandsReport.commandCount}`)),
  "native manual session script capture dry-run must delegate to capture helper",
);
assert(
  nativeManualSessionScriptReport.dryRunChecks
    .find((check) => check.name === "capture-preflight-gated-dry-run")
    ?.stdoutTail.some((line) => line.includes("[dry-run] RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1")),
  "native manual session script capture preflight must stay session-gated by default",
);
assert(
  nativeManualSessionScriptReport.dryRunChecks
    .find((check) => check.name === "capture-interactive-gated-dry-run")
    ?.stdoutTail.some((line) => line.includes("[dry-run] RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1")),
  "native manual session script capture interactive must stay session-gated by default",
);
assert(
  nativeManualSessionScriptReport.dryRunChecks
    .find((check) => check.name === "finalize-dry-run")
    ?.stdoutTail.some((line) => line.includes("[dry-run] npm run test:native-manual-result-entry-checklist")) &&
    nativeManualSessionScriptReport.dryRunChecks
      .find((check) => check.name === "finalize-dry-run")
      ?.stdoutTail.some((line) => line.includes("[dry-run] MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-readiness")) &&
    nativeManualSessionScriptReport.dryRunChecks
      .find((check) => check.name === "finalize-dry-run")
      ?.stdoutTail.some((line) => line.includes("[dry-run] MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply")),
  "native manual session script finalize dry-run must refresh the result-entry checklist and keep result candidate path explicit",
);
assert(
  nativeManualSessionScriptReport.dryRunChecks
    .find((check) => check.name === "finalize-missing-candidate")
    ?.stderrTail.some((line) => line.includes("Set MANUAL_NATIVE_RESULTS_PATH")),
  "native manual session script finalize execution must require a candidate path",
);
assert(
  nativeManualSessionScriptReport.dryRunChecks
    .find((check) => check.name === "all-dry-run")
    ?.stdoutTail.some((line) => line.includes("[dry-run] RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1")) &&
    nativeManualSessionScriptReport.dryRunChecks
      .find((check) => check.name === "all-dry-run")
      ?.stdoutTail.some((line) => line.includes("[dry-run] npm run test:native-manual-result-entry-checklist")) &&
    nativeManualSessionScriptReport.dryRunChecks
      .find((check) => check.name === "all-dry-run")
      ?.stdoutTail.some((line) => line.includes("[dry-run] MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply")),
  "native manual session script all dry-run must show capture, result-entry checklist, and finalization commands without execution",
);
assert(
  nativeManualSessionScriptReport.dryRunChecks
    .find((check) => check.name === "all-missing-finalize-confirmation")
    ?.stderrTail.some((line) => line.includes("RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1")),
  "native manual session script all execution must require explicit finalization confirmation",
);
assert(
  nativeManualSessionScriptReport.dryRunChecks
    .find((check) => check.name === "unknown-phase")
    ?.stderrTail.some((line) => line.includes("Unknown NATIVE_SESSION_PHASE")),
  "native manual session script unknown phase check must reject invalid phases",
);
assert.deepEqual(
  nativeManualSessionScriptReport.parserNegativeChecks.map((check) => check.name),
  ["unsupported-command", "duplicate-env-assignment", "invalid-session-gate", "invalid-finalize-gate"],
  "native manual session parser negative checks changed unexpectedly",
);
assert(
  nativeManualSessionScriptReport.parserNegativeChecks
    .find((check) => check.name === "unsupported-command")
    ?.stderrTail.some((line) => line.includes("Unsupported session command body")),
  "native manual session parser must reject unsupported command bodies",
);
assert(
  nativeManualSessionScriptReport.parserNegativeChecks
    .find((check) => check.name === "duplicate-env-assignment")
    ?.stderrTail.some((line) => line.includes("Session command env assignment is duplicated")),
  "native manual session parser must reject duplicate env assignments",
);
assert(
  nativeManualSessionScriptReport.parserNegativeChecks
    .find((check) => check.name === "invalid-session-gate")
    ?.stderrTail.some((line) =>
      line.includes("Native/manual session gate must be unset, 0, or 1: RUN_NATIVE_SESSION=true"),
    ),
  "native manual session parser must reject malformed RUN_NATIVE_SESSION gates",
);
assert(
  nativeManualSessionScriptReport.parserNegativeChecks
    .find((check) => check.name === "invalid-finalize-gate")
    ?.stderrTail.some((line) =>
      line.includes("Native/manual session gate must be unset, 0, or 1: RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=true"),
    ),
  "native manual session parser must reject malformed finalization gates",
);
for (const check of nativeManualSessionScriptReport.parserNegativeChecks) {
  assert.notEqual(check.exitCode, 0, `native manual session parser negative check must fail: ${check.name}`);
}
assert(
  nativeManualSessionScript.includes("RUN_NATIVE_SESSION:-0") &&
    nativeManualSessionScript.includes("NATIVE_SESSION_PHASE") &&
    nativeManualSessionScript.includes("validate_session_gates") &&
    nativeManualSessionScript.includes("validate_optional_session_gate RUN_NATIVE_SESSION") &&
    nativeManualSessionScript.includes("validate_optional_session_gate RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE") &&
    nativeManualSessionScript.includes("Native/manual session gate must be unset, 0, or 1") &&
    nativeManualSessionScript.includes('ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-/data00/home/liucaiyu/Android/Sdk}"') &&
    nativeManualSessionScript.includes('ANDROID_HOME="${ANDROID_HOME:-$ANDROID_SDK_ROOT}"') &&
    nativeManualSessionScript.includes('export PATH="$ANDROID_SDK_ROOT/platform-tools:${PATH:-}"') &&
    nativeManualSessionScript.includes("Recommended adb command: adb (resolved from bootstrapped Android SDK platform-tools PATH)") &&
    nativeManualSessionScript.includes(
      `Current app source fingerprint (${manualPlanReport.appSourceFingerprint.algorithm}): ${manualPlanReport.appSourceFingerprint.value}`,
    ) &&
    nativeManualSessionScript.includes(`App source fingerprint files: ${manualPlanReport.appSourceFingerprint.files.join(", ")}`) &&
    nativeManualSessionScript.includes(
      `Device-readiness blockers: device_evidence=${nativeManualNextActionsReport.currentBlockers.deviceEvidenceStatus}, fixture_staging=${nativeManualNextActionsReport.currentBlockers.fixtureStagingStatus}, app_launch=${nativeManualNextActionsReport.currentBlockers.appLaunchPrepStatus}`,
    ) &&
    nativeManualSessionScript.includes(`Session preflight gate: ${nativeManualNextActionsReport.recommendedSession.preflightCommand}`) &&
    nativeManualSessionScript.includes(`Capture device-evidence gate: ${nativeManualCaptureCommandsReport.script.deviceEvidenceGate}`) &&
    nativeManualSessionScript.includes(
      `Capture device-evidence ready check: ${nativeManualCaptureCommandsReport.script.deviceEvidenceReadyCheck}`,
    ) &&
    nativeManualSessionScript.includes("run_command") &&
    nativeManualSessionScript.includes("run_parsed_command") &&
    nativeManualSessionScript.includes("allowed_session_env_name") &&
    nativeManualSessionScript.includes("parse_session_env_assignment") &&
    nativeManualSessionScript.includes('env "${env_args[@]}" npm run') &&
    !nativeManualSessionScript.includes('bash -lc "$command"') &&
    nativeManualSessionScript.includes("manual-native-results.json") &&
    nativeManualSessionScript.includes("npm run test:native-manual-result-entry-checklist") &&
    nativeManualSessionScript.includes("docs/test-cases/native-manual-result-entry-checklist.md") &&
    nativeManualSessionScript.includes("docs/test-cases/native-manual-result-entry-checklist-report.json") &&
    nativeManualSessionScript.includes("Result-entry required evidence prompts") &&
    nativeManualSessionScript.includes("Result-entry required outcome notes") &&
    nativeManualSessionScript.includes("Result-entry missing capture artifacts") &&
    nativeManualSessionScript.includes("must not be treated as completion evidence") &&
    nativeManualSessionScript.includes(nativeManualCaptureCommandsReport.script.file) &&
    nativeManualSessionScript.includes("run_candidate_command") &&
    nativeManualSessionScript.includes("require_finalization_candidate") &&
    nativeManualSessionScript.includes("require_all_phase_finalization_confirmation") &&
    nativeManualSessionScript.includes("RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE") &&
    nativeManualSessionScript.includes("MANUAL_NATIVE_RESULTS_PATH=<candidate>") &&
    nativeManualSessionScript.includes(
      "NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json",
    ) &&
    nativeManualSessionScript.includes(
      "NATIVE_SESSION_PHASE=all RUN_NATIVE_SESSION=1 RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json",
    ) &&
    nativeManualSessionScript.includes("run_command 'RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1") &&
    nativeManualSessionScript.includes("run_command 'RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1") &&
    nativeManualSessionScript.includes("run_command 'RUN_NATIVE_CAPTURE_COMMANDS=1 bash") &&
    /require_finalization_candidate/.test(nativeManualSessionFinalizeFunction) &&
    /run_candidate_command 'npm run test:native-result-readiness'/.test(nativeManualSessionFinalizeFunction) &&
    /run_candidate_command 'npm run test:native-result-apply'/.test(nativeManualSessionFinalizeFunction) &&
    /require_all_phase_finalization_confirmation/.test(nativeManualSessionAllPhase) &&
    /run_prepare[\s\S]*run_command 'npm run test:native-manual-session-preflight'[\s\S]*run_capture_interactive/.test(
      nativeManualSessionAllPhase,
    ) &&
    /run_capture_interactive/.test(nativeManualSessionAllPhase) &&
    /run_finalize/.test(nativeManualSessionAllPhase),
  "native manual session script must be phase-gated, delegate capture, and keep completion boundary explicit",
);
for (const command of nativeManualNextActionsReport.recommendedSequence[1].commands) {
  assert(nativeManualSessionScript.includes(command), `native manual session script is missing prepare command: ${command}`);
}
for (const command of nativeManualNextActionsReport.recommendedSequence[3].finalizationCommands) {
  const candidatePrefix = "MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json ";
  const expectedCommand = command.startsWith(candidatePrefix) ? command.slice(candidatePrefix.length) : command;
  assert(nativeManualSessionScript.includes(expectedCommand), `native manual session script is missing finalization command: ${expectedCommand}`);
}
assert.deepEqual(
  nativeManualSessionScriptReport.assertions,
  [...expectedNativeManualSessionScriptAssertions],
  "native manual session script assertion list changed unexpectedly",
);
assert(
  /does not execute adb-backed preparation/.test(nativeManualSessionScriptReport.limitation) &&
    /does not execute.*capture/.test(nativeManualSessionScriptReport.limitation) &&
    /does not execute.*result application/.test(nativeManualSessionScriptReport.limitation) &&
    /must not be treated as completion evidence/.test(nativeManualSessionScriptReport.limitation),
  "native manual session script limitation must keep execution and completion boundaries explicit",
);
assertSourceSnapshotsCurrent(
  "native manual session preflight report",
  nativeManualSessionPreflightReport.sourceSnapshots,
  expectedNativeManualSessionPreflightSourceSnapshotFiles,
);
assert.equal(nativeManualSessionPreflightReport.passed, true, "native manual session preflight report must pass");
assert.equal(
  nativeManualSessionPreflightReport.status,
  "blocked_no_adb_device",
  "native manual session preflight must preserve current no-device blocker",
);
assert(
  nativeDeviceEvidenceReport.status === "blocked" || nativeDeviceEvidenceReport.status === "evidence_collected",
  "native manual session preflight depends on the current native device evidence status schema",
);
if (nativeDeviceEvidenceReport.status === "evidence_collected") {
  assert.equal(
    nativeDeviceEvidenceReport.assessment.deviceEvidenceReady,
    true,
    "native device evidence_collected status must mean device evidence is ready for session preflight",
  );
}
assert.equal(nativeManualSessionPreflightReport.adb.onlineDeviceCount, 0, "native manual session preflight must record no online adb devices");
assert.equal(nativeManualSessionPreflightReport.adb.reportCountsAligned, true, "native manual session preflight adb count must match dependency reports");
assert.deepEqual(
  {
    command: nativeManualSessionPreflightReport.adb.command,
    pathPrefix: nativeManualSessionPreflightReport.adb.pathPrefix,
    usesBootstrappedPath: nativeManualSessionPreflightReport.adb.usesBootstrappedPath,
    exitCode: nativeManualSessionPreflightReport.adb.exitCode,
    signal: nativeManualSessionPreflightReport.adb.signal,
    stderrTail: nativeManualSessionPreflightReport.adb.stderrTail,
  },
  {
    command: "adb devices -l",
    pathPrefix: "/data00/home/liucaiyu/Android/Sdk/platform-tools",
    usesBootstrappedPath: true,
    exitCode: 0,
    signal: null,
    stderrTail: [],
  },
  "native manual session preflight adb device probe must use bootstrapped Android SDK PATH",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.gates,
  {
    sessionExecutionGate: nativeManualSessionScriptReport.script.executionGate,
    sessionPhaseVariable: nativeManualSessionScriptReport.script.phaseVariable,
    sessionPhases: nativeManualSessionScriptReport.script.phases,
    captureExecutionGate: nativeManualCaptureCommandsReport.script.executionGate,
    capturePreflightGate: nativeManualCaptureCommandsReport.script.executionPreflightOnlyGate,
    captureConfirmationGate: nativeManualCaptureCommandsReport.script.perCaptureConfirmationGate,
    captureDeviceEvidenceGate: nativeManualCaptureCommandsReport.script.deviceEvidenceGate,
    captureDeviceEvidenceReadyCheck: nativeManualCaptureCommandsReport.script.deviceEvidenceReadyCheck,
  },
  "native manual session preflight gates must mirror session and capture helper reports",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.androidSdkPathBootstrap,
  {
    sessionHelper: nativeManualSessionScriptReport.script.androidSdkPathBootstrap,
    captureHelper: nativeManualCaptureCommandsReport.script.androidSdkPathBootstrap,
    sessionShellContainsBootstrap: true,
    captureShellContainsBootstrap: true,
    bootstrappedAdbVersionProbe: nativeManualSessionPreflightReport.androidSdkPathBootstrap.bootstrappedAdbVersionProbe,
  },
  "native manual session preflight must expose Android SDK PATH bootstrap readiness for session and capture helpers",
);
assert.deepEqual(
  {
    command: nativeManualSessionPreflightReport.androidSdkPathBootstrap.bootstrappedAdbVersionProbe.command,
    pathPrefix: nativeManualSessionPreflightReport.androidSdkPathBootstrap.bootstrappedAdbVersionProbe.pathPrefix,
    exitCode: nativeManualSessionPreflightReport.androidSdkPathBootstrap.bootstrappedAdbVersionProbe.exitCode,
    signal: nativeManualSessionPreflightReport.androidSdkPathBootstrap.bootstrappedAdbVersionProbe.signal,
    runnable: nativeManualSessionPreflightReport.androidSdkPathBootstrap.bootstrappedAdbVersionProbe.runnable,
  },
  {
    command: "adb version",
    pathPrefix: "/data00/home/liucaiyu/Android/Sdk/platform-tools",
    exitCode: 0,
    signal: null,
    runnable: true,
  },
  "native manual session preflight must verify adb is runnable after Android SDK PATH bootstrap",
);
assert(
  nativeManualSessionPreflightReport.androidSdkPathBootstrap.bootstrappedAdbVersionProbe.stdoutTail.some((line) =>
    /Android Debug Bridge version/.test(line),
  ),
  "native manual session preflight bootstrapped adb probe must include adb version output",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.androidSdkPathBootstrap.bootstrappedAdbVersionProbe.stderrTail,
  [],
  "native manual session preflight bootstrapped adb probe must not emit stderr",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.appSourceFingerprint,
  {
    ...manualPlanReport.appSourceFingerprint,
    sourceReport: "docs/test-cases/manual-native-plan-report.json",
    sessionScriptMatchesManualPlan: true,
    directBuildApkMatchesManualPlan: true,
    appLaunchPrepApkMatchesManualPlan: true,
    deviceEvidenceMatchesManualPlan: true,
  },
  "native manual session preflight must expose the current app source fingerprint gate",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native manual session preflight must expose the current manual plan report gate",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.sessionCommands,
  nativeManualNextActionsReport.recommendedSession,
  "native manual session preflight session commands must mirror next-actions report",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.sessionCommands.commands.map(({ phase, command, requiresConnectedDevice }) => ({
    phase,
    command,
    requiresConnectedDevice,
  })),
  [...expectedNativeManualSessionCommandSummaries],
  "native manual session preflight session commands must preserve the expected connected-device phases",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.sessionCommands.recommendedConnectedDeviceSequence,
  [
    "npm run test:native-manual-session-script",
    "npm run test:native-manual-session-preflight",
    "NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "npm run test:native-manual-session-preflight",
    "NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "npm run test:native-manual-result-entry-checklist",
    "NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
  ],
  "native manual session preflight must expose the phase-by-phase connected-device sequence",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.sessionCommands.resultEntryChecklist,
  nativeManualNextActionsReport.recommendedSession.resultEntryChecklist,
  "native manual session preflight must expose result-entry checklist artifacts from next-actions",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.resultEntrySummary,
  nativeManualSessionScriptReport.resultEntrySummary,
  "native manual session preflight result-entry summary must mirror the session script report",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.resultEntryCompletionBoundary,
  nativeManualSessionScriptReport.resultEntryCompletionBoundary,
  "native manual session preflight result-entry completion boundary must mirror the session script report",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.resultEntrySummary,
  {
    status: nativeManualResultEntryChecklistReport.status,
    caseCount: nativeManualResultEntryChecklistReport.summary.caseCount,
    pendingSkeletonCaseCount: nativeManualResultEntryChecklistReport.summary.pendingSkeletonCaseCount,
    blockedResultEntryCaseCount: nativeManualResultEntryChecklistReport.summary.blockedResultEntryCaseCount,
    requiredFieldCount: nativeManualResultEntryChecklistReport.summary.requiredFieldCount,
    requiredEvidencePromptCount: nativeManualResultEntryChecklistReport.summary.requiredEvidencePromptCount,
    requiredStepPromptCount: nativeManualResultEntryChecklistReport.summary.requiredStepPromptCount,
    expectedResultPromptCount: nativeManualResultEntryChecklistReport.summary.expectedResultPromptCount,
    requiredOutcomeNoteCount: nativeManualResultEntryChecklistReport.summary.requiredOutcomeNoteCount,
    completionBlockerReferenceCount: nativeManualResultEntryChecklistReport.summary.completionBlockerReferenceCount,
    evidenceToListCount: nativeManualResultEntryChecklistReport.summary.evidenceToListCount,
    queueArtifactEvidenceCount: nativeManualResultEntryChecklistReport.summary.queueArtifactEvidenceCount,
    captureManifestReadyCommandCount: nativeManualResultEntryChecklistReport.summary.captureManifestReadyCommandCount,
    captureManifestMissingArtifactCount: nativeManualResultEntryChecklistReport.summary.captureManifestMissingArtifactCount,
    defaultCandidateExists: nativeManualResultEntryChecklistReport.summary.defaultCandidateExists,
  },
  "native manual session preflight result-entry summary must mirror the result-entry checklist report",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native manual session preflight result-entry completion boundary must mirror the result-entry checklist report",
);
assert.equal(
  nativeManualSessionPreflightReport.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native manual session preflight must not treat result-entry checklist as completion evidence",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.resultCandidateSafety,
  {
    skeleton: {
      path: "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
      exists: true,
      bytes: statSync(path.join(process.cwd(), "docs/test-cases/manual-native-results.completed-candidate.skeleton.json")).size,
      sha256: sha256File("docs/test-cases/manual-native-results.completed-candidate.skeleton.json"),
      status: "template_only",
    },
    defaultCandidate: {
      path: "docs/test-cases/manual-native-results.completed-candidate.json",
      existsInCleanStateReport: false,
      existsNow: false,
      mustRemainAbsentBeforeRealExecution: true,
    },
    commands: {
      initCommand:
        "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init",
      readinessCommand: "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-readiness",
      applyCommand: "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply",
    },
    candidateCheckStatus: "blocked_missing_evidence_files",
    candidateCheckBlockedReason:
      "Default candidate init, readiness, and apply are blocked until every native/manual capture artifact exists and every canonical notes file is completed.",
    requiresRealNativeExecution: true,
    requiresSeparateCompletedCandidate: true,
    requiresReadinessBeforeApply: true,
    notCompletionEvidence: true,
  },
  "native manual session preflight must expose result candidate safety boundaries",
);
assert.equal(nativeManualSessionPreflightReport.inputs.apk.presentNow, true, "native manual session preflight must keep APK input available");
assert(nativeManualSessionPreflightReport.inputs.apk.bytesNow > 0, "native manual session preflight APK input must be non-empty");
assert.deepEqual(
  nativeManualSessionPreflightReport.inputs.apk.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native manual session preflight APK input fingerprint must match manual plan",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.inputs.apk.appLaunchPrepFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native manual session preflight app launch prep fingerprint must match manual plan",
);
assert.equal(
  nativeManualSessionPreflightReport.inputs.localFixtureCount,
  nativeFixtureStagingReport.localFixtures.length,
  "native manual session preflight fixture count must mirror fixture staging report",
);
assert(
  nativeManualSessionPreflightReport.inputs.localFixtures.every(
    (fixture) => fixture.presentNow && fixture.bytesNow > 0 && fixture.sha256Now === fixture.sha256InReport,
  ),
  "native manual session preflight fixture inputs must be present and match staging hashes",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.dependencyReports.nextActions,
  {
    status: nativeManualNextActionsReport.status,
    caseCount: nativeManualNextActionsReport.totals.caseCount,
    captureCommandCount: nativeManualNextActionsReport.totals.captureCommandCount,
    missingEvidence: nativeManualNextActionsReport.totals.missingEvidence,
    rerunGate: nativeManualNextActionsReport.recommendedSequence[0].rerunGate,
  },
  "native manual session preflight next-action summary must mirror next-actions report",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.rerunGate,
  nativeManualSessionPreflightReport.dependencyReports.nextActions.rerunGate,
  "native manual session preflight top-level rerun gate must mirror next-actions summary",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.dependencyReports.sessionScript,
  {
    file: nativeManualSessionScriptReport.script.file,
    sha256: nativeManualSessionScriptReport.script.sha256,
    lineCount: nativeManualSessionScriptReport.script.lineCount,
    defaultMode: nativeManualSessionScriptReport.script.defaultMode,
    androidSdkPathBootstrap: nativeManualSessionScriptReport.script.androidSdkPathBootstrap,
    recommendedAdbCommand: nativeManualSessionScriptReport.script.recommendedAdbCommand,
    recommendedAdbCommandSource: nativeManualSessionScriptReport.script.recommendedAdbCommandSource,
    appSourceFingerprint: nativeManualSessionScriptReport.script.appSourceFingerprint,
    prepareCommandCount: nativeManualSessionScriptReport.commandSummary.prepareCommandCount,
    captureCommandCount: nativeManualSessionScriptReport.commandSummary.captureCommandCount,
    finalizationCommandCount: nativeManualSessionScriptReport.commandSummary.finalizationCommandCount,
    rerunGate: nativeManualSessionScriptReport.deviceReadinessSummary.rerunGate,
    resultEntrySummary: nativeManualSessionScriptReport.resultEntrySummary,
    parserNegativeChecks: nativeManualSessionScriptReport.parserNegativeChecks.map((check) => ({
      name: check.name,
      exitCode: check.exitCode,
      stderrTail: check.stderrTail,
    })),
  },
  "native manual session preflight session summary must mirror session script report",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.rerunGate,
  nativeManualSessionPreflightReport.dependencyReports.sessionScript.rerunGate,
  "native manual session preflight top-level rerun gate must mirror session script summary",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual session preflight top-level rerun gate must mirror the canonical unblocker report",
);
assert.equal(
  nativeManualSessionPreflightReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual session preflight must preserve the blocked native rerun gate",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.dependencyReports.captureHelper,
  {
    file: nativeManualCaptureCommandsReport.script.file,
    defaultMode: nativeManualCaptureCommandsReport.script.defaultMode,
    androidSdkPathBootstrap: nativeManualCaptureCommandsReport.script.androidSdkPathBootstrap,
  },
  "native manual session preflight capture helper summary must mirror capture helper report",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.dependencyReports.deviceEvidence,
  {
    status: nativeDeviceEvidenceReport.status,
    deviceEvidenceReady: nativeDeviceEvidenceReport.assessment.deviceEvidenceReady,
    result: nativeDeviceEvidenceReport.assessment.result,
    appSourceFingerprint: nativeDeviceEvidenceReport.appSourceFingerprint,
  },
  "native manual session preflight device evidence summary must mirror device evidence report",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.dependencyReports.cleanState,
  {
    defaultCandidateExists: false,
    knownTempEntryCount: nativeManualCleanStateReport.knownTempEntries.length,
    residualTempEntryCount: nativeManualCleanStateReport.residualTempEntries.length,
    readyForApply: false,
    applied: false,
    topLevelTempEntries: [],
  },
  "native manual session preflight clean-state summary must keep result boundaries explicit",
);
assert.deepEqual(
  nativeManualSessionPreflightReport.assertions,
  [...expectedNativeManualSessionPreflightAssertions],
  "native manual session preflight assertion list changed unexpectedly",
);
assert.equal(
  nativeManualSessionPreflightReport.manualCasesStillRequired,
  true,
  "native manual session preflight must not replace manual cases",
);
assert(
  /does not execute preparation/.test(nativeManualSessionPreflightReport.limitation) &&
    /does not execute.*capture/.test(nativeManualSessionPreflightReport.limitation) &&
    /does not execute.*result application/.test(nativeManualSessionPreflightReport.limitation) &&
    /must not be treated as completion evidence/.test(nativeManualSessionPreflightReport.limitation),
  "native manual session preflight limitation must keep execution and completion boundaries explicit",
);
assertSourceSnapshotsCurrent(
  "native manual session preflight negative report",
  nativeManualSessionPreflightNegativeReport.sourceSnapshots,
  expectedNativeManualSessionPreflightNegativeSourceSnapshotFiles,
);
assert.equal(
  nativeManualSessionPreflightNegativeReport.passed,
  true,
  "native manual session preflight negative report must pass",
);
assert.equal(
  nativeManualSessionPreflightNegativeReport.caseCount,
  expectedNativeManualSessionPreflightNegativeCaseIds.length,
  "native manual session preflight negative case count changed unexpectedly",
);
assert.deepEqual(
  nativeManualSessionPreflightNegativeReport.cases.map((negativeCase) => negativeCase.id),
  [...expectedNativeManualSessionPreflightNegativeCaseIds],
  "native manual session preflight negative case ids changed unexpectedly",
);
assert(
  nativeManualSessionPreflightNegativeReport.cases.every(
    (negativeCase) =>
      negativeCase.passed === true &&
      negativeCase.exitCode !== 0 &&
      negativeCase.signal === null &&
      negativeCase.mutatedArtifact.startsWith("docs/test-cases/") &&
      negativeCase.expectedFailure.length > 0,
  ),
  "native manual session preflight negative cases must all reject unsafe inputs without signals",
);
assert.deepEqual(
  nativeManualSessionPreflightNegativeReport.restored,
  {
    sessionScript: true,
    sessionScriptReport: true,
    nextActionsReport: true,
    fixtureStagingReport: true,
    appLaunchPrepReport: true,
    deviceEvidenceReport: true,
    directBuildReport: true,
    cleanStateReport: true,
    manualPlanReport: true,
    defaultCandidateAbsent: true,
  },
  "native manual session preflight negative verifier must restore every mutated report and generated shell",
);
assert.deepEqual(
  nativeManualSessionPreflightNegativeReport.finalPreflight,
  {
    exitCode: 0,
    status: nativeManualSessionPreflightReport.status,
    manualCasesStillRequired: true,
  },
  "native manual session preflight negative verifier must refresh the normal no-device preflight report",
);
assert.deepEqual(
  nativeManualSessionPreflightNegativeReport.assertions,
  [...expectedNativeManualSessionPreflightNegativeAssertions],
  "native manual session preflight negative assertion list changed unexpectedly",
);
assert(
  /does not execute preparation/.test(nativeManualSessionPreflightNegativeReport.limitation) &&
    /does not execute.*capture/.test(nativeManualSessionPreflightNegativeReport.limitation) &&
    /does not execute.*result application/.test(nativeManualSessionPreflightNegativeReport.limitation) &&
    /must not be treated as completion evidence/.test(nativeManualSessionPreflightNegativeReport.limitation),
  "native manual session preflight negative limitation must keep execution and completion boundaries explicit",
);
assertSourceSnapshotsCurrent(
  "native manual execution queue negative report",
  nativeManualExecutionQueueNegativeReport.sourceSnapshots,
  expectedNativeManualExecutionQueueNegativeSourceSnapshotFiles,
);
assert.equal(nativeManualExecutionQueueNegativeReport.passed, true, "native manual execution queue negative report must pass");
assert(expectedNativeDeviceCaseIds.includes(nativeManualExecutionQueueNegativeReport.caseId as (typeof expectedNativeDeviceCaseIds)[number]), "native manual execution queue negative report case id must be a native/manual case");
assert(
  nativeManualExecutionQueueNegativeReport.command.includes(`CASE_ID=${nativeManualExecutionQueueNegativeReport.caseId}`) &&
    nativeManualExecutionQueueNegativeReport.command.includes(`CAPTURE_LABEL=${nativeManualExecutionQueueNegativeReport.captureLabel}`) &&
    nativeManualExecutionQueueNegativeReport.command.includes("npm run test:native-case-evidence"),
  "native manual execution queue negative report command must target the selected case and capture label",
);
assert(
  nativeManualExecutionQueueNegativeReport.emptyArtifact.startsWith("docs/test-cases/native-device-evidence/") &&
    nativeManualExecutionQueueNegativeReport.emptyArtifact.endsWith("-empty-artifact-status.txt"),
  "native manual execution queue negative report must use a scoped zero-byte artifact path",
);
assert(!fileExists(nativeManualExecutionQueueNegativeReport.emptyArtifact), "native manual execution queue negative report must remove its zero-byte fixture");
assert(
  nativeManualExecutionQueueNegativeReport.missingManifestArtifact.startsWith("docs/test-cases/native-device-evidence/") &&
    nativeManualExecutionQueueNegativeReport.missingManifestArtifact.endsWith("-ui-hierarchy-status.txt"),
  "native manual execution queue negative report must remove a scoped UI hierarchy status artifact for manifest failure coverage",
);
assert.equal(nativeManualExecutionQueueNegativeReport.queueRun.exitCode, 0, "native manual execution queue negative report must successfully regenerate the temporary queue");
assert.equal(
  nativeManualExecutionQueueNegativeReport.queueRun.signal,
  null,
  "native manual execution queue negative temporary queue run must exit without a signal",
);
assert(
  nativeManualExecutionQueueNegativeReport.queueRun.stdoutTail.some((line) => line.includes("test:native-manual-execution-queue")),
  "native manual execution queue negative report must record the queue verifier command stdout",
);
assert(
  nativeManualExecutionQueueNegativeReport.queueRun.stdoutTail.some((line) => /Native manual execution queue generated/.test(line)),
  "native manual execution queue negative report must record the successful temporary queue generation",
);
assert.deepEqual(
  nativeManualExecutionQueueNegativeReport.queueRun.stderrTail,
  [],
  "native manual execution queue negative temporary queue run must not write stderr",
);
assert.notEqual(
  nativeManualExecutionQueueNegativeReport.missingManifestRun.exitCode,
  0,
  "native manual execution queue negative report must prove incomplete capture manifests fail queue generation",
);
assert.equal(
  nativeManualExecutionQueueNegativeReport.missingManifestRun.exitCode,
  1,
  "native manual execution queue negative missing-manifest run must exit with code 1",
);
assert.equal(
  nativeManualExecutionQueueNegativeReport.missingManifestRun.signal,
  null,
  "native manual execution queue negative missing-manifest run must exit without a signal",
);
assert(
  nativeManualExecutionQueueNegativeReport.missingManifestRun.stdoutTail.some((line) =>
    line.includes("test:native-manual-execution-queue"),
  ),
  "native manual execution queue negative missing-manifest run must record the queue verifier command stdout",
);
assert(
  nativeManualExecutionQueueNegativeReport.missingManifestRun.stderrTail.some((line) =>
    /capture manifest must include (media, status, UI XML, and UI status artifacts|UI hierarchy status evidence)/.test(line),
  ),
  "native manual execution queue negative report must record the missing capture manifest completeness assertion",
);
assert(
  nativeManualExecutionQueueNegativeReport.missingManifestRun.stderrTail.some((line) => line.includes("Node.js")),
  "native manual execution queue negative missing-manifest run must record rejecting process stderr",
);
assert.deepEqual(
  nativeManualExecutionQueueNegativeReport.preservedReports,
  {
    queueReport: sha256File("docs/test-cases/native-manual-execution-queue-report.json"),
    queueChecklist: sha256File("docs/test-cases/native-manual-execution-queue.md"),
    candidateSkeleton: sha256File("docs/test-cases/manual-native-results.completed-candidate.skeleton.json"),
    draftReport: sha256File("docs/test-cases/native-manual-result-draft-report.json"),
    evidenceGapsReport: sha256File("docs/test-cases/native-manual-evidence-gaps-report.json"),
    handoffReport: sha256File("docs/test-cases/native-manual-handoff-report.json"),
  },
  "native manual execution queue negative report must prove temporary queue inputs and outputs were restored",
);
assert.deepEqual(
  nativeManualExecutionQueueNegativeReport.assertions,
  [...expectedNativeManualExecutionQueueNegativeAssertions],
  "native manual execution queue negative assertion list changed unexpectedly",
);
assert(
  /zero-byte capture artifacts are not accepted as present evidence/.test(nativeManualExecutionQueueNegativeReport.limitation) &&
    /incomplete capture manifests fail queue generation/.test(nativeManualExecutionQueueNegativeReport.limitation) &&
    /does not execute native picker/.test(nativeManualExecutionQueueNegativeReport.limitation),
  "native manual execution queue negative limitation must keep artifact and native-execution boundaries explicit",
);
assertSourceSnapshotsCurrent(
  "native manual result candidate init report",
  nativeManualResultCandidateInitReport.sourceSnapshots,
  expectedNativeManualResultCandidateInitSourceSnapshotFiles,
);
assert.equal(nativeManualResultCandidateInitReport.passed, true, "native manual result candidate init report must pass");
assert.deepEqual(
  nativeManualResultCandidateInitReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native manual result candidate init report must expose the current manual plan report gate",
);
assert.deepEqual(
  nativeManualResultCandidateInitReport.rerunGate,
  nativeManualExecutionQueueReport.rerunGate,
  "native manual result candidate init report rerun gate must mirror execution queue",
);
assert.deepEqual(
  nativeManualResultCandidateInitReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual result candidate init report rerun gate must mirror native unblocker",
);
assert.equal(
  nativeManualResultCandidateInitReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual result candidate init report must preserve the blocked native rerun gate",
);
assert.equal(
  nativeManualResultCandidateInitReport.skeleton,
  "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
  "native manual result candidate init skeleton path changed unexpectedly",
);
assert.equal(
  nativeManualResultCandidateInitReport.suggestedCandidate,
  "docs/test-cases/manual-native-results.completed-candidate.json",
  "native manual result candidate init suggested candidate changed unexpectedly",
);
assert.equal(
  nativeManualResultCandidateInitReport.defaultCandidateExists,
  false,
  "native manual result candidate init verifier must leave the suggested candidate absent",
);
assert.equal(
  nativeManualResultCandidateInitReport.defaultSuggestedCandidateBlocked,
  true,
  "native manual result candidate init verifier must block the default suggested candidate until capture artifacts and notes exist",
);
assert.equal(
  nativeManualResultCandidateInitReport.defaultSuggestedCandidateBlockedReport.candidate,
  "docs/test-cases/manual-native-results.completed-candidate.json",
  "native manual result candidate init default-target rejection candidate mismatch",
);
assert(
  /requires all native\/manual capture artifacts/.test(
    nativeManualResultCandidateInitReport.defaultSuggestedCandidateBlockedReport.rejectionReason,
  ),
  "native manual result candidate init default-target rejection must explain the capture-artifact gate",
);
assert.equal(
  nativeManualResultCandidateInitReport.overwriteRejected,
  true,
  "native manual result candidate init verifier must reject overwrite attempts",
);
assert.equal(
  nativeManualResultCandidateInitReport.symlinkRejected,
  true,
  "native manual result candidate init verifier must reject symlink targets",
);
assert.equal(
  nativeManualResultCandidateInitReport.directoryRejected,
  true,
  "native manual result candidate init verifier must reject directory targets",
);
assert.equal(
  nativeManualResultCandidateInitReport.createdTempCandidateSha256,
  sha256File(nativeManualResultCandidateInitReport.skeleton),
  "native manual result candidate init temp candidate hash must match the skeleton",
);
assert.deepEqual(
  nativeManualResultCandidateInitReport.disallowedTargetCases.map(({ id, candidate, exitCode }) => ({
    id,
    candidate,
    exitCode,
  })),
  [...expectedNativeManualResultCandidateInitDisallowedTargets],
  "native manual result candidate init verifier must cover every unsafe target path",
);
assert(
  nativeManualResultCandidateInitReport.disallowedTargetCases.every((testCase) => testCase.exitCode !== 0),
  "native manual result candidate init verifier must reject every unsafe target path",
);
for (const testCase of nativeManualResultCandidateInitReport.disallowedTargetCases) {
  assert.equal(testCase.exitCode, 1, `${testCase.id} candidate init unsafe target must exit with code 1`);
  assert.equal(testCase.signal, null, `${testCase.id} candidate init unsafe target must exit without a signal`);
  assert(
    testCase.stdoutTail.some((line) => line.includes("test:native-result-candidate-init")),
    `${testCase.id} candidate init unsafe target must record candidate-init command stdout`,
  );
  assert(
    testCase.stderrTail.some((line) => line.includes("Node.js")),
    `${testCase.id} candidate init unsafe target must record rejecting process stderr`,
  );
}
assert.equal(
  nativeManualResultCandidateInitReport.candidateSafety.skeletonOverallStatus,
  "pending",
  "native manual result candidate init safety summary must preserve pending skeleton status",
);
assert.equal(
  nativeManualResultCandidateInitReport.candidateSafety.skeletonRequiredCaseCount,
  expectedNativeDeviceCaseIds.length,
  "native manual result candidate init safety summary must preserve required native/manual case count",
);
assert.equal(
  nativeManualResultCandidateInitReport.candidateSafety.skeletonPendingCaseCount,
  expectedNativeDeviceCaseIds.length,
  "native manual result candidate init safety summary must keep all skeleton cases pending",
);
assert(
  nativeManualResultCandidateInitReport.candidateSafety.skeletonTodoCount > expectedNativeDeviceCaseIds.length,
  "native manual result candidate init safety summary must record unresolved TODO placeholders",
);
assert.deepEqual(
  {
    createdCandidateIsSkeletonCopy: nativeManualResultCandidateInitReport.candidateSafety.createdCandidateIsSkeletonCopy,
    requiresRealNativeExecution: nativeManualResultCandidateInitReport.candidateSafety.requiresRealNativeExecution,
    requiresTodoReplacement: nativeManualResultCandidateInitReport.candidateSafety.requiresTodoReplacement,
    requiresReadinessBeforeApply: nativeManualResultCandidateInitReport.candidateSafety.requiresReadinessBeforeApply,
    notCompletionEvidence: nativeManualResultCandidateInitReport.candidateSafety.notCompletionEvidence,
  },
  {
    createdCandidateIsSkeletonCopy: true,
    requiresRealNativeExecution: true,
    requiresTodoReplacement: true,
    requiresReadinessBeforeApply: true,
    notCompletionEvidence: true,
  },
  "native manual result candidate init safety flags must keep candidate initialization from becoming completion evidence",
);
assert(
  /Candidate skeleton only/.test(nativeManualResultCandidateInitReport.candidateSafety.skeletonCompletionClaim) &&
    /not execution evidence/.test(nativeManualResultCandidateInitReport.candidateSafety.skeletonCompletionClaim) &&
    /must not be applied as-is/.test(nativeManualResultCandidateInitReport.candidateSafety.skeletonCompletionClaim),
  "native manual result candidate init safety claim must reject skeleton-as-evidence use",
);
assert(
  nativeManualResultCandidateInitReport.commands.initCommand ===
    "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init" &&
    nativeManualResultCandidateInitReport.commands.readinessCommand ===
      "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness" &&
    nativeManualResultCandidateInitReport.commands.applyCommand ===
      "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply",
  "native manual result candidate init report must expose init, readiness, and apply commands",
);
assert(
  /copies the pending TODO skeleton/.test(nativeManualResultCandidateInitReport.limitation) &&
    /refuses the explicit default suggested candidate until native\/manual capture artifacts and canonical notes exist/.test(
      nativeManualResultCandidateInitReport.limitation,
    ) &&
    /refuses to overwrite/.test(nativeManualResultCandidateInitReport.limitation) &&
    /symlinks, or directories/.test(nativeManualResultCandidateInitReport.limitation) &&
    /leaves the real suggested completed-candidate file absent/.test(nativeManualResultCandidateInitReport.limitation) &&
    /after real native\/manual capture artifacts and notes exist/.test(nativeManualResultCandidateInitReport.limitation),
  "native manual result candidate init limitation must keep safe initialization boundaries explicit",
);
assertSourceSnapshotsCurrent(
  "native manual result readiness report",
  nativeManualResultReadinessReport.sourceSnapshots,
  expectedNativeManualResultReadinessSourceSnapshotFiles,
);
assert.equal(nativeManualResultReadinessReport.passed, true, "native manual result readiness report must pass without a candidate");
assert.equal(
  nativeManualResultReadinessReport.status,
  "not_requested",
  "native manual result readiness report must stay no-op without a candidate",
);
assert.equal(nativeManualResultReadinessReport.readyForApply, false, "native manual result readiness must not be ready without a candidate");
assert.equal(nativeManualResultReadinessReport.candidate, null, "native manual result readiness no-op report must not have a candidate");
assert.equal(
  nativeManualResultReadinessReport.target,
  "docs/test-cases/manual-native-results.json",
  "native manual result readiness target changed unexpectedly",
);
assert.deepEqual(
  nativeManualResultReadinessReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native manual result readiness must expose the current manual plan report gate",
);
assert.deepEqual(
  nativeManualResultReadinessReport.rerunGate,
  nativeManualExecutionQueueReport.rerunGate,
  "native manual result readiness report rerun gate must mirror execution queue",
);
assert.deepEqual(
  nativeManualResultReadinessReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual result readiness report rerun gate must mirror native unblocker",
);
assert.equal(
  nativeManualResultReadinessReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual result readiness report must preserve the blocked native rerun gate",
);
assert.equal(
  nativeManualResultReadinessReport.queue.status,
  nativeManualExecutionQueueReport.status,
  "native manual result readiness queue status must match execution queue",
);
assert.deepEqual(
  {
    caseCount: nativeManualResultReadinessReport.queue.caseCount,
    missingEvidence: nativeManualResultReadinessReport.queue.missingEvidence,
    missingRequiredEvidence: nativeManualResultReadinessReport.queue.missingRequiredEvidence,
    missingRequiredSteps: nativeManualResultReadinessReport.queue.missingRequiredSteps,
    missingExpectedResults: nativeManualResultReadinessReport.queue.missingExpectedResults,
    missingRequiredOutcomeNotes: nativeManualResultReadinessReport.queue.missingRequiredOutcomeNotes,
    captureCommandCount: nativeManualResultReadinessReport.queue.captureCommandCount,
    nextActionCount: nativeManualResultReadinessReport.queue.nextActionCount,
    captureManifestReadyCommandCount: nativeManualResultReadinessReport.queue.captureManifestReadyCommandCount,
    captureManifestNotReadyCommandCount: nativeManualResultReadinessReport.queue.captureManifestNotReadyCommandCount,
    captureManifestExpectedArtifactCount: nativeManualResultReadinessReport.queue.captureManifestExpectedArtifactCount,
    captureManifestPresentArtifactCount: nativeManualResultReadinessReport.queue.captureManifestPresentArtifactCount,
    captureManifestMissingArtifactCount: nativeManualResultReadinessReport.queue.captureManifestMissingArtifactCount,
  },
  {
    caseCount: expectedNativeManualExecutionQueueTotals.caseCount,
    missingEvidence: expectedNativeManualExecutionQueueTotals.missingEvidence,
    missingRequiredEvidence: expectedNativeManualExecutionQueueTotals.missingRequiredEvidence,
    missingRequiredSteps: expectedNativeManualExecutionQueueTotals.missingRequiredSteps,
    missingExpectedResults: expectedNativeManualExecutionQueueTotals.missingExpectedResults,
    missingRequiredOutcomeNotes: expectedNativeManualExecutionQueueTotals.missingRequiredOutcomeNotes,
    captureCommandCount: expectedNativeManualExecutionQueueTotals.captureCommandCount,
    nextActionCount: expectedNativeManualExecutionQueueTotals.nextActionCount,
    captureManifestReadyCommandCount: expectedNativeManualExecutionQueueTotals.captureManifestReadyCommandCount,
    captureManifestNotReadyCommandCount: expectedNativeManualExecutionQueueTotals.captureManifestNotReadyCommandCount,
    captureManifestExpectedArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestExpectedArtifactCount,
    captureManifestPresentArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestPresentArtifactCount,
    captureManifestMissingArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestMissingArtifactCount,
  },
  "native manual result readiness queue matrix changed unexpectedly",
);
assert.equal(
  nativeManualResultReadinessReport.queue.caseCount,
  nativeManualExecutionQueueReport.totals.caseCount,
  "native manual result readiness queue case count mismatch",
);
assert.equal(
  nativeManualResultReadinessReport.queue.missingEvidence,
  nativeManualExecutionQueueReport.totals.missingEvidence,
  "native manual result readiness missing evidence must match execution queue",
);
assert.equal(
  nativeManualResultReadinessReport.queue.missingRequiredEvidence,
  nativeManualExecutionQueueReport.totals.missingRequiredEvidence,
  "native manual result readiness missing E prompts must match execution queue",
);
assert.equal(
  nativeManualResultReadinessReport.queue.missingRequiredSteps,
  nativeManualExecutionQueueReport.totals.missingRequiredSteps,
  "native manual result readiness missing S prompts must match execution queue",
);
assert.equal(
  nativeManualResultReadinessReport.queue.missingExpectedResults,
  nativeManualExecutionQueueReport.totals.missingExpectedResults,
  "native manual result readiness missing R prompts must match execution queue",
);
assert.equal(
  nativeManualResultReadinessReport.queue.missingRequiredOutcomeNotes,
  nativeManualExecutionQueueReport.totals.missingRequiredOutcomeNotes,
  "native manual result readiness missing Q prompts must match execution queue",
);
assert.equal(
  nativeManualResultReadinessReport.queue.captureCommandCount,
  nativeManualExecutionQueueReport.totals.captureCommandCount,
  "native manual result readiness capture command count mismatch",
);
assert.equal(
  nativeManualResultReadinessReport.queue.nextActionCount,
  nativeManualExecutionQueueReport.totals.nextActionCount,
  "native manual result readiness next action count mismatch",
);
assert.equal(
  nativeManualResultReadinessReport.queue.captureManifestReadyCommandCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount,
  "native manual result readiness capture manifest ready command count mismatch",
);
assert.equal(
  nativeManualResultReadinessReport.queue.captureManifestNotReadyCommandCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.notReadyCommandCount,
  "native manual result readiness capture manifest not-ready command count mismatch",
);
assert.equal(
  nativeManualResultReadinessReport.queue.captureManifestExpectedArtifactCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.expectedArtifactCount,
  "native manual result readiness capture manifest expected artifact count mismatch",
);
assert.equal(
  nativeManualResultReadinessReport.queue.captureManifestPresentArtifactCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.presentArtifactCount,
  "native manual result readiness capture manifest present artifact count mismatch",
);
assert.equal(
  nativeManualResultReadinessReport.queue.captureManifestMissingArtifactCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
  "native manual result readiness capture manifest missing artifact count mismatch",
);
assert.equal(
  nativeManualResultReadinessReport.queue.queueCaptureManifestComplete,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.allCommandsReady &&
    nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount === 0,
  "native manual result readiness capture manifest completeness mismatch",
);
const nativeManualExpectedCaptureArtifacts = Array.from(
  new Set(
    Object.values(nativeManualExecutionQueueReport.captureEvidenceManifest).flatMap((entries) =>
      entries.flatMap((entry) => entry.expectedArtifacts),
    ),
  ),
);
const nativeManualCurrentMissingCaptureArtifacts = nativeManualExpectedCaptureArtifacts.filter((artifactPath) => !fileExists(artifactPath) || !fileIsRegularFile(artifactPath) || !fileHasContent(artifactPath));
assert.equal(
  nativeManualResultReadinessReport.queue.currentCaptureArtifactCount,
  nativeManualExpectedCaptureArtifacts.length,
  "native manual result readiness current capture artifact count mismatch",
);
assert.equal(
  nativeManualResultReadinessReport.queue.currentMissingCaptureArtifactCount,
  nativeManualCurrentMissingCaptureArtifacts.length,
  "native manual result readiness current missing capture artifact count mismatch",
);
assert.deepEqual(
  nativeManualResultReadinessReport.queue.currentMissingCaptureArtifacts,
  nativeManualCurrentMissingCaptureArtifacts,
  "native manual result readiness current missing capture artifact list mismatch",
);
assert.equal(
  nativeManualResultReadinessReport.queue.queueCurrentCaptureArtifactsComplete,
  nativeManualCurrentMissingCaptureArtifacts.length === 0,
  "native manual result readiness current capture artifact completeness mismatch",
);
assert.equal(
  nativeManualResultReadinessReport.queue.queueEvidenceComplete,
  nativeManualExecutionQueueReport.totals.missingEvidence === 0 &&
    nativeManualResultReadinessReport.queue.blockedCases.length === 0 &&
    nativeManualResultReadinessReport.queue.queueCaptureManifestComplete &&
    nativeManualResultReadinessReport.queue.queueCurrentCaptureArtifactsComplete,
  "native manual result readiness queue completeness must require evidence counts, capture manifest readiness, and current artifact files",
);
assert.deepEqual(
  nativeManualResultReadinessReport.queue.blockedCases.map((blockedCase) => blockedCase.id),
  [...expectedNativeDeviceCaseIds],
  "native manual result readiness must list blocked queue cases",
);
assert.deepEqual(
  nativeManualResultReadinessReport.queue.blockedCases,
  nativeManualExecutionQueueReport.caseQueue.map((queueCase) => ({
    id: queueCase.id,
    missingEvidenceCount: queueCase.missingEvidenceCount,
    missingRequiredEvidenceCount: queueCase.missingRequiredEvidenceCount,
    missingRequiredStepCount: queueCase.missingRequiredStepCount,
    missingExpectedResultCount: queueCase.missingExpectedResultCount,
    missingRequiredOutcomeNoteCount: queueCase.missingRequiredOutcomeNoteCount,
    readyForResultEntry: queueCase.readyForResultEntry,
  })),
  "native manual result readiness blocked queue cases must preserve E/S/R/Q prompt counts",
);
assert.equal(
  nativeManualResultReadinessReport.queue.manualCasesStillRequired,
  true,
  "native manual result readiness must keep manual cases required",
);
assert.deepEqual(
  nativeManualResultReadinessReport.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native manual result readiness boundary must match the shared result-entry checklist boundary",
);
assert.equal(
  nativeManualResultReadinessReport.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native manual result readiness boundary must not claim completion evidence",
);
assert.equal(
  nativeManualResultReadinessReport.candidateChecks.queueEvidenceComplete,
  false,
  "native manual result readiness candidate checks must reflect incomplete queue evidence",
);
assert.equal(
  nativeManualResultReadinessReport.candidateChecks.queueCaptureManifestComplete,
  false,
  "native manual result readiness candidate checks must reflect incomplete capture manifest",
);
assert.equal(
  nativeManualResultReadinessReport.candidateChecks.queueCurrentCaptureArtifactsComplete,
  false,
  "native manual result readiness candidate checks must reflect missing current capture artifact files",
);
assert.equal(
  nativeManualResultReadinessReport.candidateChecks.passedEvidenceCoversExecutionQueue,
  null,
  "native manual result readiness no-op candidate checks must not claim passed evidence coverage without a candidate",
);
assert.equal(
  nativeManualResultReadinessReport.candidateChecks.manualPlanReportAppSourceFingerprintCurrent,
  true,
  "native manual result readiness must verify the manual plan report app source fingerprint before trusting it",
);
assert.equal(
  nativeManualResultReadinessReport.candidateChecks.manualPlanReportSourceSnapshotsCurrent,
  true,
  "native manual result readiness must verify manual plan report source snapshots before trusting it",
);
assert(
  nativeManualResultReadinessReport.commands.readinessCommand.includes("MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-readiness") &&
    nativeManualResultReadinessReport.commands.validationCommand.includes("MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:manual-plan") &&
    nativeManualResultReadinessReport.commands.applyCommand.includes("MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply"),
  "native manual result readiness report must expose readiness, validation, and apply commands",
);
assert(
  /read-only verifier/.test(nativeManualResultReadinessReport.limitation) &&
    /does not execute native picker/.test(nativeManualResultReadinessReport.limitation) &&
    /current filesystem checks/.test(nativeManualResultReadinessReport.limitation) &&
    /does not edit manual-native-results\.json/.test(nativeManualResultReadinessReport.limitation) &&
    /must not be treated as completion evidence/.test(nativeManualResultReadinessReport.limitation),
  "native manual result readiness limitation must keep result-entry boundary explicit",
);
assertSourceSnapshotsCurrent(
  "native manual result readiness negative report",
  nativeManualResultReadinessNegativeReport.sourceSnapshots,
  expectedNativeManualResultReadinessNegativeSourceSnapshotFiles,
);
assert.equal(nativeManualResultReadinessNegativeReport.passed, true, "native manual result readiness negative report must pass");
assert.deepEqual(
  nativeManualResultReadinessNegativeReport.cases.filter((caseResult) => !caseResult.passed),
  [],
  "native manual result readiness negative cases must all pass",
);
assert.equal(
  nativeManualResultReadinessNegativeReport.sourceResults,
  "docs/test-cases/manual-native-results.json",
  "native manual result readiness negative report source result path changed unexpectedly",
);
assert.equal(
  nativeManualResultReadinessNegativeReport.liveResultSha256,
  sha256File("docs/test-cases/manual-native-results.json"),
  "native manual result readiness negative report live result hash must match current manual-native-results.json",
);
for (const caseResult of nativeManualResultReadinessNegativeReport.cases) {
  assert(caseResult.candidate.length > 0, `${caseResult.id} readiness negative case must record its candidate path`);
  assert.notEqual(caseResult.exitCode, 0, `${caseResult.id} readiness negative case must reject the candidate`);
  assert.equal(caseResult.signal, null, `${caseResult.id} readiness negative case must exit without a signal`);
  assert(
    ["candidate_rejected", "blocked_missing_queue_evidence"].includes(caseResult.readinessStatus),
    `${caseResult.id} readiness negative case must record a rejecting readiness status`,
  );
  assert(caseResult.expectedError.length > 0, `${caseResult.id} readiness negative case must record the expected error`);
  assert(caseResult.matchedError.length > 0, `${caseResult.id} readiness negative case must record its matched error`);
  assert(
    new RegExp(caseResult.expectedError).test(caseResult.matchedError),
    `${caseResult.id} readiness negative case matched error must satisfy the expected rejection pattern`,
  );
  assert(
    caseResult.stdoutTail.some((line) => line.includes("test:native-result-readiness")),
    `${caseResult.id} readiness negative case must record the readiness command stdout`,
  );
  assert(
    caseResult.stderrTail.some((line) => line.includes("Node.js")),
    `${caseResult.id} readiness negative case must record the rejecting process stderr`,
  );
}
const requiredReadinessNegativeCases = [
  "reject-live-result-target",
  "reject-generated-draft-path",
  "reject-candidate-skeleton-path",
  "reject-template-path",
  "reject-apply-report-path",
  "reject-queue-report-path",
  "reject-readiness-report-path",
  "reject-copied-draft-placeholder",
  "reject-copied-template-placeholder",
  "reject-invalid-json-candidate",
  "reject-symlink-candidate",
  "reject-directory-candidate",
  "reject-report-shape-candidate",
  "reject-missing-schema-version",
  "reject-wrong-schema-version",
  "reject-non-object-candidate",
  "reject-missing-summary-object",
  "reject-array-summary-object",
  "reject-non-object-summary",
  "reject-malformed-summary-object",
  "reject-summary-overall-status-mismatch",
  "reject-missing-summary-completion-claim",
  "reject-non-string-summary-tested-by",
  "reject-blank-summary-tested-by",
  "reject-summary-missing-passed-tester",
  "reject-summary-missing-passed-environment",
  "reject-passed-summary-blocked-language",
  "reject-passed-summary-missing-app-source-fingerprint",
  "reject-non-string-summary-execution-window",
  "reject-blank-summary-execution-window",
  "reject-malformed-summary-execution-window",
  "reject-reversed-summary-execution-window",
  "reject-non-string-summary-environment",
  "reject-empty-summary-environments",
  "reject-blank-summary-environment",
  "reject-missing-result-entries",
  "reject-empty-result-entries",
  "reject-non-array-result-entries",
  "reject-non-object-result-entry",
  "reject-missing-result-case-id",
  "reject-invalid-result-status",
  "reject-missing-result-tester",
  "reject-non-string-result-tester",
  "reject-blank-result-tester",
  "reject-missing-result-executed-at",
  "reject-non-string-result-executed-at",
  "reject-blank-result-executed-at",
  "reject-malformed-result-executed-at",
  "reject-result-executed-at-outside-summary-window",
  "reject-missing-result-environment",
  "reject-non-string-result-environment",
  "reject-blank-result-environment",
  "reject-missing-result-blocker-coverage",
  "reject-empty-result-blocker-coverage",
  "reject-non-string-result-blocker-coverage",
  "reject-missing-result-observations",
  "reject-non-string-result-observations",
  "reject-blank-result-observations",
  "reject-malformed-result-object",
  "reject-non-array-result-evidence",
  "reject-empty-result-evidence",
  "reject-non-string-result-evidence",
  "reject-wrong-completion-blocker-coverage",
  "reject-pending-only-candidate",
  "block-valid-shaped-candidate-while-queue-has-missing-evidence",
  "block-valid-shaped-candidate-while-capture-manifest-has-missing-artifacts",
  "block-valid-shaped-candidate-while-capture-artifact-files-are-missing",
  "reject-incomplete-candidate-with-complete-queue",
  "reject-candidate-duplicate-case-with-complete-queue",
  "reject-candidate-unknown-case-with-complete-queue",
  "reject-candidate-missing-required-case-with-complete-queue",
  "reject-passed-candidate-missing-execution-queue-evidence",
  "reject-passed-candidate-with-evidence-outside-execution-queue",
  "reject-passed-candidate-with-serial-mismatched-capture-evidence",
  "reject-passed-candidate-with-stale-app-source-fingerprint",
  "reject-passed-candidate-with-blocked-runtime-language",
  "reject-passed-candidate-with-blocked-runtime-environment",
  "reject-passed-candidate-with-missing-capture-commands",
  "reject-passed-candidate-with-environment-missing-package",
  "reject-passed-candidate-with-invalid-capture-provenance",
  "reject-passed-candidate-with-missing-reviewed-evidence-path",
  "reject-passed-candidate-with-missing-reviewed-base-device-evidence-path",
  "reject-passed-candidate-with-reviewed-evidence-narrative-only",
  "reject-passed-candidate-with-missing-reviewed-notes-evidence-path",
  "reject-passed-candidate-with-undeclared-reviewed-evidence-path",
  "reject-passed-candidate-with-duplicate-reviewed-evidence-section",
  "reject-passed-candidate-with-missing-evidence-review-summary",
  "reject-passed-candidate-with-thin-evidence-review-summary",
  "reject-passed-candidate-with-missing-notes-app-source-fingerprint",
  "reject-passed-candidate-with-flat-screenshot-evidence",
  "reject-passed-candidate-with-invalid-video-evidence",
  "reject-passed-candidate-with-wrong-output-video-status-evidence",
  "reject-passed-candidate-with-serial-mismatch-video-status-evidence",
  "reject-passed-candidate-with-pull-serial-mismatch-video-status-evidence",
  "reject-passed-candidate-with-stale-video-status-evidence",
  "reject-passed-candidate-with-missing-human-review-native-screen-evidence",
  "reject-passed-candidate-with-missing-human-review-reviewed-web-report-evidence",
  "reject-passed-candidate-with-missing-human-review-video-status-evidence",
  "reject-passed-candidate-with-invalid-gfxinfo-evidence",
  "reject-passed-candidate-with-invalid-ui-hierarchy-evidence",
  "reject-passed-candidate-with-invalid-device-props-evidence",
  "reject-passed-candidate-with-stale-base-screenshot-status-evidence",
  "reject-passed-candidate-with-stale-base-ui-hierarchy-status-evidence",
  "reject-passed-candidate-with-stale-case-screenshot-status-evidence",
  "reject-passed-candidate-with-wrong-output-case-screenshot-status-evidence",
  "reject-passed-candidate-with-serial-mismatch-case-screenshot-status-evidence",
  "reject-passed-candidate-with-wrong-app-foreground-evidence",
  "reject-passed-candidate-with-missing-foreground-focus-evidence",
  "reject-missing-candidate",
];
assert.equal(
  nativeManualResultReadinessNegativeReport.caseCount,
  requiredReadinessNegativeCases.length,
  "native manual result readiness negative report case count must match the required invalid-candidate list",
);
const actualReadinessNegativeCases = new Set(nativeManualResultReadinessNegativeReport.cases.map((caseResult) => caseResult.id));
for (const requiredCase of requiredReadinessNegativeCases) {
  assert(
    actualReadinessNegativeCases.has(requiredCase),
    `native manual result readiness negative report must include ${requiredCase}`,
  );
}
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-schema-version" &&
      /candidate must have schemaVersion 1/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates missing schemaVersion",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-wrong-schema-version" &&
      /candidate must have schemaVersion 1/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with wrong schemaVersion",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-object-candidate" &&
      /candidate must be a manual native result object/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover non-object candidates",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-summary-object" &&
      /candidate must include a manual native summary object/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates missing summary objects",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-array-summary-object" &&
      /candidate must include a manual native summary object/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with array summary objects",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-object-summary" &&
      /candidate must include a manual native summary object/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with non-object summaries",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-malformed-summary-object" &&
      /candidate summary overallStatus must be pending, blocked, failed, or passed/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with malformed manual/native summaries",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-summary-overall-status-mismatch" &&
      /candidate summary overallStatus must match required case result statuses/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover summary overallStatus mismatches",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-summary-completion-claim" &&
      /candidate summary must include completionClaim/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates missing summary completionClaim",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-summary-tested-by" &&
      /candidate summary testedBy must be a non-empty string/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with non-string summary testedBy",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-blank-summary-tested-by" &&
      /candidate summary testedBy must be a non-empty string/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with blank summary testedBy",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-summary-missing-passed-tester" &&
      /candidate result native-pattern-generated-grid passed tester must be listed exactly in candidate summary testedBy/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed testers missing from summary testedBy",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-summary-missing-passed-environment" &&
      /candidate result native-pattern-generated-grid passed environment must be listed exactly in candidate summary environments/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed environments missing from summary environments",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-summary-blocked-language" &&
      /candidate summary passed state must not describe blocked runtime evidence/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed summaries that still describe blocked runtime evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-summary-missing-app-source-fingerprint" &&
      /candidate summary passed environment must include current app source fingerprint/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed summary environments missing the current app source fingerprint",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-summary-execution-window" &&
      /candidate summary executionWindow must be a non-empty string/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with non-string summary executionWindow",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-blank-summary-execution-window" &&
      /candidate summary executionWindow must be a non-empty string/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with blank summary executionWindow",
);
for (const caseId of ["reject-malformed-summary-execution-window", "reject-reversed-summary-execution-window"]) {
  assert(
    nativeManualResultReadinessNegativeReport.cases.some(
      (caseResult) =>
        caseResult.id === caseId &&
        /candidate summary executionWindow must be an ISO-like timestamp range/.test(caseResult.expectedError),
    ),
    `native manual result readiness negative report must cover candidates with invalid summary executionWindow range: ${caseId}`,
  );
}
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-summary-environment" &&
      /candidate summary environments must be a non-empty array of non-empty strings/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with non-string summary environments",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-empty-summary-environments" &&
      /candidate summary environments must be a non-empty array of non-empty strings/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with empty summary environments",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-blank-summary-environment" &&
      /candidate summary environments must be a non-empty array of non-empty strings/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with blank summary environment entries",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-result-entries" &&
      /candidate must include manual native result entries/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates missing result entries",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-empty-result-entries" &&
      /candidate must include manual native result entries/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with empty result entries",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-array-result-entries" &&
      /candidate must include manual native result entries/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with non-array result entries",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-object-result-entry" &&
      /candidate result 0 must be an object/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover non-object result entries",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-result-case-id" &&
      /candidate result 0 must include caseId/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover result entries missing caseId",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-invalid-result-status" &&
      /candidate result native-pattern-generated-grid has invalid status/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover result entries with invalid status",
);
for (const [caseId, fieldName, description] of [
  ["reject-missing-result-tester", "tester", "missing tester"],
  ["reject-non-string-result-tester", "tester", "non-string tester"],
  ["reject-blank-result-tester", "tester", "blank tester"],
  ["reject-missing-result-executed-at", "executedAt", "missing executedAt"],
  ["reject-non-string-result-executed-at", "executedAt", "non-string executedAt"],
  ["reject-blank-result-executed-at", "executedAt", "blank executedAt"],
  ["reject-missing-result-environment", "environment", "missing environment"],
  ["reject-non-string-result-environment", "environment", "non-string environment"],
  ["reject-blank-result-environment", "environment", "blank environment"],
] as const) {
  assert(
    nativeManualResultReadinessNegativeReport.cases.some(
      (caseResult) =>
        caseResult.id === caseId &&
        new RegExp(`candidate result native-pattern-generated-grid must include non-empty ${fieldName}`).test(
          caseResult.expectedError,
        ),
    ),
    `native manual result readiness negative report must cover result entries with ${description}`,
  );
}
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-malformed-result-executed-at" &&
      /candidate result native-pattern-generated-grid executedAt must be an ISO-like timestamp/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover result entries with malformed executedAt",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-result-executed-at-outside-summary-window" &&
      /candidate result native-pattern-generated-grid executedAt must fall within candidate summary executionWindow/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover result entries outside summary executionWindow",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-result-blocker-coverage" &&
      /candidate result native-pattern-generated-grid must include completionBlockersCoveredWhenPassed/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover result entries missing blocker coverage",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-empty-result-blocker-coverage" &&
      /candidate result native-pattern-generated-grid must include completionBlockersCoveredWhenPassed/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover result entries with empty blocker coverage",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-result-blocker-coverage" &&
      /candidate result native-pattern-generated-grid must include completionBlockersCoveredWhenPassed/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover result entries with non-string blocker coverage",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-result-observations" &&
      /candidate result native-pattern-generated-grid must include non-empty observations/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover result entries missing observations",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-result-observations" &&
      /candidate result native-pattern-generated-grid must include non-empty observations/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover result entries with non-string observations",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-blank-result-observations" &&
      /candidate result native-pattern-generated-grid must include non-empty observations/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover result entries with blank observations",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-array-result-evidence" &&
      /candidate result native-pattern-generated-grid must include evidence paths/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover result entries with non-array evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-empty-result-evidence" &&
      /candidate result native-pattern-generated-grid must include evidence paths/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover result entries with empty evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-result-evidence" &&
      /candidate result native-pattern-generated-grid must include evidence paths/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover result entries with non-string evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-candidate-duplicate-case-with-complete-queue" &&
      /candidate result native-pattern-generated-grid is duplicated/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates with duplicate manual/native cases",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-candidate-unknown-case-with-complete-queue" &&
      /candidate result unknown-native-manual-case is not linked to a known manual\\\/native case/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover candidates with unknown manual/native cases",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-candidate-missing-required-case-with-complete-queue" &&
      /candidate is missing required manual\\\/native case human-visual-review/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover candidates missing required manual/native cases",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-missing-execution-queue-evidence" &&
      /candidate passed result evidence must include every required native\\\/manual execution queue artifact/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed evidence missing required execution queue artifacts",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-evidence-outside-execution-queue" &&
      /candidate passed result evidence must be produced by the native\\\/manual execution queue/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence outside the execution queue",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-serial-mismatched-capture-evidence" &&
      /candidate passed capture evidence must use the same adb serial for media and foreground/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed capture evidence with mismatched adb serials",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-stale-app-source-fingerprint" &&
      /candidate result native-pattern-generated-grid passed environment must include current app source fingerprint/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed evidence with stale app source fingerprints",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-blocked-runtime-language" &&
      /candidate result native-pattern-generated-grid passed observations still describe a blocker/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed evidence with blocked runtime language",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-blocked-runtime-environment" &&
      /candidate result native-pattern-generated-grid passed environment still describes blocked runtime evidence/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed evidence with blocked runtime environment text",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-capture-commands" &&
      /candidate result native-pattern-generated-grid passed result must keep capture commands used for evidence collection/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed evidence with missing capture commands",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-environment-missing-package" &&
      /candidate result native-pattern-generated-grid passed environment must include app package com\\?\.anonymous\\?\.bead_count/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed evidence with environment missing app package",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-invalid-capture-provenance" &&
      /candidate passed capture provenance evidence must record Capture label: busy/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with invalid capture provenance",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-reviewed-evidence-path" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with missing reviewed evidence files",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-reviewed-base-device-evidence-path" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with missing reviewed base device evidence files",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-reviewed-evidence-narrative-only" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with reviewed evidence mentioned only in notes prose",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-reviewed-notes-evidence-path" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with missing reviewed notes evidence files",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-undeclared-reviewed-evidence-path" &&
      /candidate passed result notes must not list undeclared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with undeclared reviewed evidence files",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-duplicate-reviewed-evidence-section" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with duplicate reviewed evidence sections",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-evidence-review-summary" &&
      /candidate passed result notes must include exactly one Evidence reviewed summary/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with missing evidence review summary",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-thin-evidence-review-summary" &&
      /candidate passed result notes Evidence reviewed summary is too thin/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with thin evidence review summary",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-notes-app-source-fingerprint" &&
      /candidate passed result notes must include current app source fingerprint/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with missing notes app source fingerprint",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-flat-screenshot-evidence" &&
      /candidate passed media evidence.*PNG evidence is visually too flat/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with flat screenshot evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-invalid-video-evidence" &&
      /candidate passed media evidence.*MP4 evidence/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with invalid video evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-wrong-output-video-status-evidence" &&
      /candidate passed case video status evidence must pull screenrecord/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with wrong output video status evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-serial-mismatch-video-status-evidence" &&
      /candidate passed case video status evidence must use the same online adb device serial/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with serial mismatch video status evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-pull-serial-mismatch-video-status-evidence" &&
      /candidate passed case video status evidence must use the same adb serial for screenrecord and pull/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with pull serial mismatch video status evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-stale-video-status-evidence" &&
      /candidate passed case video status evidence must record outputSha256/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with stale video status evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-human-review-native-screen-evidence" &&
      /candidate passed result evidence must include every required native\\\/manual execution queue artifact/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed evidence with missing human review native screen evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-human-review-reviewed-web-report-evidence" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with human review notes missing reviewed Web report evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-human-review-video-status-evidence" &&
      /candidate passed result evidence must include every required native\\\/manual execution queue artifact/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed evidence with missing human review video status evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-invalid-gfxinfo-evidence" &&
      /candidate passed gfxinfo evidence must include Android frame timing output/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with invalid gfxinfo evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-invalid-ui-hierarchy-evidence" &&
      /candidate passed UI hierarchy evidence must include native UI nodes/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with invalid UI hierarchy evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-invalid-device-props-evidence" &&
      /candidate passed base device props evidence must include non-placeholder manufacturer/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with invalid device props evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-stale-base-screenshot-status-evidence" &&
      /candidate passed base screenshot status evidence must record outputSha256/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with stale base screenshot status evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-stale-base-ui-hierarchy-status-evidence" &&
      /candidate passed base UI hierarchy status evidence must record outputSha256/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with stale base UI hierarchy status evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-stale-case-screenshot-status-evidence" &&
      /candidate passed case screenshot status evidence must record outputSha256/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with stale case screenshot status evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-wrong-output-case-screenshot-status-evidence" &&
      /candidate passed case screenshot status evidence must write adb screencap/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with wrong output case screenshot status evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-serial-mismatch-case-screenshot-status-evidence" &&
      /candidate passed case screenshot status evidence must use the same online adb device serial/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with serial mismatch case screenshot status evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-wrong-app-foreground-evidence" &&
      /candidate passed foreground evidence must show com\\?\.anonymous\\?\.bead_count in focus or top activity/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result readiness negative report must cover passed evidence with wrong app foreground evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-foreground-focus-evidence" &&
      /candidate passed result evidence must include every required native\\\/manual execution queue artifact/.test(caseResult.expectedError),
  ),
  "native manual result readiness negative report must cover passed evidence with missing foreground focus evidence",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "block-valid-shaped-candidate-while-queue-has-missing-evidence" &&
      caseResult.readinessStatus === "blocked_missing_queue_evidence",
  ),
  "native manual result readiness negative report must cover queue-incomplete candidate blocking",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "block-valid-shaped-candidate-while-capture-manifest-has-missing-artifacts" &&
      caseResult.readinessStatus === "blocked_missing_queue_evidence",
  ),
  "native manual result readiness negative report must cover capture-manifest-incomplete candidate blocking",
);
assert(
  nativeManualResultReadinessNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "block-valid-shaped-candidate-while-capture-artifact-files-are-missing" &&
      caseResult.readinessStatus === "blocked_missing_queue_evidence",
  ),
  "native manual result readiness negative report must cover capture-artifact-file-missing candidate blocking",
);
assert.equal(
  nativeManualResultReadinessNegativeReport.finalReadinessReport,
  "docs/test-cases/native-manual-result-readiness-report.json",
  "native manual result readiness negative report must reset readiness report",
);
assert(
  /apply\/queue\/readiness report path/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /candidate-skeleton/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /directory/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /blank-result-tester/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /blank-result-executedAt/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /blank-result-environment/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /duplicate-case/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /unknown-case/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /missing-required-case/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /incomplete/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /queue-incomplete/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /capture-manifest-incomplete/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /capture-artifact-file-missing/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence missing required native\/manual execution queue artifacts/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence outside the native\/manual execution queue/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed capture evidence with mismatched adb serials/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with stale app source fingerprints/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with blocked runtime language/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with missing capture commands/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with environment missing app package/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed invalid capture provenance evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with missing reviewed evidence files/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with missing reviewed base device evidence files/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with reviewed evidence mentioned only in notes prose/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with missing reviewed notes evidence files/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with undeclared reviewed evidence files/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with duplicate reviewed evidence sections/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with missing evidence review summary/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with thin evidence review summary/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed evidence with missing notes app source fingerprint/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed flat screenshot evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed invalid video evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed wrong output video status evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed serial mismatch video status evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed pull serial mismatch video status evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed stale video status evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed missing human review native screen evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed human review notes missing reviewed Web report evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed missing human review video status evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed invalid gfxinfo evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed invalid UI hierarchy evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed invalid device props evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed stale base screenshot status evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed stale base UI hierarchy status evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed stale case screenshot status evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed wrong output case screenshot status evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed serial mismatch case screenshot status evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed wrong app foreground evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /passed missing foreground focus evidence/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /without modifying manual-native-results\.json/.test(nativeManualResultReadinessNegativeReport.limitation) &&
    /resets the readiness report to no-op/.test(nativeManualResultReadinessNegativeReport.limitation),
  "native manual result readiness negative limitation must keep invalid-candidate boundary explicit",
);
assertSourceSnapshotsCurrent(
  "native manual result draft report",
  nativeManualDraftReport.sourceSnapshots,
  expectedNativeManualDraftSourceSnapshotFiles,
);
assert.equal(nativeManualDraftReport.appSourceFingerprint.algorithm, "sha256", "native manual result draft must use sha256 app source fingerprint");
assert.equal(
  nativeManualDraftReport.appSourceFingerprint.value,
  currentAppSourceFingerprint,
  "native manual result draft app source fingerprint is stale",
);
assert.deepEqual(
  nativeManualDraftReport.appSourceFingerprint.files,
  [...APP_SOURCE_FINGERPRINT_FILES],
  "native manual result draft app source fingerprint files changed unexpectedly",
);
assert.deepEqual(
  nativeManualDraftReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native manual result draft report must expose the current manual plan report gate",
);
assert.equal(nativeManualDraftReport.passed, true, "native manual result draft report must pass");
assert.equal(
  nativeManualDraftReport.draft,
  "docs/test-cases/manual-native-results.device-draft.json",
  "native manual result draft path changed unexpectedly",
);
assert.equal(
  nativeManualDraftReport.template,
  "docs/test-cases/manual-native-results.template.json",
  "native manual result draft template path changed unexpectedly",
);
assert.equal(
  nativeManualDraftReport.plan,
  "docs/test-cases/manual-native-plan.json",
  "native manual result draft plan path changed unexpectedly",
);
assert.equal(
  nativeManualDraftReport.caseCount,
  manualPlanReport.plan.caseCount,
  "native manual result draft case count must match manual plan report",
);
assert.equal(
  nativeManualDraftReport.resultStatus.overallStatus,
  "pending",
  "native manual result draft must keep overall status pending",
);
assert.equal(nativeManualDraftReport.resultStatus.passed, 0, "native manual result draft must not pass cases");
assert.equal(
  nativeManualDraftReport.resultStatus.pending,
  manualPlanReport.plan.requiredCaseCount,
  "native manual result draft must keep every required case pending",
);
assert.equal(nativeManualDraftReport.resultStatus.blocked, 0, "native manual result draft must not block cases");
assert.equal(nativeManualDraftReport.resultStatus.failed, 0, "native manual result draft must not fail cases");
assert.equal(
  Object.keys(nativeManualDraftReport.evidenceCounts).length,
  manualPlanReport.plan.requiredCaseCount,
  "native manual result draft must include evidence counts for every required case",
);
assert.equal(
  Object.keys(nativeManualDraftReport.evidence).length,
  manualPlanReport.plan.requiredCaseCount,
  "native manual result draft must expose evidence paths for every required case",
);
for (const caseId of expectedNativeDeviceCaseIds) {
  const expectedCaseMatrix = expectedNativeManualExecutionQueueCaseMatrix[caseId];
  const planCase = manualNativePlan.cases.find((manualCase) => manualCase.id === caseId);
  assert(planCase, `${caseId} native manual result draft must match a manual plan case`);
  const evidence = nativeManualDraftReport.evidence[caseId];
  assert.equal(
    evidence?.length,
    expectedCaseMatrix.draftEvidenceCount,
    `${caseId} native manual result draft evidence count changed unexpectedly`,
  );
  assert.equal(
    nativeManualDraftReport.evidenceCounts[caseId],
    evidence.length,
    `${caseId} native manual result draft evidence count must match exposed evidence paths`,
  );
  const commands = nativeManualDraftReport.captureCommands[caseId];
  assert.equal(
    commands?.length,
    expectedCaseMatrix.captureCommandCount,
    `${caseId} native manual result draft capture command count changed unexpectedly`,
  );
  for (const command of commands) {
    assert(command.includes(`CASE_ID=${caseId}`), `${caseId} native manual result draft capture command must set CASE_ID`);
    assert(command.includes("CAPTURE_LABEL="), `${caseId} native manual result draft capture command must set CAPTURE_LABEL`);
    assert(
      command.includes("npm run test:native-case-evidence"),
      `${caseId} native manual result draft capture command must use the native case evidence helper`,
    );
  }
  const captureMediaEvidence = evidence.filter(
    (evidencePath) =>
      evidencePath.startsWith("docs/test-cases/native-device-evidence/") &&
      evidencePath !== "docs/test-cases/native-device-evidence/current-screen.png" &&
      (evidencePath.endsWith(".png") || evidencePath.endsWith(".mp4")),
  );
  for (const evidencePath of captureMediaEvidence) {
    const artifactStemPath = evidencePath.replace(/\.(png|mp4)$/, "");
    assert(
      evidence.includes(`${artifactStemPath}-focus.txt`),
      `${caseId} native manual result draft media evidence must include focus artifact for ${evidencePath}`,
    );
    assert(
      evidence.includes(`${artifactStemPath}-activity-top.txt`),
      `${caseId} native manual result draft media evidence must include top activity artifact for ${evidencePath}`,
    );
  }
  const captureUiEvidence = evidence.filter(
    (evidencePath) =>
      evidencePath.startsWith("docs/test-cases/native-device-evidence/") &&
      evidencePath !== "docs/test-cases/native-device-evidence/current-ui.xml" &&
      evidencePath.endsWith("-ui.xml"),
  );
  for (const evidencePath of captureUiEvidence) {
    const artifactStemPath = evidencePath.slice(0, -"-ui.xml".length);
    assert(
      evidence.includes(`${artifactStemPath}-focus.txt`),
      `${caseId} native manual result draft UI evidence must include focus artifact for ${evidencePath}`,
    );
    assert(
      evidence.includes(`${artifactStemPath}-activity-top.txt`),
      `${caseId} native manual result draft UI evidence must include top activity artifact for ${evidencePath}`,
    );
  }
  if (caseId === "native-runtime-responsiveness" || caseId === "human-visual-review") {
    assert(
      commands.some((command) => command.includes("CAPTURE_VIDEO=1")),
      `${caseId} native manual result draft capture command must include optional video capture`,
    );
  }
  if (caseId === "human-visual-review") {
    for (const label of expectedVisualReviewScreenLabels) {
      assert(
        commands.some((command) => command.includes(`CAPTURE_LABEL=native-visual-review-${label}`)),
        `human-visual-review native manual result draft capture command must include native-visual-review-${label}`,
      );
    }
  }
  if (caseId === "native-pattern-generated-grid") {
    for (const label of expectedGeneratedGridEvidenceLabels) {
      assert(
        commands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-pattern-generated-grid native manual result draft capture command must include ${label}`,
      );
    }
  }
  if (caseId === "native-pattern-downloaded-webp") {
    for (const label of expectedDownloadedWebpEvidenceLabels) {
      assert(
        commands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-pattern-downloaded-webp native manual result draft capture command must include ${label}`,
      );
    }
  }
  if (caseId === "native-excel-import") {
    for (const label of expectedExcelImportEvidenceLabels) {
      assert(
        commands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-excel-import native manual result draft capture command must include ${label}`,
      );
    }
  }
  if (caseId === "native-backup-import") {
    for (const label of expectedBackupImportEvidenceLabels) {
      assert(
        commands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-backup-import native manual result draft capture command must include ${label}`,
      );
    }
  }
  if (caseId === "native-export-share-sheets") {
    for (const label of expectedExportShareSheetEvidenceLabels) {
      assert(
        commands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-export-share-sheets native manual result draft capture command must include ${label}`,
      );
    }
  }
  if (caseId === "native-zoom-gesture") {
    for (const label of expectedZoomGestureEvidenceLabels) {
      assert(
        commands.some((command) => command.includes(`CAPTURE_LABEL=${label}`)),
        `native-zoom-gesture native manual result draft capture command must include ${label}`,
      );
    }
  }
  const requiredEvidenceChecklist = nativeManualDraftReport.requiredEvidenceChecklist[caseId];
  assert.equal(
    requiredEvidenceChecklist?.length,
    expectedCaseMatrix.requiredEvidenceCount,
    `${caseId} native manual result draft required evidence checklist count changed unexpectedly`,
  );
  assert.deepEqual(
    requiredEvidenceChecklist,
    planCase.requiredEvidence.map((requiredEvidence, index) => `E${index + 1}: ${requiredEvidence}`),
    `${caseId} native manual result draft required evidence checklist changed unexpectedly`,
  );
  for (const [index, item] of requiredEvidenceChecklist.entries()) {
    assert(
      item.startsWith(`E${index + 1}: `),
      `${caseId} native manual result draft required evidence checklist must keep stable E-number prefixes`,
    );
  }
  const requiredStepChecklist = nativeManualDraftReport.requiredStepChecklist[caseId];
  assert.equal(
    requiredStepChecklist?.length,
    planCase.steps.length,
    `${caseId} native manual result draft required step checklist count changed unexpectedly`,
  );
  assert.deepEqual(
    requiredStepChecklist,
    planCase.steps.map((step, index) => `S${index + 1}: ${step}`),
    `${caseId} native manual result draft required step checklist changed unexpectedly`,
  );
  for (const [index, item] of requiredStepChecklist.entries()) {
    assert(
      item.startsWith(`S${index + 1}: `),
      `${caseId} native manual result draft required step checklist must keep stable S-number prefixes`,
    );
  }
  const expectedResultChecklist = nativeManualDraftReport.expectedResultChecklist[caseId];
  assert.equal(
    expectedResultChecklist?.length,
    planCase.expectedResults.length,
    `${caseId} native manual result draft expected result checklist count changed unexpectedly`,
  );
  assert.deepEqual(
    expectedResultChecklist,
    planCase.expectedResults.map((expectedResult, index) => `R${index + 1}: ${expectedResult}`),
    `${caseId} native manual result draft expected result checklist changed unexpectedly`,
  );
  for (const [index, item] of expectedResultChecklist.entries()) {
    assert(
      item.startsWith(`R${index + 1}: `),
      `${caseId} native manual result draft expected result checklist must keep stable R-number prefixes`,
    );
  }
  const prompts = nativeManualDraftReport.requiredOutcomeNotes[caseId];
  assert.equal(
    prompts?.length,
    expectedCaseMatrix.missingRequiredOutcomeNoteCount,
    `${caseId} native manual result draft required outcome prompt count changed unexpectedly`,
  );
  assert(
    nativeManualDraftReport.observations[caseId]?.includes("Evidence reviewed"),
    `${caseId} native manual result draft observations must prompt for evidence reviewed summary`,
  );
  assert(
    nativeManualDraftReport.observations[caseId]?.includes("Reviewed evidence files"),
    `${caseId} native manual result draft observations must prompt for reviewed evidence files`,
  );
  const promptText = prompts.join("\n");
  for (const pattern of expectedNativeDraftOutcomePromptPatterns[caseId]) {
    assert(pattern.test(promptText), `${caseId} native manual result draft prompts are missing ${pattern}`);
  }
}
assert(
  /requiredEvidenceChecklist/.test(nativeManualDraftReport.limitation) &&
    /requiredStepChecklist/.test(nativeManualDraftReport.limitation) &&
    /expectedResultChecklist/.test(nativeManualDraftReport.limitation) &&
    /must not be treated as completion evidence/.test(nativeManualDraftReport.limitation),
  "native manual result draft limitation must keep completion boundary explicit",
);
assertSourceSnapshotsCurrent(
  "native manual result apply report",
  nativeManualResultApplyReport.sourceSnapshots,
  expectedNativeManualApplySourceSnapshotFiles,
);
assert.equal(nativeManualResultApplyReport.passed, true, "native manual result apply report must pass");
assert.equal(nativeManualResultApplyReport.status, "not_requested", "native manual result apply report must stay no-op without a candidate");
assert.equal(nativeManualResultApplyReport.applied, false, "native manual result apply report must not apply without a candidate");
assert.equal(nativeManualResultApplyReport.candidate, null, "native manual result apply report must not have a no-op candidate");
assert.equal(
  nativeManualResultApplyReport.target,
  "docs/test-cases/manual-native-results.json",
  "native manual result apply report target changed unexpectedly",
);
assert.deepEqual(
  nativeManualResultApplyReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native manual result apply report must expose the current manual plan report gate",
);
assert.deepEqual(
  nativeManualResultApplyReport.rerunGate,
  nativeManualExecutionQueueReport.rerunGate,
  "native manual result apply report rerun gate must mirror execution queue",
);
assert.deepEqual(
  nativeManualResultApplyReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual result apply report rerun gate must mirror native unblocker",
);
assert.equal(
  nativeManualResultApplyReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual result apply report must preserve the blocked native rerun gate",
);
assert.equal(
  nativeManualResultApplyReport.queue.status,
  nativeManualExecutionQueueReport.status,
  "native manual result apply report queue status must match execution queue",
);
assert.deepEqual(
  {
    caseCount: nativeManualResultApplyReport.queue.caseCount,
    missingEvidence: nativeManualResultApplyReport.queue.missingEvidence,
    missingRequiredEvidence: nativeManualResultApplyReport.queue.missingRequiredEvidence,
    missingRequiredSteps: nativeManualResultApplyReport.queue.missingRequiredSteps,
    missingExpectedResults: nativeManualResultApplyReport.queue.missingExpectedResults,
    missingRequiredOutcomeNotes: nativeManualResultApplyReport.queue.missingRequiredOutcomeNotes,
    captureCommandCount: nativeManualResultApplyReport.queue.captureCommandCount,
    nextActionCount: nativeManualResultApplyReport.queue.nextActionCount,
    captureManifestReadyCommandCount: nativeManualResultApplyReport.queue.captureManifestReadyCommandCount,
    captureManifestNotReadyCommandCount: nativeManualResultApplyReport.queue.captureManifestNotReadyCommandCount,
    captureManifestExpectedArtifactCount: nativeManualResultApplyReport.queue.captureManifestExpectedArtifactCount,
    captureManifestPresentArtifactCount: nativeManualResultApplyReport.queue.captureManifestPresentArtifactCount,
    captureManifestMissingArtifactCount: nativeManualResultApplyReport.queue.captureManifestMissingArtifactCount,
  },
  {
    caseCount: expectedNativeManualExecutionQueueTotals.caseCount,
    missingEvidence: expectedNativeManualExecutionQueueTotals.missingEvidence,
    missingRequiredEvidence: expectedNativeManualExecutionQueueTotals.missingRequiredEvidence,
    missingRequiredSteps: expectedNativeManualExecutionQueueTotals.missingRequiredSteps,
    missingExpectedResults: expectedNativeManualExecutionQueueTotals.missingExpectedResults,
    missingRequiredOutcomeNotes: expectedNativeManualExecutionQueueTotals.missingRequiredOutcomeNotes,
    captureCommandCount: expectedNativeManualExecutionQueueTotals.captureCommandCount,
    nextActionCount: expectedNativeManualExecutionQueueTotals.nextActionCount,
    captureManifestReadyCommandCount: expectedNativeManualExecutionQueueTotals.captureManifestReadyCommandCount,
    captureManifestNotReadyCommandCount: expectedNativeManualExecutionQueueTotals.captureManifestNotReadyCommandCount,
    captureManifestExpectedArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestExpectedArtifactCount,
    captureManifestPresentArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestPresentArtifactCount,
    captureManifestMissingArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestMissingArtifactCount,
  },
  "native manual result apply queue matrix changed unexpectedly",
);
assert.equal(
  nativeManualResultApplyReport.queue.missingEvidence,
  nativeManualExecutionQueueReport.totals.missingEvidence,
  "native manual result apply report queue missing evidence must match execution queue",
);
assert.equal(
  nativeManualResultApplyReport.queue.missingRequiredEvidence,
  nativeManualExecutionQueueReport.totals.missingRequiredEvidence,
  "native manual result apply report queue missing E prompts must match execution queue",
);
assert.equal(
  nativeManualResultApplyReport.queue.missingRequiredSteps,
  nativeManualExecutionQueueReport.totals.missingRequiredSteps,
  "native manual result apply report queue missing S prompts must match execution queue",
);
assert.equal(
  nativeManualResultApplyReport.queue.missingExpectedResults,
  nativeManualExecutionQueueReport.totals.missingExpectedResults,
  "native manual result apply report queue missing R prompts must match execution queue",
);
assert.equal(
  nativeManualResultApplyReport.queue.missingRequiredOutcomeNotes,
  nativeManualExecutionQueueReport.totals.missingRequiredOutcomeNotes,
  "native manual result apply report queue missing Q prompts must match execution queue",
);
assert.equal(
  nativeManualResultApplyReport.queue.captureManifestReadyCommandCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount,
  "native manual result apply report capture manifest ready command count mismatch",
);
assert.equal(
  nativeManualResultApplyReport.queue.captureManifestNotReadyCommandCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.notReadyCommandCount,
  "native manual result apply report capture manifest not-ready command count mismatch",
);
assert.equal(
  nativeManualResultApplyReport.queue.captureManifestExpectedArtifactCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.expectedArtifactCount,
  "native manual result apply report capture manifest expected artifact count mismatch",
);
assert.equal(
  nativeManualResultApplyReport.queue.captureManifestPresentArtifactCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.presentArtifactCount,
  "native manual result apply report capture manifest present artifact count mismatch",
);
assert.equal(
  nativeManualResultApplyReport.queue.captureManifestMissingArtifactCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
  "native manual result apply report capture manifest missing artifact count mismatch",
);
assert.equal(
  nativeManualResultApplyReport.queue.queueCaptureManifestComplete,
  nativeManualResultReadinessReport.queue.queueCaptureManifestComplete,
  "native manual result apply report capture manifest completeness must match readiness preflight",
);
assert.equal(
  nativeManualResultApplyReport.queue.currentCaptureArtifactCount,
  nativeManualResultReadinessReport.queue.currentCaptureArtifactCount,
  "native manual result apply report current capture artifact count must match readiness preflight",
);
assert.equal(
  nativeManualResultApplyReport.queue.currentMissingCaptureArtifactCount,
  nativeManualResultReadinessReport.queue.currentMissingCaptureArtifactCount,
  "native manual result apply report current missing capture artifact count must match readiness preflight",
);
assert.deepEqual(
  nativeManualResultApplyReport.queue.currentMissingCaptureArtifacts,
  nativeManualResultReadinessReport.queue.currentMissingCaptureArtifacts,
  "native manual result apply report current missing capture artifact list must match readiness preflight",
);
assert.equal(
  nativeManualResultApplyReport.queue.queueCurrentCaptureArtifactsComplete,
  nativeManualResultReadinessReport.queue.queueCurrentCaptureArtifactsComplete,
  "native manual result apply report current capture artifact completeness must match readiness preflight",
);
assert.equal(
  nativeManualResultApplyReport.queue.queueEvidenceComplete,
  nativeManualExecutionQueueReport.totals.missingEvidence === 0 &&
    nativeManualResultApplyReport.queue.blockedCases.length === 0 &&
    nativeManualResultApplyReport.queue.queueCaptureManifestComplete &&
    nativeManualResultApplyReport.queue.queueCurrentCaptureArtifactsComplete,
  "native manual result apply queue completeness must require evidence counts, capture manifest readiness, and current artifact files",
);
assert.deepEqual(
  nativeManualResultApplyReport.queue.blockedCases,
  nativeManualResultReadinessReport.queue.blockedCases,
  "native manual result apply report blocked queue cases must match readiness preflight",
);
assert.deepEqual(
  nativeManualResultApplyReport.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native manual result apply boundary must match the shared result-entry checklist boundary",
);
assert.equal(
  nativeManualResultApplyReport.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native manual result apply boundary must not claim completion evidence",
);
assert(
  nativeManualResultApplyReport.validationCommand.includes("MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:manual-plan") &&
    nativeManualResultApplyReport.applyCommand.includes("MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply"),
  "native manual result apply report must expose candidate validation commands",
);
assert(
  /only applies a tester-supplied candidate result file/.test(nativeManualResultApplyReport.limitation) &&
    /queue has no missing evidence/.test(nativeManualResultApplyReport.limitation) &&
    /referenced capture artifact exists in the current filesystem/.test(nativeManualResultApplyReport.limitation) &&
    /does not execute native picker/.test(nativeManualResultApplyReport.limitation) &&
    /rejects symlink or directory candidates, the generated template, device draft, candidate skeleton, readiness\/apply\/queue report-shaped files, queue-incomplete candidates, and malformed manual summaries or result objects/.test(
      nativeManualResultApplyReport.limitation,
    ),
  "native manual result apply limitation must keep result writes and native execution boundaries explicit",
);
assertSourceSnapshotsCurrent(
  "native manual result apply negative report",
  nativeManualResultApplyNegativeReport.sourceSnapshots,
  expectedNativeManualApplyNegativeSourceSnapshotFiles,
);
assert.equal(nativeManualResultApplyNegativeReport.passed, true, "native manual result apply negative report must pass");
assert.deepEqual(
  nativeManualResultApplyNegativeReport.cases.filter((caseResult) => !caseResult.passed),
  [],
  "native manual result apply negative cases must all pass",
);
assert.equal(
  nativeManualResultApplyNegativeReport.sourceResults,
  "docs/test-cases/manual-native-results.json",
  "native manual result apply negative report source result path changed unexpectedly",
);
assert.equal(
  nativeManualResultApplyNegativeReport.liveResultSha256,
  sha256File("docs/test-cases/manual-native-results.json"),
  "native manual result apply negative report live result hash must match current manual-native-results.json",
);
for (const caseResult of nativeManualResultApplyNegativeReport.cases) {
  assert(caseResult.candidate.length > 0, `${caseResult.id} apply negative case must record its candidate path`);
  assert.notEqual(caseResult.exitCode, 0, `${caseResult.id} apply negative case must reject the candidate`);
  assert.equal(caseResult.signal, null, `${caseResult.id} apply negative case must exit without a signal`);
  assert(caseResult.expectedError.length > 0, `${caseResult.id} apply negative case must record the expected error`);
  assert(caseResult.matchedError.length > 0, `${caseResult.id} apply negative case must record its matched error`);
  assert(
    new RegExp(caseResult.expectedError).test(caseResult.matchedError),
    `${caseResult.id} apply negative case matched error must satisfy the expected rejection pattern`,
  );
  assert(
    caseResult.stdoutTail.some((line) => line.includes("test:native-result-apply")),
    `${caseResult.id} apply negative case must record the apply command stdout`,
  );
  assert(
    caseResult.stderrTail.some((line) => line.includes("Node.js")),
    `${caseResult.id} apply negative case must record the rejecting process stderr`,
  );
}
const requiredApplyNegativeCases = [
  "reject-live-result-target",
  "reject-generated-draft-path",
  "reject-candidate-skeleton-path",
  "reject-template-path",
  "reject-apply-report-path",
  "reject-queue-report-path",
  "reject-readiness-report-path",
  "reject-copied-draft-placeholder",
  "reject-copied-template-placeholder",
  "reject-invalid-json-candidate",
  "reject-symlink-candidate",
  "reject-directory-candidate",
  "reject-report-shape-candidate",
  "reject-missing-schema-version",
  "reject-wrong-schema-version",
  "reject-non-object-candidate",
  "reject-missing-summary-object",
  "reject-array-summary-object",
  "reject-non-object-summary",
  "reject-malformed-summary-object",
  "reject-summary-overall-status-mismatch",
  "reject-missing-summary-completion-claim",
  "reject-non-string-summary-tested-by",
  "reject-blank-summary-tested-by",
  "reject-summary-missing-passed-tester",
  "reject-summary-missing-passed-environment",
  "reject-passed-summary-blocked-language",
  "reject-passed-summary-missing-app-source-fingerprint",
  "reject-non-string-summary-execution-window",
  "reject-blank-summary-execution-window",
  "reject-malformed-summary-execution-window",
  "reject-reversed-summary-execution-window",
  "reject-non-string-summary-environment",
  "reject-empty-summary-environments",
  "reject-blank-summary-environment",
  "reject-missing-result-entries",
  "reject-empty-result-entries",
  "reject-non-array-result-entries",
  "reject-non-object-result-entry",
  "reject-missing-result-case-id",
  "reject-invalid-result-status",
  "reject-missing-result-tester",
  "reject-non-string-result-tester",
  "reject-blank-result-tester",
  "reject-missing-result-executed-at",
  "reject-non-string-result-executed-at",
  "reject-blank-result-executed-at",
  "reject-malformed-result-executed-at",
  "reject-result-executed-at-outside-summary-window",
  "reject-missing-result-environment",
  "reject-non-string-result-environment",
  "reject-blank-result-environment",
  "reject-missing-result-blocker-coverage",
  "reject-empty-result-blocker-coverage",
  "reject-non-string-result-blocker-coverage",
  "reject-missing-result-observations",
  "reject-non-string-result-observations",
  "reject-blank-result-observations",
  "reject-malformed-result-object",
  "reject-non-array-result-evidence",
  "reject-empty-result-evidence",
  "reject-non-string-result-evidence",
  "reject-wrong-completion-blocker-coverage",
  "reject-pending-only-candidate",
  "block-valid-shaped-candidate-while-queue-has-missing-evidence",
  "block-valid-shaped-candidate-while-capture-manifest-has-missing-artifacts",
  "block-valid-shaped-candidate-while-capture-artifact-files-are-missing",
  "rollback-incomplete-candidate-with-complete-queue",
  "rollback-after-postcheck-failure",
  "reject-candidate-duplicate-case-with-complete-queue",
  "reject-candidate-unknown-case-with-complete-queue",
  "reject-candidate-missing-required-case-with-complete-queue",
  "reject-passed-candidate-missing-execution-queue-evidence",
  "reject-passed-candidate-with-evidence-outside-execution-queue",
  "reject-passed-candidate-with-serial-mismatched-capture-evidence",
  "reject-passed-candidate-with-stale-app-source-fingerprint",
  "reject-passed-candidate-with-blocked-runtime-language",
  "reject-passed-candidate-with-blocked-runtime-environment",
  "reject-passed-candidate-with-missing-capture-commands",
  "reject-passed-candidate-with-environment-missing-package",
  "reject-passed-candidate-with-invalid-capture-provenance",
  "reject-passed-candidate-with-missing-reviewed-evidence-path",
  "reject-passed-candidate-with-missing-reviewed-base-device-evidence-path",
  "reject-passed-candidate-with-reviewed-evidence-narrative-only",
  "reject-passed-candidate-with-missing-reviewed-notes-evidence-path",
  "reject-passed-candidate-with-undeclared-reviewed-evidence-path",
  "reject-passed-candidate-with-duplicate-reviewed-evidence-section",
  "reject-passed-candidate-with-missing-evidence-review-summary",
  "reject-passed-candidate-with-thin-evidence-review-summary",
  "reject-passed-candidate-with-missing-notes-app-source-fingerprint",
  "reject-passed-candidate-with-flat-screenshot-evidence",
  "reject-passed-candidate-with-invalid-video-evidence",
  "reject-passed-candidate-with-wrong-output-video-status-evidence",
  "reject-passed-candidate-with-serial-mismatch-video-status-evidence",
  "reject-passed-candidate-with-pull-serial-mismatch-video-status-evidence",
  "reject-passed-candidate-with-stale-video-status-evidence",
  "reject-passed-candidate-with-missing-human-review-native-screen-evidence",
  "reject-passed-candidate-with-missing-human-review-reviewed-web-report-evidence",
  "reject-passed-candidate-with-missing-human-review-video-status-evidence",
  "reject-passed-candidate-with-invalid-gfxinfo-evidence",
  "reject-passed-candidate-with-invalid-ui-hierarchy-evidence",
  "reject-passed-candidate-with-invalid-device-props-evidence",
  "reject-passed-candidate-with-stale-base-screenshot-status-evidence",
  "reject-passed-candidate-with-stale-base-ui-hierarchy-status-evidence",
  "reject-passed-candidate-with-stale-case-screenshot-status-evidence",
  "reject-passed-candidate-with-wrong-output-case-screenshot-status-evidence",
  "reject-passed-candidate-with-serial-mismatch-case-screenshot-status-evidence",
  "reject-passed-candidate-with-wrong-app-foreground-evidence",
  "reject-passed-candidate-with-missing-foreground-focus-evidence",
  "reject-missing-candidate",
];
assert.equal(
  nativeManualResultApplyNegativeReport.caseCount,
  requiredApplyNegativeCases.length,
  "native manual result apply negative report case count must match the required invalid-candidate list",
);
const actualApplyNegativeCases = new Set(nativeManualResultApplyNegativeReport.cases.map((caseResult) => caseResult.id));
for (const requiredCase of requiredApplyNegativeCases) {
  assert(
    actualApplyNegativeCases.has(requiredCase),
    `native manual result apply negative report must include ${requiredCase}`,
  );
}
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-schema-version" &&
      /candidate must have schemaVersion 1/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates missing schemaVersion",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-wrong-schema-version" &&
      /candidate must have schemaVersion 1/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with wrong schemaVersion",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-object-candidate" &&
      /candidate must be a manual native result object/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover non-object candidates",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-summary-object" &&
      /candidate must include a manual native summary object/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates missing summary objects",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-array-summary-object" &&
      /candidate must include a manual native summary object/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with array summary objects",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-object-summary" &&
      /candidate must include a manual native summary object/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with non-object summaries",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-malformed-summary-object" &&
      /candidate summary overallStatus must be pending, blocked, failed, or passed/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with malformed manual/native summaries",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-summary-overall-status-mismatch" &&
      /candidate summary overallStatus must match required case result statuses/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover summary overallStatus mismatches",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-summary-completion-claim" &&
      /candidate summary must include completionClaim/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates missing summary completionClaim",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-summary-tested-by" &&
      /candidate summary testedBy must be a non-empty string/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with non-string summary testedBy",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-blank-summary-tested-by" &&
      /candidate summary testedBy must be a non-empty string/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with blank summary testedBy",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-summary-missing-passed-tester" &&
      /candidate result native-pattern-generated-grid passed tester must be listed exactly in candidate summary testedBy/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed testers missing from summary testedBy",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-summary-missing-passed-environment" &&
      /candidate result native-pattern-generated-grid passed environment must be listed exactly in candidate summary environments/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed environments missing from summary environments",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-summary-blocked-language" &&
      /candidate summary passed state must not describe blocked runtime evidence/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed summaries that still describe blocked runtime evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-summary-missing-app-source-fingerprint" &&
      /candidate summary passed environment must include current app source fingerprint/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed summary environments missing the current app source fingerprint",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-summary-execution-window" &&
      /candidate summary executionWindow must be a non-empty string/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with non-string summary executionWindow",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-blank-summary-execution-window" &&
      /candidate summary executionWindow must be a non-empty string/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with blank summary executionWindow",
);
for (const caseId of ["reject-malformed-summary-execution-window", "reject-reversed-summary-execution-window"]) {
  assert(
    nativeManualResultApplyNegativeReport.cases.some(
      (caseResult) =>
        caseResult.id === caseId &&
        /candidate summary executionWindow must be an ISO-like timestamp range/.test(caseResult.expectedError),
    ),
    `native manual result apply negative report must cover candidates with invalid summary executionWindow range: ${caseId}`,
  );
}
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-summary-environment" &&
      /candidate summary environments must be a non-empty array of non-empty strings/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with non-string summary environments",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-empty-summary-environments" &&
      /candidate summary environments must be a non-empty array of non-empty strings/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with empty summary environments",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-blank-summary-environment" &&
      /candidate summary environments must be a non-empty array of non-empty strings/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with blank summary environment entries",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-result-entries" &&
      /candidate must include manual native result entries/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates missing result entries",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-empty-result-entries" &&
      /candidate must include manual native result entries/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with empty result entries",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-array-result-entries" &&
      /candidate must include manual native result entries/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with non-array result entries",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-object-result-entry" &&
      /candidate result 0 must be an object/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover non-object result entries",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-result-case-id" &&
      /candidate result 0 must include caseId/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover result entries missing caseId",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-invalid-result-status" &&
      /candidate result native-pattern-generated-grid has invalid status/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover result entries with invalid status",
);
for (const [caseId, fieldName, description] of [
  ["reject-missing-result-tester", "tester", "missing tester"],
  ["reject-non-string-result-tester", "tester", "non-string tester"],
  ["reject-blank-result-tester", "tester", "blank tester"],
  ["reject-missing-result-executed-at", "executedAt", "missing executedAt"],
  ["reject-non-string-result-executed-at", "executedAt", "non-string executedAt"],
  ["reject-blank-result-executed-at", "executedAt", "blank executedAt"],
  ["reject-missing-result-environment", "environment", "missing environment"],
  ["reject-non-string-result-environment", "environment", "non-string environment"],
  ["reject-blank-result-environment", "environment", "blank environment"],
] as const) {
  assert(
    nativeManualResultApplyNegativeReport.cases.some(
      (caseResult) =>
        caseResult.id === caseId &&
        new RegExp(`candidate result native-pattern-generated-grid must include non-empty ${fieldName}`).test(
          caseResult.expectedError,
        ),
    ),
    `native manual result apply negative report must cover result entries with ${description}`,
  );
}
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-malformed-result-executed-at" &&
      /candidate result native-pattern-generated-grid executedAt must be an ISO-like timestamp/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover result entries with malformed executedAt",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-result-executed-at-outside-summary-window" &&
      /candidate result native-pattern-generated-grid executedAt must fall within candidate summary executionWindow/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover result entries outside summary executionWindow",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-result-blocker-coverage" &&
      /candidate result native-pattern-generated-grid must include completionBlockersCoveredWhenPassed/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover result entries missing blocker coverage",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-empty-result-blocker-coverage" &&
      /candidate result native-pattern-generated-grid must include completionBlockersCoveredWhenPassed/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover result entries with empty blocker coverage",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-result-blocker-coverage" &&
      /candidate result native-pattern-generated-grid must include completionBlockersCoveredWhenPassed/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover result entries with non-string blocker coverage",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-missing-result-observations" &&
      /candidate result native-pattern-generated-grid must include non-empty observations/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover result entries missing observations",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-result-observations" &&
      /candidate result native-pattern-generated-grid must include non-empty observations/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover result entries with non-string observations",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-blank-result-observations" &&
      /candidate result native-pattern-generated-grid must include non-empty observations/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover result entries with blank observations",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-array-result-evidence" &&
      /candidate result native-pattern-generated-grid must include evidence paths/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover result entries with non-array evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-empty-result-evidence" &&
      /candidate result native-pattern-generated-grid must include evidence paths/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover result entries with empty evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-non-string-result-evidence" &&
      /candidate result native-pattern-generated-grid must include evidence paths/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover result entries with non-string evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-candidate-duplicate-case-with-complete-queue" &&
      /candidate result native-pattern-generated-grid is duplicated/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates with duplicate manual/native cases",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-candidate-unknown-case-with-complete-queue" &&
      /candidate result unknown-native-manual-case is not linked to a known manual\\\/native case/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover candidates with unknown manual/native cases",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-candidate-missing-required-case-with-complete-queue" &&
      /candidate is missing required manual\\\/native case human-visual-review/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover candidates missing required manual/native cases",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-missing-execution-queue-evidence" &&
      /candidate passed result evidence must include every required native\\\/manual execution queue artifact/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed evidence missing required execution queue artifacts",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-evidence-outside-execution-queue" &&
      /candidate passed result evidence must be produced by the native\\\/manual execution queue/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence outside the execution queue",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-serial-mismatched-capture-evidence" &&
      /candidate passed capture evidence must use the same adb serial for media and foreground/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed capture evidence with mismatched adb serials",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-stale-app-source-fingerprint" &&
      /candidate result native-pattern-generated-grid passed environment must include current app source fingerprint/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed evidence with stale app source fingerprints",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-blocked-runtime-language" &&
      /candidate result native-pattern-generated-grid passed observations still describe a blocker/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed evidence with blocked runtime language",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-blocked-runtime-environment" &&
      /candidate result native-pattern-generated-grid passed environment still describes blocked runtime evidence/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed evidence with blocked runtime environment text",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-capture-commands" &&
      /candidate result native-pattern-generated-grid passed result must keep capture commands used for evidence collection/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed evidence with missing capture commands",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-environment-missing-package" &&
      /candidate result native-pattern-generated-grid passed environment must include app package com\\?\.anonymous\\?\.bead_count/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed evidence with environment missing app package",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-invalid-capture-provenance" &&
      /candidate passed capture provenance evidence must record Capture label: busy/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with invalid capture provenance",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-reviewed-evidence-path" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with missing reviewed evidence files",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-reviewed-base-device-evidence-path" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with missing reviewed base device evidence files",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-reviewed-evidence-narrative-only" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with reviewed evidence mentioned only in notes prose",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-reviewed-notes-evidence-path" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with missing reviewed notes evidence files",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-undeclared-reviewed-evidence-path" &&
      /candidate passed result notes must not list undeclared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with undeclared reviewed evidence files",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-duplicate-reviewed-evidence-section" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with duplicate reviewed evidence sections",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-evidence-review-summary" &&
      /candidate passed result notes must include exactly one Evidence reviewed summary/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with missing evidence review summary",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-thin-evidence-review-summary" &&
      /candidate passed result notes Evidence reviewed summary is too thin/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with thin evidence review summary",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-notes-app-source-fingerprint" &&
      /candidate passed result notes must include current app source fingerprint/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with missing notes app source fingerprint",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-flat-screenshot-evidence" &&
      /candidate passed media evidence.*PNG evidence is visually too flat/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with flat screenshot evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-invalid-video-evidence" &&
      /candidate passed media evidence.*MP4 evidence/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with invalid video evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-wrong-output-video-status-evidence" &&
      /candidate passed case video status evidence must pull screenrecord/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with wrong output video status evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-serial-mismatch-video-status-evidence" &&
      /candidate passed case video status evidence must use the same online adb device serial/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with serial mismatch video status evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-pull-serial-mismatch-video-status-evidence" &&
      /candidate passed case video status evidence must use the same adb serial for screenrecord and pull/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with pull serial mismatch video status evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-stale-video-status-evidence" &&
      /candidate passed case video status evidence must record outputSha256/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with stale video status evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-human-review-native-screen-evidence" &&
      /candidate passed result evidence must include every required native\\\/manual execution queue artifact/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed evidence with missing human review native screen evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-human-review-reviewed-web-report-evidence" &&
      /candidate passed result notes must list every declared evidence file/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with human review notes missing reviewed Web report evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-human-review-video-status-evidence" &&
      /candidate passed result evidence must include every required native\\\/manual execution queue artifact/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed evidence with missing human review video status evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-invalid-gfxinfo-evidence" &&
      /candidate passed gfxinfo evidence must include Android frame timing output/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with invalid gfxinfo evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-invalid-ui-hierarchy-evidence" &&
      /candidate passed UI hierarchy evidence must include native UI nodes/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with invalid UI hierarchy evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-invalid-device-props-evidence" &&
      /candidate passed base device props evidence must include non-placeholder manufacturer/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with invalid device props evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-stale-base-screenshot-status-evidence" &&
      /candidate passed base screenshot status evidence must record outputSha256/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with stale base screenshot status evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-stale-base-ui-hierarchy-status-evidence" &&
      /candidate passed base UI hierarchy status evidence must record outputSha256/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with stale base UI hierarchy status evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-stale-case-screenshot-status-evidence" &&
      /candidate passed case screenshot status evidence must record outputSha256/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with stale case screenshot status evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-wrong-output-case-screenshot-status-evidence" &&
      /candidate passed case screenshot status evidence must write adb screencap/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with wrong output case screenshot status evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-serial-mismatch-case-screenshot-status-evidence" &&
      /candidate passed case screenshot status evidence must use the same online adb device serial/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with serial mismatch case screenshot status evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-wrong-app-foreground-evidence" &&
      /candidate passed foreground evidence must show com\\?\.anonymous\\?\.bead_count in focus or top activity/.test(
        caseResult.expectedError,
      ),
  ),
  "native manual result apply negative report must cover passed evidence with wrong app foreground evidence",
);
assert(
  nativeManualResultApplyNegativeReport.cases.some(
    (caseResult) =>
      caseResult.id === "reject-passed-candidate-with-missing-foreground-focus-evidence" &&
      /candidate passed result evidence must include every required native\\\/manual execution queue artifact/.test(caseResult.expectedError),
  ),
  "native manual result apply negative report must cover passed evidence with missing foreground focus evidence",
);
assert.equal(
  nativeManualResultApplyNegativeReport.finalApplyReport,
  "docs/test-cases/native-manual-result-apply-report.json",
  "native manual result apply negative report must reset apply report",
);
assert(
  /rejects live, template, generated-draft, candidate-skeleton, apply\/queue\/readiness report path, copied-placeholder, invalid-JSON, symlink, directory, report-shaped, missing or wrong schema version, non-object candidate, missing or non-object summary, missing or non-array result entries, malformed-summary, blank-summary, malformed-result/.test(
    nativeManualResultApplyNegativeReport.limitation,
  ) &&
    /blank-result-tester/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /blank-result-executedAt/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /blank-result-environment/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /blank-result-observations/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /wrong completion blocker coverage, pending-only, duplicate-case, unknown-case, missing-required-case/.test(
      nativeManualResultApplyNegativeReport.limitation,
    ) &&
    /passed evidence missing required native\/manual execution queue artifacts/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence outside the native\/manual execution queue/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed capture evidence with mismatched adb serials/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with stale app source fingerprints/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with blocked runtime language/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with missing capture commands/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with environment missing app package/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed invalid capture provenance evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with missing reviewed evidence files/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with missing reviewed base device evidence files/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with reviewed evidence mentioned only in notes prose/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with missing reviewed notes evidence files/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with undeclared reviewed evidence files/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with duplicate reviewed evidence sections/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with missing evidence review summary/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with thin evidence review summary/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed evidence with missing notes app source fingerprint/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed flat screenshot evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed invalid video evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed wrong output video status evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed serial mismatch video status evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed pull serial mismatch video status evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed stale video status evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed missing human review native screen evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed human review notes missing reviewed Web report evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed missing human review video status evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed invalid gfxinfo evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed invalid UI hierarchy evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed invalid device props evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed stale base screenshot status evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed stale base UI hierarchy status evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed stale case screenshot status evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed wrong output case screenshot status evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed serial mismatch case screenshot status evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed wrong app foreground evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /passed missing foreground focus evidence/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /queue-incomplete, capture-manifest-incomplete, capture-artifact-file-missing, incomplete, and missing candidates/.test(
      nativeManualResultApplyNegativeReport.limitation,
    ) &&
    /rolls back incomplete candidates plus post-apply verification failures/.test(nativeManualResultApplyNegativeReport.limitation) &&
    /without modifying manual-native-results\.json/.test(nativeManualResultApplyNegativeReport.limitation),
  "native manual result apply negative limitation must keep invalid-candidate boundary explicit",
);
assertSourceSnapshotsCurrent(
  "native manual clean-state report",
  nativeManualCleanStateReport.sourceSnapshots,
  expectedNativeManualCleanStateSourceSnapshotFiles,
);
assert.equal(nativeManualCleanStateReport.passed, true, "native manual clean-state report must pass");
assert.deepEqual(
  nativeManualCleanStateReport.defaultCandidate,
  {
    path: "docs/test-cases/manual-native-results.completed-candidate.json",
    exists: false,
  },
  "native manual clean-state report must keep the default completed candidate absent",
);
assert.deepEqual(
  nativeManualCleanStateReport.knownTempEntries,
  [
    { path: "docs/test-cases/.tmp-native-result-candidate-init", exists: false },
    { path: "docs/test-cases/.tmp-native-result-readiness-negative", exists: false },
    { path: "docs/test-cases/.tmp-native-result-apply-negative", exists: false },
    { path: "docs/test-cases/.tmp-manual-negative", exists: false },
  ],
  "native manual clean-state report must verify known temp directories are absent",
);
assert.deepEqual(
  nativeManualCleanStateReport.residualTempEntries,
  [],
  "native manual clean-state report must reject residual top-level temp entries",
);
assert.deepEqual(
  nativeManualCleanStateReport.guardrailReports.candidateInit,
  {
    passed: nativeManualResultCandidateInitReport.passed,
    suggestedCandidate: nativeManualResultCandidateInitReport.suggestedCandidate,
    defaultCandidateExists: nativeManualResultCandidateInitReport.defaultCandidateExists,
  },
  "native manual clean-state candidate-init status must mirror the candidate-init report",
);
assert.deepEqual(
  nativeManualCleanStateReport.guardrailReports.readiness,
  {
    passed: nativeManualResultReadinessReport.passed,
    status: nativeManualResultReadinessReport.status,
    readyForApply: nativeManualResultReadinessReport.readyForApply,
    candidate: nativeManualResultReadinessReport.candidate,
    queueEvidenceComplete: nativeManualResultReadinessReport.queue.queueEvidenceComplete,
    missingEvidence: nativeManualResultReadinessReport.queue.missingEvidence,
    captureManifestMissingArtifactCount: nativeManualResultReadinessReport.queue.captureManifestMissingArtifactCount,
    manualCasesStillRequired: nativeManualResultReadinessReport.queue.manualCasesStillRequired,
  },
  "native manual clean-state readiness status must mirror the no-op readiness report",
);
assert.deepEqual(
  nativeManualCleanStateReport.guardrailReports.readinessNegative,
  {
    passed: nativeManualResultReadinessNegativeReport.passed,
    caseCount: nativeManualResultReadinessNegativeReport.caseCount,
  },
  "native manual clean-state readiness-negative status must mirror the readiness negative report",
);
assert.deepEqual(
  nativeManualCleanStateReport.guardrailReports.apply,
  {
    passed: nativeManualResultApplyReport.passed,
    status: nativeManualResultApplyReport.status,
    applied: nativeManualResultApplyReport.applied,
    candidate: nativeManualResultApplyReport.candidate,
    queueEvidenceComplete: nativeManualResultApplyReport.queue.queueEvidenceComplete,
    missingEvidence: nativeManualResultApplyReport.queue.missingEvidence,
    captureManifestMissingArtifactCount: nativeManualResultApplyReport.queue.captureManifestMissingArtifactCount,
    manualCasesStillRequired: nativeManualResultApplyReport.queue.manualCasesStillRequired,
  },
  "native manual clean-state apply status must mirror the no-op apply report",
);
assert.deepEqual(
  nativeManualCleanStateReport.guardrailReports.applyNegative,
  {
    passed: nativeManualResultApplyNegativeReport.passed,
    caseCount: nativeManualResultApplyNegativeReport.caseCount,
  },
  "native manual clean-state apply-negative status must mirror the apply negative report",
);
assert.deepEqual(
  nativeManualCleanStateReport.assertions,
  [...expectedNativeManualCleanStateAssertions],
  "native manual clean-state assertion list changed unexpectedly",
);
assert(
  /no default completed candidate/.test(nativeManualCleanStateReport.limitation) &&
    /no temporary native\/manual result directories or apply files/.test(nativeManualCleanStateReport.limitation) &&
    /does not execute native\/manual workflows/.test(nativeManualCleanStateReport.limitation) &&
    /must not be treated as native\/manual completion evidence/.test(nativeManualCleanStateReport.limitation),
  "native manual clean-state limitation must keep cleanup and completion boundaries explicit",
);
assertSourceSnapshotsCurrent(
  "native manual next-actions report",
  nativeManualNextActionsReport.sourceSnapshots,
  expectedNativeManualNextActionsSourceSnapshotFiles,
);
assert.equal(nativeManualNextActionsReport.passed, true, "native manual next-actions report must pass");
assert.deepEqual(
  nativeManualNextActionsReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native manual next-actions report must expose the current manual plan report gate",
);
assert.equal(
  nativeManualNextActionsReport.status,
  nativeManualExecutionQueueReport.status,
  "native manual next-actions status must mirror execution queue status",
);
assert.deepEqual(
  nativeManualNextActionsReport.currentBlockers,
  {
    localUnblockerAvailable: nativeUnblockerReport.assessment.localUnblockerAvailable,
    onlineDeviceCount: nativeUnblockerReport.adb.onlineDeviceCount,
    deviceEvidenceStatus: nativeDeviceEvidenceReport.status,
    fixtureStagingStatus: nativeFixtureStagingReport.status,
    appLaunchPrepStatus: nativeAppLaunchPrepReport.status,
    manualCasesStillRequired:
      nativeManualExecutionQueueReport.manualCasesStillRequired &&
      nativeDeviceEvidenceReport.manualCasesStillRequired &&
      nativeFixtureStagingReport.manualCasesStillRequired &&
      nativeAppLaunchPrepReport.manualCasesStillRequired,
  },
  "native manual next-actions blocker summary must mirror current native blocker reports",
);
assert.deepEqual(
  nativeManualNextActionsReport.totals,
  {
    caseCount: expectedNativeManualExecutionQueueTotals.caseCount,
    missingEvidence: expectedNativeManualExecutionQueueTotals.missingEvidence,
    missingRequiredEvidence: expectedNativeManualExecutionQueueTotals.missingRequiredEvidence,
    missingRequiredSteps: expectedNativeManualExecutionQueueTotals.missingRequiredSteps,
    missingExpectedResults: expectedNativeManualExecutionQueueTotals.missingExpectedResults,
    missingRequiredOutcomeNotes: expectedNativeManualExecutionQueueTotals.missingRequiredOutcomeNotes,
    captureCommandCount: expectedNativeManualExecutionQueueTotals.captureCommandCount,
    captureManifestReadyCommandCount: expectedNativeManualExecutionQueueTotals.captureManifestReadyCommandCount,
    captureManifestMissingArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestMissingArtifactCount,
  },
  "native manual next-actions totals must mirror the execution queue totals",
);
assert.deepEqual(
  nativeManualNextActionsReport.recommendedSession.helper,
  {
    file: "docs/test-cases/native-manual-device-session.sh",
    generatorCommand: "npm run test:native-manual-session-script",
    preflightCommand: "npm run test:native-manual-session-preflight",
    executionGate: "RUN_NATIVE_SESSION=1",
    phaseVariable: "NATIVE_SESSION_PHASE",
    resultCandidateVariable: "MANUAL_NATIVE_RESULTS_PATH",
    allPhaseFinalizationGate: "RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1",
  },
  "native manual next-actions session helper summary must expose phase-gated execution controls",
);
assert.deepEqual(
  nativeManualNextActionsReport.recommendedSession.commands.map(({ phase, command, requiresConnectedDevice }) => ({
    phase,
    command,
    requiresConnectedDevice,
  })),
  [...expectedNativeManualSessionCommandSummaries],
  "native manual next-actions session commands must expose the connected-device session phases",
);
assert(
  nativeManualNextActionsReport.recommendedSession.commands.every((command) => command.purpose.length > 0),
  "native manual next-actions session commands must include purpose text",
);
assert.deepEqual(
  nativeManualNextActionsReport.recommendedSession.recommendedConnectedDeviceSequence,
  [
    "npm run test:native-manual-session-script",
    "npm run test:native-manual-session-preflight",
    "NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "npm run test:native-manual-session-preflight",
    "NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "npm run test:native-manual-result-entry-checklist",
    "NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
  ],
  "native manual next-actions session sequence must provide copy-pasteable phase-by-phase commands",
);
assert.deepEqual(
  nativeManualNextActionsReport.recommendedSession.resultEntryChecklist,
  {
    command: "npm run test:native-manual-result-entry-checklist",
    markdown: "docs/test-cases/native-manual-result-entry-checklist.md",
    report: "docs/test-cases/native-manual-result-entry-checklist-report.json",
    purpose:
      "Use this checklist while copying real-device observations into a completed result candidate so every required field, evidence path, capture command, checklist prompt, and outcome note is covered before readiness/apply.",
  },
  "native manual next-actions session summary must expose result-entry checklist artifacts",
);
assert.deepEqual(
  nativeManualNextActionsReport.recommendedSession.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native manual next-actions recommended session must expose the result-entry completion boundary",
);
assert.equal(
  nativeManualNextActionsReport.recommendedSession.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native manual next-actions recommended session must not treat result-entry checklist as completion evidence",
);
assert.equal(
  nativeManualNextActionsReport.recommendedSession.guardedAllInOneCommand,
  "NATIVE_SESSION_PHASE=all RUN_NATIVE_SESSION=1 RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
  "native manual next-actions must expose guarded all-in-one session command",
);
assert.deepEqual(
  nativeManualNextActionsReport.recommendedSession.dryRunCommands,
  ["npm run test:native-manual-session-script", "bash docs/test-cases/native-manual-device-session.sh"],
  "native manual next-actions session dry-run commands must remain explicit",
);
assert.equal(
  nativeManualNextActionsReport.recommendedSession.preflightCommand,
  "npm run test:native-manual-session-preflight",
  "native manual next-actions session preflight command must remain explicit",
);
assert.deepEqual(
  nativeManualNextActionsReport.recommendedSession.captureProvenanceChecklist,
  nativeManualCaptureCommandsReport.script.captureProvenanceChecklist,
  "native manual next-actions recommended session must expose capture provenance checklist",
);
assert(
  /real connected native device or stable simulator/.test(nativeManualNextActionsReport.recommendedSession.limitation) &&
    /before prepare as a local\/session gate/.test(nativeManualNextActionsReport.recommendedSession.limitation) &&
    /after prepare as the device-readiness gate before capture/.test(
      nativeManualNextActionsReport.recommendedSession.limitation,
    ) &&
    /result-entry checklist is a recording aid only/.test(nativeManualNextActionsReport.recommendedSession.limitation) &&
    /does not replace the required native\/manual evidence files/.test(
      nativeManualNextActionsReport.recommendedSession.limitation,
    ) &&
    /completed result candidate/.test(nativeManualNextActionsReport.recommendedSession.limitation),
  "native manual next-actions session limitation must keep native evidence boundaries explicit",
);
assert.deepEqual(
  nativeManualNextActionsReport.recommendedSequence.map((phase) => phase.phase),
  ["connect-target", "prepare-device", "capture-evidence", "record-and-apply-results"],
  "native manual next-actions must preserve the device execution phase order",
);
const nextActionConnectPhase = nativeManualNextActionsReport.recommendedSequence[0];
assert.equal(
  nextActionConnectPhase.status,
  nativeUnblockerReport.assessment.result,
  "native manual next-actions connect phase must expose current unblocker result",
);
assert.equal(
  nextActionConnectPhase.recommendedAdbCommand,
  "adb",
  "native manual next-actions connect phase must recommend adb through bootstrapped PATH",
);
assert.equal(
  nextActionConnectPhase.recommendedAdbCommandSource,
  "bootstrapped Android SDK platform-tools PATH",
  "native manual next-actions connect phase must expose the bootstrapped adb source",
);
assert.equal(
  nextActionConnectPhase.diagnosticAdbCommand,
  nativeUnblockerReport.currentEnvironment.recommendedAdbCommand,
  "native manual next-actions connect phase must preserve the diagnostic absolute adb command",
);
assert.deepEqual(
  nextActionConnectPhase.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual next-actions connect phase must mirror the native unblocker rerun gate",
);
assert.deepEqual(
  nativeManualNextActionsReport.rerunGate,
  nextActionConnectPhase.rerunGate,
  "native manual next-actions top-level rerun gate must mirror connect phase",
);
assert.deepEqual(
  nativeManualNextActionsReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual next-actions top-level rerun gate must mirror the native unblocker report",
);
assert.equal(
  nativeManualNextActionsReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual next-actions connect phase must not permit blocked native reruns on this host",
);
const nextActionPreparePhase = nativeManualNextActionsReport.recommendedSequence[1];
assert.deepEqual(
  nextActionPreparePhase.commands,
  nativeManualExecutionQueueReport.preparationCommands,
  "native manual next-actions prepare phase must mirror queue preparation commands",
);
const nextActionCapturePhase = nativeManualNextActionsReport.recommendedSequence[2];
assert.equal(
  nextActionCapturePhase.dryRunCommand,
  `bash ${nativeManualCaptureCommandsReport.script.file}`,
  "native manual next-actions capture dry-run command must use the generated capture script",
);
assert.equal(
  nextActionCapturePhase.executionPreflightCommand,
  `${nativeManualCaptureCommandsReport.script.executionPreflightOnlyGate} bash ${nativeManualCaptureCommandsReport.script.file}`,
  "native manual next-actions capture preflight command mismatch",
);
assert.equal(
  nextActionCapturePhase.interactiveExecutionCommand,
  `${nativeManualCaptureCommandsReport.script.perCaptureConfirmationGate} bash ${nativeManualCaptureCommandsReport.script.file}`,
  "native manual next-actions interactive capture command mismatch",
);
assert.equal(
  nextActionCapturePhase.continuousExecutionCommand,
  `${nativeManualCaptureCommandsReport.script.executionGate} bash ${nativeManualCaptureCommandsReport.script.file}`,
  "native manual next-actions continuous capture command mismatch",
);
assert.equal(
  nextActionCapturePhase.deviceEvidenceGate,
  nativeManualCaptureCommandsReport.script.deviceEvidenceGate,
  "native manual next-actions capture phase must expose the device evidence gate",
);
assert.equal(
  nextActionCapturePhase.deviceEvidenceReadyCheck,
  nativeManualCaptureCommandsReport.script.deviceEvidenceReadyCheck,
  "native manual next-actions capture phase must expose the device evidence readiness check",
);
assert.deepEqual(
  nextActionCapturePhase.filters,
  nativeManualCaptureCommandsReport.script.filters,
  "native manual next-actions capture filters must mirror capture helper filters",
);
assert.deepEqual(
  nextActionCapturePhase.captureProvenanceChecklist,
  nativeManualCaptureCommandsReport.script.captureProvenanceChecklist,
  "native manual next-actions capture provenance checklist must mirror capture helper guidance",
);
assert.equal(
  nextActionCapturePhase.commandCount,
  nativeManualExecutionQueueReport.totals.captureCommandCount,
  "native manual next-actions capture command count mismatch",
);
assert.deepEqual(
  nextActionCapturePhase.cases.map((manualCase) => manualCase.id),
  nativeManualExecutionQueueReport.nextActions.map((action) => action.id),
  "native manual next-actions case order must mirror execution queue next actions",
);
const expectedNextActionCompletionBlockerCaseIdsByRequirement: Record<string, string[]> = {
  "方便使用：常用流程可快捷完成且状态清晰": [...expectedNativeDeviceCaseIds],
  "导入拼豆图纸并自动识别数量": ["native-pattern-generated-grid", "native-pattern-downloaded-webp"],
  "支持导入导出账号内容": ["native-backup-import", "native-export-share-sheets"],
  "使用功能按钮时不能无提示卡住，长操作完成时提示": ["native-runtime-responsiveness"],
  "UI 符合现代审美且可读": ["native-zoom-gesture", "human-visual-review"],
  "多次测试并保证功能正确性": [...expectedNativeDeviceCaseIds],
  "测试所有功能": [...expectedNativeDeviceCaseIds],
  "测试所有 UI": [...expectedNativeDeviceCaseIds],
  "测试用例尽可能覆盖": [...expectedNativeDeviceCaseIds],
};
const expectedCompletionBlockersCoveredWhenPassedForCase = (caseId: string) =>
  Object.entries(expectedNextActionCompletionBlockerCaseIdsByRequirement)
    .filter(([, caseIds]) => caseIds.includes(caseId))
    .map(([requirement]) => requirement);
for (const manualCase of nextActionCapturePhase.cases) {
  const queueAction = nativeManualExecutionQueueReport.nextActions.find((action) => action.id === manualCase.id);
  assert(queueAction, `${manualCase.id} next action must match an execution queue action`);
  const expectedCompletionBlockersCoveredWhenPassed = expectedCompletionBlockersCoveredWhenPassedForCase(manualCase.id);
  assert.deepEqual(
    manualCase,
    {
      id: queueAction.id,
      category: queueAction.category,
      completionBlockersCoveredWhenPassed: expectedCompletionBlockersCoveredWhenPassed,
      readyForResultEntry: queueAction.readyForResultEntry,
      missingEvidenceCount: queueAction.missingEvidenceCount,
      missingRequiredEvidenceCount: queueAction.missingRequiredEvidenceCount,
      missingRequiredStepCount: queueAction.missingRequiredStepCount,
      missingExpectedResultCount: queueAction.missingExpectedResultCount,
      missingRequiredOutcomeNoteCount: queueAction.missingRequiredOutcomeNoteCount,
      captureCommandCount: queueAction.allCaptureCommands.length,
      captureManifestMissingArtifactCount: queueAction.captureEvidenceManifestSummary.missingArtifactCount,
      nextCaptureCommand: queueAction.nextCaptureCommand,
      nextCaptureLabel: captureLabelFromCommand(queueAction.nextCaptureCommand),
      allCaptureCommands: queueAction.allCaptureCommands,
      notesTemplate: queueAction.notesTemplate,
    },
    `${manualCase.id} next action summary must mirror the execution queue action`,
  );
  assert(
    manualCase.completionBlockersCoveredWhenPassed.length > 0,
    `${manualCase.id} next action must expose which completion blockers it can close after passing`,
  );
}
const nextActionFinalizePhase = nativeManualNextActionsReport.recommendedSequence[3];
assert.equal(
  nextActionFinalizePhase.defaultCandidate,
  nativeManualCleanStateReport.defaultCandidate.path,
  "native manual next-actions finalization candidate path must mirror clean-state report",
);
assert.equal(
  nextActionFinalizePhase.defaultCandidateExists,
  false,
  "native manual next-actions finalization must keep default completed candidate absent",
);
assert.deepEqual(
  nextActionFinalizePhase.resultEntryChecklist,
  nativeManualNextActionsReport.recommendedSession.resultEntryChecklist,
  "native manual next-actions finalization phase must expose the same result-entry checklist artifacts",
);
assert.deepEqual(
  nextActionFinalizePhase.resultEntryCompletionBoundary,
  nativeManualNextActionsReport.recommendedSession.resultEntryCompletionBoundary,
  "native manual next-actions finalization phase must expose the same result-entry completion boundary",
);
assert.deepEqual(
  nextActionFinalizePhase.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native manual next-actions finalization phase must mirror the result-entry checklist completion boundary",
);
assert.equal(
  nextActionFinalizePhase.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native manual next-actions finalization phase must not treat result-entry checklist as completion evidence",
);
assert.deepEqual(
  nextActionFinalizePhase.finalizationCommands,
  nativeManualExecutionQueueReport.finalizationCommands,
  "native manual next-actions finalization commands must mirror execution queue",
);
assert.deepEqual(
  nativeManualNextActionsReport.assertions,
  [...expectedNativeManualNextActionsAssertions],
  "native manual next-actions assertion list changed unexpectedly",
);
assert(
  /does not connect to a device/.test(nativeManualNextActionsReport.limitation) &&
    /does not.*edit manual-native-results\.json/.test(nativeManualNextActionsReport.limitation) &&
    /does not.*create a completed result candidate/.test(nativeManualNextActionsReport.limitation) &&
    /provide native\/manual completion evidence/.test(nativeManualNextActionsReport.limitation),
  "native manual next-actions limitation must keep handoff and completion boundaries explicit",
);
assertSourceSnapshotsCurrent(
  "native manual result-entry checklist report",
  nativeManualResultEntryChecklistReport.sourceSnapshots,
  expectedNativeManualResultEntryChecklistSourceSnapshotFiles,
);
assert.equal(nativeManualResultEntryChecklistReport.passed, true, "native manual result-entry checklist report must pass");
assert.equal(
  nativeManualResultEntryChecklistReport.status,
  nativeManualExecutionQueueReport.status,
  "native manual result-entry checklist status must mirror execution queue status",
);
assert.deepEqual(
  nativeManualResultEntryChecklistReport.rerunGate,
  nativeManualExecutionQueueReport.rerunGate,
  "native manual result-entry checklist rerun gate must mirror execution queue",
);
assert.deepEqual(
  nativeManualResultEntryChecklistReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual result-entry checklist rerun gate must mirror native unblocker",
);
assert.equal(
  nativeManualResultEntryChecklistReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual result-entry checklist must preserve the blocked native rerun gate",
);
assert(
  nativeManualResultEntryChecklistText.includes(`Native rerun gate: ${nativeUnblockerReport.rerunGate.status}`) &&
    nativeManualResultEntryChecklistText.includes(
      `Repeat blocked native attempts: ${String(nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts)}`,
    ) &&
    nativeManualResultEntryChecklistText.includes(`Native rerun gate reason: ${nativeUnblockerReport.rerunGate.reason}`) &&
    nativeUnblockerReport.rerunGate.acceptableNewSignals.every((signal) =>
      nativeManualResultEntryChecklistText.includes(`- ${signal}`),
    ),
  "native manual result-entry checklist markdown must surface the native rerun gate and acceptable new target signals",
);
assert.deepEqual(
  nativeManualResultEntryChecklistReport.appSourceFingerprint,
  {
    algorithm: manualPlanReport.appSourceFingerprint.algorithm,
    value: manualPlanReport.appSourceFingerprint.value,
    sourceReport: "docs/test-cases/manual-native-plan-report.json",
    files: manualPlanReport.appSourceFingerprint.files,
  },
  "native manual result-entry checklist app source fingerprint must mirror manual plan report",
);
assert.deepEqual(
  nativeManualResultEntryChecklistReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native manual result-entry checklist must expose the current manual plan report gate",
);
assert(
  nativeManualResultEntryChecklistText.includes(`Current app source fingerprint: ${manualPlanReport.appSourceFingerprint.value}`) &&
    nativeManualResultEntryChecklistText.includes("Current app source fingerprint source: `docs/test-cases/manual-native-plan-report.json`") &&
    nativeManualResultEntryChecklistText.includes("Completion evidence: no") &&
    nativeManualResultEntryChecklistText.includes(nativeManualResultEntryChecklistReport.completionBoundary.blockedUntil),
  "native manual result-entry checklist markdown must surface the concrete current app source fingerprint",
);
assert.deepEqual(
  nativeManualResultEntryChecklistReport.completionBoundary,
  {
    isCompletionEvidence: false,
    resultEntryAidOnly: true,
    connectsToDevice: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    requiresRealNativeManualEvidence: true,
    blockedUntil:
      "Every native/manual case has real device or stable simulator capture artifacts, completed canonical notes, a readiness-accepted completed candidate, applied live results, and a zero-blocker completion audit.",
  },
  "native manual result-entry checklist structured completion boundary must keep checklist out of completion evidence",
);
assert.deepEqual(
  nativeManualResultEntryChecklistReport.summary,
  {
    status: nativeManualExecutionQueueReport.status,
    caseCount: expectedNativeManualExecutionQueueTotals.caseCount,
    captureCommandCount: expectedNativeManualExecutionQueueTotals.captureCommandCount,
    pendingSkeletonCaseCount: expectedNativeManualExecutionQueueTotals.caseCount,
    blockedResultEntryCaseCount: expectedNativeManualExecutionQueueTotals.caseCount,
    requiredFieldCount: 12,
    requiredEvidencePromptCount: expectedNativeManualExecutionQueueTotals.missingRequiredEvidence,
    requiredStepPromptCount: expectedNativeManualExecutionQueueTotals.missingRequiredSteps,
    expectedResultPromptCount: expectedNativeManualExecutionQueueTotals.missingExpectedResults,
    requiredOutcomeNoteCount: expectedNativeManualExecutionQueueTotals.missingRequiredOutcomeNotes,
    completionBlockerReferenceCount: nextActionCapturePhase.cases.reduce(
      (total, manualCase) => total + manualCase.completionBlockersCoveredWhenPassed.length,
      0,
    ),
    evidenceToListCount: nativeManualExecutionQueueReport.caseQueue.reduce(
      (total, manualCase) => total + manualCase.resultEntry.evidenceToList.length,
      0,
    ),
    queueArtifactEvidenceCount: nativeManualExecutionQueueReport.caseQueue.reduce(
      (total, manualCase) => total + manualCase.resultEntry.queueArtifactEvidence.length,
      0,
    ),
    captureManifestReadyCommandCount: expectedNativeManualExecutionQueueTotals.captureManifestReadyCommandCount,
    captureManifestMissingArtifactCount: expectedNativeManualExecutionQueueTotals.captureManifestMissingArtifactCount,
    defaultCandidateExists: false,
    manualCasesStillRequired: true,
  },
  "native manual result-entry checklist summary must mirror queue, skeleton, and clean-state reports",
);
assert.deepEqual(
  nativeManualResultEntryChecklistReport.candidateFlow,
  {
    liveResultFile: "docs/test-cases/manual-native-results.json",
    draftSourceFile: "docs/test-cases/manual-native-results.device-draft.json",
    candidateSkeletonFile: "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
    suggestedCandidateFile: "docs/test-cases/manual-native-results.completed-candidate.json",
    defaultCandidateExists: false,
    candidateCheckStatus: "blocked_missing_evidence_files",
    candidateCheckBlockedReason:
      "Default candidate init, readiness, and apply are blocked until every native/manual capture artifact exists and every canonical notes file is completed.",
    summaryRequirements: [
      "Set summary.overallStatus to passed only after every required native/manual case result is passed.",
      "Set summary.testedBy to include each executed result tester exactly; separate multiple testers with commas, semicolons, or new lines.",
      "Set summary.executionWindow to an ISO timestamp range that contains every executedAt value.",
      "Set summary.environments to include each executed result environment exactly.",
      `Every passed summary environment and result environment must include App source fingerprint: ${manualPlanReport.appSourceFingerprint.value} (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).`,
      "Keep summary.completionClaim concrete and free of blocked, pending, no-device, or no-evidence language when claiming passed.",
    ],
    requiredFieldsToUpdate: [
      "status",
      "completionBlockersCoveredWhenPassed",
      "tester",
      "executedAt",
      "environment",
      "evidence",
      "captureCommands",
      "requiredEvidenceChecklist",
      "requiredStepChecklist",
      "expectedResultChecklist",
      "requiredOutcomeNotes",
      "observations",
    ],
    initializationCommand:
      "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init",
    readinessCommand:
      "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness",
    applyCommand:
      "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply",
  },
  "native manual result-entry checklist candidate flow must keep guarded candidate paths explicit",
);
assert(
  nativeManualResultEntryChecklistReport.candidateFlow.summaryRequirements.some(
    (requirement) => requirement.includes("summary.testedBy") && requirement.includes("tester"),
  ) &&
    nativeManualResultEntryChecklistReport.candidateFlow.summaryRequirements.some(
      (requirement) => requirement.includes("summary.environments") && requirement.includes("environment"),
    ) &&
    nativeManualResultEntryChecklistReport.candidateFlow.summaryRequirements.some(
      (requirement) => requirement.includes("summary.executionWindow") && requirement.includes("executedAt"),
    ) &&
    nativeManualResultEntryChecklistReport.candidateFlow.summaryRequirements.some(
      (requirement) =>
        requirement.includes(`App source fingerprint: ${manualPlanReport.appSourceFingerprint.value}`) &&
        requirement.includes("manual-native-plan-report.json"),
    ),
  "native manual result-entry checklist candidate flow must require summary tester, environment, execution-window, and app source fingerprint traceability",
);
assert.deepEqual(
  nativeManualResultEntryChecklistReport.completionBlockerCoverage.map((coverage) => coverage.requirement),
  [
    "方便使用：常用流程可快捷完成且状态清晰",
    "导入拼豆图纸并自动识别数量",
    "多次测试并保证功能正确性",
    "测试所有功能",
    "测试所有 UI",
    "测试用例尽可能覆盖",
    "支持导入导出账号内容",
    "使用功能按钮时不能无提示卡住，长操作完成时提示",
    "UI 符合现代审美且可读",
  ],
  "native manual result-entry blocker coverage matrix requirements changed unexpectedly",
);
for (const coverage of nativeManualResultEntryChecklistReport.completionBlockerCoverage) {
  const matchingCases = nativeManualResultEntryChecklistReport.cases.filter((manualCase) =>
    manualCase.completionBlockersCoveredWhenPassed.includes(coverage.requirement),
  );
  assert(coverage.caseCount > 0, `${coverage.requirement} result-entry blocker coverage must include at least one case`);
  assert.deepEqual(
    coverage.caseIds,
    matchingCases.map((manualCase) => manualCase.id),
    `${coverage.requirement} result-entry blocker coverage case ids must mirror case coverage`,
  );
  assert.equal(coverage.caseCount, matchingCases.length, `${coverage.requirement} result-entry blocker coverage case count mismatch`);
  assert.equal(
    coverage.blockedCaseCount,
    matchingCases.filter((manualCase) => manualCase.readyForResultEntry === "missing_evidence_files").length,
    `${coverage.requirement} result-entry blocker coverage blocked count mismatch`,
  );
  assert.equal(coverage.readyCaseCount, 0, `${coverage.requirement} result-entry blocker coverage must not claim ready cases`);
  assert.equal(
    coverage.blockedCaseCount,
    coverage.caseCount,
    `${coverage.requirement} result-entry blocker coverage must stay fully blocked until native/manual evidence exists`,
  );
  assert.deepEqual(
    coverage.nextCaptureCommands,
    matchingCases.map((manualCase) => manualCase.nextCaptureCommand),
    `${coverage.requirement} result-entry blocker coverage next commands mismatch`,
  );
  assert.deepEqual(
    coverage.candidateReadinessCommands,
    [nativeManualResultEntryChecklistReport.candidateFlow.readinessCommand],
    `${coverage.requirement} result-entry blocker coverage readiness command mismatch`,
  );
  assert.deepEqual(
    coverage.candidateApplyCommands,
    [nativeManualResultEntryChecklistReport.candidateFlow.applyCommand],
    `${coverage.requirement} result-entry blocker coverage apply command mismatch`,
  );
  assert(
    nativeManualResultEntryChecklistText.includes(`### ${coverage.requirement}`) &&
      coverage.caseIds.every((caseId) => nativeManualResultEntryChecklistText.includes(`\`${caseId}\``)) &&
      coverage.nextCaptureCommands.every((command) => nativeManualResultEntryChecklistText.includes(command)) &&
      nativeManualResultEntryChecklistText.includes(`Blocked cases now: ${coverage.blockedCaseCount}/${coverage.caseCount}`),
    `${coverage.requirement} result-entry markdown must expose blocker coverage cases, commands, and blocked count`,
  );
}
assert.deepEqual(
  nativeManualResultEntryChecklistReport.cases.map((manualCase) => manualCase.id),
  nativeManualExecutionQueueReport.caseQueue.map((manualCase) => manualCase.id),
  "native manual result-entry checklist case order must mirror execution queue",
);
assert.equal(
  nativeManualResultEntryChecklistReport.cases.length,
  nativeManualCandidateSkeleton.results.length,
  "native manual result-entry checklist must cover every candidate skeleton case",
);
for (const manualCase of nativeManualResultEntryChecklistReport.cases) {
  const queueCase = nativeManualExecutionQueueReport.caseQueue.find((candidate) => candidate.id === manualCase.id);
  const nextActionCase = nextActionCapturePhase.cases.find((candidate) => candidate.id === manualCase.id);
  const skeletonCase = nativeManualCandidateSkeleton.results.find((candidate) => candidate.caseId === manualCase.id);
  assert(queueCase, `${manualCase.id} result-entry checklist case must match queue`);
  assert(nextActionCase, `${manualCase.id} result-entry checklist case must match next-actions`);
  assert(skeletonCase, `${manualCase.id} result-entry checklist case must match candidate skeleton`);
  assert.equal(manualCase.candidateStatus, "pending", `${manualCase.id} result-entry checklist must keep pending candidate status`);
  assert.equal(manualCase.readyForResultEntry, "missing_evidence_files", `${manualCase.id} result-entry checklist must remain blocked`);
  assert.deepEqual(
    {
      missingEvidenceCount: manualCase.missingEvidenceCount,
      missingRequiredEvidenceCount: manualCase.missingRequiredEvidenceCount,
      missingRequiredStepCount: manualCase.missingRequiredStepCount,
      missingExpectedResultCount: manualCase.missingExpectedResultCount,
      missingRequiredOutcomeNoteCount: manualCase.missingRequiredOutcomeNoteCount,
      captureCommandCount: manualCase.captureCommandCount,
      captureManifestReadyCommandCount: manualCase.captureManifestReadyCommandCount,
      captureManifestMissingArtifactCount: manualCase.captureManifestMissingArtifactCount,
      evidenceToListCount: manualCase.evidenceToListCount,
      queueArtifactEvidenceCount: manualCase.queueArtifactEvidenceCount,
    },
    {
      missingEvidenceCount: queueCase.missingEvidenceCount,
      missingRequiredEvidenceCount: queueCase.missingRequiredEvidenceCount,
      missingRequiredStepCount: queueCase.missingRequiredStepCount,
      missingExpectedResultCount: queueCase.missingExpectedResultCount,
      missingRequiredOutcomeNoteCount: queueCase.missingRequiredOutcomeNoteCount,
      captureCommandCount: queueCase.allCaptureCommands.length,
      captureManifestReadyCommandCount: queueCase.captureEvidenceManifestSummary.readyCommandCount,
      captureManifestMissingArtifactCount: queueCase.captureEvidenceManifestSummary.missingArtifactCount,
      evidenceToListCount: queueCase.resultEntry.evidenceToList.length,
      queueArtifactEvidenceCount: queueCase.resultEntry.queueArtifactEvidence.length,
    },
    `${manualCase.id} result-entry checklist counts must mirror queue case`,
  );
  assert.equal(manualCase.title, queueCase.title, `${manualCase.id} result-entry title mismatch`);
  assert.equal(manualCase.category, queueCase.category, `${manualCase.id} result-entry category mismatch`);
  assert.deepEqual(
    manualCase.completionBlockersCoveredWhenPassed,
    nextActionCase.completionBlockersCoveredWhenPassed,
    `${manualCase.id} result-entry completion blocker coverage mismatch`,
  );
  assert(
    manualCase.completionBlockersCoveredWhenPassed.length > 0,
    `${manualCase.id} result-entry must list at least one completion blocker covered when passed`,
  );
  assert.equal(manualCase.canonicalNotesFile, queueCase.resultEntry.canonicalNotesFile, `${manualCase.id} canonical notes mismatch`);
  assert.equal(manualCase.notesTemplate, queueCase.notesTemplate, `${manualCase.id} notes template mismatch`);
  assert.equal(manualCase.nextCaptureCommand, queueCase.nextCaptureCommand, `${manualCase.id} next capture command mismatch`);
  assert.deepEqual(manualCase.captureCommands, queueCase.allCaptureCommands, `${manualCase.id} capture command list mismatch`);
  assert.deepEqual(manualCase.captureCommands, nextActionCase.allCaptureCommands, `${manualCase.id} next-actions command list mismatch`);
  assert.equal(
    manualCase.candidateCheckStatus,
    "blocked_missing_evidence_files",
    `${manualCase.id} candidate checks must remain blocked while evidence files are missing`,
  );
  assert(
    manualCase.candidateCheckBlockedReason.includes(manualCase.id) &&
      manualCase.candidateCheckBlockedReason.includes(manualCase.canonicalNotesFile) &&
      /capture artifact/.test(manualCase.candidateCheckBlockedReason),
    `${manualCase.id} candidate check blocked reason must name the case, canonical notes, and capture artifacts`,
  );
  assert.deepEqual(manualCase.requiredFieldsToUpdate, queueCase.resultEntry.requiredFieldsToUpdate, `${manualCase.id} required fields mismatch`);
  assert.deepEqual(manualCase.requiredEvidenceChecklist, queueCase.requiredEvidenceChecklist, `${manualCase.id} E checklist mismatch`);
  assert.deepEqual(manualCase.requiredStepChecklist, queueCase.requiredStepChecklist, `${manualCase.id} S checklist mismatch`);
  assert.deepEqual(manualCase.expectedResultChecklist, queueCase.expectedResultChecklist, `${manualCase.id} R checklist mismatch`);
  assert.deepEqual(manualCase.requiredOutcomeNotes, queueCase.requiredOutcomeNotes, `${manualCase.id} Q checklist mismatch`);
  assert.deepEqual(manualCase.evidenceToList, queueCase.resultEntry.evidenceToList, `${manualCase.id} evidence list mismatch`);
  assert.deepEqual(manualCase.evidenceToList, skeletonCase.evidence, `${manualCase.id} skeleton evidence mismatch`);
  assert.deepEqual(manualCase.queueArtifactEvidence, queueCase.resultEntry.queueArtifactEvidence, `${manualCase.id} queue artifacts mismatch`);
  assert.deepEqual(
    manualCase.notesReviewGuardrails,
    [
      `Copy ${queueCase.notesTemplate} to ${queueCase.resultEntry.canonicalNotesFile} only after real-device execution, then replace every TODO.`,
      "The canonical notes file must include exactly one Evidence reviewed summary with concrete observations, not placeholder text.",
      "The canonical notes file must include exactly one Reviewed evidence files section.",
      "Reviewed evidence files must list every candidate evidence path for this case, including base device evidence, queue artifacts, and the canonical notes file.",
      "Reviewed evidence files must not list undeclared files, templates, draft reports, or narrative-only references.",
      "Each -capture-provenance.txt file must record the matching Case, Capture label, Selected adb serial, package, App source fingerprint, captured media path, and non-completion Boundary text.",
      `Environment or notes must include app package com.anonymous.bead_count and App source fingerprint: ${manualPlanReport.appSourceFingerprint.value} (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).`,
      "Candidate captureCommands must match the queue commands exactly before running readiness.",
      `Run ${queueCase.resultEntry.readinessCommand} before apply; readiness rejects stale screenshots, UI hierarchy XML, videos, gfxinfo, focus files, serial mismatches, invalid capture provenance, and thin notes.`,
    ],
    `${manualCase.id} notes review guardrails mismatch`,
  );
  assert(manualCase.evidenceToList.includes(manualCase.canonicalNotesFile), `${manualCase.id} evidence must include canonical notes`);
  for (const artifact of manualCase.queueArtifactEvidence) {
    assert(manualCase.evidenceToList.includes(artifact), `${manualCase.id} evidence must include queue artifact: ${artifact}`);
  }
  assert.equal(
    manualCase.initializationCommand,
    queueCase.resultEntry.initializationCommand,
    `${manualCase.id} initialization command mismatch`,
  );
  assert.equal(manualCase.readinessCommand, queueCase.resultEntry.readinessCommand, `${manualCase.id} readiness command mismatch`);
  assert.equal(manualCase.applyCommand, queueCase.resultEntry.applyCommand, `${manualCase.id} apply command mismatch`);
  assert(
    new RegExp(`### \\d+\\. ${manualCase.id}`).test(nativeManualResultEntryChecklistText) &&
      nativeManualResultEntryChecklistText.includes(manualCase.nextCaptureCommand) &&
      nativeManualResultEntryChecklistText.includes(manualCase.canonicalNotesFile) &&
      nativeManualResultEntryChecklistText.includes(manualCase.candidateCheckBlockedReason) &&
      manualCase.completionBlockersCoveredWhenPassed.every((requirement) =>
        nativeManualResultEntryChecklistText.includes(`\`${requirement}\``),
      ) &&
      manualCase.notesReviewGuardrails.every((guardrail) => nativeManualResultEntryChecklistText.includes(guardrail)),
    `${manualCase.id} result-entry markdown must include case heading, next command, canonical notes, candidate blocked reason, completion blockers, and notes review guardrails`,
  );
}
assert(
  nativeManualResultEntryChecklistText.includes("Summary requirements before readiness/apply") &&
    nativeManualResultEntryChecklistReport.candidateFlow.summaryRequirements.every((requirement) =>
      nativeManualResultEntryChecklistText.includes(requirement),
    ),
  "native manual result-entry checklist markdown must surface candidate summary traceability requirements before readiness/apply",
);
assert.deepEqual(
  nativeManualResultEntryChecklistReport.assertions,
  [...expectedNativeManualResultEntryChecklistAssertions],
  "native manual result-entry checklist assertion list changed unexpectedly",
);
assert(
  /does not connect to a device/.test(nativeManualResultEntryChecklistReport.limitation) &&
    /edit manual-native-results\.json/.test(nativeManualResultEntryChecklistReport.limitation) &&
    /provide native\/manual completion evidence/.test(nativeManualResultEntryChecklistReport.limitation),
  "native manual result-entry checklist limitation must keep completion boundary explicit",
);
assertSourceSnapshotsCurrent(
  "native manual handoff report",
  nativeManualHandoffReport.sourceSnapshots,
  expectedNativeManualHandoffSourceSnapshotFiles,
);
assert.equal(nativeManualHandoffReport.passed, true, "native manual handoff report must pass");
assert.deepEqual(
  nativeManualHandoffReport.manualPlanReport,
  {
    path: "docs/test-cases/manual-native-plan-report.json",
    appSourceFingerprint: manualPlanReport.appSourceFingerprint,
    appSourceFingerprintCurrent: true,
    sourceSnapshotsCurrent: true,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  },
  "native manual handoff report must expose the current manual plan report gate",
);
assert.deepEqual(
  nativeManualHandoffReport.rerunGate,
  nativeManualHandoffReport.connectTarget.rerunGate,
  "native manual handoff top-level rerun gate must mirror connect target",
);
assert.deepEqual(
  nativeManualHandoffReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual handoff top-level rerun gate must mirror native unblocker",
);
assert.equal(
  nativeManualHandoffReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual handoff top-level rerun gate must block repeated native attempts",
);
assert.equal(
  nativeManualHandoffReport.plan.caseCount,
  manualPlanReport.plan.caseCount,
  "native manual handoff case count must match manual plan report",
);
assert.equal(
  nativeManualHandoffReport.plan.requiredCaseCount,
  manualPlanReport.plan.requiredCaseCount,
  "native manual handoff required case count must match manual plan report",
);
assert.equal(
  nativeManualHandoffReport.plan.fixtureCount,
  manualPlanReport.plan.fixtureCount,
  "native manual handoff fixture count must match manual plan report",
);
assert.deepEqual(
  nativeManualHandoffReport.plan.caseIds,
  [...expectedNativeDeviceCaseIds],
  "native manual handoff must expose every required case id",
);
assert.deepEqual(
  nativeManualHandoffReport.plan.requiredFixturePaths,
  nativeManualRunbookReport.verifiedReferences.fixturePaths,
  "native manual handoff fixture paths must match runbook report fixture paths",
);
assert.equal(
  nativeManualHandoffReport.runbook.file,
  "docs/test-cases/native-manual-runbook.md",
  "native manual handoff must point at the runbook",
);
assert.equal(
  nativeManualHandoffReport.runbook.report,
  "docs/test-cases/native-manual-runbook-report.json",
  "native manual handoff must point at the runbook report",
);
for (const command of [
  "npm run test:native-device-evidence",
  "npm run test:native-fixture-staging",
  "npm run test:native-app-launch-prep",
  "npm run test:native-case-evidence",
  "npm run test:native-manual-evidence-gaps",
  "npm run test:native-manual-session-script",
  "bash docs/test-cases/native-manual-device-session.sh",
  "NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  "NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  "NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  "NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
  "NATIVE_SESSION_PHASE=all RUN_NATIVE_SESSION=1 RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
  "npm run test:native-manual-session-preflight",
  "npm run test:native-result-draft",
  "npm run test:native-manual-result-entry-checklist",
  "MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init",
  "MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-readiness",
  "MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-apply",
  "npm run test:native-result-readiness",
  "npm run test:native-result-apply-negative",
  "npm run test:native-manual-handoff",
  "npm run test:native-manual-execution-queue",
  "npm run test:manual-plan",
  "npm run test:local-audit",
  "npm run test:completion-audit",
  "git diff --check",
]) {
  assert(
    nativeManualHandoffReport.runbook.requiredCommands.includes(command),
    `native manual handoff runbook command list must include ${command}`,
  );
}
assert.deepEqual(
  nativeManualHandoffReport.connectTarget,
  {
    sourceReport: "docs/test-cases/native-manual-next-actions-report.json",
    phase: "connect-target",
    status: nativeManualNextActionsReport.recommendedSequence[0].status,
    recommendedAdbCommand: nativeManualNextActionsReport.recommendedSequence[0].recommendedAdbCommand,
    recommendedAdbCommandSource: nativeManualNextActionsReport.recommendedSequence[0].recommendedAdbCommandSource,
    diagnosticAdbCommand: nativeManualNextActionsReport.recommendedSequence[0].diagnosticAdbCommand,
    rerunGate: nativeManualNextActionsReport.recommendedSequence[0].rerunGate,
  },
  "native manual handoff connect-target guidance must mirror next-actions adb handoff guidance",
);
assert.deepEqual(
  nativeManualHandoffReport.recommendedSession,
  nativeManualNextActionsReport.recommendedSession,
  "native manual handoff recommended session must mirror next-actions",
);
assert(
  /before prepare as a local\/session gate/.test(nativeManualHandoffReport.recommendedSession.limitation) &&
    /after prepare as the device-readiness gate before capture/.test(nativeManualHandoffReport.recommendedSession.limitation),
  "native manual handoff recommended session must explain the two preflight roles",
);
assert.equal(
  nativeManualHandoffReport.fixtureStaging.result,
  nativeFixtureStagingReport.assessment.result,
  "native manual handoff fixture staging result mismatch",
);
assert.equal(
  nativeManualHandoffReport.fixtureStaging.manualCasesStillRequired,
  true,
  "native manual handoff fixture staging must keep manual cases required",
);
assert.equal(
  nativeManualHandoffReport.appLaunchPrep.packageName,
  "com.anonymous.bead_count",
  "native manual handoff package name changed unexpectedly",
);
assert.equal(
  nativeManualHandoffReport.appLaunchPrep.mainActivity,
  "com.anonymous.bead_count/.MainActivity",
  "native manual handoff main activity changed unexpectedly",
);
assert.equal(
  nativeManualHandoffReport.appLaunchPrep.result,
  nativeAppLaunchPrepReport.assessment.result,
  "native manual handoff app launch prep result mismatch",
);
assert.equal(
  nativeManualHandoffReport.appLaunchPrep.manualCasesStillRequired,
  true,
  "native manual handoff app launch prep must keep manual cases required",
);
assert.equal(
  nativeManualHandoffReport.caseEvidenceCapture.result,
  nativeCaseEvidenceCaptureReport.assessment.result,
  "native manual handoff case evidence result mismatch",
);
assert.equal(
  nativeManualHandoffReport.caseEvidenceCapture.manualCasesStillRequired,
  true,
  "native manual handoff case capture must keep manual cases required",
);
assert.deepEqual(
  nativeManualHandoffReport.caseEvidenceCapture.captureCommands,
  nativeCaseEvidenceCaptureReport.captureCommands,
  "native manual handoff case capture commands mismatch",
);
assert.equal(
  nativeManualHandoffReport.draft.file,
  "docs/test-cases/manual-native-results.device-draft.json",
  "native manual handoff draft file changed unexpectedly",
);
assert.equal(
  nativeManualHandoffReport.draft.report,
  "docs/test-cases/native-manual-result-draft-report.json",
  "native manual handoff draft report changed unexpectedly",
);
assert.equal(nativeManualHandoffReport.draft.overallStatus, "pending", "native manual handoff draft must remain pending");
assert.equal(
  nativeManualHandoffReport.draft.pending,
  manualPlanReport.plan.requiredCaseCount,
  "native manual handoff draft must keep every required case pending",
);
assert.equal(nativeManualHandoffReport.draft.passed, 0, "native manual handoff draft must not pass cases");
assert.equal(nativeManualHandoffReport.draft.blocked, 0, "native manual handoff draft must not block cases");
assert.equal(nativeManualHandoffReport.draft.failed, 0, "native manual handoff draft must not fail cases");
assert.equal(
  nativeManualHandoffReport.evidenceGaps.file,
  "docs/test-cases/native-manual-evidence-gaps-report.json",
  "native manual handoff evidence gap file changed unexpectedly",
);
assert.equal(
  nativeManualHandoffReport.evidenceGaps.status,
  nativeManualEvidenceGapsReport.status,
  "native manual handoff evidence gap status mismatch",
);
assert.equal(
  nativeManualHandoffReport.evidenceGaps.missingEvidence,
  nativeManualEvidenceGapsReport.totals.missingEvidence,
  "native manual handoff evidence gap missing evidence mismatch",
);
assert.equal(
  nativeManualHandoffReport.evidenceGaps.caseCount,
  nativeManualEvidenceGapsReport.caseCount,
  "native manual handoff evidence gap case count mismatch",
);
assert.equal(
  nativeManualHandoffReport.evidenceGaps.manualCasesStillRequired,
  true,
  "native manual handoff evidence gap summary must keep manual cases required",
);
assert.deepEqual(
  nativeManualHandoffReport.resultEntryChecklist,
  {
    file: "docs/test-cases/native-manual-result-entry-checklist.md",
    report: "docs/test-cases/native-manual-result-entry-checklist-report.json",
    sessionPreflightReport: "docs/test-cases/native-manual-session-preflight-report.json",
    command: "npm run test:native-manual-result-entry-checklist",
    status: nativeManualResultEntryChecklistReport.status,
    caseCount: nativeManualResultEntryChecklistReport.summary.caseCount,
    captureCommandCount: nativeManualResultEntryChecklistReport.summary.captureCommandCount,
    blockedResultEntryCaseCount: nativeManualResultEntryChecklistReport.summary.blockedResultEntryCaseCount,
    resultEntrySummary: nativeManualSessionPreflightReport.resultEntrySummary,
    suggestedCandidateFile: nativeManualResultEntryChecklistReport.candidateFlow.suggestedCandidateFile,
    candidateCheckStatus: nativeManualResultEntryChecklistReport.candidateFlow.candidateCheckStatus,
    candidateCheckBlockedReason: nativeManualResultEntryChecklistReport.candidateFlow.candidateCheckBlockedReason,
    requiredFieldsToUpdate: nativeManualResultEntryChecklistReport.candidateFlow.requiredFieldsToUpdate,
    completionBlockerCoverage: nativeManualResultEntryChecklistReport.completionBlockerCoverage,
    completionBoundary: nativeManualResultEntryChecklistReport.completionBoundary,
    manualCasesStillRequired: nativeManualResultEntryChecklistReport.summary.manualCasesStillRequired,
  },
  "native manual handoff must expose result-entry checklist artifacts and summary",
);
assert.deepEqual(
  nativeManualHandoffReport.resultEntryChecklist.completionBlockerCoverage,
  nativeManualResultEntryChecklistReport.completionBlockerCoverage,
  "native manual handoff result-entry blocker coverage must mirror the result-entry checklist report",
);
assert.deepEqual(
  nativeManualHandoffReport.resultEntryChecklist.completionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native manual handoff result-entry completion boundary must mirror the result-entry checklist report",
);
assert.equal(
  nativeManualHandoffReport.resultEntryChecklist.completionBoundary.isCompletionEvidence,
  false,
  "native manual handoff must not treat result-entry checklist as completion evidence",
);
assert.deepEqual(
  nativeManualHandoffReport.resultEntryChecklist.resultEntrySummary,
  {
    status: nativeManualResultEntryChecklistReport.summary.status,
    caseCount: nativeManualResultEntryChecklistReport.summary.caseCount,
    pendingSkeletonCaseCount: nativeManualResultEntryChecklistReport.summary.pendingSkeletonCaseCount,
    blockedResultEntryCaseCount: nativeManualResultEntryChecklistReport.summary.blockedResultEntryCaseCount,
    requiredFieldCount: nativeManualResultEntryChecklistReport.summary.requiredFieldCount,
    requiredEvidencePromptCount: nativeManualResultEntryChecklistReport.summary.requiredEvidencePromptCount,
    requiredStepPromptCount: nativeManualResultEntryChecklistReport.summary.requiredStepPromptCount,
    expectedResultPromptCount: nativeManualResultEntryChecklistReport.summary.expectedResultPromptCount,
    requiredOutcomeNoteCount: nativeManualResultEntryChecklistReport.summary.requiredOutcomeNoteCount,
    completionBlockerReferenceCount: nativeManualResultEntryChecklistReport.summary.completionBlockerReferenceCount,
    evidenceToListCount: nativeManualResultEntryChecklistReport.summary.evidenceToListCount,
    queueArtifactEvidenceCount: nativeManualResultEntryChecklistReport.summary.queueArtifactEvidenceCount,
    captureManifestReadyCommandCount: nativeManualResultEntryChecklistReport.summary.captureManifestReadyCommandCount,
    captureManifestMissingArtifactCount: nativeManualResultEntryChecklistReport.summary.captureManifestMissingArtifactCount,
    defaultCandidateExists: nativeManualResultEntryChecklistReport.summary.defaultCandidateExists,
  },
  "native manual handoff result-entry workload must mirror the result-entry checklist summary",
);
assert.deepEqual(
  nativeManualHandoffReport.resultEntryChecklist.resultEntrySummary,
  nativeManualSessionPreflightReport.resultEntrySummary,
  "native manual handoff result-entry workload must mirror session preflight",
);
assert.equal(nativeManualHandoffReport.apply.status, nativeManualResultApplyReport.status, "native manual handoff apply status mismatch");
assert.equal(nativeManualHandoffReport.apply.applied, nativeManualResultApplyReport.applied, "native manual handoff apply result mismatch");
assert.equal(
  nativeManualHandoffReport.apply.target,
  "docs/test-cases/manual-native-results.json",
  "native manual handoff apply target changed unexpectedly",
);
assert.equal(
  nativeManualHandoffReport.apply.file,
  "docs/test-cases/native-manual-result-apply-report.json",
  "native manual handoff must expose result apply report",
);
assert.equal(
  nativeManualHandoffReport.apply.candidateInitReport,
  "docs/test-cases/native-manual-result-candidate-init-report.json",
  "native manual handoff must expose result candidate init report",
);
assert.equal(
  nativeManualHandoffReport.apply.readinessReport,
  "docs/test-cases/native-manual-result-readiness-report.json",
  "native manual handoff must expose result readiness report",
);
assert.equal(
  nativeManualHandoffReport.apply.readinessNegativeReport,
  "docs/test-cases/native-manual-result-readiness-negative-report.json",
  "native manual handoff must expose result readiness negative report",
);
assert.equal(
  nativeManualHandoffReport.apply.negativeReport,
  "docs/test-cases/native-manual-result-apply-negative-report.json",
  "native manual handoff must expose result apply negative report",
);
for (const requiredCase of requiredApplyNegativeCases) {
  assert(
    nativeManualHandoffReport.apply.rejectedCandidateCases.includes(requiredCase),
    `native manual handoff apply guardrail list must include ${requiredCase}`,
  );
}
assert.equal(
  nativeManualHandoffReport.auditIntegration.packageScript,
  "test:native-manual-handoff",
  "native manual handoff must expose its package script",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.evidenceGapScript,
  "test:native-manual-evidence-gaps",
  "native manual handoff must expose evidence gap package script",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.executionQueueScript,
  "test:native-manual-execution-queue",
  "native manual handoff must expose execution queue package script",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.resultEntryChecklistScript,
  "test:native-manual-result-entry-checklist",
  "native manual handoff must expose result-entry checklist package script",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.resultCandidateInitScript,
  "test:native-result-candidate-init",
  "native manual handoff must expose result candidate init package script",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.resultCandidateInitVerifyScript,
  "test:native-result-candidate-init-verify",
  "native manual handoff must expose result candidate init verifier package script",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.resultReadinessScript,
  "test:native-result-readiness",
  "native manual handoff must expose result readiness package script",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.resultReadinessNegativeScript,
  "test:native-result-readiness-negative",
  "native manual handoff must expose result readiness negative package script",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.localAuditGapStep,
  "native-manual-evidence-gaps",
  "native manual handoff must expose evidence gap local audit step",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.localAuditExecutionQueueStep,
  "native-manual-execution-queue",
  "native manual handoff must expose execution queue local audit step",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.localAuditResultEntryChecklistStep,
  "native-manual-result-entry-checklist",
  "native manual handoff must expose result-entry checklist local audit step",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.localAuditResultCandidateInitStep,
  "native-result-candidate-init-verify",
  "native manual handoff must expose result candidate init local audit step",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.localAuditResultReadinessStep,
  "native-result-readiness-noop",
  "native manual handoff must expose result readiness local audit step",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.localAuditResultReadinessNegativeStep,
  "native-result-readiness-negative",
  "native manual handoff must expose result readiness negative local audit step",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.localAuditStep,
  "native-manual-handoff",
  "native manual handoff must expose its local audit step",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditGapArtifact,
  "docs/test-cases/native-manual-evidence-gaps-report.json",
  "native manual handoff must expose completion audit evidence gap artifact",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditExecutionQueueArtifact,
  "docs/test-cases/native-manual-execution-queue-report.json",
  "native manual handoff must expose completion audit execution queue artifact",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditResultEntryChecklistArtifact,
  "docs/test-cases/native-manual-result-entry-checklist-report.json",
  "native manual handoff must expose completion audit result-entry checklist artifact",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditResultCandidateInitArtifact,
  "docs/test-cases/native-manual-result-candidate-init-report.json",
  "native manual handoff must expose completion audit result candidate init artifact",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditResultReadinessArtifact,
  "docs/test-cases/native-manual-result-readiness-report.json",
  "native manual handoff must expose completion audit result readiness artifact",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditResultReadinessNegativeArtifact,
  "docs/test-cases/native-manual-result-readiness-negative-report.json",
  "native manual handoff must expose completion audit result readiness negative artifact",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditArtifact,
  "docs/test-cases/native-manual-handoff-report.json",
  "native manual handoff must expose completion audit artifact",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditGapSnapshotKey,
  "nativeManualEvidenceGaps",
  "native manual handoff must expose completion audit evidence gap snapshot key",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditExecutionQueueSnapshotKey,
  "nativeManualExecutionQueue",
  "native manual handoff must expose completion audit execution queue snapshot key",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditResultEntryChecklistSnapshotKey,
  "nativeManualResultEntryChecklist",
  "native manual handoff must expose completion audit result-entry checklist snapshot key",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditResultCandidateInitSnapshotKey,
  "nativeManualResultCandidateInit",
  "native manual handoff must expose completion audit result candidate init snapshot key",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditResultReadinessSnapshotKey,
  "nativeManualResultReadiness",
  "native manual handoff must expose completion audit result readiness snapshot key",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditResultReadinessNegativeSnapshotKey,
  "nativeManualResultReadinessNegative",
  "native manual handoff must expose completion audit result readiness negative snapshot key",
);
assert.equal(
  nativeManualHandoffReport.auditIntegration.completionAuditSnapshotKey,
  "nativeManualHandoff",
  "native manual handoff must expose completion audit snapshot key",
);
assert.equal(
  nativeManualHandoffReport.caseHandoff.length,
  manualPlanReport.plan.requiredCaseCount,
  "native manual handoff must include every case handoff entry",
);
for (const caseHandoff of nativeManualHandoffReport.caseHandoff) {
  assert(
    expectedNativeDeviceCaseIds.includes(caseHandoff.id as (typeof expectedNativeDeviceCaseIds)[number]),
    `native manual handoff has unexpected case id ${caseHandoff.id}`,
  );
  const planCase = manualNativePlan.cases.find((manualCase) => manualCase.id === caseHandoff.id);
  assert(planCase, `${caseHandoff.id} handoff must match a manual plan case`);
  const expectedCaseMatrix =
    expectedNativeManualExecutionQueueCaseMatrix[caseHandoff.id as keyof typeof expectedNativeManualExecutionQueueCaseMatrix];
  assert(expectedCaseMatrix, `${caseHandoff.id} handoff must have an expected case matrix`);
  const expectedCompletionBlockersCoveredWhenPassed = expectedCompletionBlockersCoveredWhenPassedForCase(caseHandoff.id);
  assert.deepEqual(
    caseHandoff.completionBlockersCoveredWhenPassed,
    expectedCompletionBlockersCoveredWhenPassed,
    `${caseHandoff.id} handoff completion blocker coverage mismatch`,
  );
  assert(
    caseHandoff.completionBlockersCoveredWhenPassed.length > 0,
    `${caseHandoff.id} handoff must expose which completion blockers it can close after passing`,
  );
  assert.equal(caseHandoff.category, expectedCaseMatrix.category, `${caseHandoff.id} handoff category changed unexpectedly`);
  assert.equal(
    caseHandoff.fixtureCount,
    planCase.fixtures.length,
    `${caseHandoff.id} handoff fixture count must match plan fixtures`,
  );
  assert.equal(
    caseHandoff.requiredEvidenceCount,
    expectedCaseMatrix.requiredEvidenceCount,
    `${caseHandoff.id} handoff required evidence count changed unexpectedly`,
  );
  assert.equal(
    caseHandoff.draftEvidenceCount,
    expectedCaseMatrix.draftEvidenceCount,
    `${caseHandoff.id} handoff draft evidence count changed unexpectedly`,
  );
  assert.equal(
    caseHandoff.requiredEvidenceCount,
    planCase.requiredEvidence.length,
    `${caseHandoff.id} handoff required evidence count must match plan evidence requirements`,
  );
  assert.equal(
    caseHandoff.requiredEvidenceChecklistCount,
    caseHandoff.requiredEvidenceCount,
    `${caseHandoff.id} handoff required evidence checklist count must match plan evidence requirements`,
  );
  assert.equal(
    caseHandoff.requiredStepChecklistCount,
    planCase.steps.length,
    `${caseHandoff.id} handoff required step checklist count must match plan steps`,
  );
  assert.equal(
    caseHandoff.expectedResultChecklistCount,
    planCase.expectedResults.length,
    `${caseHandoff.id} handoff expected result checklist count must match plan expected results`,
  );
  assert(caseHandoff.captureCommand.includes(`CASE_ID=${caseHandoff.id}`), `${caseHandoff.id} handoff capture command mismatch`);
  assert.deepEqual(
    caseHandoff.captureCommands,
    nativeCaseEvidenceCaptureReport.captureCommands[caseHandoff.id],
    `${caseHandoff.id} handoff capture commands must match case evidence capture report`,
  );
  assert.equal(
    caseHandoff.captureCommands.length,
    expectedCaseMatrix.captureCommandCount,
    `${caseHandoff.id} handoff capture command count changed unexpectedly`,
  );
  assert.equal(
    caseHandoff.draftCaptureCommands.length,
    expectedCaseMatrix.captureCommandCount,
    `${caseHandoff.id} handoff draft capture command count changed unexpectedly`,
  );
  assert.deepEqual(
    caseHandoff.captureCommands,
    caseHandoff.draftCaptureCommands,
    `${caseHandoff.id} handoff capture commands must match draft capture commands`,
  );
  for (const command of caseHandoff.draftCaptureCommands) {
    assert(command.includes(`CASE_ID=${caseHandoff.id}`), `${caseHandoff.id} handoff draft capture command mismatch`);
    assert(command.includes("CAPTURE_LABEL="), `${caseHandoff.id} handoff draft capture command must set CAPTURE_LABEL`);
    assert(
      command.includes("npm run test:native-case-evidence"),
      `${caseHandoff.id} handoff draft capture command must use the native case evidence helper`,
    );
  }
  assert(
    caseHandoff.notesTemplate === `docs/test-cases/native-device-evidence/${caseHandoff.id}-notes.template.txt`,
    `${caseHandoff.id} handoff notes template mismatch`,
  );
}
assert(
  /does not execute native picker/.test(nativeManualHandoffReport.limitation) &&
    /must not be treated as completion evidence/.test(nativeManualHandoffReport.limitation),
  "native manual handoff limitation must keep completion boundary explicit",
);
assertSourceSnapshotsCurrent(
  "native direct build attempt report",
  nativeDirectBuildAttemptReport.sourceSnapshots,
  expectedNativeDirectBuildAttemptSourceSnapshotFiles,
);
assert.equal(nativeDirectBuildAttemptReport.passed, true, "native direct build attempt report must pass");
assert.equal(nativeDirectBuildAttemptReport.disposablePrebuild.androidDirPresent, true, "native direct build must record generated android project");
assert.equal(nativeDirectBuildAttemptReport.disposablePrebuild.wrapperPresent, true, "native direct build must record Gradle wrapper");
assert(
  nativeDirectBuildAttemptReport.disposablePrebuild.gradleDistribution.includes("gradle-9.3.1-bin.zip"),
  "native direct build must record Gradle distribution",
);
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.prebuild.generatedApplicationId,
  "com.anonymous.bead_count",
  "native direct build must record generated applicationId",
);
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.result,
  "apk_built_with_mirrors",
  "native direct build result changed unexpectedly",
);
assert.equal(nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.apk.presentAtGeneration, true, "native direct build must record generated APK");
assert(nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.apk.bytes > 1024 * 1024, "native direct build APK file is empty or truncated");
assert.deepEqual(
  nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.apk.appSourceFingerprint,
  manualPlanReport.appSourceFingerprint,
  "native direct build debug APK fingerprint must match manual plan app source fingerprint",
);
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.apk.applicationId,
  "com.anonymous.bead_count",
  "native direct build APK applicationId mismatch",
);
assert.equal(nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.apk.outputFile, "app-debug.apk", "native direct build output file mismatch");
assert.equal(nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.buildLog.buildSuccessful, true, "native direct build must record BUILD SUCCESSFUL");
assert.equal(nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.buildLog.completedAssembleDebug, true, "native direct build must record assembleDebug");
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.releaseGradleBuild.result,
  "release_apk_built_with_embedded_js_bundle",
  "native direct release build result changed unexpectedly",
);
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.releaseGradleBuild.apk.presentAtGeneration,
  true,
  "native direct build must record generated release APK",
);
assert(
  nativeDirectBuildAttemptReport.observedAttempt.releaseGradleBuild.apk.bytes > 1024 * 1024,
  "native direct release build APK file is empty or truncated",
);
assert.deepEqual(
  nativeDirectBuildAttemptReport.observedAttempt.releaseGradleBuild.apk.appSourceFingerprint,
  nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.apk.appSourceFingerprint,
  "native direct build release APK fingerprint must match debug APK fingerprint",
);
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.releaseGradleBuild.apk.applicationId,
  "com.anonymous.bead_count",
  "native direct release build APK applicationId mismatch",
);
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.releaseGradleBuild.apk.outputFile,
  "app-release.apk",
  "native direct release build output file mismatch",
);
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.releaseGradleBuild.buildLog.buildSuccessful,
  true,
  "native direct build must record release BUILD SUCCESSFUL",
);
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.releaseGradleBuild.buildLog.completedAssembleRelease,
  true,
  "native direct build must record assembleRelease",
);
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.releaseGradleBuild.buildLog.createdEmbeddedJsBundle,
  true,
  "native direct build must record release embedded JS bundle creation",
);
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.workaround.gradleWrapperChangedInDisposableCopy,
  true,
  "native direct build must record Gradle mirror workaround",
);
assert.equal(
  nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.workaround.mavenMirrorsChangedInDisposableCopy,
  true,
  "native direct build must record Maven mirror workaround",
);
assert(
  nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.networkProbe?.redirectLocation.includes(
    "github.com/gradle/gradle-distributions",
  ),
  "native direct build must record Gradle distribution GitHub redirect",
);
assert(
  (nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.networkProbe?.partialZipBytes ?? 0) > 0,
  "native direct build must record partial Gradle wrapper zip evidence",
);
assert(
  /Build success does not execute OS pickers/.test(nativeDirectBuildAttemptReport.limitation),
  "native direct build limitation must keep runtime validation gap explicit",
);
assertSourceSnapshotsCurrent(
  "Android emulator probe report",
  androidEmulatorProbeReport.sourceSnapshots,
  expectedAndroidEmulatorProbeSourceSnapshotFiles,
);
assert.equal(androidEmulatorProbeReport.passed, true, "Android emulator probe report must pass");
assert.equal(
  androidEmulatorProbeReport.reusedExistingBootProbe,
  true,
  "Android emulator probe report must refresh snapshots by reusing existing boot probe evidence",
);
assert(androidEmulatorProbeReport.refreshedAt, "Android emulator probe reuse must record refreshedAt");
assert.equal(androidEmulatorProbeReport.sdk.adbExists, true, "Android emulator probe must find adb");
assert.equal(androidEmulatorProbeReport.sdk.emulatorExists, true, "Android emulator probe must find emulator");
assert.equal(androidEmulatorProbeReport.sdk.localLibsPresent, true, "Android emulator probe must record local emulator libraries");
assert.equal(androidEmulatorProbeReport.avd.configExists, true, "Android emulator probe must find the AVD config");
assert.equal(androidEmulatorProbeReport.avd.name, "bead_count_api35_light", "Android emulator probe AVD name changed unexpectedly");
assert.equal(androidEmulatorProbeReport.avd.configSummary.api, "android-35/google_apis/x86_64", "Android emulator probe API mismatch");
assert.equal(androidEmulatorProbeReport.bootProbe.attempted, true, "Android emulator probe must attempt startup");
assert.equal(androidEmulatorProbeReport.bootProbe.reachedStartup, true, "Android emulator probe must reach startup");
assert.equal(androidEmulatorProbeReport.bootProbe.adbOnline, true, "Android emulator probe must reach adb-online state");
assert(
  ["system_boot_completed", "adb_online_without_system_boot"].includes(androidEmulatorProbeReport.bootProbe.result),
  "Android emulator probe boot result changed unexpectedly",
);
assert(
  /does not install or launch the Expo app/.test(androidEmulatorProbeReport.limitation),
  "Android emulator probe limitation must keep app execution gap explicit",
);
assertSourceSnapshotsCurrent(
  "native readiness report",
  nativeReadinessReport.sourceSnapshots,
  expectedNativeReadinessSourceSnapshotFiles,
);
assert.equal(
  nativeReadinessReport.automatedNativeReady,
  nativeReadinessReport.readiness.androidAutomatedReady || nativeReadinessReport.readiness.iosAutomatedReady,
  "native readiness aggregate does not match platform readiness",
);
assert.equal(
  nativeReadinessReport.manualExpoStartReady,
  nativeReadinessReport.readiness.manualExpoStartReady,
  "native manual readiness aggregate does not match detailed readiness",
);
assert(
  nativeReadinessReport.environment.HOME.length > 0,
  "native readiness report must record environment HOME",
);
assert(
  nativeReadinessReport.androidSdkCandidates.length >= 4,
  "native readiness report must record Android SDK candidate paths",
);
assert(nativeReadinessReport.androidEmulatorProbe, "native readiness must include Android emulator probe summary");
assert.equal(
  nativeReadinessReport.androidEmulatorProbe.bootProbe.bootCompleted,
  androidEmulatorProbeReport.bootProbe.bootCompleted,
  "native readiness emulator probe summary must match the saved probe report",
);
assert.deepEqual(
  nativeReadinessReport.rerunGate,
  nativeReadinessReport.nativeManualStatus.rerunGate,
  "native readiness top-level rerun gate must mirror native/manual status",
);
assert.deepEqual(
  nativeReadinessReport.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native readiness top-level rerun gate must mirror native unblocker",
);
assert.equal(
  nativeReadinessReport.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native readiness top-level rerun gate must block repeated native attempts",
);
assert.deepEqual(
  nativeReadinessReport.nativeManualStatus,
  {
    status: nativeManualExecutionQueueReport.status,
    caseCount: nativeManualExecutionQueueReport.totals.caseCount,
    manualCasesStillRequired: nativeManualExecutionQueueReport.manualCasesStillRequired,
    manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
    missingEvidence: nativeManualExecutionQueueReport.totals.missingEvidence,
    missingRequiredEvidence: nativeManualExecutionQueueReport.totals.missingRequiredEvidence,
    missingRequiredSteps: nativeManualExecutionQueueReport.totals.missingRequiredSteps,
    missingExpectedResults: nativeManualExecutionQueueReport.totals.missingExpectedResults,
    missingRequiredOutcomeNotes: nativeManualExecutionQueueReport.totals.missingRequiredOutcomeNotes,
    captureCommandCount: nativeManualExecutionQueueReport.totals.captureCommandCount,
    captureManifestReadyCommandCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount,
    captureManifestMissingArtifactCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
    captureManifestAllCommandsReady: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.allCommandsReady,
    suggestedCandidate: nativeManualResultCandidateInitReport.suggestedCandidate,
    defaultCandidateExists: nativeManualResultCandidateInitReport.defaultCandidateExists,
    defaultSuggestedCandidateBlocked: nativeManualResultCandidateInitReport.defaultSuggestedCandidateBlocked,
    rerunGate: nativeManualNextActionsReport.recommendedSequence[0].rerunGate,
  },
  "native readiness native/manual status must mirror execution queue and candidate init reports",
);
assert.deepEqual(
  nativeReadinessReport.nativeManualStatus.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native readiness native/manual status must expose the native unblocker rerun gate",
);
assert.equal(
  nativeReadinessReport.nativeManualStatus.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native readiness native/manual status must not permit repeating blocked native attempts without a new target signal",
);
assert.deepEqual(
  nativeReadinessReport.recommendedNativeManualSession,
  {
    preflightCommand: nativeManualNextActionsReport.recommendedSession.preflightCommand,
    recommendedConnectedDeviceSequence: nativeManualNextActionsReport.recommendedSession.recommendedConnectedDeviceSequence,
    guardedAllInOneCommand: nativeManualNextActionsReport.recommendedSession.guardedAllInOneCommand,
    resultEntryChecklist: nativeManualNextActionsReport.recommendedSession.resultEntryChecklist,
    resultEntryCompletionBoundary: nativeManualResultEntryChecklistReport.completionBoundary,
    candidateCommands: nativeManualResultCandidateInitReport.commands,
  },
  "native readiness recommended native/manual session must mirror next-actions and candidate init reports",
);
assert.deepEqual(
  nativeReadinessReport.recommendedNativeManualSession.resultEntryChecklist,
  nativeManualNextActionsReport.recommendedSession.resultEntryChecklist,
  "native readiness recommended session must expose result-entry checklist artifacts",
);
assert.deepEqual(
  nativeReadinessReport.recommendedNativeManualSession.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native readiness recommended session must expose result-entry completion boundary",
);
assert.equal(
  nativeReadinessReport.recommendedNativeManualSession.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native readiness recommended session must not treat result-entry checklist as completion evidence",
);
assert(
  nativeReadinessReport.blockers.some((blocker) => blocker.area === "native-manual-evidence"),
  "native readiness blockers must keep remaining native/manual evidence explicit",
);
assert(
  /mirrors the current native\/manual execution queue/.test(nativeReadinessReport.limitation),
  "native readiness limitation must mention mirrored native/manual queue status",
);
assertSourceSnapshotsCurrent(
  "manual native plan report",
  manualPlanReport.sourceSnapshots,
  expectedManualPlanSourceSnapshotFiles,
);
assertSourceSnapshotsCurrent(
  "manual native negative report",
  manualPlanNegativeReport.sourceSnapshots,
  expectedManualPlanNegativeSourceSnapshotFiles,
);
assert.equal(manualPlanReport.appSourceFingerprint.algorithm, "sha256", "manual/native plan report must use sha256 app source fingerprint");
assert.equal(
  manualPlanReport.appSourceFingerprint.value,
  currentAppSourceFingerprint,
  "manual/native plan report app source fingerprint is stale",
);
assert.deepEqual(
  manualPlanReport.appSourceFingerprint.files,
  [...APP_SOURCE_FINGERPRINT_FILES],
  "manual/native plan report app source fingerprint files changed unexpectedly",
);
assert.equal(
  manualPlanReport.plan.caseCount,
  expectedNativeDeviceCaseIds.length,
  "manual/native plan case count changed unexpectedly",
);
assert.equal(
  manualPlanReport.plan.caseCount,
  manualPlanReport.plan.requiredCaseCount,
  "manual/native plan should keep all cases required until final completion",
);
assert.deepEqual(
  manualPlanReport.plan.caseIds,
  [...expectedNativeDeviceCaseIds],
  "manual/native plan case matrix changed unexpectedly",
);
assert.equal(
  manualPlanReport.plan.fixtureCount,
  expectedManualNativeFixtureIds.length,
  "manual/native plan fixture count changed unexpectedly",
);
assert.deepEqual(
  manualPlanReport.plan.fixtureIds,
  [...expectedManualNativeFixtureIds],
  "manual/native plan fixture matrix changed unexpectedly",
);
assert.deepEqual(
  manualPlanReport.plan.categories,
  [...expectedManualNativeCategories],
  "manual/native plan category matrix changed unexpectedly",
);
const manualEvidenceCaseIds = new Set(Object.keys(manualPlanReport.results.evidenceCounts));
assert.equal(
  manualEvidenceCaseIds.size,
  expectedNativeDeviceCaseIds.length,
  "manual/native evidence counts must keep every required case id",
);
for (const caseId of expectedNativeDeviceCaseIds) {
  assert(manualEvidenceCaseIds.has(caseId), `manual/native evidence counts are missing required case: ${caseId}`);
}
assert.deepEqual(
  manualPlanReport.results.evidenceCounts,
  expectedManualNativeEvidenceCounts,
  "manual/native result evidence count matrix changed unexpectedly",
);
const manualExpectedCompletionBlockerCaseIds = new Set(
  Object.keys(manualPlanReport.results.expectedCompletionBlockersCoveredWhenPassed),
);
assert.equal(
  manualExpectedCompletionBlockerCaseIds.size,
  expectedNativeDeviceCaseIds.length,
  "manual/native expected completion blocker coverage must keep every required case id",
);
for (const caseId of expectedNativeDeviceCaseIds) {
  const expectedCompletionBlockersCoveredWhenPassed = expectedCompletionBlockersCoveredWhenPassedForCase(caseId);
  const resultEntryCase = nativeManualResultEntryChecklistReport.cases.find((manualCase) => manualCase.id === caseId);
  const nextActionCase = nextActionCapturePhase.cases.find((manualCase) => manualCase.id === caseId);
  const runbookCase = nativeManualRunbookReport.caseCoverage.find((manualCase) => manualCase.id === caseId);
  assert(resultEntryCase, `${caseId} expected blocker coverage is missing result-entry checklist case`);
  assert(nextActionCase, `${caseId} expected blocker coverage is missing next-actions case`);
  assert(runbookCase, `${caseId} expected blocker coverage is missing runbook case`);
  assert(
    expectedCompletionBlockersCoveredWhenPassed.length > 0,
    `${caseId} expected blocker coverage must list at least one objective blocker`,
  );
  assert.deepEqual(
    manualPlanReport.results.expectedCompletionBlockersCoveredWhenPassed[caseId],
    expectedCompletionBlockersCoveredWhenPassed,
    `${caseId} manual/native plan expected blocker coverage must match objective blocker coverage`,
  );
  assert.deepEqual(
    manualPlanReport.results.expectedCompletionBlockersCoveredWhenPassed[caseId],
    resultEntryCase.completionBlockersCoveredWhenPassed,
    `${caseId} manual/native plan expected blocker coverage must mirror result-entry checklist`,
  );
  assert.deepEqual(
    manualPlanReport.results.expectedCompletionBlockersCoveredWhenPassed[caseId],
    nextActionCase.completionBlockersCoveredWhenPassed,
    `${caseId} manual/native plan expected blocker coverage must mirror next-actions`,
  );
  assert.deepEqual(
    manualPlanReport.results.expectedCompletionBlockersCoveredWhenPassed[caseId],
    runbookCase.completionBlockersCoveredWhenPassed,
    `${caseId} manual/native plan expected blocker coverage must mirror runbook coverage`,
  );
}
const manualRunbookCaseIds = new Set(nativeManualRunbookReport.caseCoverage.map((manualCase) => manualCase.id));
const manualDraftCoverageCaseIds = new Set(nativeManualRunbookReport.draft.evidenceCoverage.map((draftCase) => draftCase.id));
for (const caseId of expectedNativeDeviceCaseIds) {
  assert(manualRunbookCaseIds.has(caseId), `native manual runbook coverage is missing required case: ${caseId}`);
  assert(manualDraftCoverageCaseIds.has(caseId), `native manual draft coverage is missing required case: ${caseId}`);
}
if (!manualPlanReport.manualCompletionAchieved) {
  const manualBlockerByCaseId = new Map(manualPlanReport.blockers.map((blocker) => [blocker.caseId, blocker]));
  const manualBlockerCaseIds = new Set(manualBlockerByCaseId.keys());
  assert.equal(
    manualBlockerCaseIds.size,
    expectedNativeDeviceCaseIds.length,
    "unfinished manual/native results must keep every required case blocked or otherwise unfinished",
  );
  for (const caseId of expectedNativeDeviceCaseIds) {
    assert(manualBlockerCaseIds.has(caseId), `unfinished manual/native results are missing blocker case: ${caseId}`);
    const blocker = manualBlockerByCaseId.get(caseId) as { evidenceCount: number; evidence: string[] };
    assert.deepEqual(
      manualPlanReport.results.completionBlockersCoveredWhenPassed[caseId],
      [],
      `${caseId} unfinished manual/native live result must not claim completion blocker coverage`,
    );
    assert.equal(
      blocker.evidenceCount,
      manualPlanReport.results.evidenceCounts[caseId],
      `${caseId} manual/native blocker evidence count must match result evidence count`,
    );
    assert.equal(blocker.evidence.length, blocker.evidenceCount, `${caseId} manual/native blocker evidence list is stale`);
    assert.equal(
      blocker.evidenceCount,
      expectedManualNativeEvidenceCounts[caseId],
      `${caseId} manual/native blocker saved evidence count changed unexpectedly`,
    );
    for (const evidencePath of blocker.evidence) {
      assert(isRepoRelativePath(evidencePath), `${caseId} manual/native blocker evidence path must be repo-relative`);
      if (evidencePath !== COMPLETION_AUDIT_REPORT_ARTIFACT) {
        assert(fileExists(evidencePath), `${caseId} manual/native blocker evidence is missing: ${evidencePath}`);
      }
    }
  }
}
assert.equal(
  Object.keys(manualPlanReport.results.evidenceCounts).length,
  manualPlanReport.plan.requiredCaseCount,
  "manual/native plan report must include evidence counts for every required case",
);
for (const [caseId, evidenceCount] of Object.entries(manualPlanReport.results.evidenceCounts)) {
  assert.equal(
    evidenceCount,
    expectedManualNativeEvidenceCounts[caseId as keyof typeof expectedManualNativeEvidenceCounts],
    `${caseId} saved evidence count changed unexpectedly`,
  );
}
assert.equal(manualPlanNegativeReport.passed, true, "manual negative verification report must pass");
const requiredManualNegativeCases = [
  "summary-status-mismatch",
  "executed-at-not-iso",
  "summary-window-reversed",
  "executed-at-outside-summary-window",
  "todo-placeholder-in-executed-result",
  "duplicate-evidence",
  "absolute-evidence-path",
  "unsupported-relative-evidence-path",
  "blocked-blank-text-evidence",
  "blocked-invalid-json-evidence",
  "blocked-invalid-png-evidence",
  "blocked-invalid-webp-evidence",
  "symlink-evidence",
  "passed-still-blocked",
  "passed-missing-capture-commands",
  "passed-summary-still-blocked",
  "passed-summary-environment-missing-package",
  "passed-summary-environment-missing-build-source",
  "passed-summary-missing-executed-environment",
  "passed-summary-missing-executed-tester",
  "passed-environment-missing-package",
  "passed-environment-missing-device-model",
  "passed-environment-missing-android-version",
  "passed-environment-missing-build-source",
  "passed-environment-missing-current-app-source-fingerprint",
  "passed-environment-stale-app-source-fingerprint",
  "passed-notes-missing-current-app-source-fingerprint",
  "passed-flat-png-evidence",
  "passed-missing-base-device-evidence",
  "passed-base-adb-without-online-device",
  "passed-base-adb-loose-device-row",
  "passed-human-review-base-adb-without-online-device",
  "passed-human-review-missing-current-screen",
  "passed-base-screenshot-status-missing",
  "passed-base-screenshot-status-serial-mismatch",
  "passed-base-screenshot-status-wrong-output",
  "passed-base-screenshot-status-missing-fingerprint",
  "passed-base-screenshot-status-stale-sha",
  "passed-base-device-props-too-thin",
  "passed-base-device-props-raw-lines",
  "passed-base-device-props-placeholder",
  "passed-base-device-props-serial-mismatch",
  "passed-notes-outside-device-evidence",
  "passed-duplicate-case-notes-evidence",
  "passed-notes-missing-tester",
  "passed-notes-missing-iso-time",
  "passed-notes-missing-package",
  "passed-notes-missing-evidence-review",
  "passed-notes-thin-evidence-review",
  "passed-notes-missing-reviewed-evidence-files",
  "passed-notes-duplicate-reviewed-evidence-files-section",
  "passed-notes-missing-reviewed-evidence-path",
  "passed-only-notes-case-specific-evidence",
  "passed-text-only-case-specific-evidence",
  "passed-case-screenshot-status-missing",
  "passed-case-screenshot-status-wrong-output",
  "passed-case-screenshot-status-serial-mismatch",
  "passed-case-screenshot-status-stale-sha",
  "passed-case-capture-provenance-missing",
  "passed-case-capture-provenance-label-mismatch",
  "passed-case-capture-provenance-serial-mismatch",
  "passed-case-capture-provenance-package-missing",
  "passed-case-capture-provenance-stale-fingerprint",
  "passed-case-capture-provenance-boundary-missing",
  "passed-case-foreground-focus-missing",
  "passed-case-foreground-wrong-app",
  "passed-case-foreground-serial-mismatch",
  "passed-fake-mp4-evidence",
  "passed-mp4-status-missing",
  "passed-mp4-status-wrong-output",
  "passed-mp4-status-serial-mismatch",
  "passed-mp4-status-pull-serial-mismatch",
  "passed-mp4-status-stale-sha",
  "passed-human-review-without-native-screen",
  "passed-human-review-with-unrelated-native-screen",
  "passed-human-review-missing-reviewed-web-report",
  "passed-human-review-screenshot-status-missing",
  "passed-human-review-screenshot-status-wrong-output",
  "passed-human-review-screenshot-status-serial-mismatch",
  "passed-human-review-screenshot-status-stale-sha",
  "passed-missing-semantic-outcome",
  "passed-missing-required-evidence-checklist-item",
  "passed-missing-required-step-checklist-item",
  "passed-missing-expected-result-checklist-item",
  "passed-missing-required-outcome-note-item",
  "passed-missing-excel-import-outcome",
  "passed-missing-backup-missing-image-outcome",
  "passed-missing-backup-dirty-sanitization-outcome",
  "passed-missing-backup-invalid-fixtures-outcome",
  "passed-template-evidence",
  "passed-capture-template-as-notes",
  "passed-notes-template-warning",
  "passed-notes-missing-reviewed-base-device-evidence-path",
  "passed-notes-reviewed-evidence-narrative-only",
  "passed-notes-missing-reviewed-notes-evidence-path",
  "passed-notes-reviewed-undeclared-evidence",
  "passed-notes-reviewed-undeclared-report-evidence",
];
assert.equal(
  manualPlanNegativeReport.caseCount,
  requiredManualNegativeCases.length,
  "manual negative verification must keep every required invalid result shape",
);
assert.deepEqual(
  manualPlanNegativeReport.cases.filter((negativeCase) => !negativeCase.passed),
  [],
  "manual negative verification has failed cases",
);
assert.equal(
  manualPlanNegativeReport.sourceResults,
  "docs/test-cases/manual-native-results.json",
  "manual negative verification source results path changed unexpectedly",
);
for (const negativeCase of manualPlanNegativeReport.cases) {
  assert.equal(negativeCase.fixture, "removed after verifier rejection", `${negativeCase.id} manual negative fixture must be removed`);
  assert.equal(negativeCase.exitCode, 1, `${negativeCase.id} manual negative case must exit with code 1`);
  assert.equal(negativeCase.signal, null, `${negativeCase.id} manual negative case must exit without a signal`);
  assert(negativeCase.expectedError.length > 0, `${negativeCase.id} manual negative case must record its expected error`);
  assert(negativeCase.matchedError.length > 0, `${negativeCase.id} manual negative case must record its matched error`);
  assert(
    negativeCase.stdoutTail.some((line) => line.includes("test:manual-plan")),
    `${negativeCase.id} manual negative case must record manual-plan command stdout`,
  );
  const expectedErrorPattern = new RegExp(negativeCase.expectedError);
  assert(
    expectedErrorPattern.test(negativeCase.matchedError),
    `${negativeCase.id} manual negative case matched error must satisfy the expected rejection pattern`,
  );
  assert(
    negativeCase.stderrTail.some((line) => line.includes("Node.js")),
    `${negativeCase.id} manual negative case must record rejecting process stderr`,
  );
}
const actualManualNegativeCases = new Set(manualPlanNegativeReport.cases.map((negativeCase) => negativeCase.id));
for (const requiredCase of requiredManualNegativeCases) {
  assert(
    actualManualNegativeCases.has(requiredCase),
    `manual negative verification must cover invalid result shape: ${requiredCase}`,
  );
}
assert(
  manualPlanNegativeReport.cases.some(
    (negativeCase) =>
      negativeCase.id === "passed-summary-missing-executed-environment" &&
      /passed environment must be listed exactly in manual summary environments/.test(negativeCase.expectedError),
  ),
  "manual negative verification must cover passed summaries that omit an executed environment",
);
assert(
  manualPlanNegativeReport.cases.some(
    (negativeCase) =>
      negativeCase.id === "passed-summary-missing-executed-tester" &&
      /passed tester must be listed exactly in manual summary testedBy/.test(negativeCase.expectedError),
  ),
  "manual negative verification must cover passed summaries that omit an executed tester",
);
assert(
  /rejects inconsistent, placeholder, or semantically incomplete native\/manual results/.test(manualPlanNegativeReport.limitation),
  "manual negative verification limitation must describe rejected result shapes",
);
const manualPlanVerifierSource = readText("scripts/verify-manual-plan.ts");
assert(
  manualPlanVerifierSource.includes("captureCommandExpectedArtifacts") &&
    manualPlanVerifierSource.includes("CAPTURE_VIDEO=1") &&
    manualPlanVerifierSource.includes("caseVideoStatusPath") &&
    manualPlanVerifierSource.includes("caseScreenshotStatusPath") &&
    manualPlanVerifierSource.includes("caseForegroundFocusPath") &&
    manualPlanVerifierSource.includes("caseForegroundActivityPath") &&
    manualPlanVerifierSource.includes("foreground evidence must show com.anonymous.bead_count") &&
    manualPlanVerifierSource.includes("passed capture evidence must use the same adb serial for media and foreground") &&
    manualPlanVerifierSource.includes("passed capture command CASE_ID mismatch") &&
    manualPlanVerifierSource.includes("passed evidence must include ${expectedArtifacts.label}"),
  "manual plan verifier must derive required media, media-status, foreground, UI hierarchy, and UI-status evidence from each capture command before accepting passed native/manual results",
);
assert.equal(
  pixelbeadsPatternMetadata.name,
  "Pixelbeads Cute Cat Perler Bead Pattern",
  "Pixelbeads fixture name changed unexpectedly",
);
assert.equal(
  pixelbeadsPatternMetadata.sourcePage,
  "https://pixelbeads.org/patterns/cute-cat-perler-bead-pattern",
  "Pixelbeads fixture source page changed unexpectedly",
);
assert.equal(
  pixelbeadsPatternMetadata.sourceImage,
  "https://assets.pixelbeads.org/patterns/cute-cat-perler-bead-pattern.webp?v=2026-05-19T06%3A18%3A46.646049%2B00%3A00",
  "Pixelbeads fixture source image changed unexpectedly",
);
assert.equal(
  pixelbeadsPatternMetadata.localImage,
  "docs/test-cases/patterns/pixelbeads-cute-cat.webp",
  "Pixelbeads fixture local image path changed unexpectedly",
);
assert.equal(pixelbeadsPatternMetadata.format, "webp", "Pixelbeads fixture format must stay WebP");
assert(fileExists(pixelbeadsPatternMetadata.localImage), "Pixelbeads fixture local image is missing");
assert(isWebpArtifact(pixelbeadsPatternMetadata.localImage), "Pixelbeads fixture local image must be a valid WebP");
assert.equal(
  pixelbeadsPatternMetadata.downloadedAt,
  "2026-07-27T09:56:00.000Z",
  "Pixelbeads fixture download timestamp changed unexpectedly",
);
assert(
  !Number.isNaN(Date.parse(pixelbeadsPatternMetadata.downloadedAt)),
  "Pixelbeads fixture download timestamp must be parseable",
);
assert(
  /real public pattern image/.test(pixelbeadsPatternMetadata.manualTestPurpose),
  "Pixelbeads fixture purpose must describe real public pattern usage",
);
assert.deepEqual(
  pixelbeadsPatternMetadata.expectedSummaryFromSourcePage,
  {
    totalBeads: 680,
    colorCount: 15,
    gridSize: "28 x 32",
  },
  "Pixelbeads fixture source summary changed unexpectedly",
);
assert.deepEqual(
  pixelbeadsPatternMetadata.expectedCountsFromSourcePage,
  expectedPixelbeadsCounts,
  "Pixelbeads fixture source counts changed unexpectedly",
);
assert.equal(
  pixelbeadsPatternMetadata.expectedCountsFromSourcePage.length,
  pixelbeadsPatternMetadata.expectedSummaryFromSourcePage.colorCount,
  "Pixelbeads fixture color-count summary must match count rows",
);
assert.equal(
  pixelbeadsPatternMetadata.expectedCountsFromSourcePage.reduce((total, item) => total + item.count, 0),
  pixelbeadsPatternMetadata.expectedSummaryFromSourcePage.totalBeads,
  "Pixelbeads fixture bead-count summary must match count rows",
);
assert.equal(
  new Set(pixelbeadsPatternMetadata.expectedCountsFromSourcePage.map((item) => item.mard)).size,
  pixelbeadsPatternMetadata.expectedCountsFromSourcePage.length,
  "Pixelbeads fixture MARD rows must be unique",
);
for (const countRow of pixelbeadsPatternMetadata.expectedCountsFromSourcePage) {
  assert(/^[A-Z]\d+$/.test(countRow.mard), `Pixelbeads fixture MARD code is invalid: ${countRow.mard}`);
  assert(/^#[0-9A-F]{6}$/.test(countRow.hex), `Pixelbeads fixture hex code is invalid: ${countRow.hex}`);
  assert(countRow.count > 0, `Pixelbeads fixture count must be positive: ${countRow.mard}`);
}
assert(
  /Covered by Web UI automation/.test(pixelbeadsPatternMetadata.automationStatus) &&
    /Native device or simulator import still needs direct validation/.test(pixelbeadsPatternMetadata.automationStatus),
  "Pixelbeads fixture automation status must keep Web coverage and native gap explicit",
);
if (manualPlanReport.manualCompletionAchieved) {
  assert.equal(manualPlanReport.blockers.length, 0, "passed manual/native plan cannot have blockers");
  assert.equal(
    manualPlanReport.results.passed,
    manualPlanReport.plan.requiredCaseCount,
    "passed manual/native plan must pass every required case",
  );
} else {
  assert(
    /Pending or blocked results intentionally keep final completion blocked/.test(manualPlanReport.limitation),
    "manual/native plan limitation must keep unfinished result status explicit",
  );
}

const nativeTooling = {
  adb: {
    available: Boolean(nativeReadinessReport.commands.adb?.available),
    path: nativeReadinessReport.commands.adb?.path,
    source: nativeReadinessReport.commands.adb?.source,
    version: nativeReadinessReport.commands.adb?.version,
    onPath: nativeUnblockerReport.currentEnvironment.adbOnPath,
    recommendedCommand: nativeUnblockerReport.currentEnvironment.recommendedAdbCommand,
    connectedDeviceCount: nativeReadinessReport.adbDevices.connectedDeviceCount,
    onlineDeviceCount: nativeUnblockerReport.adb.onlineDeviceCount,
  },
  emulator: {
    available: Boolean(nativeReadinessReport.commands.emulator?.available),
    path: nativeReadinessReport.commands.emulator?.path,
    source: nativeReadinessReport.commands.emulator?.source,
    version: nativeReadinessReport.commands.emulator?.version,
    hardwareAccelerationAvailable: nativeUnblockerReport.acceleration.hardwareAcceleratedEmulatorAvailable,
    kvmUnavailable: nativeUnblockerReport.acceleration.kvmUnavailable,
    configuredAvds: nativeUnblockerReport.avd.names,
  },
  xcrun: {
    available: commandAvailable("xcrun"),
    reportAvailable: Boolean(nativeReadinessReport.commands.xcrun?.available),
  },
  localUnblockerAvailable: nativeUnblockerReport.assessment.localUnblockerAvailable,
  unblockerResult: nativeUnblockerReport.assessment.result,
  unblockerReason: nativeUnblockerReport.assessment.reason,
};
assert.equal(nativeTooling.adb.available, true, "native tooling summary must expose adb availability");
assert.equal(nativeTooling.emulator.available, true, "native tooling summary must expose emulator availability");
assert.equal(nativeTooling.adb.onPath, false, "native tooling summary must preserve that adb is not on PATH in this shell");
assert.equal(
  nativeTooling.adb.recommendedCommand,
  nativeUnblockerReport.currentEnvironment.recommendedAdbCommand,
  "native tooling summary must expose the recommended adb command",
);
assert.equal(
  nativeTooling.localUnblockerAvailable,
  nativeUnblockerReport.assessment.localUnblockerAvailable,
  "native tooling summary must mirror native unblocker availability",
);
assert.equal(
  nativeTooling.emulator.hardwareAccelerationAvailable,
  false,
  "native tooling summary must keep the current no-KVM emulator blocker visible",
);
assert.equal(
  nativeTooling.adb.onlineDeviceCount,
  0,
  "native tooling summary must keep the current no-online-device blocker visible",
);
const manualNativeCovered = manualPlanReport.manualCompletionAchieved;

const checklist: ChecklistItem[] = [
  {
    requirement: "查看库存数量",
    evidence: [
      "App.tsx renders header overview totals and inventory cells",
      "tests/web-ui.spec.ts verifies seeded inventory summaries plus header pattern readiness on desktop and mobile",
      "docs/test-cases/web-ui-run-report.json records a fresh desktop/mobile Playwright run",
      "docs/test-cases/ui-artifact-report.json validates saved inventory screenshots",
    ],
    artifacts: ["App.tsx", "tests/web-ui.spec.ts", "docs/test-cases/web-ui-run-report.json", "docs/test-cases/ui-artifact-report.json"],
    commands: ["npm run test:web-run-report", "npm run test:ui-artifacts"],
    status: "covered",
  },
  {
    requirement: "单色/批量增删库存数量",
    evidence: [
      "scripts/verify-core.ts covers positive deltas, negative deltas, and lower-bound clamping",
      "scripts/verify-core.ts pins natural MARD sorting so suggestions, inventory, low-stock rows, pattern shortages, pattern deduct deltas, and pattern workbook rows keep prefix-number order",
      "tests/web-ui.spec.ts covers single MARD input, MARD suggestion selection with paired COCO fill, COCO-only input, missing and invalid single amounts, negative edit, batch edit with shared or per-row quantities, missing batch amounts, batch palette shortcut/reset, and Excel deltas",
      "docs/test-cases/web-ui-run-report.json records a fresh desktop/mobile Playwright run",
    ],
    artifacts: ["scripts/verify-core.ts", "tests/web-ui.spec.ts", "docs/test-cases/core-report.json", "docs/test-cases/web-ui-run-report.json"],
    commands: ["npm run test:core", "npm run test:web-run-report"],
    status: "covered",
  },
  {
    requirement: "查询指定颜色库存数量",
    evidence: [
      "tests/web-ui.spec.ts verifies MARD query in the smoke flow, COCO query in the direct-actions flow, query-to-edit handoff, query clear from the result card, and explicit empty-state feedback for an unknown color code",
      "docs/test-cases/web-ui-run-report.json records a fresh desktop/mobile Playwright run",
    ],
    artifacts: ["tests/web-ui.spec.ts", "docs/test-cases/web-ui-run-report.json", "docs/test-cases/ui/desktop-direct-actions-report.json"],
    commands: ["npm run test:web-run-report", "npm run test:ui-artifacts"],
    status: "covered",
  },
  {
    requirement: "方便使用：常用流程可快捷完成且状态清晰",
    evidence: [
      "tests/web-ui.spec.ts verifies ergonomic shortcuts including inventory-list search, query-to-edit handoff, query-to-replenishment batch fill, low-stock replenishment from inventory, data overview, and active account cards, bottom tab suggestion cleanup, MARD/COCO paired suggestions, batch palette fill, and batch reset",
      "docs/test-cases/ui/desktop-direct-actions-report.json and mobile counterpart preserve direct-action usability checks for suggestions, clears, previews, shortcuts, and notices",
      "docs/test-cases/ui/desktop-account-management-report.json and mobile counterpart preserve account-list search, summaries, inline rename cancel/save labels, delete impact summaries, and disabled last-account delete controls with visible reason copy",
      "docs/test-cases/interaction-feedback-report.json verifies long-action labels, disabled conflicting controls, non-mutating cancellation, and completion or failure notices across common workflows",
      "docs/test-cases/interactive-accessibility-report.json verifies interactive controls expose stable labels, roles, input states, and progress semantics",
      "docs/test-cases/web-ui-run-report.json records the desktop/mobile Playwright run covering inventory, query, account, backup, pattern, busy, and persistence flows",
    ],
    artifacts: [
      "tests/web-ui.spec.ts",
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/ui-artifact-report.json",
      "docs/test-cases/interaction-feedback-report.json",
      "docs/test-cases/interactive-accessibility-report.json",
      "docs/test-cases/ui/desktop-direct-actions-report.json",
      "docs/test-cases/ui/mobile-direct-actions-report.json",
      "docs/test-cases/ui/desktop-account-management-report.json",
      "docs/test-cases/ui/mobile-account-management-report.json",
      "docs/test-cases/ui/desktop-busy-interactions-report.json",
      "docs/test-cases/ui/mobile-busy-interactions-report.json",
    ],
    commands: ["npm run test:web-run-report", "npm run test:ui-artifacts", "npm run test:interaction-feedback", "npm run test:interactive-accessibility"],
    status: manualNativeCovered ? "covered" : "partial",
    gap: manualNativeCovered
      ? undefined
      : "Native picker, share-sheet, gesture, and runtime usability still need device or simulator observation before app-level convenience is fully verified.",
  },
  {
    requirement: "导入拼豆图纸并自动识别数量",
    evidence: [
      "tests/web-ui.spec.ts imports generated JPEG and downloaded Pixelbeads WebP fixtures through the Web picker",
      "tests/web-ui.spec.ts verifies invalid Web pattern image import shows a failure notice and clears the busy state",
      "docs/test-cases/web-ui-run-report.json records fresh generated JPEG and real WebP pattern import Playwright tests",
      "docs/test-cases/ui/desktop-real-pattern-import-report.json records the real WebP source fixture",
      "docs/test-cases/native-bundle-report.json verifies Android and iOS platform bundles resolve native imports",
      "docs/test-cases/android-emulator-probe-report.json records Android SDK/AVD adb-online boot probe status",
      "docs/test-cases/native-launch-attempt-report.json records that API 30 emulator app launch crashed during Expo Go fetch",
      "docs/test-cases/native-direct-build-attempt-report.json records that direct debug and release APK builds succeed with mirror/JDK workarounds",
      "docs/test-cases/native-launch-attempt-report.json records that API 35 debug APK install and MainActivity launch reached an ANR before picker execution",
      "docs/test-cases/native-launch-attempt-report.json records that API 35 release APK reached ReactNativeJS main and hasShownUi=true, but systemui ANR blocked picker execution",
      "docs/test-cases/native-launch-attempt-report.json records that API 30 direct release APK install broke package service before app launch",
      "docs/test-cases/native-launch-attempt-report.json records that a headless optimized APK direct start reached foreground MainActivity, but the follow-up UI smoke run hung before picker execution",
      "docs/test-cases/native-launch-attempt-report.json records that persisted package probing found the APK but am start failed before picker execution",
      "docs/test-cases/native-launch-attempt-report.json records that a recommended-port headless probe avoided the outside-range port warning but did not complete boot or reach picker execution",
      "docs/test-cases/native-launch-attempt-report.json records that a quick UI capture probe reached am start and captured a PNG, but not usable app UI or picker execution",
      "docs/test-cases/native-unblocker-report.json records that no adb device is online, hardware-accelerated emulator execution is unavailable, and prior package-reuse/quick-capture probes did not yield usable app UI",
      "docs/test-cases/native-device-evidence-report.json records whether a connected native target can provide base device/app artifacts for manual picker evidence",
      "scripts/verify-native-contracts.ts statically checks the native ImagePicker branch",
      "docs/test-cases/native-readiness-report.json records native launch readiness plus the native/manual queue, recommended device-session sequence, and completed-candidate gate",
      "docs/test-cases/manual-native-plan-report.json enumerates required native ImagePicker execution cases",
    ],
    artifacts: [
      "tests/web-ui.spec.ts",
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/ui/desktop-real-pattern-import-report.json",
      "docs/test-cases/patterns/pixelbeads-cute-cat.webp",
      "docs/test-cases/native-launch-attempt-report.json",
      "docs/test-cases/native-device-evidence-report.json",
      "docs/test-cases/manual-native-plan-report.json",
    ],
    commands: [
      "npm run test:ui-artifacts",
      "npm run test:web-run-report",
      "npm run test:native-launch-attempt",
      "npm run test:native-device-evidence",
      "npm run test:manual-plan",
    ],
    status: manualNativeCovered ? "covered" : "partial",
    gap: manualNativeCovered ? undefined : "Native ImagePicker import still needs a simulator or real-device run.",
  },
  {
    requirement: "识别优先级：标注色号栏优先，其次网格 RGB 匹配",
    evidence: [
      "scripts/verify-core.ts verifies legend-usage wins over a conflicting grid fixture",
      "scripts/verify-core.ts verifies two-color legend usage wins over a conflicting grid fixture and reads B-series labels",
      "scripts/verify-core.ts verifies extended single-letter and ZG-series MARD legend prefixes before falling back to grid colors",
      "scripts/verify-core.ts verifies grid-color-count on a generated grid fixture",
      "scripts/verify-core.ts verifies grid-color-count on a non-29px rectangular grid fixture using detected grid lines",
      "scripts/verify-core.ts verifies grid-color-count keeps a one-cell rare color and a single-color grid",
      "tests/web-ui.spec.ts verifies the labeled color table priority note on generated legend imports",
      "tests/web-ui.spec.ts verifies fallback grid-color recognition note when no trusted labeled color table is found on the downloaded WebP fixture",
      "tests/web-ui.spec.ts verifies the real WebP detail header shows the grid-color method and persisted total bead count",
      "docs/test-cases/web-ui-run-report.json records fresh generated JPEG and real WebP recognition Playwright tests",
    ],
    artifacts: [
      "scripts/verify-core.ts",
      "src/lib/patternRecognition.ts",
      "docs/test-cases/core-report.json",
      "docs/test-cases/patterns/generated-extended-prefix-legend-pattern.jpg",
      "docs/test-cases/web-ui-run-report.json",
    ],
    commands: ["npm run test:core", "npm run test:web-run-report"],
    status: "covered",
  },
  {
    requirement: "显示识别方式",
    evidence: [
      "App.tsx renders recognition method explanation, pattern detail method headers, and pattern detail recognition notes",
      "tests/web-ui.spec.ts verifies legend-usage and grid-color method labels plus priority/fallback notes in detail views",
      "docs/test-cases/web-ui-run-report.json records fresh generated JPEG and real WebP detail-view tests",
    ],
    artifacts: ["App.tsx", "tests/web-ui.spec.ts", "docs/test-cases/web-ui-run-report.json", "docs/test-cases/ui/desktop-pattern-import-report.json"],
    commands: ["npm run test:web-run-report", "npm run test:ui-artifacts"],
    status: "covered",
  },
  {
    requirement: "统计图纸所需数量是否充足",
    evidence: [
      "scripts/verify-core.ts verifies per-color pattern shortage calculation, missing bead totals, and natural shortage sorting",
      "tests/web-ui.spec.ts verifies pattern list stock readiness, first missing color, total missing bead count, readiness filters, pattern-list search, pattern detail current-stock or shortage rows, and direct detail-to-batch shortage fill",
      "tests/web-ui.spec.ts verifies shortage dialog totals, copying shortages into batch inventory input, normal deduct blocking on shortages, forced deduct clamping missing inventory, and rollback restoring actual deducted inventory",
      "docs/test-cases/ui/desktop-pattern-actions-report.json and mobile counterpart preserve stock readiness, shortage, deduct, rollback, and fill-shortage UI checks",
      "docs/test-cases/core-report.json records B2 shortage detection and pattern shortage sort evidence",
    ],
    artifacts: [
      "scripts/verify-core.ts",
      "tests/web-ui.spec.ts",
      "docs/test-cases/core-report.json",
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/ui/desktop-pattern-actions-report.json",
      "docs/test-cases/ui/mobile-pattern-actions-report.json",
    ],
    commands: ["npm run test:core", "npm run test:web-run-report", "npm run test:ui-artifacts"],
    status: "covered",
  },
  {
    requirement: "支持切换账号、重命名和安全删除账号",
    evidence: [
      "tests/web-ui.spec.ts verifies account switching, account creation, blank-name create disabling, account-list inventory, pattern bead totals, low-stock replenishment needs, active-account card replenishment fill, transient input and filter reset after switching, inline rename with explicit cancel and save labels, blank-name rename save disabling, account-delete impact summaries, account-save busy states for rename and delete, non-active delete, active delete fallback, and last-account delete disabling with visible reason copy",
      "docs/test-cases/web-ui-run-report.json records fresh account switching and account management Playwright tests",
      "docs/test-cases/ui/desktop-account-management-report.json and mobile counterpart preserve the account-management test method",
    ],
    artifacts: [
      "tests/web-ui.spec.ts",
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/ui/desktop-account-management-report.json",
      "docs/test-cases/ui/mobile-account-management-report.json",
    ],
    commands: ["npm run test:web-run-report", "npm run test:ui-artifacts"],
    status: "covered",
  },
  {
    requirement: "支持导入导出账号内容",
    evidence: [
      "scripts/verify-core.ts validates backup ZIP manifest, account metadata, inventory, patterns, and pattern image inclusion",
      "scripts/verify-core.ts validates Excel delta parsing ignores rows with missing quantities",
      "tests/web-ui.spec.ts validates Web backup download and Web backup import into another account",
      "docs/test-cases/web-ui-run-report.json records fresh Web backup export and import Playwright tests",
      "docs/test-cases/native-bundle-report.json verifies Android and iOS platform bundle generation",
      "docs/test-cases/android-emulator-probe-report.json records Android SDK/AVD adb-online boot probe status",
      "docs/test-cases/native-launch-attempt-report.json records that the Expo Android launch attempt did not install or open the app",
      "docs/test-cases/native-direct-build-attempt-report.json records that direct APK build produced debug and release APKs",
      "docs/test-cases/native-launch-attempt-report.json records that debug APK install and launch reached ANR before native backup or share-sheet execution",
      "docs/test-cases/native-launch-attempt-report.json records that release APK install and launch reached ReactNativeJS main but systemui ANR blocked native backup/share-sheet interaction",
      "docs/test-cases/native-launch-attempt-report.json records that API 30 release APK direct install failed before backup/share-sheet execution because package service died",
      "docs/test-cases/native-launch-attempt-report.json records that a headless optimized APK direct start reached foreground MainActivity, but a follow-up adb-shell hang blocked backup/share-sheet interaction",
      "docs/test-cases/native-launch-attempt-report.json records that persisted package probing stayed on FallbackHome instead of app UI",
      "docs/test-cases/native-launch-attempt-report.json records that a recommended-port headless probe stopped before install, backup, or share-sheet interaction",
      "docs/test-cases/native-launch-attempt-report.json records that a quick UI capture probe still did not reach backup or share-sheet interaction",
      "docs/test-cases/native-unblocker-report.json records that this host currently has no online adb device or hardware-accelerated emulator path for native backup/share-sheet validation",
      "docs/test-cases/native-device-evidence-report.json records whether a connected native target can provide base device/app artifacts for backup/share-sheet evidence",
      "scripts/verify-native-contracts.ts statically checks native DocumentPicker and share-sheet branches",
      "docs/test-cases/native-file-helper-report.json validates file:// Excel and backup parsing helpers with injected base64 reader",
      "docs/test-cases/native-readiness-report.json records native launch readiness plus the native/manual queue, recommended device-session sequence, and completed-candidate gate",
      "docs/test-cases/manual-native-plan-report.json enumerates required native backup import and export share-sheet cases",
    ],
    artifacts: [
      "scripts/verify-core.ts",
      "src/lib/files.ts",
      "docs/test-cases/core-report.json",
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/native-file-helper-report.json",
      "docs/test-cases/native-launch-attempt-report.json",
      "docs/test-cases/manual-native-plan-report.json",
    ],
    commands: [
      "npm run test:core",
      "npm run test:web-run-report",
      "npm run test:native-file-helpers",
      "npm run test:native-launch-attempt",
      "npm run test:manual-plan",
    ],
    status: manualNativeCovered ? "covered" : "partial",
    gap: manualNativeCovered
      ? undefined
      : "Native backup import/export picker and share-sheet behavior still need simulator or real-device execution.",
  },
  {
    requirement: "使用功能按钮时不能无提示卡住，长操作完成时提示",
    evidence: [
      "App.tsx uses busy labels and disables long-action buttons while busy",
      "tests/web-ui.spec.ts verifies completion notices for inventory, pattern, backup, account, and export actions",
      "tests/web-ui.spec.ts verifies busy live regions and disabled file-action controls before Web file selection completes",
      "docs/test-cases/web-ui-run-report.json records fresh completion-notice Playwright tests",
      "docs/test-cases/interaction-feedback-report.json verifies source and saved-Web-report contracts for busy states, cancellation notices, completion notices, and disabled controls",
      "docs/test-cases/disabled-state-consistency-report.json verifies complex disabled controls keep visual, text, and accessibility disabled states aligned",
      "docs/test-cases/text-input-disabled-consistency-report.json verifies busy-disabled inputs keep visual, editable, and accessibility disabled states aligned",
      "docs/test-cases/ui-artifact-report.json records saved Web busy-interaction reports for Excel, backup, and pattern imports",
      "scripts/verify-native-contracts.ts verifies Excel, backup, recognition, and Expo FileSystem tools are deferred from app startup",
      "src/lib/patternRecognition.ts yields during long recognition loops",
      "src/lib/files.ts yields around Excel parsing, workbook export, browser download conversion, backup ZIP generation, and backup ZIP parsing",
      "docs/test-cases/ui-artifact-report.json pins heavy file import/export UI-yield source checks",
      "docs/test-cases/native-bundle-report.json verifies native-platform JS bundle generation succeeds",
      "docs/test-cases/android-emulator-probe-report.json records that this lightweight emulator reaches adb-online but does not run the app",
      "docs/test-cases/native-launch-attempt-report.json records that API 30 emulator launch crashed before runtime observation",
      "docs/test-cases/native-direct-build-attempt-report.json records that direct debug and release APK builds succeeded",
      "docs/test-cases/native-launch-attempt-report.json records that API 35 debug APK launch reached MainActivity but was marked not responding with 100% janky frames",
      "docs/test-cases/native-launch-attempt-report.json records that API 35 release APK launch reached ReactNativeJS main and hasShownUi=true, but the emulator still showed a systemui ANR with 100% janky frames",
      "docs/test-cases/native-launch-attempt-report.json records that API 30 release APK could not be launched because install broke package service",
      "docs/test-cases/native-launch-attempt-report.json records that a headless optimized APK direct start reached foreground MainActivity, but still showed 100% janky frames and system ANR pressure",
      "docs/test-cases/native-launch-attempt-report.json records that persisted package probing captured a system screenshot but could not launch bead_count UI",
      "docs/test-cases/native-launch-attempt-report.json records that a recommended-port headless probe did not reach sys.boot_completed=1, install, or runtime responsiveness observation",
      "docs/test-cases/native-launch-attempt-report.json records that a quick UI capture probe got am start and screencap evidence but still lacked usable app UI or responsiveness validation",
      "docs/test-cases/native-unblocker-report.json records that current local native execution still needs a KVM-capable host or real Android device",
      "docs/test-cases/native-device-evidence-report.json records whether a connected native target can provide base runtime artifacts before manual responsiveness testing",
      "docs/test-cases/native-readiness-report.json records whether native runtime observation can be launched here and mirrors the remaining native/manual responsiveness evidence queue",
      "docs/test-cases/manual-native-plan-report.json enumerates required native responsiveness observations",
    ],
    artifacts: [
      "App.tsx",
      "src/lib/patternRecognition.ts",
      "src/lib/files.ts",
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/interaction-feedback-report.json",
      "docs/test-cases/disabled-state-consistency-report.json",
      "docs/test-cases/text-input-disabled-consistency-report.json",
      "docs/test-cases/ui-artifact-report.json",
      "docs/test-cases/native-contract-report.json",
      "docs/test-cases/native-launch-attempt-report.json",
      "docs/test-cases/manual-native-plan-report.json",
    ],
    commands: [
      "npm run test:web-run-report",
      "npm run test:interaction-feedback",
      "npm run test:disabled-state-consistency",
      "npm run test:text-input-disabled-consistency",
      "npm run test:native-contracts",
      "npm run test:native-launch-attempt",
      "npm run test:manual-plan",
    ],
    status: manualNativeCovered ? "covered" : "partial",
    gap: manualNativeCovered ? undefined : "Native runtime responsiveness still needs device or simulator observation.",
  },
  {
    requirement: "UI 符合现代审美且可读",
    evidence: [
      "tests/web-ui.spec.ts layout audit checks text overflow, touch targets, overlap, and text contrast",
      "docs/test-cases/web-ui-run-report.json records a fresh desktop/mobile Playwright UI run",
      "docs/test-cases/ui/desktop-layout-audit-report.json and mobile counterpart have empty issues arrays",
      uiArtifactMatrixEvidence,
      "docs/test-cases/visual-review-report.json verifies saved screenshots are non-blank and visually varied",
      "docs/test-cases/web-visual-review-report.json records Web screenshot visual review as passed with no unresolved issues",
      "docs/test-cases/design-system-report.json verifies source guardrails for radius, typography, palette variety, stable dimensions, touch targets, and readable inventory swatches",
      "docs/test-cases/native-launch-attempt-report.json records that native screen review could not be reached through the emulator launch attempt",
      "docs/test-cases/native-direct-build-attempt-report.json records that direct APK build produced app-debug.apk and app-release.apk",
      "docs/test-cases/native-launch-attempt-report.json records saved API 35 debug and release native launch screenshots, but focused ANR dialogs prevent visual approval",
      "docs/test-cases/native-launch-attempt-report.json records that API 30 release APK could not produce native screenshots because install failed before launch",
      "docs/test-cases/native-launch-attempt-report.json records that the headless optimized direct-start run had focus/pid evidence but no usable screenshot or touch-flow evidence because the UI smoke run hung in adb shell",
      "docs/test-cases/native-launch-attempt-report.json records that persisted package probing produced only FallbackHome system UI, not usable app screens",
      "docs/test-cases/native-launch-attempt-report.json records that a recommended-port headless probe produced no app screenshot or native visual evidence",
      "docs/test-cases/native-launch-attempt-report.json records that a quick UI capture probe produced a mostly dark screenshot rather than usable bead_count screens",
      "docs/test-cases/native-unblocker-report.json records that no current local device/emulator path can produce the remaining native visual/gesture evidence",
      "docs/test-cases/native-device-evidence-report.json records whether a connected native target can provide base screenshot and foreground artifacts for native visual/gesture review",
      "docs/test-cases/native-readiness-report.json records whether native screen review can be launched here and mirrors the remaining native/manual visual evidence queue",
      "docs/test-cases/manual-native-plan-report.json enumerates required human visual review evidence",
    ],
    artifacts: [
      "docs/test-cases/ui-artifact-report.json",
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/visual-review-report.json",
      "docs/test-cases/web-visual-review-report.json",
      "docs/test-cases/design-system-report.json",
      "docs/test-cases/native-launch-attempt-report.json",
      "docs/test-cases/manual-native-plan-report.json",
    ],
    commands: [
      "npm run test:ui-artifacts",
      "npm run test:web-run-report",
      "npm run test:visual-review",
      "npm run test:web-visual-review",
      "npm run test:design-system",
      "npm run test:native-launch-attempt",
      "npm run test:manual-plan",
    ],
    status: manualNativeCovered ? "covered" : "partial",
    gap: manualNativeCovered
      ? undefined
      : "Native screen review, touch gesture review, and real-device visual judgment still need simulator or device evidence.",
  },
  {
    requirement: "自行生成并保存测试用例、方式和结果",
    evidence: [
      "scripts/verify-core.ts generates local pattern fixtures",
      "docs/test-cases/web-ui-run-report.json stores the fresh Playwright Web UI execution summary",
      "docs/test-cases/local-audit-report.json records the latest locally executable verification sweep",
      "tests/web-ui.spec.ts generates Web Excel and backup fixtures",
      "docs/test-cases/ stores generated reports, screenshots, fixtures, and metadata",
      "docs/test-cases/web-visual-review.json stores Web visual review notes",
      "docs/test-cases/native-file-helper-report.json stores native-style file URI helper verification",
      "docs/test-cases/manual-native-plan.json and manual-native-results.template.json store the native/manual verification plan",
      "docs/test-cases/native-readiness-report.json stores current native validation readiness, native/manual blocker counts, recommended session commands, and completed-candidate gate state",
      "docs/test-cases/native-bundle-report.json stores Android and iOS native-platform bundle generation evidence",
      "docs/test-cases/android-emulator-probe-report.json stores Android SDK, AVD, acceleration, adb-online, and boot probe evidence",
      "docs/test-cases/native-launch-attempt-report.json stores Android API 30 boot-completed Expo launch failure evidence, API 30 direct release install package-service failure evidence, API 35 debug APK ANR evidence, API 35 release APK system-ANR blocker evidence, headless optimized direct-start foreground evidence, headless UI smoke adb-shell blocker evidence, persisted package FallbackHome screenshot evidence, persisted package am-start failure evidence, recommended-port boot-incomplete evidence, and quick screenshot non-usable-UI evidence",
      "docs/test-cases/native-unblocker-report.json stores the current no-device/no-KVM native unblocker assessment",
      "docs/test-cases/native-device-evidence-report.json stores the current connected-device evidence collection result",
      "docs/test-cases/native-app-launch-prep-report.json stores APK install and foreground-launch readiness for a connected adb target",
      "docs/test-cases/native-case-evidence-capture-report.json stores per-case native screenshot/focus/logcat capture readiness and command examples",
      "docs/test-cases/native-case-evidence-negative-report.json stores invalid CASE_ID and CAPTURE_LABEL rejection evidence for the native capture helper",
      "docs/test-cases/native-case-evidence-queue-preflight-report.json stores adb-free parameter preflight evidence for every generated native/manual capture command",
      "docs/test-cases/native-manual-evidence-gaps-report.json lists present and missing native/manual evidence before result entry",
      "docs/test-cases/native-manual-handoff-report.json verifies native/manual handoff consistency across the plan, runbook, draft, apply helpers, and audits",
      "docs/test-cases/native-direct-build-attempt-report.json stores direct prebuild, mirror-based Gradle debug/release build success, embedded release JS bundle, and generated APK evidence",
      "docs/test-cases/test-evidence-integrity-report.json verifies saved evidence files are non-empty except known zero-output native command captures, parseable, UTF-8 text, and have expected signatures except named negative fixtures",
      "docs/verification.md lists commands, generated cases, manual plan, and environment notes",
    ],
    artifacts: [
      "docs/test-cases/local-audit-report.json",
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/test-evidence-integrity-report.json",
      "docs/test-cases/manual-native-plan.json",
      "docs/test-cases/native-manual-runbook.md",
      "docs/test-cases/native-manual-evidence-gaps-report.json",
      "docs/test-cases/native-manual-handoff-report.json",
      "docs/test-cases/native-app-launch-prep-report.json",
      "docs/test-cases/native-case-evidence-capture-report.json",
      "docs/test-cases/native-case-evidence-negative-report.json",
      "docs/test-cases/native-case-evidence-queue-preflight-report.json",
      "docs/test-cases/native-direct-build-attempt-report.json",
      "docs/verification.md",
    ],
    commands: [
      "npm run test:web-run-report",
      "npm run test:native-manual-evidence-gaps",
      "npm run test:native-manual-handoff",
      "npm run test:test-evidence-integrity",
      "npm run test:local-audit",
      "npm run test:completion-audit",
    ],
    status: "covered",
  },
  {
    requirement: "多次测试并保证功能正确性",
    evidence: [
      localAuditStepEvidence,
      webUiRunMatrixEvidence,
      "docs/test-cases/core-report.json records generated inventory, file, backup, and recognition fixtures",
      "docs/test-cases/ui-artifact-report.json records desktop and mobile saved UI evidence plus checked report items",
      "docs/test-cases/manual-native-plan-report.json records the remaining native/manual cases that still block correctness claims",
    ],
    artifacts: [
      "docs/test-cases/local-audit-report.json",
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/core-report.json",
      "docs/test-cases/ui-artifact-report.json",
      "docs/test-cases/manual-native-plan-report.json",
    ],
    commands: ["npm run test:web-run-report", "npm run test:local-audit", "npm run test:manual-plan"],
    status: manualNativeCovered ? "covered" : "partial",
    gap: manualNativeCovered
      ? undefined
      : "Native/manual cases still need real-device or stable-simulator execution before all objective behavior is repeatedly verified.",
  },
  {
    requirement: "测试所有功能",
    evidence: [
      "docs/test-cases/core-report.json verifies inventory math, workbook export/import, backup merge, and recognition priority",
      "docs/test-cases/web-ui-run-report.json records fresh Web UI execution for every Playwright function group",
      "docs/test-cases/ui-artifact-report.json verifies saved Web reports for inventory, direct actions, account management, Excel import, pattern actions, pattern imports, real WebP import, backup import, and layout audit",
      "docs/test-cases/native-contract-report.json statically checks native picker, share-sheet, zoom, and Web/native branch contracts",
      "docs/test-cases/manual-native-plan-report.json enumerates required native picker, document-picker, share-sheet, gesture, responsiveness, and visual-review cases",
    ],
    artifacts: [
      "docs/test-cases/core-report.json",
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/ui-artifact-report.json",
      "docs/test-cases/native-contract-report.json",
      "docs/test-cases/manual-native-plan-report.json",
    ],
    commands: ["npm run test:core", "npm run test:web-run-report", "npm run test:ui-artifacts", "npm run test:native-contracts", "npm run test:manual-plan"],
    status: manualNativeCovered ? "covered" : "partial",
    gap: manualNativeCovered
      ? undefined
      : "All Web/core/static function checks pass, but native picker, document picker, share sheet, gesture, and runtime responsiveness remain unexecuted.",
  },
  {
    requirement: "测试所有 UI",
    evidence: [
      "docs/test-cases/web-ui-run-report.json records a fresh desktop/mobile Playwright Web UI run",
      "docs/test-cases/ui-artifact-report.json validates the desktop/mobile screenshot and report matrix",
      "docs/test-cases/visual-review-report.json verifies saved screenshots are nonblank and visually substantive",
      "docs/test-cases/web-visual-review-report.json records Web visual review status",
      "docs/test-cases/manual-native-plan-report.json keeps native screen review and touch gesture validation explicit",
    ],
    artifacts: [
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/ui-artifact-report.json",
      "docs/test-cases/visual-review-report.json",
      "docs/test-cases/web-visual-review-report.json",
      "docs/test-cases/manual-native-plan-report.json",
    ],
    commands: ["npm run test:web-run-report", "npm run test:ui-artifacts", "npm run test:visual-review", "npm run test:web-visual-review", "npm run test:manual-plan"],
    status: manualNativeCovered ? "covered" : "partial",
    gap: manualNativeCovered
      ? undefined
      : "Web desktop/mobile UI is covered, but native app screens, touch gesture, and real-device visual review remain unexecuted.",
  },
  {
    requirement: "测试用例尽可能覆盖",
    evidence: [
      "docs/test-cases/local-audit-report.json records the locally executable sweep",
      `docs/test-cases/web-ui-run-report.json records the fresh ${webUiRunReport.testCount}-test Playwright Web UI matrix`,
      "docs/test-cases/manual-native-plan.json covers native/manual cases that Web automation cannot prove",
      "docs/test-cases/native-manual-evidence-gaps-report.json lists which native/manual evidence files still need real-device capture",
      "docs/test-cases/native-manual-handoff-report.json verifies native/manual evidence naming, fixture staging, draft, safe apply, and audit integration before device results are applied",
      "docs/test-cases/manual-native-plan-negative-report.json records invalid native/manual result shapes rejected by the verifier",
      "docs/test-cases/test-evidence-integrity-report.json verifies broad saved evidence integrity across reports, screenshots, pattern fixtures, Excel fixtures, ZIP fixtures, and native logs",
      "docs/test-cases/completion-audit-report.json maps objective requirements to concrete artifacts, commands, and blocker gaps",
    ],
    artifacts: [
      "docs/test-cases/local-audit-report.json",
      "docs/test-cases/web-ui-run-report.json",
      "docs/test-cases/manual-native-plan.json",
      "docs/test-cases/native-manual-evidence-gaps-report.json",
      "docs/test-cases/native-manual-handoff-report.json",
      "docs/test-cases/manual-native-plan-negative-report.json",
      "docs/test-cases/test-evidence-integrity-report.json",
      "docs/test-cases/completion-audit-report.json",
    ],
    commands: [
      "npm run test:web-run-report",
      "npm run test:native-manual-evidence-gaps",
      "npm run test:native-manual-handoff",
      "npm run test:test-evidence-integrity",
      "npm run test:local-audit",
      "npm run test:manual-plan-negative",
      "npm run test:completion-audit",
    ],
    status: manualNativeCovered ? "covered" : "partial",
    gap: manualNativeCovered
      ? undefined
      : "Coverage is broad for local, Web, static, and negative-result paths, but native/manual coverage remains missing until a usable target is available.",
  },
  {
    requirement: "部分图纸测试用例来自网上下载",
    evidence: [
      "docs/test-cases/patterns/pixelbeads-cute-cat.webp is a downloaded Pixelbeads fixture",
      "docs/test-cases/patterns/pixelbeads-cute-cat.json stores source page, source image, and expected source summary",
      "tests/web-ui.spec.ts imports the real WebP fixture through the Web UI",
      "docs/test-cases/web-ui-run-report.json records a fresh real downloaded WebP import Playwright test",
    ],
    artifacts: [
      "docs/test-cases/patterns/pixelbeads-cute-cat.webp",
      "docs/test-cases/patterns/pixelbeads-cute-cat.json",
      "tests/web-ui.spec.ts",
      "docs/test-cases/web-ui-run-report.json",
    ],
    commands: ["npm run test:web-run-report", "npm run test:ui-artifacts"],
    status: "covered",
  },
];

const requiredChecklistRequirements = [
  "查看库存数量",
  "单色/批量增删库存数量",
  "查询指定颜色库存数量",
  "方便使用：常用流程可快捷完成且状态清晰",
  "导入拼豆图纸并自动识别数量",
  "识别优先级：标注色号栏优先，其次网格 RGB 匹配",
  "显示识别方式",
  "统计图纸所需数量是否充足",
  "支持切换账号、重命名和安全删除账号",
  "支持导入导出账号内容",
  "使用功能按钮时不能无提示卡住，长操作完成时提示",
  "UI 符合现代审美且可读",
  "自行生成并保存测试用例、方式和结果",
  "多次测试并保证功能正确性",
  "测试所有功能",
  "测试所有 UI",
  "测试用例尽可能覆盖",
  "部分图纸测试用例来自网上下载",
];
const expectedChecklistMatrix = {
  "查看库存数量": {
    status: "covered",
    evidenceCount: 4,
    artifactCount: 4,
    commandCount: 2,
  },
  "单色/批量增删库存数量": {
    status: "covered",
    evidenceCount: 4,
    artifactCount: 4,
    commandCount: 2,
  },
  "查询指定颜色库存数量": {
    status: "covered",
    evidenceCount: 2,
    artifactCount: 3,
    commandCount: 2,
  },
  "方便使用：常用流程可快捷完成且状态清晰": {
    status: "partial",
    gap: "Native picker, share-sheet, gesture, and runtime usability still need device or simulator observation before app-level convenience is fully verified.",
    evidenceCount: 6,
    artifactCount: 11,
    commandCount: 4,
  },
  "导入拼豆图纸并自动识别数量": {
    status: "partial",
    gap: "Native ImagePicker import still needs a simulator or real-device run.",
    evidenceCount: 20,
    artifactCount: 7,
    commandCount: 5,
  },
  "识别优先级：标注色号栏优先，其次网格 RGB 匹配": {
    status: "covered",
    evidenceCount: 10,
    artifactCount: 5,
    commandCount: 2,
  },
  "显示识别方式": {
    status: "covered",
    evidenceCount: 3,
    artifactCount: 4,
    commandCount: 2,
  },
  "统计图纸所需数量是否充足": {
    status: "covered",
    evidenceCount: 5,
    artifactCount: 6,
    commandCount: 3,
  },
  "支持切换账号、重命名和安全删除账号": {
    status: "covered",
    evidenceCount: 3,
    artifactCount: 4,
    commandCount: 2,
  },
  "支持导入导出账号内容": {
    status: "partial",
    gap: "Native backup import/export picker and share-sheet behavior still need simulator or real-device execution.",
    evidenceCount: 21,
    artifactCount: 7,
    commandCount: 5,
  },
  "使用功能按钮时不能无提示卡住，长操作完成时提示": {
    status: "partial",
    gap: "Native runtime responsiveness still needs device or simulator observation.",
    evidenceCount: 27,
    artifactCount: 11,
    commandCount: 7,
  },
  "UI 符合现代审美且可读": {
    status: "partial",
    gap: "Native screen review, touch gesture review, and real-device visual judgment still need simulator or device evidence.",
    evidenceCount: 19,
    artifactCount: 7,
    commandCount: 7,
  },
  "自行生成并保存测试用例、方式和结果": {
    status: "covered",
    evidenceCount: 23,
    artifactCount: 13,
    commandCount: 6,
  },
  "多次测试并保证功能正确性": {
    status: "partial",
    gap: "Native/manual cases still need real-device or stable-simulator execution before all objective behavior is repeatedly verified.",
    evidenceCount: 5,
    artifactCount: 5,
    commandCount: 3,
  },
  "测试所有功能": {
    status: "partial",
    gap: "All Web/core/static function checks pass, but native picker, document picker, share sheet, gesture, and runtime responsiveness remain unexecuted.",
    evidenceCount: 5,
    artifactCount: 5,
    commandCount: 5,
  },
  "测试所有 UI": {
    status: "partial",
    gap: "Web desktop/mobile UI is covered, but native app screens, touch gesture, and real-device visual review remain unexecuted.",
    evidenceCount: 5,
    artifactCount: 5,
    commandCount: 5,
  },
  "测试用例尽可能覆盖": {
    status: "partial",
    gap: "Coverage is broad for local, Web, static, and negative-result paths, but native/manual coverage remains missing until a usable target is available.",
    evidenceCount: 8,
    artifactCount: 8,
    commandCount: 7,
  },
  "部分图纸测试用例来自网上下载": {
    status: "covered",
    evidenceCount: 4,
    artifactCount: 4,
    commandCount: 2,
  },
} as const;
const objectiveSourceText = `终极目标：基础功能正常、方便使用、使用过程无卡顿、UI符合现代审美

app总体说明：
该app是一个拼豆计数软件，核心功能是向用户展示拼豆库存数量，方便用户在下次拼豆时统计拼豆数量是否充足

目标说明：
- 基础功能：查看库存数量、单色/批量增删库存数量、查询指定颜色库存数量、导入拼豆图纸、自动识别拼豆图纸中的拼豆数量、识别方式按优先级‘识别图纸上已标注的豆色栏‘>‘按格提取所有拼豆格的rgb颜色并匹配对应的豆色后统计’、识别方式显示标明、支持切换账号、支持导入导出账号内容
- 使用过程中无卡顿：在使用任何功能按钮时不能出现突然卡住且无提示的情况，较长时间的操作放在后台，完成时提示
- UI符合现代审美：参考流行app的ui配色、框架

测试方式：
- 自行生成测试用例，多次测试，要求保证功能的正确性
- 测试所有功能
- 测试所有ui
- 测试的用例、方式均保存下来
- 部分功能需要从网上下载测试用例，比如拼豆图纸
- 测试用例要求尽可能覆盖`;
const objectiveTraceabilitySource: Array<{ sourceText: string; mappedRequirements: string[] }> = [
  {
    sourceText: "基础功能正常",
    mappedRequirements: [
      "查看库存数量",
      "单色/批量增删库存数量",
      "查询指定颜色库存数量",
      "导入拼豆图纸并自动识别数量",
      "识别优先级：标注色号栏优先，其次网格 RGB 匹配",
      "显示识别方式",
      "统计图纸所需数量是否充足",
      "支持切换账号、重命名和安全删除账号",
      "支持导入导出账号内容",
    ],
  },
  {
    sourceText: "方便使用",
    mappedRequirements: ["方便使用：常用流程可快捷完成且状态清晰"],
  },
  {
    sourceText: "使用过程无卡顿",
    mappedRequirements: ["使用功能按钮时不能无提示卡住，长操作完成时提示"],
  },
  {
    sourceText: "UI符合现代审美",
    mappedRequirements: ["UI 符合现代审美且可读"],
  },
  {
    sourceText: "核心功能是向用户展示拼豆库存数量，方便用户在下次拼豆时统计拼豆数量是否充足",
    mappedRequirements: ["查看库存数量", "统计图纸所需数量是否充足"],
  },
  {
    sourceText: "查看库存数量",
    mappedRequirements: ["查看库存数量"],
  },
  {
    sourceText: "单色/批量增删库存数量",
    mappedRequirements: ["单色/批量增删库存数量"],
  },
  {
    sourceText: "查询指定颜色库存数量",
    mappedRequirements: ["查询指定颜色库存数量"],
  },
  {
    sourceText: "导入拼豆图纸",
    mappedRequirements: ["导入拼豆图纸并自动识别数量"],
  },
  {
    sourceText: "自动识别拼豆图纸中的拼豆数量",
    mappedRequirements: ["导入拼豆图纸并自动识别数量"],
  },
  {
    sourceText: "识别方式按优先级‘识别图纸上已标注的豆色栏‘>‘按格提取所有拼豆格的rgb颜色并匹配对应的豆色后统计’",
    mappedRequirements: ["识别优先级：标注色号栏优先，其次网格 RGB 匹配"],
  },
  {
    sourceText: "识别方式显示标明",
    mappedRequirements: ["显示识别方式"],
  },
  {
    sourceText: "支持切换账号",
    mappedRequirements: ["支持切换账号、重命名和安全删除账号"],
  },
  {
    sourceText: "支持导入导出账号内容",
    mappedRequirements: ["支持导入导出账号内容"],
  },
  {
    sourceText: "在使用任何功能按钮时不能出现突然卡住且无提示的情况",
    mappedRequirements: ["使用功能按钮时不能无提示卡住，长操作完成时提示"],
  },
  {
    sourceText: "较长时间的操作放在后台，完成时提示",
    mappedRequirements: ["使用功能按钮时不能无提示卡住，长操作完成时提示"],
  },
  {
    sourceText: "参考流行app的ui配色、框架",
    mappedRequirements: ["UI 符合现代审美且可读"],
  },
  {
    sourceText: "自行生成测试用例",
    mappedRequirements: ["自行生成并保存测试用例、方式和结果"],
  },
  {
    sourceText: "多次测试，要求保证功能的正确性",
    mappedRequirements: ["多次测试并保证功能正确性"],
  },
  {
    sourceText: "测试所有功能",
    mappedRequirements: ["测试所有功能"],
  },
  {
    sourceText: "测试所有ui",
    mappedRequirements: ["测试所有 UI"],
  },
  {
    sourceText: "测试的用例、方式均保存下来",
    mappedRequirements: ["自行生成并保存测试用例、方式和结果"],
  },
  {
    sourceText: "部分功能需要从网上下载测试用例，比如拼豆图纸",
    mappedRequirements: ["部分图纸测试用例来自网上下载"],
  },
  {
    sourceText: "测试用例要求尽可能覆盖",
    mappedRequirements: ["测试用例尽可能覆盖"],
  },
];
const actualChecklistRequirements = new Set(checklist.map((item) => item.requirement));
assert.equal(checklist.length, requiredChecklistRequirements.length, "completion checklist must keep every required objective item");
assert.equal(actualChecklistRequirements.size, checklist.length, "completion checklist must not contain duplicate requirements");
for (const requirement of requiredChecklistRequirements) {
  assert(actualChecklistRequirements.has(requirement), `completion checklist is missing required objective item: ${requirement}`);
}
assert.deepEqual(
  Object.fromEntries(
    checklist.map((item) => [
      item.requirement,
      {
        status: item.status,
        ...(item.gap ? { gap: item.gap } : {}),
        evidenceCount: item.evidence.length,
        artifactCount: item.artifacts.length,
        commandCount: item.commands.length,
      },
    ]),
  ),
  expectedChecklistMatrix,
  "completion checklist status and evidence matrix changed unexpectedly",
);

const localAuditStepByCommand = new Map(localAuditReport.steps.map((step) => [step.command, step]));
const wrapperCommands = new Set(["npm run test:local-audit", "npm run test:completion-audit", "npm run test:web-run-report"]);
const npmRunScriptName = (command: string) => {
  const match = /^npm run ([^\s]+)$/.exec(command);
  return match?.[1];
};
const checklistByRequirement = new Map(checklist.map((item) => [item.requirement, item]));
const uniqueStrings = (values: string[]) => [...new Set(values)];
const combinedChecklistStatus = (items: ChecklistItem[]): ChecklistItem["status"] => {
  if (items.some((item) => item.status === "blocked")) {
    return "blocked";
  }
  if (items.some((item) => item.status === "partial")) {
    return "partial";
  }
  return "covered";
};
const blockerNativeCaseIdsByRequirement: Record<string, string[]> = {
  "方便使用：常用流程可快捷完成且状态清晰": [...expectedNativeDeviceCaseIds],
  "导入拼豆图纸并自动识别数量": ["native-pattern-generated-grid", "native-pattern-downloaded-webp"],
  "支持导入导出账号内容": ["native-backup-import", "native-export-share-sheets"],
  "使用功能按钮时不能无提示卡住，长操作完成时提示": ["native-runtime-responsiveness"],
  "UI 符合现代审美且可读": ["native-zoom-gesture", "human-visual-review"],
  "多次测试并保证功能正确性": [...expectedNativeDeviceCaseIds],
  "测试所有功能": [...expectedNativeDeviceCaseIds],
  "测试所有 UI": [...expectedNativeDeviceCaseIds],
  "测试用例尽可能覆盖": [...expectedNativeDeviceCaseIds],
};
const nativeManualActionByCaseId = new Map<string, NativeManualNextCaseAction>(
  nativeManualNextCaseActions.map((action) => [action.id, action]),
);
const nativeManualExecutionQueueActionByCaseId = new Map(
  nativeManualExecutionQueueReport.nextActions.map((action) => [action.id, action]),
);
const nativeManualCompletionActionFor = (caseId: string, context: string): NativeManualNextCaseAction => {
  const action = nativeManualActionByCaseId.get(caseId);
  const queueAction = nativeManualExecutionQueueActionByCaseId.get(caseId);
  assert(action, `${context} references unknown native/manual case: ${caseId}`);
  assert(queueAction, `${context} references unknown native/manual execution queue case: ${caseId}`);
  assert.deepEqual(queueAction.allCaptureCommands, nativeManualExecutionQueueReport.captureEvidenceManifest[caseId]?.map((entry) => entry.command), `${context} ${caseId} queue action commands must match capture manifest`);
  assert.equal(
    queueAction.captureEvidenceManifestSummary.commandCount,
    queueAction.allCaptureCommands.length,
    `${context} ${caseId} queue action must expose every capture command`,
  );
  assert(
    queueAction.captureEvidenceManifestSummary.commandCount > 1 || queueAction.allCaptureCommands[0] === action.nextCaptureCommand,
    `${context} ${caseId} single-command action must match evidence gap command`,
  );
  assert(
    queueAction.allCaptureCommands.includes(action.nextCaptureCommand),
    `${context} ${caseId} full capture command list must include the evidence gap next command`,
  );
  return {
    id: action.id,
    category: action.category,
    missingEvidenceCount: action.missingEvidenceCount,
    missingRequiredEvidenceCount: action.missingRequiredEvidenceCount,
    missingRequiredStepCount: action.missingRequiredStepCount,
    missingExpectedResultCount: action.missingExpectedResultCount,
    missingRequiredOutcomeNoteCount: action.missingRequiredOutcomeNoteCount,
    allCaptureCommands: queueAction.allCaptureCommands,
    captureEvidenceManifestSummary: queueAction.captureEvidenceManifestSummary,
    nextCaptureCommand: action.nextCaptureCommand,
    notesTemplate: action.notesTemplate,
    readyForResultEntry: action.readyForResultEntry,
  };
};
const nativeBlockerActionsFor = (requirement: string): NativeManualNextCaseAction[] =>
  (blockerNativeCaseIdsByRequirement[requirement] ?? []).map((caseId) => nativeManualCompletionActionFor(caseId, `${requirement} blocker`));
const assertTraceabilityEvidenceReady = (artifacts: string[], commands: string[], context: string) => {
  assert(artifacts.length > 0, `${context} must expose artifacts`);
  assert(commands.length > 0, `${context} must expose commands`);
  for (const artifact of artifacts) {
    assertArtifactReadyOrGeneratedByCompletionAudit(artifact, `${context} artifact`);
  }
  for (const command of commands) {
    const scriptName = npmRunScriptName(command);
    assert(scriptName && packageJson.scripts[scriptName], `${context} command must be a package script: ${command}`);
  }
};
const nativeManualBlockerSummary = {
  status: nativeManualExecutionQueueReport.status,
  caseCount: nativeManualExecutionQueueReport.totals.caseCount,
  requiredCaseCount: nativeManualExecutionQueueReport.plan.requiredCaseCount,
  missingEvidence: nativeManualExecutionQueueReport.totals.missingEvidence,
  missingRequiredEvidence: nativeManualExecutionQueueReport.totals.missingRequiredEvidence,
  missingRequiredSteps: nativeManualExecutionQueueReport.totals.missingRequiredSteps,
  missingExpectedResults: nativeManualExecutionQueueReport.totals.missingExpectedResults,
  missingRequiredOutcomeNotes: nativeManualExecutionQueueReport.totals.missingRequiredOutcomeNotes,
  captureCommandCount: nativeManualExecutionQueueReport.totals.captureCommandCount,
  captureManifestReadyCommandCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount,
  captureManifestNotReadyCommandCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.notReadyCommandCount,
  captureManifestMissingArtifactCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
  manualCasesStillRequired: nativeManualExecutionQueueReport.manualCasesStillRequired,
  caseIds: nativeManualExecutionQueueReport.plan.caseIds,
  nextCommands: nativeManualEvidenceGapsReport.nextCommands,
  rerunGate: nativeManualNextActionsReport.recommendedSequence[0].rerunGate,
  recommendedSession: nativeManualNextActionsReport.recommendedSession,
  resultEntryCompletionBoundary: nativeManualResultEntryChecklistReport.completionBoundary,
  nextActions: nativeManualExecutionQueueReport.nextActions.map((action) => ({
    id: action.id,
    category: action.category,
    missingEvidenceCount: action.missingEvidenceCount,
    missingRequiredEvidenceCount: action.missingRequiredEvidenceCount,
    missingRequiredStepCount: action.missingRequiredStepCount,
    missingExpectedResultCount: action.missingExpectedResultCount,
    missingRequiredOutcomeNoteCount: action.missingRequiredOutcomeNoteCount,
    captureCommandCount: action.allCaptureCommands.length,
    captureManifestMissingArtifactCount: action.captureEvidenceManifestSummary.missingArtifactCount,
    nextCaptureCommand: action.nextCaptureCommand,
    readyForResultEntry: action.readyForResultEntry,
  })),
};
assert.deepEqual(
  nativeManualBlockerSummary,
  {
    status: nativeManualEvidenceGapsReport.status,
    caseCount: nativeManualEvidenceGapsReport.caseCount,
    requiredCaseCount: manualPlanReport.plan.requiredCaseCount,
    missingEvidence: nativeManualEvidenceGapsReport.totals.missingEvidence,
    missingRequiredEvidence: nativeManualEvidenceGapsReport.totals.missingRequiredEvidence,
    missingRequiredSteps: nativeManualEvidenceGapsReport.totals.missingRequiredSteps,
    missingExpectedResults: nativeManualEvidenceGapsReport.totals.missingExpectedResults,
    missingRequiredOutcomeNotes: nativeManualEvidenceGapsReport.totals.missingRequiredOutcomeNotes,
    captureCommandCount: nativeManualExecutionQueueReport.allCaptureCommands.length,
    captureManifestReadyCommandCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount,
    captureManifestNotReadyCommandCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.notReadyCommandCount,
    captureManifestMissingArtifactCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
    manualCasesStillRequired: true,
    caseIds: [...expectedNativeDeviceCaseIds],
    nextCommands: nativeManualEvidenceGapsReport.nextCommands,
    rerunGate: nativeManualNextActionsReport.recommendedSequence[0].rerunGate,
    recommendedSession: nativeManualNextActionsReport.recommendedSession,
    resultEntryCompletionBoundary: nativeManualResultEntryChecklistReport.completionBoundary,
    nextActions: nativeManualNextCaseActions.map((action) => {
      const queueAction = nativeManualExecutionQueueActionByCaseId.get(action.id);
      assert(queueAction, `${action.id} native manual blocker summary action must match the execution queue`);
      return {
        id: action.id,
        category: action.category,
        missingEvidenceCount: action.missingEvidenceCount,
        missingRequiredEvidenceCount: action.missingRequiredEvidenceCount,
        missingRequiredStepCount: action.missingRequiredStepCount,
        missingExpectedResultCount: action.missingExpectedResultCount,
        missingRequiredOutcomeNoteCount: action.missingRequiredOutcomeNoteCount,
        captureCommandCount: queueAction.allCaptureCommands.length,
        captureManifestMissingArtifactCount: queueAction.captureEvidenceManifestSummary.missingArtifactCount,
        nextCaptureCommand: action.nextCaptureCommand,
        readyForResultEntry: action.readyForResultEntry,
      };
    }),
  },
  "native manual blocker summary must mirror evidence gap and execution queue reports",
);
assert.deepEqual(
  nativeManualBlockerSummary.rerunGate,
  nativeUnblockerReport.rerunGate,
  "native manual blocker summary must expose the native unblocker rerun gate",
);
assert.deepEqual(
  nativeManualBlockerSummary.rerunGate,
  nativeManualHandoffReport.connectTarget.rerunGate,
  "native manual blocker summary rerun gate must match the handoff connect target",
);
assert.equal(
  nativeManualBlockerSummary.rerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "native manual blocker summary must not permit repeating blocked native attempts without a new target signal",
);
assert.deepEqual(
  nativeManualBlockerSummary.recommendedSession,
  nativeManualNextActionsReport.recommendedSession,
  "native manual blocker summary must expose the canonical session handoff from next-actions",
);
assert.deepEqual(
  nativeManualBlockerSummary.recommendedSession,
  nativeManualHandoffReport.recommendedSession,
  "native manual blocker summary must expose the same canonical session handoff as the handoff report",
);
assert.deepEqual(
  nativeManualBlockerSummary.resultEntryCompletionBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "native manual blocker summary must expose the result-entry completion boundary",
);
assert.equal(
  nativeManualBlockerSummary.resultEntryCompletionBoundary.isCompletionEvidence,
  false,
  "native manual blocker summary must keep result-entry checklist out of completion evidence",
);
assert.deepEqual(
  nativeManualBlockerSummary.recommendedSession.recommendedConnectedDeviceSequence,
  [
    "npm run test:native-manual-session-script",
    "npm run test:native-manual-session-preflight",
    "NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "npm run test:native-manual-session-preflight",
    "NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
    "npm run test:native-manual-result-entry-checklist",
    "NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh",
  ],
  "native manual blocker summary must keep the two-step session preflight sequence visible",
);
assert(
  /before prepare as a local\/session gate/.test(nativeManualBlockerSummary.recommendedSession.limitation) &&
    /after prepare as the device-readiness gate before capture/.test(nativeManualBlockerSummary.recommendedSession.limitation),
  "native manual blocker summary must explain the pre-prepare and post-prepare preflight roles",
);
assert.equal(
  new Set(objectiveTraceabilitySource.map((item) => item.sourceText)).size,
  objectiveTraceabilitySource.length,
  "objective traceability source phrases must be unique",
);
for (const sourceItem of objectiveTraceabilitySource) {
  assert(sourceItem.sourceText.length > 0, "objective traceability source phrase must not be empty");
  assert(
    objectiveSourceText.includes(sourceItem.sourceText),
    `objective traceability source phrase is not present in the objective: ${sourceItem.sourceText}`,
  );
  assert(sourceItem.mappedRequirements.length > 0, `${sourceItem.sourceText} must map to at least one checklist requirement`);
  for (const requirement of sourceItem.mappedRequirements) {
    assert(checklistByRequirement.has(requirement), `${sourceItem.sourceText} maps to unknown checklist requirement: ${requirement}`);
  }
}
const objectiveTraceability: ObjectiveTraceabilityItem[] = objectiveTraceabilitySource.map((sourceItem) => {
  const mappedItems = sourceItem.mappedRequirements.map((requirement) => checklistByRequirement.get(requirement) as ChecklistItem);
  const gaps = uniqueStrings(mappedItems.flatMap((item) => (item.gap ? [item.gap] : [])));
  const nativeCaseIds = uniqueStrings(sourceItem.mappedRequirements.flatMap((requirement) => blockerNativeCaseIdsByRequirement[requirement] ?? []));
  const nextActions = nativeCaseIds.map((caseId) => nativeManualCompletionActionFor(caseId, `${sourceItem.sourceText} objective traceability`));
  const status = combinedChecklistStatus(mappedItems);
  assert(
    status === "covered" || gaps.length > 0,
    `${sourceItem.sourceText} objective traceability must expose a gap while not fully covered`,
  );
  assert(
    status === "covered" || nextActions.length > 0,
    `${sourceItem.sourceText} objective traceability must expose native/manual next actions while not fully covered`,
  );
  return {
    sourceText: sourceItem.sourceText,
    mappedRequirements: sourceItem.mappedRequirements,
    status,
    artifacts: uniqueStrings(mappedItems.flatMap((item) => item.artifacts)),
    commands: uniqueStrings(mappedItems.flatMap((item) => item.commands)),
    gaps,
    ...(nativeCaseIds.length
      ? {
          nativeCaseIds,
          nextActions,
        }
      : {}),
  };
});
const tracedChecklistRequirements = new Set(objectiveTraceability.flatMap((item) => item.mappedRequirements));
for (const requirement of requiredChecklistRequirements) {
  assert(tracedChecklistRequirements.has(requirement), `objective traceability does not reference checklist requirement: ${requirement}`);
}
for (const traceabilityItem of objectiveTraceability) {
  assertTraceabilityEvidenceReady(
    traceabilityItem.artifacts,
    traceabilityItem.commands,
    `${traceabilityItem.sourceText} objective traceability`,
  );
  if (traceabilityItem.status === "covered") {
    assert.equal(traceabilityItem.nativeCaseIds, undefined, `${traceabilityItem.sourceText} covered traceability must not expose native cases`);
    assert.equal(traceabilityItem.nextActions, undefined, `${traceabilityItem.sourceText} covered traceability must not expose native actions`);
    continue;
  }
  const expectedNativeCaseIds = uniqueStrings(
    traceabilityItem.mappedRequirements.flatMap((requirement) => blockerNativeCaseIdsByRequirement[requirement] ?? []),
  );
  assert.deepEqual(
    traceabilityItem.nativeCaseIds,
    expectedNativeCaseIds,
    `${traceabilityItem.sourceText} traceability native case ids must match mapped unfinished requirements`,
  );
  const traceabilityNextActions = traceabilityItem.nextActions ?? [];
  assert.equal(
    traceabilityNextActions.length,
    expectedNativeCaseIds.length,
    `${traceabilityItem.sourceText} traceability must expose one next action per native/manual case`,
  );
  for (const [index, caseId] of expectedNativeCaseIds.entries()) {
    const action = traceabilityNextActions[index];
    assert(action, `${traceabilityItem.sourceText} traceability is missing next action for ${caseId}`);
    assert.equal(action.id, caseId, `${traceabilityItem.sourceText} traceability next action order changed for ${caseId}`);
    assert(
      action.nextCaptureCommand.includes(`CASE_ID=${caseId}`) && action.nextCaptureCommand.includes("npm run test:native-case-evidence"),
      `${traceabilityItem.sourceText} traceability next action must expose a case capture command for ${caseId}`,
    );
    assert.equal(
      action.readyForResultEntry,
      "missing_evidence_files",
      `${traceabilityItem.sourceText} traceability next action must remain blocked by missing evidence for ${caseId}`,
    );
    assert(
      action.allCaptureCommands && action.allCaptureCommands.length >= 1,
      `${traceabilityItem.sourceText} traceability next action must expose all capture commands for ${caseId}`,
    );
    assert(
      action.captureEvidenceManifestSummary &&
        action.captureEvidenceManifestSummary.commandCount === action.allCaptureCommands.length,
      `${traceabilityItem.sourceText} traceability next action must expose full capture manifest summary for ${caseId}`,
    );
  }
}

const objectiveDeliverableSource: Array<{
  id: string;
  successCriterion: string;
  sourcePhrases: string[];
  mappedRequirements: string[];
}> = [
  {
    id: "core-inventory-and-pattern-workflows",
    successCriterion:
      "Inventory, color query, pattern import, bead-count recognition, recognition-method display, sufficiency summary, account switching, and account import/export work through user-facing flows.",
    sourcePhrases: [
      "基础功能正常",
      "核心功能是向用户展示拼豆库存数量，方便用户在下次拼豆时统计拼豆数量是否充足",
      "查看库存数量",
      "单色/批量增删库存数量",
      "查询指定颜色库存数量",
      "导入拼豆图纸",
      "自动识别拼豆图纸中的拼豆数量",
      "识别方式按优先级‘识别图纸上已标注的豆色栏‘>‘按格提取所有拼豆格的rgb颜色并匹配对应的豆色后统计’",
      "识别方式显示标明",
      "支持切换账号",
      "支持导入导出账号内容",
    ],
    mappedRequirements: [
      "查看库存数量",
      "单色/批量增删库存数量",
      "查询指定颜色库存数量",
      "导入拼豆图纸并自动识别数量",
      "识别优先级：标注色号栏优先，其次网格 RGB 匹配",
      "显示识别方式",
      "统计图纸所需数量是否充足",
      "支持切换账号、重命名和安全删除账号",
      "支持导入导出账号内容",
    ],
  },
  {
    id: "usable-and-responsive-experience",
    successCriterion:
      "Common workflows are easy to complete, state is clear, and every long or mutating operation gives visible progress and completion feedback without silent freezes.",
    sourcePhrases: ["方便使用", "使用过程无卡顿", "在使用任何功能按钮时不能出现突然卡住且无提示的情况", "较长时间的操作放在后台，完成时提示"],
    mappedRequirements: ["方便使用：常用流程可快捷完成且状态清晰", "使用功能按钮时不能无提示卡住，长操作完成时提示"],
  },
  {
    id: "modern-readable-ui",
    successCriterion:
      "The app uses a modern readable visual system with checked layout, touch targets, text contrast, palette variety, and native visual/touch review before final completion.",
    sourcePhrases: ["UI符合现代审美", "参考流行app的ui配色、框架"],
    mappedRequirements: ["UI 符合现代审美且可读"],
  },
  {
    id: "saved-broad-verification",
    successCriterion:
      "Generated, downloaded, automated, manual, and negative test cases plus commands and result artifacts are saved, broad, and mapped to every objective requirement.",
    sourcePhrases: [
      "自行生成测试用例",
      "多次测试，要求保证功能的正确性",
      "测试所有功能",
      "测试所有ui",
      "测试的用例、方式均保存下来",
      "部分功能需要从网上下载测试用例，比如拼豆图纸",
      "测试用例要求尽可能覆盖",
    ],
    mappedRequirements: [
      "自行生成并保存测试用例、方式和结果",
      "多次测试并保证功能正确性",
      "测试所有功能",
      "测试所有 UI",
      "测试用例尽可能覆盖",
      "部分图纸测试用例来自网上下载",
    ],
  },
];
const objectiveSourcePhrases = new Set(objectiveTraceabilitySource.map((item) => item.sourceText));
const mappedSourcePhrases = new Set(objectiveDeliverableSource.flatMap((item) => item.sourcePhrases));
for (const sourcePhrase of objectiveSourcePhrases) {
  assert(mappedSourcePhrases.has(sourcePhrase), `objective deliverables do not include source phrase: ${sourcePhrase}`);
}
assert.equal(
  new Set(objectiveDeliverableSource.map((item) => item.id)).size,
  objectiveDeliverableSource.length,
  "objective deliverable ids must be unique",
);
for (const deliverableSource of objectiveDeliverableSource) {
  assert(deliverableSource.id.length > 0, "objective deliverable id must not be empty");
  assert(deliverableSource.successCriterion.length > 0, `${deliverableSource.id} success criterion must not be empty`);
  assert(deliverableSource.sourcePhrases.length > 0, `${deliverableSource.id} must map at least one source phrase`);
  assert(deliverableSource.mappedRequirements.length > 0, `${deliverableSource.id} must map at least one checklist requirement`);
  for (const sourcePhrase of deliverableSource.sourcePhrases) {
    assert(objectiveSourcePhrases.has(sourcePhrase), `${deliverableSource.id} references unknown objective source phrase: ${sourcePhrase}`);
  }
  for (const requirement of deliverableSource.mappedRequirements) {
    assert(checklistByRequirement.has(requirement), `${deliverableSource.id} references unknown checklist requirement: ${requirement}`);
  }
}
const deliverableRequirementSet = new Set(objectiveDeliverableSource.flatMap((item) => item.mappedRequirements));
for (const requirement of requiredChecklistRequirements) {
  assert(deliverableRequirementSet.has(requirement), `objective deliverables do not cover checklist requirement: ${requirement}`);
}
const completionGatesFor = (status: ChecklistItem["status"], nativeCaseCount: number): PromptArtifactGate[] => {
  const gates: PromptArtifactGate[] = [
    {
      name: "local-audit",
      status: localAuditReport.passed ? "passed" : "blocked",
      artifact: "docs/test-cases/local-audit-report.json",
      command: "npm run test:local-audit",
      detail: `${localAuditReport.steps.length} prerequisite verification steps recorded`,
    },
  ];
  if (status !== "covered") {
    gates.push({
      name: "native-manual-evidence",
      status: "blocked",
      artifact: "docs/test-cases/native-manual-execution-queue-report.json",
      command: "npm run test:native-manual-execution-queue",
      detail: `${nativeCaseCount} native/manual case(s) still require device or simulator evidence`,
    });
    gates.push({
      name: "completion-audit",
      status: "blocked",
      artifact: COMPLETION_AUDIT_REPORT_ARTIFACT,
      command: "npm run test:completion-audit",
      detail: "completionAchieved remains false until every mapped requirement is covered",
    });
  } else {
    gates.push({
      name: "completion-audit",
      status: "passed",
      artifact: COMPLETION_AUDIT_REPORT_ARTIFACT,
      command: "npm run test:completion-audit",
      detail: "mapped requirements are covered by current repo evidence",
    });
  }
  return gates;
};
const objectiveDeliverables: ObjectiveDeliverable[] = objectiveDeliverableSource.map((deliverableSource) => {
  const mappedItems = deliverableSource.mappedRequirements.map((requirement) => checklistByRequirement.get(requirement) as ChecklistItem);
  const gaps = uniqueStrings(mappedItems.flatMap((item) => (item.gap ? [item.gap] : [])));
  const nativeCaseIds = uniqueStrings(deliverableSource.mappedRequirements.flatMap((requirement) => blockerNativeCaseIdsByRequirement[requirement] ?? []));
  const nextActions = nativeCaseIds.map((caseId) => nativeManualCompletionActionFor(caseId, `${deliverableSource.id} objective deliverable`));
  const status = combinedChecklistStatus(mappedItems);
  assert(
    status === "covered" || gaps.length > 0,
    `${deliverableSource.id} objective deliverable must expose a gap while not fully covered`,
  );
  assert(
    status === "covered" || nextActions.length > 0,
    `${deliverableSource.id} objective deliverable must expose native/manual next actions while not fully covered`,
  );
  return {
    id: deliverableSource.id,
    successCriterion: deliverableSource.successCriterion,
    sourcePhrases: deliverableSource.sourcePhrases,
    mappedRequirements: deliverableSource.mappedRequirements,
    status,
    artifacts: uniqueStrings(mappedItems.flatMap((item) => item.artifacts)),
    commands: uniqueStrings(mappedItems.flatMap((item) => item.commands)),
    gates: completionGatesFor(status, nativeCaseIds.length),
    gaps,
    ...(nativeCaseIds.length
      ? {
          nativeCaseIds,
          nextActions,
        }
      : {}),
  };
});
for (const deliverable of objectiveDeliverables) {
  assertTraceabilityEvidenceReady(deliverable.artifacts, deliverable.commands, `${deliverable.id} objective deliverable`);
  assert(deliverable.gates.some((gate) => gate.name === "local-audit"), `${deliverable.id} objective deliverable must expose the local audit gate`);
  assert(
    deliverable.gates.some((gate) => gate.name === "completion-audit"),
    `${deliverable.id} objective deliverable must expose the completion audit gate`,
  );
  for (const gate of deliverable.gates) {
    assert(gate.name.length > 0, `${deliverable.id} objective deliverable gate name must not be empty`);
    assertArtifactReadyOrGeneratedByCompletionAudit(gate.artifact, `${deliverable.id} objective deliverable gate`);
    const scriptName = npmRunScriptName(gate.command);
    assert(scriptName && packageJson.scripts[scriptName], `${deliverable.id} objective deliverable gate command must be a package script: ${gate.command}`);
    assert(gate.detail.length > 0, `${deliverable.id} objective deliverable gate detail must not be empty`);
  }
  if (deliverable.status === "covered") {
    assert.equal(deliverable.nativeCaseIds, undefined, `${deliverable.id} covered deliverable must not expose native cases`);
    assert.equal(deliverable.nextActions, undefined, `${deliverable.id} covered deliverable must not expose native actions`);
    assert.equal(
      deliverable.gates.some((gate) => gate.name === "native-manual-evidence"),
      false,
      `${deliverable.id} covered deliverable must not expose a native manual blocker gate`,
    );
    assert(deliverable.gates.every((gate) => gate.status === "passed"), `${deliverable.id} covered deliverable gates must pass`);
  } else {
    assert(deliverable.gaps.length > 0, `${deliverable.id} unfinished deliverable must expose gaps`);
    assert(deliverable.nativeCaseIds && deliverable.nativeCaseIds.length > 0, `${deliverable.id} unfinished deliverable must expose native cases`);
    const nativeManualGate = deliverable.gates.find((gate) => gate.name === "native-manual-evidence");
    assert(nativeManualGate, `${deliverable.id} unfinished deliverable must expose a native manual blocker gate`);
    assert.equal(nativeManualGate.status, "blocked", `${deliverable.id} native manual gate must remain blocked while native evidence is missing`);
    assert(
      nativeManualGate.detail.includes(`${deliverable.nativeCaseIds.length} native/manual case(s)`),
      `${deliverable.id} native manual gate must name the deliverable native case count`,
    );
    assert(
      deliverable.gates.some((gate) => gate.name === "completion-audit" && gate.status === "blocked"),
      `${deliverable.id} unfinished deliverable must expose a blocked completion audit gate`,
    );
    assert.equal(
      deliverable.nextActions?.length,
      deliverable.nativeCaseIds?.length,
      `${deliverable.id} objective deliverable must expose one next action per native/manual case`,
    );
    for (const action of deliverable.nextActions ?? []) {
      assert(action.allCaptureCommands && action.allCaptureCommands.length >= 1, `${deliverable.id} deliverable action must expose all capture commands for ${action.id}`);
      assert(
        action.captureEvidenceManifestSummary &&
          action.captureEvidenceManifestSummary.commandCount === action.allCaptureCommands.length,
        `${deliverable.id} deliverable action must expose full capture manifest summary for ${action.id}`,
      );
    }
  }
}
const concreteDeliverables = objectiveDeliverables.map((deliverable) => deliverable.successCriterion);
assert.equal(
  concreteDeliverables.length,
  objectiveDeliverables.length,
  "concrete deliverable summary must be derived from structured deliverables",
);
assert.equal(
  new Set(concreteDeliverables).size,
  objectiveDeliverables.length,
  "concrete deliverable summary must not contain duplicate success criteria",
);
const promptToArtifactChecklist: PromptToArtifactChecklistItem[] = objectiveTraceability.map((traceabilityItem, index) => {
  const mappedItems = traceabilityItem.mappedRequirements.map((requirement) => checklistByRequirement.get(requirement) as ChecklistItem);
  const deliverableIds = objectiveDeliverables
    .filter((deliverable) => deliverable.sourcePhrases.includes(traceabilityItem.sourceText))
    .map((deliverable) => deliverable.id);
  assert(deliverableIds.length > 0, `${traceabilityItem.sourceText} prompt artifact checklist item must map to a deliverable`);
  const gates = completionGatesFor(traceabilityItem.status, traceabilityItem.nativeCaseIds?.length ?? 0);
  return {
    id: `prompt-${String(index + 1).padStart(2, "0")}`,
    promptItem: traceabilityItem.sourceText,
    deliverableIds,
    mappedRequirements: traceabilityItem.mappedRequirements,
    status: traceabilityItem.status,
    evidenceArtifacts: uniqueStrings(mappedItems.flatMap((item) => item.artifacts)),
    verificationCommands: uniqueStrings(mappedItems.flatMap((item) => item.commands)),
    gates,
    gaps: traceabilityItem.gaps,
    ...(traceabilityItem.nativeCaseIds
      ? {
          nativeCaseIds: traceabilityItem.nativeCaseIds,
          nextActions: traceabilityItem.nextActions,
        }
      : {}),
  };
});
assert.equal(
  promptToArtifactChecklist.length,
  objectiveTraceabilitySource.length,
  "prompt-to-artifact checklist must keep one entry per objective source phrase",
);
assert.equal(
  new Set(promptToArtifactChecklist.map((item) => item.id)).size,
  promptToArtifactChecklist.length,
  "prompt-to-artifact checklist ids must be unique",
);
assert.deepEqual(
  promptToArtifactChecklist.map((item) => item.promptItem),
  objectiveTraceabilitySource.map((item) => item.sourceText),
  "prompt-to-artifact checklist must preserve objective source phrase order",
);
for (const promptItem of promptToArtifactChecklist) {
  assert(objectiveSourceText.includes(promptItem.promptItem), `${promptItem.id} prompt item must come from objective source text`);
  assert(promptItem.deliverableIds.length > 0, `${promptItem.id} must map to at least one deliverable`);
  assert(promptItem.mappedRequirements.length > 0, `${promptItem.id} must map to at least one requirement`);
  assert(promptItem.evidenceArtifacts.length > 0, `${promptItem.id} must expose concrete evidence artifacts`);
  assert(promptItem.verificationCommands.length > 0, `${promptItem.id} must expose verification commands`);
  assert(promptItem.gates.some((gate) => gate.name === "local-audit"), `${promptItem.id} must expose the local audit gate`);
  assert(promptItem.gates.some((gate) => gate.name === "completion-audit"), `${promptItem.id} must expose the completion audit gate`);
  for (const deliverableId of promptItem.deliverableIds) {
    assert(objectiveDeliverables.some((deliverable) => deliverable.id === deliverableId), `${promptItem.id} references unknown deliverable ${deliverableId}`);
  }
  for (const requirement of promptItem.mappedRequirements) {
    assert(checklistByRequirement.has(requirement), `${promptItem.id} references unknown requirement ${requirement}`);
  }
  for (const artifact of promptItem.evidenceArtifacts) {
    assertArtifactReadyOrGeneratedByCompletionAudit(artifact, `${promptItem.id} evidence`);
  }
  for (const command of promptItem.verificationCommands) {
    const scriptName = npmRunScriptName(command);
    assert(scriptName && packageJson.scripts[scriptName], `${promptItem.id} verification command must be a package script: ${command}`);
  }
  for (const gate of promptItem.gates) {
    assert(gate.name.length > 0, `${promptItem.id} gate name must not be empty`);
    assertArtifactReadyOrGeneratedByCompletionAudit(gate.artifact, `${promptItem.id} gate`);
    const scriptName = npmRunScriptName(gate.command);
    assert(scriptName && packageJson.scripts[scriptName], `${promptItem.id} gate command must be a package script: ${gate.command}`);
    assert(gate.detail.length > 0, `${promptItem.id} gate detail must not be empty`);
  }
  if (promptItem.status === "covered") {
    assert.equal(promptItem.nativeCaseIds, undefined, `${promptItem.id} covered prompt item must not expose native cases`);
    assert.equal(promptItem.nextActions, undefined, `${promptItem.id} covered prompt item must not expose native actions`);
    assert.equal(promptItem.gaps.length, 0, `${promptItem.id} covered prompt item must not expose gaps`);
    assert(promptItem.gates.every((gate) => gate.status === "passed"), `${promptItem.id} covered prompt item gates must pass`);
  } else {
    assert(promptItem.gaps.length > 0, `${promptItem.id} unfinished prompt item must expose gaps`);
    assert(promptItem.nativeCaseIds && promptItem.nativeCaseIds.length > 0, `${promptItem.id} unfinished prompt item must expose native cases`);
    assert.equal(
      promptItem.nextActions?.length,
      promptItem.nativeCaseIds?.length,
      `${promptItem.id} unfinished prompt item must expose one next action per native/manual case`,
    );
    assert(promptItem.gates.some((gate) => gate.status === "blocked"), `${promptItem.id} unfinished prompt item must expose a blocked gate`);
  }
}
const promptChecklistRequirements = new Set(promptToArtifactChecklist.flatMap((item) => item.mappedRequirements));
for (const requirement of requiredChecklistRequirements) {
  assert(promptChecklistRequirements.has(requirement), `prompt-to-artifact checklist does not cover requirement: ${requirement}`);
}
const promptChecklistDeliverables = new Set(promptToArtifactChecklist.flatMap((item) => item.deliverableIds));
for (const deliverable of objectiveDeliverables) {
  assert(promptChecklistDeliverables.has(deliverable.id), `prompt-to-artifact checklist does not cover deliverable: ${deliverable.id}`);
}
for (const item of checklist) {
  assert(item.evidence.length > 0, `${item.requirement} checklist item must include evidence descriptions`);
  assert(item.artifacts.length > 0, `${item.requirement} checklist item must map to concrete artifacts`);
  assert(item.commands.length > 0, `${item.requirement} checklist item must map to verification commands`);
  for (const artifact of item.artifacts) {
    assertArtifactReadyOrGeneratedByCompletionAudit(artifact, `${item.requirement} checklist`);
    if (artifact === COMPLETION_AUDIT_REPORT_ARTIFACT) {
      continue;
    }
    if (path.extname(artifact) === ".json") {
      assert.doesNotThrow(() => parseJsonArtifact(artifact), `${item.requirement} checklist JSON artifact must be parseable: ${artifact}`);
    }
    if (TEXT_ARTIFACT_EXTENSIONS.has(path.extname(artifact))) {
      assert(readText(artifact).trim().length > 0, `${item.requirement} checklist text artifact must not be blank: ${artifact}`);
    }
    if (path.extname(artifact) === ".webp") {
      assert(isWebpArtifact(artifact), `${item.requirement} checklist WebP artifact must have a valid RIFF/WEBP signature: ${artifact}`);
    }
  }
  for (const command of item.commands) {
    const scriptName = npmRunScriptName(command);
    assert(scriptName, `${item.requirement} checklist command must be an npm run script: ${command}`);
    assert(packageJson.scripts[scriptName], `${item.requirement} checklist command is missing from package.json scripts: ${command}`);
    if (wrapperCommands.has(command)) {
      continue;
    }
    const step = localAuditStepByCommand.get(command);
    assert(step, `${item.requirement} checklist command was not run by local audit: ${command}`);
    assert.equal(step.passed, true, `${item.requirement} checklist command did not pass in local audit: ${command}`);
  }
}
const checklistEvidenceText = checklist.flatMap((item) => item.evidence);
assert(
  checklistEvidenceText.includes(uiArtifactMatrixEvidence),
  "completion checklist must describe the current UI artifact screenshot/report matrix size",
);
assert(
  !checklistEvidenceText.some(
    (evidence) =>
      /docs\/test-cases\/ui-artifact-report\.json validates \d+ desktop\/mobile screenshots and \d+ reports/.test(
        evidence,
      ) && evidence !== uiArtifactMatrixEvidence,
  ),
  "completion checklist must not keep stale UI artifact screenshot/report matrix counts",
);

type CompletionBlocker = {
  requirement: string;
  status: ChecklistItem["status"];
  gap?: string;
  nativeCaseIds?: string[];
  nextActions?: NativeManualNextCaseAction[];
};

type NativeManualBlockerCoverageAuditItem = {
  requirement: string;
  status: ChecklistItem["status"];
  gap?: string;
  nativeCaseIds: string[];
  resultEntryCaseIds: string[];
  handoffCaseIds: string[];
  caseCount: number;
  readyCaseCount: number;
  blockedCaseCount: number;
  nextCaptureCommands: string[];
  candidateReadinessCommands: string[];
  candidateApplyCommands: string[];
  mirrorsResultEntryChecklist: boolean;
  mirrorsHandoff: boolean;
};

type NativeManualCaseCoverageAuditItem = {
  caseId: string;
  title: string;
  category: string;
  status: string;
  readyForResultEntry: string;
  deliverableIds: string[];
  promptChecklistIds: string[];
  blockerRequirements: string[];
  blockerCount: number;
  nextCaptureCommand: string;
  captureCommandCount: number;
  captureManifestMissingArtifactCount: number;
  candidateReadinessCommand: string;
  candidateApplyCommand: string;
  mirrorsResultEntryChecklist: boolean;
  mirrorsBlockerCoverage: boolean;
  mirrorsDeliverables: boolean;
  mirrorsPromptChecklist: boolean;
};

const blockers: CompletionBlocker[] = checklist
  .filter((item) => item.status !== "covered")
  .map((item) => {
    const nativeCaseIds = blockerNativeCaseIdsByRequirement[item.requirement] ?? [];
    const nextActions = nativeBlockerActionsFor(item.requirement);
    return {
      requirement: item.requirement,
      status: item.status,
      gap: item.gap,
      ...(nativeCaseIds.length
        ? {
            nativeCaseIds,
            nextActions,
          }
        : {}),
    };
  });
const blockerGroups = blockers;
const blockerCount = blockerGroups.length;
const nativeManualResultEntryCoverageByRequirement = new Map(
  nativeManualResultEntryChecklistReport.completionBlockerCoverage.map((coverage) => [coverage.requirement, coverage]),
);
const nativeManualHandoffCoverageByRequirement = new Map(
  nativeManualHandoffReport.resultEntryChecklist.completionBlockerCoverage.map((coverage) => [coverage.requirement, coverage]),
);
const nativeManualBlockerCoverageAudit: NativeManualBlockerCoverageAuditItem[] = blockers.map((blocker) => {
  const resultEntryCoverage = nativeManualResultEntryCoverageByRequirement.get(blocker.requirement);
  const handoffCoverage = nativeManualHandoffCoverageByRequirement.get(blocker.requirement);
  const nativeCaseIds = blocker.nativeCaseIds ?? [];
  const nextActions = blocker.nextActions ?? [];
  assert(resultEntryCoverage, `${blocker.requirement} blocker must have result-entry coverage`);
  assert(handoffCoverage, `${blocker.requirement} blocker must have handoff result-entry coverage`);
  assert.deepEqual(
    handoffCoverage,
    resultEntryCoverage,
    `${blocker.requirement} handoff coverage must mirror result-entry coverage`,
  );
  assert.deepEqual(
    resultEntryCoverage.caseIds,
    nativeCaseIds,
    `${blocker.requirement} blocker native case ids must match result-entry coverage`,
  );
  assert.deepEqual(
    resultEntryCoverage.nextCaptureCommands,
    nextActions.map((action) => action.nextCaptureCommand),
    `${blocker.requirement} blocker next capture commands must match result-entry coverage`,
  );
  assert.deepEqual(
    resultEntryCoverage.candidateReadinessCommands,
    [nativeManualResultEntryChecklistReport.candidateFlow.readinessCommand],
    `${blocker.requirement} blocker readiness command must match result-entry coverage`,
  );
  assert.deepEqual(
    resultEntryCoverage.candidateApplyCommands,
    [nativeManualResultEntryChecklistReport.candidateFlow.applyCommand],
    `${blocker.requirement} blocker apply command must match result-entry coverage`,
  );
  assert.equal(
    resultEntryCoverage.caseCount,
    nativeCaseIds.length,
    `${blocker.requirement} blocker case count must match result-entry coverage`,
  );
  assert.equal(
    resultEntryCoverage.blockedCaseCount + resultEntryCoverage.readyCaseCount,
    resultEntryCoverage.caseCount,
    `${blocker.requirement} result-entry coverage ready and blocked counts must partition cases`,
  );
  return {
    requirement: blocker.requirement,
    status: blocker.status,
    ...(blocker.gap ? { gap: blocker.gap } : {}),
    nativeCaseIds,
    resultEntryCaseIds: resultEntryCoverage.caseIds,
    handoffCaseIds: handoffCoverage.caseIds,
    caseCount: resultEntryCoverage.caseCount,
    readyCaseCount: resultEntryCoverage.readyCaseCount,
    blockedCaseCount: resultEntryCoverage.blockedCaseCount,
    nextCaptureCommands: resultEntryCoverage.nextCaptureCommands,
    candidateReadinessCommands: resultEntryCoverage.candidateReadinessCommands,
    candidateApplyCommands: resultEntryCoverage.candidateApplyCommands,
    mirrorsResultEntryChecklist: true,
    mirrorsHandoff: true,
  };
});
assert.deepEqual(
  nativeManualBlockerCoverageAudit.map((coverage) => coverage.requirement),
  blockers.map((blocker) => blocker.requirement),
  "native manual blocker coverage audit must preserve blocker order",
);
assert.deepEqual(
  nativeManualBlockerCoverageAudit.map((coverage) => coverage.resultEntryCaseIds),
  nativeManualBlockerCoverageAudit.map((coverage) => coverage.nativeCaseIds),
  "native manual blocker coverage audit result-entry case ids must mirror blockers",
);
assert.deepEqual(
  nativeManualBlockerCoverageAudit.map((coverage) => coverage.handoffCaseIds),
  nativeManualBlockerCoverageAudit.map((coverage) => coverage.nativeCaseIds),
  "native manual blocker coverage audit handoff case ids must mirror blockers",
);
const nativeManualCaseCoverageAudit: NativeManualCaseCoverageAuditItem[] = nativeManualResultEntryChecklistReport.cases.map(
  (manualCase) => {
    const blockerRequirements = manualCase.completionBlockersCoveredWhenPassed;
    const deliverableIds = objectiveDeliverables
      .filter((deliverable) => (deliverable.nativeCaseIds ?? []).includes(manualCase.id))
      .map((deliverable) => deliverable.id);
    const promptChecklistIds = promptToArtifactChecklist
      .filter((promptItem) => (promptItem.nativeCaseIds ?? []).includes(manualCase.id))
      .map((promptItem) => promptItem.id);
    const coverageItems = nativeManualBlockerCoverageAudit.filter((coverage) => coverage.nativeCaseIds.includes(manualCase.id));
    assert.deepEqual(
      coverageItems.map((coverage) => coverage.requirement),
      blockerRequirements,
      `${manualCase.id} case coverage blocker requirements must mirror result-entry checklist`,
    );
    assert(deliverableIds.length > 0, `${manualCase.id} case coverage must map to at least one deliverable`);
    assert(promptChecklistIds.length > 0, `${manualCase.id} case coverage must map to at least one prompt checklist item`);
    assert(
      coverageItems.every((coverage) => coverage.resultEntryCaseIds.includes(manualCase.id)),
      `${manualCase.id} case coverage must mirror result-entry blocker coverage case ids`,
    );
    assert(
      coverageItems.every((coverage) => coverage.handoffCaseIds.includes(manualCase.id)),
      `${manualCase.id} case coverage must mirror handoff blocker coverage case ids`,
    );
    return {
      caseId: manualCase.id,
      title: manualCase.title,
      category: manualCase.category,
      status: manualCase.candidateStatus,
      readyForResultEntry: manualCase.readyForResultEntry,
      deliverableIds,
      promptChecklistIds,
      blockerRequirements,
      blockerCount: blockerRequirements.length,
      nextCaptureCommand: manualCase.nextCaptureCommand,
      captureCommandCount: manualCase.captureCommandCount,
      captureManifestMissingArtifactCount: manualCase.captureManifestMissingArtifactCount,
      candidateReadinessCommand: nativeManualResultEntryChecklistReport.candidateFlow.readinessCommand,
      candidateApplyCommand: nativeManualResultEntryChecklistReport.candidateFlow.applyCommand,
      mirrorsResultEntryChecklist: true,
      mirrorsBlockerCoverage: true,
      mirrorsDeliverables: true,
      mirrorsPromptChecklist: true,
    };
  },
);
assert.deepEqual(
  nativeManualCaseCoverageAudit.map((coverage) => coverage.caseId),
  nativeManualResultEntryChecklistReport.cases.map((manualCase) => manualCase.id),
  "native manual case coverage audit must preserve result-entry checklist case order",
);
assert.deepEqual(
  nativeManualCaseCoverageAudit.map((coverage) => coverage.caseId),
  nativeManualExecutionQueueReport.plan.caseIds,
  "native manual case coverage audit case ids must mirror execution queue",
);
assert.deepEqual(
  nativeManualCaseCoverageAudit.map((coverage) => coverage.caseId),
  nativeManualBlockerSummary.caseIds,
  "native manual case coverage audit case ids must mirror blocker summary",
);
for (const caseCoverage of nativeManualCaseCoverageAudit) {
  const manualCase = nativeManualResultEntryChecklistReport.cases.find((item) => item.id === caseCoverage.caseId);
  assert(manualCase, `${caseCoverage.caseId} case coverage references unknown result-entry case`);
  assert.equal(
    caseCoverage.blockerCount,
    caseCoverage.blockerRequirements.length,
    `${caseCoverage.caseId} case coverage blocker count must match blocker requirements`,
  );
  assert.equal(
    caseCoverage.nextCaptureCommand,
    manualCase.nextCaptureCommand,
    `${caseCoverage.caseId} case coverage next capture command must mirror result-entry checklist`,
  );
  assert.equal(
    caseCoverage.captureCommandCount,
    manualCase.captureCommandCount,
    `${caseCoverage.caseId} case coverage capture command count must mirror result-entry checklist`,
  );
  assert.equal(
    caseCoverage.captureManifestMissingArtifactCount,
    manualCase.captureManifestMissingArtifactCount,
    `${caseCoverage.caseId} case coverage missing capture artifact count must mirror result-entry checklist`,
  );
  assert.equal(
    caseCoverage.candidateReadinessCommand,
    nativeManualResultEntryChecklistReport.candidateFlow.readinessCommand,
    `${caseCoverage.caseId} case coverage readiness command must mirror result-entry checklist`,
  );
  assert.equal(
    caseCoverage.candidateApplyCommand,
    nativeManualResultEntryChecklistReport.candidateFlow.applyCommand,
    `${caseCoverage.caseId} case coverage apply command must mirror result-entry checklist`,
  );
  assert(
    caseCoverage.deliverableIds.every((deliverableId) =>
      objectiveDeliverables.some(
        (deliverable) => deliverable.id === deliverableId && (deliverable.nativeCaseIds ?? []).includes(caseCoverage.caseId),
      ),
    ),
    `${caseCoverage.caseId} case coverage deliverables must include the case id`,
  );
  assert(
    caseCoverage.promptChecklistIds.every((promptChecklistId) =>
      promptToArtifactChecklist.some(
        (promptItem) => promptItem.id === promptChecklistId && (promptItem.nativeCaseIds ?? []).includes(caseCoverage.caseId),
      ),
    ),
    `${caseCoverage.caseId} case coverage prompt checklist items must include the case id`,
  );
  assert(
    caseCoverage.blockerRequirements.every((requirement) =>
      nativeManualBlockerCoverageAudit.some(
        (coverage) => coverage.requirement === requirement && coverage.nativeCaseIds.includes(caseCoverage.caseId),
      ),
    ),
    `${caseCoverage.caseId} case coverage blockers must include the case id`,
  );
  assert(
    caseCoverage.mirrorsResultEntryChecklist &&
      caseCoverage.mirrorsBlockerCoverage &&
      caseCoverage.mirrorsDeliverables &&
      caseCoverage.mirrorsPromptChecklist,
    `${caseCoverage.caseId} case coverage mirror flags must all be true`,
  );
}
for (const deliverable of objectiveDeliverables) {
  assert.deepEqual(
    nativeManualCaseCoverageAudit
      .filter((coverage) => coverage.deliverableIds.includes(deliverable.id))
      .map((coverage) => coverage.caseId),
    deliverable.nativeCaseIds ?? [],
    `${deliverable.id} deliverable native case coverage must be reversible from case coverage audit`,
  );
}
for (const promptItem of promptToArtifactChecklist) {
  assert.deepEqual(
    nativeManualCaseCoverageAudit
      .filter((coverage) => coverage.promptChecklistIds.includes(promptItem.id))
      .map((coverage) => coverage.caseId),
    promptItem.nativeCaseIds ?? [],
    `${promptItem.id} prompt checklist native case coverage must be reversible from case coverage audit`,
  );
}
for (const blocker of blockers) {
  assert.deepEqual(
    nativeManualCaseCoverageAudit
      .filter((coverage) => coverage.blockerRequirements.includes(blocker.requirement))
      .map((coverage) => coverage.caseId),
    blocker.nativeCaseIds ?? [],
    `${blocker.requirement} blocker native case coverage must be reversible from case coverage audit`,
  );
}
const blockerCategories: BlockerCategory[] = [
  {
    id: "app-feature-ux-runtime",
    label: "App feature, UX, and runtime blockers",
    kind: "app-feature-ux-runtime",
    requirements: [
      "方便使用：常用流程可快捷完成且状态清晰",
      "导入拼豆图纸并自动识别数量",
      "支持导入导出账号内容",
      "使用功能按钮时不能无提示卡住，长操作完成时提示",
      "UI 符合现代审美且可读",
    ],
    blockerCount: 5,
  },
  {
    id: "testing-coverage",
    label: "Testing coverage blockers derived from missing native/manual cases",
    kind: "testing-coverage",
    requirements: ["多次测试并保证功能正确性", "测试所有功能", "测试所有 UI", "测试用例尽可能覆盖"],
    blockerCount: 4,
  },
];
const blockerCategorySummary = {
  total: blockerCategories.length,
  appFeatureUxRuntime: blockerCategories.find((category) => category.kind === "app-feature-ux-runtime")?.blockerCount ?? 0,
  testingCoverage: blockerCategories.find((category) => category.kind === "testing-coverage")?.blockerCount ?? 0,
  blockerCount,
};
const emptyChecklistStatusCounts = (): ChecklistStatusCounts => ({
  covered: 0,
  partial: 0,
  blocked: 0,
});
const emptyGateStatusCounts = (): GateStatusCounts => ({
  passed: 0,
  blocked: 0,
});
const countChecklistStatuses = (statuses: ChecklistItem["status"][]): ChecklistStatusCounts => {
  const counts = emptyChecklistStatusCounts();
  for (const status of statuses) {
    counts[status] += 1;
  }
  return counts;
};
const countGateStatuses = (gates: PromptArtifactGate[]): GateStatusCounts => {
  const counts = emptyGateStatusCounts();
  for (const gate of gates) {
    counts[gate.status] += 1;
  }
  return counts;
};
const checklistStatusCounts = countChecklistStatuses(checklist.map((item) => item.status));
const checklistSummary = {
  total: checklist.length,
  covered: checklistStatusCounts.covered,
  partial: checklistStatusCounts.partial,
  blocked: checklistStatusCounts.blocked,
  evidenceCount: checklist.reduce((total, item) => total + item.evidence.length, 0),
  artifactCount: checklist.reduce((total, item) => total + item.artifacts.length, 0),
  commandCount: checklist.reduce((total, item) => total + item.commands.length, 0),
  blockerCount,
  completionAchieved: blockerCount === 0,
};
const deliverableStatusCounts = countChecklistStatuses(objectiveDeliverables.map((deliverable) => deliverable.status));
const promptChecklistStatusCounts = countChecklistStatuses(promptToArtifactChecklist.map((item) => item.status));
const deliverableGateStatusCounts = countGateStatuses(objectiveDeliverables.flatMap((deliverable) => deliverable.gates));
const promptChecklistGateStatusCounts = countGateStatuses(promptToArtifactChecklist.flatMap((item) => item.gates));
const objectiveCompletionSummary = {
  completionAchieved: blockerCount === 0,
  deliverables: {
    total: objectiveDeliverables.length,
    covered: deliverableStatusCounts.covered,
    partial: deliverableStatusCounts.partial,
    blocked: deliverableStatusCounts.blocked,
    gateCount: objectiveDeliverables.reduce((total, deliverable) => total + deliverable.gates.length, 0),
    passedGateCount: deliverableGateStatusCounts.passed,
    blockedGateCount: deliverableGateStatusCounts.blocked,
  },
  promptChecklist: {
    total: promptToArtifactChecklist.length,
    covered: promptChecklistStatusCounts.covered,
    partial: promptChecklistStatusCounts.partial,
    blocked: promptChecklistStatusCounts.blocked,
    gateCount: promptToArtifactChecklist.reduce((total, item) => total + item.gates.length, 0),
    passedGateCount: promptChecklistGateStatusCounts.passed,
    blockedGateCount: promptChecklistGateStatusCounts.blocked,
  },
  checklist: checklistSummary,
  blockers: {
    total: blockerCount,
    groupCount: blockerGroups.length,
    categoryCount: blockerCategories.length,
    appFeatureUxRuntime: blockerCategorySummary.appFeatureUxRuntime,
    testingCoverage: blockerCategorySummary.testingCoverage,
    nativeManualCoverageAuditCount: nativeManualBlockerCoverageAudit.length,
    nativeManualCaseCoverageAuditCount: nativeManualCaseCoverageAudit.length,
  },
  nativeManual: {
    requiredCaseCount: nativeManualExecutionQueueReport.totals.caseCount,
    missingRequiredEvidence: nativeManualExecutionQueueReport.totals.missingRequiredEvidence,
    missingRequiredSteps: nativeManualExecutionQueueReport.totals.missingRequiredSteps,
    missingExpectedResults: nativeManualExecutionQueueReport.totals.missingExpectedResults,
    missingRequiredOutcomeNotes: nativeManualExecutionQueueReport.totals.missingRequiredOutcomeNotes,
    readyCaptureCommands: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount,
    missingCaptureArtifacts: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
  },
};
const completionEvidenceBoundaryAudit = {
  completionAchieved: blockerCount === 0,
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  nativeManualStatus: nativeManualExecutionQueueReport.status,
  blockerCount,
  evidenceBoundary: nativeManualResultEntryChecklistReport.completionBoundary,
  defaultCompletedCandidate: {
    path: nativeManualCleanStateReport.defaultCandidate.path,
    exists: nativeManualCleanStateReport.defaultCandidate.exists,
    suggestedCandidate: nativeManualResultCandidateInitReport.suggestedCandidate,
    candidateInitDefaultExists: nativeManualResultCandidateInitReport.defaultCandidateExists,
    defaultSuggestedCandidateBlocked: nativeManualResultCandidateInitReport.defaultSuggestedCandidateBlocked,
    defaultSuggestedCandidateBlockedReason:
      nativeManualResultCandidateInitReport.defaultSuggestedCandidateBlockedReport.rejectionReason,
  },
  readiness: {
    passed: nativeManualResultReadinessReport.passed,
    status: nativeManualResultReadinessReport.status,
    readyForApply: nativeManualResultReadinessReport.readyForApply,
    candidate: nativeManualResultReadinessReport.candidate,
    queueEvidenceComplete: nativeManualResultReadinessReport.queue.queueEvidenceComplete,
    missingEvidence: nativeManualResultReadinessReport.queue.missingEvidence,
    missingRequiredEvidence: nativeManualResultReadinessReport.queue.missingRequiredEvidence,
    captureManifestMissingArtifactCount: nativeManualResultReadinessReport.queue.captureManifestMissingArtifactCount,
    manualCasesStillRequired: nativeManualResultReadinessReport.queue.manualCasesStillRequired,
  },
  apply: {
    passed: nativeManualResultApplyReport.passed,
    status: nativeManualResultApplyReport.status,
    applied: nativeManualResultApplyReport.applied,
    candidate: nativeManualResultApplyReport.candidate,
    queueEvidenceComplete: nativeManualResultApplyReport.queue.queueEvidenceComplete,
    missingEvidence: nativeManualResultApplyReport.queue.missingEvidence,
    missingRequiredEvidence: nativeManualResultApplyReport.queue.missingRequiredEvidence,
    captureManifestMissingArtifactCount: nativeManualResultApplyReport.queue.captureManifestMissingArtifactCount,
    manualCasesStillRequired: nativeManualResultApplyReport.queue.manualCasesStillRequired,
  },
  cleanState: {
    passed: nativeManualCleanStateReport.passed,
    residualTempEntryCount: nativeManualCleanStateReport.residualTempEntries.length,
    knownTempEntriesAbsent: nativeManualCleanStateReport.knownTempEntries.every((entry) => !entry.exists),
  },
  negativeGuardrails: {
    readinessCaseCount: nativeManualResultReadinessNegativeReport.caseCount,
    applyCaseCount: nativeManualResultApplyNegativeReport.caseCount,
  },
  blockingSignals: [
    ...(nativeManualCleanStateReport.defaultCandidate.exists ? [] : ["default_completed_candidate_absent"]),
    ...(nativeManualResultReadinessReport.readyForApply ? [] : ["readiness_not_ready_for_apply"]),
    ...(nativeManualResultApplyReport.applied ? [] : ["manual_native_results_not_applied"]),
    ...(nativeManualResultEntryChecklistReport.completionBoundary.isCompletionEvidence
      ? []
      : ["result_entry_checklist_not_completion_evidence"]),
    ...(nativeManualExecutionQueueReport.manualCasesStillRequired ? ["manual_cases_still_required"] : []),
    ...(nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount > 0
      ? ["native_capture_artifacts_missing"]
      : []),
    ...(nativeUnblockerReport.rerunGate.shouldRepeatBlockedNativeAttempts === false ? ["native_rerun_gate_blocked"] : []),
  ],
};
const completionRerunGate = nativeUnblockerReport.rerunGate;
assert.deepEqual(
  completionRerunGate,
  nativeManualBlockerSummary.rerunGate,
  "completion audit top-level rerun gate must mirror native/manual blocker summary",
);
assert.deepEqual(
  completionRerunGate,
  nativeUnblockerReport.rerunGate,
  "completion audit top-level rerun gate must mirror the native unblocker report",
);
assert.equal(
  completionRerunGate.shouldRepeatBlockedNativeAttempts,
  false,
  "completion audit top-level rerun gate must not permit repeating blocked native attempts without a new target signal",
);
const requiredUnfinishedNativeBlockers = [
  {
    requirement: "方便使用：常用流程可快捷完成且状态清晰",
    gap: "Native picker, share-sheet, gesture, and runtime usability still need device or simulator observation before app-level convenience is fully verified.",
    nativeCaseIds: [...expectedNativeDeviceCaseIds],
  },
  {
    requirement: "导入拼豆图纸并自动识别数量",
    gap: "Native ImagePicker import still needs a simulator or real-device run.",
    nativeCaseIds: ["native-pattern-generated-grid", "native-pattern-downloaded-webp"],
  },
  {
    requirement: "支持导入导出账号内容",
    gap: "Native backup import/export picker and share-sheet behavior still need simulator or real-device execution.",
    nativeCaseIds: ["native-backup-import", "native-export-share-sheets"],
  },
  {
    requirement: "使用功能按钮时不能无提示卡住，长操作完成时提示",
    gap: "Native runtime responsiveness still needs device or simulator observation.",
    nativeCaseIds: ["native-runtime-responsiveness"],
  },
  {
    requirement: "UI 符合现代审美且可读",
    gap: "Native screen review, touch gesture review, and real-device visual judgment still need simulator or device evidence.",
    nativeCaseIds: ["native-zoom-gesture", "human-visual-review"],
  },
  {
    requirement: "多次测试并保证功能正确性",
    gap: "Native/manual cases still need real-device or stable-simulator execution before all objective behavior is repeatedly verified.",
    nativeCaseIds: [...expectedNativeDeviceCaseIds],
  },
  {
    requirement: "测试所有功能",
    gap: "All Web/core/static function checks pass, but native picker, document picker, share sheet, gesture, and runtime responsiveness remain unexecuted.",
    nativeCaseIds: [...expectedNativeDeviceCaseIds],
  },
  {
    requirement: "测试所有 UI",
    gap: "Web desktop/mobile UI is covered, but native app screens, touch gesture, and real-device visual review remain unexecuted.",
    nativeCaseIds: [...expectedNativeDeviceCaseIds],
  },
  {
    requirement: "测试用例尽可能覆盖",
    gap: "Coverage is broad for local, Web, static, and negative-result paths, but native/manual coverage remains missing until a usable target is available.",
    nativeCaseIds: [...expectedNativeDeviceCaseIds],
  },
];
if (!manualNativeCovered) {
  assert.equal(
    blockerCount,
    requiredUnfinishedNativeBlockers.length,
    "unfinished manual/native validation must keep every required blocker visible",
  );
  for (const requiredBlocker of requiredUnfinishedNativeBlockers) {
    const blocker = blockers.find((item) => item.requirement === requiredBlocker.requirement);
    assert(blocker, `unfinished manual/native validation is missing blocker: ${requiredBlocker.requirement}`);
    assert.equal(blocker.status, "partial", `${requiredBlocker.requirement} blocker must stay partial while manual/native is unfinished`);
    assert.equal(blocker.gap, requiredBlocker.gap, `${requiredBlocker.requirement} blocker gap changed unexpectedly`);
    const blockerNextActions = blocker.nextActions ?? [];
    assert.deepEqual(
      blocker.nativeCaseIds,
      requiredBlocker.nativeCaseIds,
      `${requiredBlocker.requirement} blocker must expose the native/manual cases that still need execution`,
    );
    assert.equal(
      blockerNextActions.length,
      requiredBlocker.nativeCaseIds.length,
      `${requiredBlocker.requirement} blocker must expose one next action per native/manual case`,
    );
    for (const [index, caseId] of requiredBlocker.nativeCaseIds.entries()) {
      const action = blockerNextActions[index];
      const expectedAction = nativeManualActionByCaseId.get(caseId);
      const expectedQueueAction = nativeManualExecutionQueueActionByCaseId.get(caseId);
      assert(action, `${requiredBlocker.requirement} blocker is missing next action for ${caseId}`);
      assert(expectedAction, `${requiredBlocker.requirement} blocker references unknown action case ${caseId}`);
      assert(expectedQueueAction, `${requiredBlocker.requirement} blocker references unknown queue action case ${caseId}`);
      assert.equal(action.id, caseId, `${requiredBlocker.requirement} blocker next action order changed for ${caseId}`);
      assert.equal(
        action.nextCaptureCommand,
        expectedAction.nextCaptureCommand,
        `${requiredBlocker.requirement} blocker next command mismatch for ${caseId}`,
      );
      assert.equal(
        action.notesTemplate,
        expectedAction.notesTemplate,
        `${requiredBlocker.requirement} blocker notes template mismatch for ${caseId}`,
      );
      assert.equal(
        action.readyForResultEntry,
        expectedAction.readyForResultEntry,
        `${requiredBlocker.requirement} blocker result-entry readiness mismatch for ${caseId}`,
      );
      assert.deepEqual(
        action.allCaptureCommands,
        expectedQueueAction.allCaptureCommands,
        `${requiredBlocker.requirement} blocker must expose the full capture command list for ${caseId}`,
      );
      assert.deepEqual(
        action.captureEvidenceManifestSummary,
        expectedQueueAction.captureEvidenceManifestSummary,
        `${requiredBlocker.requirement} blocker must expose the full capture manifest summary for ${caseId}`,
      );
    }
  }
}
assert.equal(blockerCategories.length, 2, "completion blocker categories must keep app and testing groupings");
assert.equal(
  new Set(blockerCategories.map((category) => category.id)).size,
  blockerCategories.length,
  "completion blocker category ids must be unique",
);
assert.equal(
  blockerCategorySummary.appFeatureUxRuntime,
  5,
  "completion blocker category summary must expose five app feature/UX/runtime blockers",
);
assert.equal(
  blockerCategorySummary.testingCoverage,
  4,
  "completion blocker category summary must expose four testing coverage blockers",
);
assert.equal(
  blockerCategories.reduce((total, category) => total + category.blockerCount, 0),
  blockerCount,
  "completion blocker category counts must add up to blocker count",
);
const blockersByRequirement = new Map(blockers.map((blocker) => [blocker.requirement, blocker]));
const categorizedBlockerRequirements = new Set(blockerCategories.flatMap((category) => category.requirements));
for (const category of blockerCategories) {
  assert.equal(category.requirements.length, category.blockerCount, `${category.id} category requirement count must match blocker count`);
  for (const requirement of category.requirements) {
    assert(blockersByRequirement.has(requirement), `${category.id} category references missing blocker requirement: ${requirement}`);
  }
}
assert.equal(
  categorizedBlockerRequirements.size,
  blockerCount,
  "completion blocker categories must not duplicate blocker requirements",
);
for (const blocker of blockers) {
  assert(categorizedBlockerRequirements.has(blocker.requirement), `completion blocker is missing from categories: ${blocker.requirement}`);
}
assert.equal(blockerGroups.length, blockerCount, "completion blocker count must match blocker groups");
assert.deepEqual(blockerGroups, blockers, "completion blocker groups must mirror uncovered checklist entries");
assert.equal(
  checklistSummary.total,
  checklistSummary.covered + checklistSummary.partial + checklistSummary.blocked,
  "completion checklist summary status counts must add up",
);
assert.equal(
  checklistSummary.partial + checklistSummary.blocked,
  blockerCount,
  "completion checklist summary unfinished count must match blockers",
);
assert.equal(checklistSummary.blockerCount, blockerCount, "completion checklist summary blocker count must match blockers");
assert.equal(
  checklistSummary.completionAchieved,
  blockerCount === 0,
  "completion checklist summary completion flag must match blockers",
);
assert(checklistSummary.evidenceCount >= checklistSummary.total, "completion checklist summary must count checklist evidence");
assert(checklistSummary.artifactCount >= checklistSummary.total, "completion checklist summary must count checklist artifacts");
assert(checklistSummary.commandCount >= checklistSummary.total, "completion checklist summary must count checklist commands");
assert.equal(
  objectiveCompletionSummary.completionAchieved,
  checklistSummary.completionAchieved,
  "objective completion summary completion flag must mirror checklist summary",
);
assert.equal(
  objectiveCompletionSummary.deliverables.total,
  objectiveCompletionSummary.deliverables.covered + objectiveCompletionSummary.deliverables.partial + objectiveCompletionSummary.deliverables.blocked,
  "objective completion summary deliverable status counts must add up",
);
assert.equal(
  objectiveCompletionSummary.deliverables.gateCount,
  objectiveCompletionSummary.deliverables.passedGateCount + objectiveCompletionSummary.deliverables.blockedGateCount,
  "objective completion summary deliverable gate counts must add up",
);
assert.equal(
  objectiveCompletionSummary.deliverables.total,
  objectiveDeliverables.length,
  "objective completion summary deliverable total must match deliverables",
);
assert.equal(
  objectiveCompletionSummary.promptChecklist.total,
  objectiveCompletionSummary.promptChecklist.covered + objectiveCompletionSummary.promptChecklist.partial + objectiveCompletionSummary.promptChecklist.blocked,
  "objective completion summary prompt checklist status counts must add up",
);
assert.equal(
  objectiveCompletionSummary.promptChecklist.gateCount,
  objectiveCompletionSummary.promptChecklist.passedGateCount + objectiveCompletionSummary.promptChecklist.blockedGateCount,
  "objective completion summary prompt checklist gate counts must add up",
);
assert.equal(
  objectiveCompletionSummary.promptChecklist.total,
  promptToArtifactChecklist.length,
  "objective completion summary prompt checklist total must match prompt checklist",
);
assert.deepEqual(
  objectiveCompletionSummary.checklist,
  checklistSummary,
  "objective completion summary checklist section must mirror checklist summary",
);
assert.equal(
  objectiveCompletionSummary.blockers.total,
  blockerCount,
  "objective completion summary blocker total must match blockers",
);
assert.equal(
  objectiveCompletionSummary.blockers.groupCount,
  blockerGroups.length,
  "objective completion summary blocker group count must match blocker groups",
);
assert.equal(
  objectiveCompletionSummary.blockers.nativeManualCoverageAuditCount,
  nativeManualBlockerCoverageAudit.length,
  "objective completion summary native manual coverage count must match blocker coverage audit",
);
assert.equal(
  objectiveCompletionSummary.blockers.nativeManualCaseCoverageAuditCount,
  nativeManualCaseCoverageAudit.length,
  "objective completion summary native manual case coverage count must match case coverage audit",
);
assert.equal(
  objectiveCompletionSummary.blockers.appFeatureUxRuntime + objectiveCompletionSummary.blockers.testingCoverage,
  blockerCount,
  "objective completion summary blocker categories must add up to blocker count",
);
assert.equal(
  objectiveCompletionSummary.nativeManual.requiredCaseCount,
  nativeManualBlockerSummary.caseCount,
  "objective completion summary native manual case count must mirror blocker summary",
);
assert.equal(
  objectiveCompletionSummary.nativeManual.missingRequiredEvidence,
  nativeManualBlockerSummary.missingRequiredEvidence,
  "objective completion summary native manual evidence count must mirror blocker summary",
);
assert.equal(
  objectiveCompletionSummary.nativeManual.missingCaptureArtifacts,
  nativeManualBlockerSummary.captureManifestMissingArtifactCount,
  "objective completion summary native manual missing artifact count must mirror blocker summary",
);
if (!objectiveCompletionSummary.completionAchieved) {
  assert(
    objectiveCompletionSummary.deliverables.blockedGateCount > 0,
    "unfinished objective completion summary must expose blocked deliverable gates",
  );
  assert(
    objectiveCompletionSummary.promptChecklist.blockedGateCount > 0,
    "unfinished objective completion summary must expose blocked prompt checklist gates",
  );
  assert(
    objectiveCompletionSummary.nativeManual.missingRequiredEvidence > 0,
    "unfinished objective completion summary must expose missing native/manual required evidence",
  );
}
assert.equal(
  completionEvidenceBoundaryAudit.completionAchieved,
  checklistSummary.completionAchieved,
  "completion evidence boundary audit completion flag must mirror checklist summary",
);
assert.equal(
  completionEvidenceBoundaryAudit.manualCompletionAchieved,
  manualPlanReport.manualCompletionAchieved,
  "completion evidence boundary audit manual completion flag must mirror manual plan",
);
assert.equal(
  completionEvidenceBoundaryAudit.nativeManualStatus,
  nativeManualExecutionQueueReport.status,
  "completion evidence boundary audit native/manual status must mirror execution queue",
);
assert.deepEqual(
  completionEvidenceBoundaryAudit.evidenceBoundary,
  nativeManualResultEntryChecklistReport.completionBoundary,
  "completion evidence boundary audit must expose the result-entry completion boundary",
);
assert.deepEqual(
  completionEvidenceBoundaryAudit.defaultCompletedCandidate,
  {
    path: nativeManualCleanStateReport.defaultCandidate.path,
    exists: nativeManualCleanStateReport.defaultCandidate.exists,
    suggestedCandidate: nativeManualResultCandidateInitReport.suggestedCandidate,
    candidateInitDefaultExists: nativeManualResultCandidateInitReport.defaultCandidateExists,
    defaultSuggestedCandidateBlocked: nativeManualResultCandidateInitReport.defaultSuggestedCandidateBlocked,
    defaultSuggestedCandidateBlockedReason:
      nativeManualResultCandidateInitReport.defaultSuggestedCandidateBlockedReport.rejectionReason,
  },
  "completion evidence boundary audit default candidate state must mirror clean-state and candidate-init reports",
);
assert.deepEqual(
  completionEvidenceBoundaryAudit.readiness,
  {
    passed: nativeManualResultReadinessReport.passed,
    status: nativeManualResultReadinessReport.status,
    readyForApply: nativeManualResultReadinessReport.readyForApply,
    candidate: nativeManualResultReadinessReport.candidate,
    queueEvidenceComplete: nativeManualResultReadinessReport.queue.queueEvidenceComplete,
    missingEvidence: nativeManualResultReadinessReport.queue.missingEvidence,
    missingRequiredEvidence: nativeManualResultReadinessReport.queue.missingRequiredEvidence,
    captureManifestMissingArtifactCount: nativeManualResultReadinessReport.queue.captureManifestMissingArtifactCount,
    manualCasesStillRequired: nativeManualResultReadinessReport.queue.manualCasesStillRequired,
  },
  "completion evidence boundary audit readiness state must mirror readiness report",
);
assert.deepEqual(
  completionEvidenceBoundaryAudit.apply,
  {
    passed: nativeManualResultApplyReport.passed,
    status: nativeManualResultApplyReport.status,
    applied: nativeManualResultApplyReport.applied,
    candidate: nativeManualResultApplyReport.candidate,
    queueEvidenceComplete: nativeManualResultApplyReport.queue.queueEvidenceComplete,
    missingEvidence: nativeManualResultApplyReport.queue.missingEvidence,
    missingRequiredEvidence: nativeManualResultApplyReport.queue.missingRequiredEvidence,
    captureManifestMissingArtifactCount: nativeManualResultApplyReport.queue.captureManifestMissingArtifactCount,
    manualCasesStillRequired: nativeManualResultApplyReport.queue.manualCasesStillRequired,
  },
  "completion evidence boundary audit apply state must mirror apply report",
);
assert.deepEqual(
  completionEvidenceBoundaryAudit.cleanState,
  {
    passed: nativeManualCleanStateReport.passed,
    residualTempEntryCount: nativeManualCleanStateReport.residualTempEntries.length,
    knownTempEntriesAbsent: nativeManualCleanStateReport.knownTempEntries.every((entry) => !entry.exists),
  },
  "completion evidence boundary audit clean-state section must mirror clean-state report",
);
assert.deepEqual(
  completionEvidenceBoundaryAudit.negativeGuardrails,
  {
    readinessCaseCount: nativeManualResultReadinessNegativeReport.caseCount,
    applyCaseCount: nativeManualResultApplyNegativeReport.caseCount,
  },
  "completion evidence boundary audit negative guardrails must mirror negative reports",
);
if (!completionEvidenceBoundaryAudit.completionAchieved) {
  assert.deepEqual(
    completionEvidenceBoundaryAudit.blockingSignals,
    [
      "default_completed_candidate_absent",
      "readiness_not_ready_for_apply",
      "manual_native_results_not_applied",
      "result_entry_checklist_not_completion_evidence",
      "manual_cases_still_required",
      "native_capture_artifacts_missing",
      "native_rerun_gate_blocked",
    ],
    "unfinished completion evidence boundary audit must expose every completion-blocking signal",
  );
  assert.equal(
    completionEvidenceBoundaryAudit.defaultCompletedCandidate.exists,
    false,
    "unfinished completion evidence boundary audit must keep default completed candidate absent",
  );
  assert.equal(
    completionEvidenceBoundaryAudit.readiness.readyForApply,
    false,
    "unfinished completion evidence boundary audit must keep readiness blocked",
  );
  assert.equal(
    completionEvidenceBoundaryAudit.apply.applied,
    false,
    "unfinished completion evidence boundary audit must keep apply blocked",
  );
  assert.equal(
    completionEvidenceBoundaryAudit.evidenceBoundary.isCompletionEvidence,
    false,
    "unfinished completion evidence boundary audit must reject result-entry checklist as completion evidence",
  );
}
assert.equal(
  promptToArtifactChecklist.length,
  24,
  "completion prompt-to-artifact checklist must keep one entry for each explicit objective phrase",
);
assert.equal(localAuditReport.passed, true, "completion report local audit summary must stay green");
assert.equal(localAuditReport.steps.length, expectedLocalAuditSteps.length, "completion report local audit step count must stay complete");

for (const { id, snippet } of expectedVerificationDocSnippets) {
  assert(verificationDoc.includes(snippet), `verification doc is missing required snippet ${id}: ${snippet}`);
}
for (const { id, snippet } of expectedVerificationDocCommandSequences) {
  assert(verificationDoc.includes(snippet), `verification doc is missing required command sequence ${id}`);
}
assert(
  !verificationDoc.includes("CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=snapshot npm run test:native-case-evidence"),
  "verification doc must not publish the rejected snapshot capture label as a representative command",
);
assert(
  verificationDoc.includes(
    "Keeps a 24-item prompt-to-artifact checklist, one entry for each explicit objective phrase, with mapped deliverables, requirements, evidence artifacts, verification commands, gates, gaps, and native/manual next actions.",
  ),
  "verification doc must describe the current prompt-to-artifact completion checklist shape",
);
assert(
  verificationDoc.includes(
    "Records 9 remaining blocker groups while native/manual execution is unavailable: 5 app feature/UX/runtime blockers and 4 testing-coverage blockers derived from those missing native/manual cases.",
  ),
  "verification doc must describe the current completion blocker grouping",
);
assert(
  verificationDoc.includes(
    "Exposes a top-level native manual blocker summary with 8 required cases, 270 missing evidence entries, including 54 required evidence items, 46 required steps, 38 expected results, and 44 required outcome notes still missing, plus 31 capture commands, 0 ready capture commands, and 222 missing capture artifacts.",
  ),
  "verification doc must describe the current native manual blocker summary",
);
for (const fixture of expectedVerificationDocStagedFixtures) {
  assert(
    verificationDoc.includes(`docs/test-cases/ui/${fixture}`),
    `verification doc must list staged native backup fixture: ${fixture}`,
  );
  assert(
    verificationDoc.includes(fixture) && verificationDoc.includes("/sdcard/Download/bead-count-test-fixtures/"),
    `verification doc must describe device staging for fixture: ${fixture}`,
  );
}
assert(/busy/.test(appSource), "App busy labels are not discoverable in source");
assert(/real downloaded WebP pattern imports/.test(webTestSource), "real WebP Web UI test is missing");
assert(
  /selectedPattern\.recognitionStatus === 'success' \? ` · \$\{recognitionMethodLabel\(selectedPattern\.recognition\.method\)\}`/.test(appSource),
  "pattern detail header must include the recognition method label",
);
assert(
  /real WebP detail header shows grid-color method and persisted total bead count/.test(webTestSource),
  "real WebP detail header method coverage is missing from the Web UI test",
);
assert(
  /legend-usage recognition note states the labeled color table took priority over grid-color estimation/.test(webTestSource),
  "legend-usage priority note coverage is missing from the Web UI test",
);
assert(
  /grid-color recognition note states no trusted labeled color table was used/.test(webTestSource),
  "grid-color fallback note coverage is missing from the Web UI test",
);

const requiredExportedSourceSnapshotKeys = [
  "localAudit",
  "qaTooling",
  "core",
  "recognitionResponsiveness",
  "patternSummaryPerformance",
  "inventorySummaryPerformance",
  "accountSummaryPerformance",
  "webUiRun",
  "uiArtifacts",
  "visualReview",
  "webVisualReview",
  "interactionFeedback",
  "interactiveAccessibility",
  "testEvidenceIntegrity",
  "disabledStateConsistency",
  "textInputDisabledConsistency",
  "designSystem",
  "manualPlan",
  "manualPlanNegative",
  "nativeManualRunbook",
  "nativeManualHandoff",
  "nativeManualEvidenceGaps",
  "nativeManualExecutionQueue",
  "nativeManualCaptureCommands",
  "nativeManualExecutionQueueNegative",
  "nativeManualNextActions",
  "nativeManualResultEntryChecklist",
  "nativeManualSessionScript",
  "nativeManualSessionPreflight",
  "nativeManualSessionPreflightNegative",
  "nativeManualResultDraft",
  "nativeManualResultCandidateInit",
  "nativeManualResultApply",
  "nativeManualResultReadiness",
  "nativeManualResultReadinessNegative",
  "nativeManualResultApplyNegative",
  "nativeManualCleanState",
  "nativeContract",
  "nativeUnblocker",
  "nativeDeviceEvidence",
  "nativeFixtureStaging",
  "nativeAppLaunchPrep",
  "nativeFileHelper",
  "nativeBundle",
  "nativeLaunchAttempt",
  "nativeDirectBuildAttempt",
  "androidEmulatorProbe",
  "nativeCaseEvidenceCapture",
  "nativeCaseEvidenceNegative",
  "nativeCaseEvidenceQueuePreflight",
  "nativeNotesTemplates",
  "nativeReadiness",
] as const;

const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: auditInputSnapshotFiles.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  })),
  completionAchieved: blockerCount === 0,
  rerunGate: completionRerunGate,
  blockerCount,
  blockerGroups,
  blockerCategorySummary,
  blockerCategories,
  nativeManualBlockerSummary,
  nativeManualBlockerCoverageAudit,
  nativeManualCaseCoverageAudit,
  localAuditPassed: localAuditReport.passed,
  localAuditSteps: localAuditReport.steps.length,
  promptChecklistCount: promptToArtifactChecklist.length,
  checklistSummary,
  objectiveCompletionSummary,
  completionEvidenceBoundaryAudit,
  objective: {
    sourceText: objectiveSourceText,
    summary: "Bead-counting inventory app with correct core features, convenient use, no silent long-action freezes, modern readable UI, and saved broad test evidence.",
    concreteDeliverables,
    deliverables: objectiveDeliverables,
  },
  promptToArtifactChecklist,
  objectiveTraceability,
  checklist,
  blockers,
  nativeTooling,
  nativeReadiness: {
    automatedNativeReady: nativeReadinessReport.automatedNativeReady,
    manualExpoStartReady: nativeReadinessReport.manualExpoStartReady,
    blockers: nativeReadinessReport.blockers,
    commands: nativeReadinessReport.commands,
    environment: nativeReadinessReport.environment,
    androidSdkCandidates: nativeReadinessReport.androidSdkCandidates,
  },
  manualNativePlan: {
    completionAchieved: manualPlanReport.manualCompletionAchieved,
    resultStatus: manualPlanReport.results,
    blockers: manualPlanReport.blockers,
  },
  verifiedArtifacts: {
    localAuditSteps: localAuditReport.steps.length,
    localAuditRequiredArtifactCount,
    localAuditMissingArtifactCount,
    localAuditLimitation: localAuditReport.limitation,
    sourceSnapshots: {
      localAudit: localAuditReport.sourceSnapshots,
      qaTooling: qaToolingReport.sourceSnapshots,
      core: coreReport.sourceSnapshots,
      recognitionResponsiveness: recognitionResponsivenessReport.sourceSnapshots,
      patternSummaryPerformance: patternSummaryPerformanceReport.sourceSnapshots,
      inventorySummaryPerformance: inventorySummaryPerformanceReport.sourceSnapshots,
      accountSummaryPerformance: accountSummaryPerformanceReport.sourceSnapshots,
      webUiRun: webUiRunReport.sourceSnapshots,
      uiArtifacts: uiArtifactReport.sourceSnapshots,
      visualReview: visualReviewReport.sourceSnapshots,
      webVisualReview: webVisualReviewReport.sourceSnapshots,
      interactionFeedback: interactionFeedbackReport.sourceSnapshots,
      interactiveAccessibility: interactiveAccessibilityReport.sourceSnapshots,
      testEvidenceIntegrity: testEvidenceIntegrityReport.sourceSnapshots,
      disabledStateConsistency: disabledStateConsistencyReport.sourceSnapshots,
      textInputDisabledConsistency: textInputDisabledConsistencyReport.sourceSnapshots,
      designSystem: designSystemReport.sourceSnapshots,
      manualPlan: manualPlanReport.sourceSnapshots,
      manualPlanNegative: manualPlanNegativeReport.sourceSnapshots,
      nativeManualRunbook: nativeManualRunbookReport.sourceSnapshots,
      nativeManualHandoff: nativeManualHandoffReport.sourceSnapshots,
      nativeManualEvidenceGaps: nativeManualEvidenceGapsReport.sourceSnapshots,
      nativeManualExecutionQueue: nativeManualExecutionQueueReport.sourceSnapshots,
      nativeManualCaptureCommands: nativeManualCaptureCommandsReport.sourceSnapshots,
      nativeManualExecutionQueueNegative: nativeManualExecutionQueueNegativeReport.sourceSnapshots,
      nativeManualNextActions: nativeManualNextActionsReport.sourceSnapshots,
      nativeManualResultEntryChecklist: nativeManualResultEntryChecklistReport.sourceSnapshots,
      nativeManualSessionScript: nativeManualSessionScriptReport.sourceSnapshots,
      nativeManualSessionPreflight: nativeManualSessionPreflightReport.sourceSnapshots,
      nativeManualSessionPreflightNegative: nativeManualSessionPreflightNegativeReport.sourceSnapshots,
      nativeManualResultDraft: nativeManualDraftReport.sourceSnapshots,
      nativeManualResultCandidateInit: nativeManualResultCandidateInitReport.sourceSnapshots,
      nativeManualResultApply: nativeManualResultApplyReport.sourceSnapshots,
      nativeManualResultReadiness: nativeManualResultReadinessReport.sourceSnapshots,
      nativeManualResultReadinessNegative: nativeManualResultReadinessNegativeReport.sourceSnapshots,
      nativeManualResultApplyNegative: nativeManualResultApplyNegativeReport.sourceSnapshots,
      nativeManualCleanState: nativeManualCleanStateReport.sourceSnapshots,
      nativeContract: nativeContractReport.sourceSnapshots,
      nativeUnblocker: nativeUnblockerReport.sourceSnapshots,
      nativeDeviceEvidence: nativeDeviceEvidenceReport.sourceSnapshots,
      nativeFixtureStaging: nativeFixtureStagingReport.sourceSnapshots,
      nativeAppLaunchPrep: nativeAppLaunchPrepReport.sourceSnapshots,
      nativeFileHelper: nativeFileHelperReport.sourceSnapshots,
      nativeBundle: nativeBundleReport.sourceSnapshots,
      nativeLaunchAttempt: nativeLaunchAttemptReport.sourceSnapshots,
      nativeDirectBuildAttempt: nativeDirectBuildAttemptReport.sourceSnapshots,
      androidEmulatorProbe: androidEmulatorProbeReport.sourceSnapshots,
      nativeCaseEvidenceCapture: nativeCaseEvidenceCaptureReport.sourceSnapshots,
      nativeCaseEvidenceNegative: nativeCaseEvidenceNegativeReport.sourceSnapshots,
      nativeCaseEvidenceQueuePreflight: nativeCaseEvidenceQueuePreflightReport.sourceSnapshots,
      nativeNotesTemplates: nativeNotesTemplateReport.sourceSnapshots,
      nativeReadiness: nativeReadinessReport.sourceSnapshots,
    },
    core: {
      inventory: coreReport.inventoryResults,
      files: coreReport.fileResults,
      gridRecognition: {
        method: coreReport.recognitionResults.grid.method,
        confidence: coreReport.recognitionResults.grid.confidence,
        beads: coreReport.recognitionResults.grid.beads,
      },
      variableCellGridRecognition: {
        method: coreReport.recognitionResults.variableCellGrid.method,
        confidence: coreReport.recognitionResults.variableCellGrid.confidence,
        beads: coreReport.recognitionResults.variableCellGrid.beads,
      },
      singleColorGridRecognition: {
        method: coreReport.recognitionResults.singleColorGrid.method,
        confidence: coreReport.recognitionResults.singleColorGrid.confidence,
        beads: coreReport.recognitionResults.singleColorGrid.beads,
      },
      twoColorLegendRecognition: {
        method: coreReport.recognitionResults.twoColorLegend.method,
        confidence: coreReport.recognitionResults.twoColorLegend.confidence,
        beads: coreReport.recognitionResults.twoColorLegend.beads,
      },
      extendedPrefixLegendRecognition: {
        method: coreReport.recognitionResults.extendedPrefixLegend.method,
        confidence: coreReport.recognitionResults.extendedPrefixLegend.confidence,
        beads: coreReport.recognitionResults.extendedPrefixLegend.beads,
      },
      legendPriorityRecognition: {
        method: coreReport.recognitionResults.legendPriority.method,
        confidence: coreReport.recognitionResults.legendPriority.confidence,
        beads: coreReport.recognitionResults.legendPriority.beads,
      },
      incompleteLegendRecognition: {
        error: coreReport.recognitionResults.incompleteLegend.error,
      },
      zeroCountLegendRecognition: {
        error: coreReport.recognitionResults.zeroCountLegend.error,
      },
    },
    qaTooling: {
      status: qaToolingReport.status,
      bytedcliAvailable: qaToolingReport.bytedcli.available,
      bytedcliPathSource: qaToolingReport.bytedcli.pathSource,
      aitestAvailable: qaToolingReport.aitest.available,
      helpReturnedGenericBytedcli: qaToolingReport.aitest.helpReturnedGenericBytedcli,
      skillListRejectedAitest: qaToolingReport.aitest.skillListRejectedAitest,
      limitation: qaToolingReport.limitation,
    },
    recognitionResponsiveness: {
      checks: recognitionResponsivenessReport.checks,
      recognitionMethods: recognitionResponsivenessReport.recognitionMethods,
      limitation: recognitionResponsivenessReport.limitation,
    },
    inventorySummaryPerformance: {
      checks: inventorySummaryPerformanceReport.checks,
      checkedSnippetCount: inventorySummaryPerformanceReport.checkedSnippetCount,
      limitation: inventorySummaryPerformanceReport.limitation,
    },
    accountSummaryPerformance: {
      checks: accountSummaryPerformanceReport.checks,
      checkedSnippetCount: accountSummaryPerformanceReport.checkedSnippetCount,
      limitation: accountSummaryPerformanceReport.limitation,
    },
    webUiRun: {
      command: webUiRunReport.command,
      appUrl: webUiRunReport.appUrl,
      projectCount: webUiRunReport.projectCount,
      titleCount: webUiRunReport.titleCount,
      testCount: webUiRunReport.testCount,
      limitation: webUiRunReport.limitation,
    },
    uiScreenshots: uiArtifactReport.screenshots.length,
    uiReports: uiArtifactReport.reports.length,
    uiScreenshotMatrix: actualUiScreenshotIds,
    uiReportMatrix: actualUiReportIds,
    uiArtifactAssertions: uiArtifactReport.assertions,
    visualReviewScreenshots: visualReviewReport.screenshots.length,
    visualReviewScreenshotMatrix: actualVisualReviewScreenshotIds,
    visualReviewAssertions: visualReviewReport.assertions,
    visualReviewLimitation: visualReviewReport.limitation,
    webVisualReviewScreenshots: webVisualReviewReport.review.screenshotCount,
    webVisualReviewLimitation: webVisualReviewReport.limitation,
    interactionFeedbackContracts: interactionFeedbackReport.contracts.length,
    interactionFeedbackLongActionEntryPoints: interactionFeedbackReport.longActionEntryPoints.length,
    interactionFeedbackSummary: interactionFeedbackReport.summary,
    interactionFeedbackLimitation: interactionFeedbackReport.limitation,
    interactiveAccessibility: {
      checkedElementCount: interactiveAccessibilityReport.checkedElementCount,
      counts: interactiveAccessibilityReport.counts,
      checkedDisabledPressableCount: interactiveAccessibilityReport.checkedDisabledPressableCount,
      checkedEnabledPressableExceptionCount: interactiveAccessibilityReport.checkedEnabledPressableExceptionCount,
      checkedModalCount: interactiveAccessibilityReport.checkedModalCount,
      checkedLiveRegionCount: interactiveAccessibilityReport.checkedLiveRegionCount,
      assertions: interactiveAccessibilityReport.assertions,
      limitation: interactiveAccessibilityReport.limitation,
    },
    testEvidenceIntegrity: {
      fileCount: testEvidenceIntegrityReport.fileCount,
      countsByExtension: testEvidenceIntegrityReport.countsByExtension,
      totalBytes: testEvidenceIntegrityReport.totalBytes,
      allowedEmptyFileCount: testEvidenceIntegrityReport.allowedEmptyFiles.length,
      allowedInvalidSignatureFiles: testEvidenceIntegrityReport.allowedInvalidSignatureFiles,
      assertions: testEvidenceIntegrityReport.assertions,
      limitation: testEvidenceIntegrityReport.limitation,
    },
    disabledStateConsistency: {
      checkedControlCount: disabledStateConsistencyReport.checkedControlCount,
      checkedControlBreakdown: disabledStateConsistencyReport.checkedControlBreakdown,
      assertions: disabledStateConsistencyReport.assertions,
      limitation: disabledStateConsistencyReport.limitation,
    },
    textInputDisabledConsistency: {
      checkedInputCount: textInputDisabledConsistencyReport.checkedInputCount,
      checkedColorCodeInputCount: textInputDisabledConsistencyReport.checkedColorCodeInputCount,
      colorCodeKeyboard: textInputDisabledConsistencyReport.colorCodeKeyboard,
      numericKeyboard: textInputDisabledConsistencyReport.numericKeyboard,
      assertions: textInputDisabledConsistencyReport.assertions,
      limitation: textInputDisabledConsistencyReport.limitation,
    },
    designSystem: designSystemReport.checks,
    designSystemLimitation: designSystemReport.limitation,
    nativeContractChecks: nativeContractReport.checkedCount,
    nativeContractLimitation: nativeContractReport.limitation,
    nativeReadinessLimitation: nativeReadinessReport.limitation,
    nativeFileHelperChecks: nativeFileHelperReport.checks.length,
    nativeFileHelperLimitation: nativeFileHelperReport.limitation,
    nativeBundlePlatforms: nativeBundleReport.exports.map((item) => item.platform),
    nativeBundleLimitation: nativeBundleReport.limitation,
    nativeLaunchAttemptResult: nativeLaunchAttemptReport.observedAttempt.expoEvidence.result,
    nativeLaunchAttemptLimitation: nativeLaunchAttemptReport.limitation,
    downloadedPatternFixture: {
      name: pixelbeadsPatternMetadata.name,
      sourcePage: pixelbeadsPatternMetadata.sourcePage,
      sourceImage: pixelbeadsPatternMetadata.sourceImage,
      localImage: pixelbeadsPatternMetadata.localImage,
      format: pixelbeadsPatternMetadata.format,
      totalBeads: pixelbeadsPatternMetadata.expectedSummaryFromSourcePage.totalBeads,
      colorCount: pixelbeadsPatternMetadata.expectedSummaryFromSourcePage.colorCount,
      gridSize: pixelbeadsPatternMetadata.expectedSummaryFromSourcePage.gridSize,
      automationStatus: pixelbeadsPatternMetadata.automationStatus,
    },
    nativeUnblockerResult: nativeUnblockerReport.assessment.result,
    nativeUnblockerRerunGate: nativeUnblockerReport.rerunGate,
    nativeRerunGateOutputFiles,
    nativeRerunGateStdoutTailGapCount: nativeRerunGateStdoutTailGaps.length,
    nativeAcceptableSignalMismatchCount: nativeAcceptableSignalMismatches.length,
    nativeRerunGateMismatchCount: nativeRerunGateMismatches.length,
    nativeCompletionClaimMismatchCount: nativeCompletionClaimMismatches.length,
    sourceSnapshotAuditArrayCount: sourceSnapshotAuditArrays.length,
    sourceSnapshotAuditSnapshotCount: sourceSnapshotAuditArrays.reduce((total, item) => total + item.count, 0),
    sourceSnapshotAuditMismatchCount: sourceSnapshotAuditMismatches.length,
    nativeUnblockerLimitation: nativeUnblockerReport.limitation,
    nativeDeviceEvidenceResult: nativeDeviceEvidenceReport.assessment.result,
    nativeDeviceEvidenceLimitation: nativeDeviceEvidenceReport.limitation,
    nativeFixtureStagingResult: nativeFixtureStagingReport.assessment.result,
    nativeFixtureStagingLimitation: nativeFixtureStagingReport.limitation,
    nativeAppLaunchPrepResult: nativeAppLaunchPrepReport.assessment.result,
    nativeAppLaunchPrepLimitation: nativeAppLaunchPrepReport.limitation,
    nativeCaseEvidenceCaptureResult: nativeCaseEvidenceCaptureReport.assessment.result,
    nativeCaseEvidenceCaptureLimitation: nativeCaseEvidenceCaptureReport.limitation,
    nativeCaseEvidenceNegativeStatus: {
      passed: nativeCaseEvidenceNegativeReport.passed,
      caseCount: nativeCaseEvidenceNegativeReport.caseCount,
      rejectedCases: nativeCaseEvidenceNegativeReport.results.map((result) => result.id),
      preservedReport: nativeCaseEvidenceNegativeReport.preservedReport.file,
    },
    nativeCaseEvidenceNegativeLimitation: nativeCaseEvidenceNegativeReport.limitation,
    nativeCaseEvidenceQueuePreflightStatus: {
      passed: nativeCaseEvidenceQueuePreflightReport.passed,
      commandCount: nativeCaseEvidenceQueuePreflightReport.commandCount,
      videoCommandCount: nativeCaseEvidenceQueuePreflightReport.videoCommandCount,
      missingVideoCheckCount: nativeCaseEvidenceQueuePreflightReport.missingVideoResults.length,
      preservedReport: nativeCaseEvidenceQueuePreflightReport.preservedReport.file,
    },
    nativeCaseEvidenceQueuePreflightLimitation: nativeCaseEvidenceQueuePreflightReport.limitation,
    nativeManualEvidenceGapsStatus: {
      status: nativeManualEvidenceGapsReport.status,
      caseCount: nativeManualEvidenceGapsReport.caseCount,
      missingEvidence: nativeManualEvidenceGapsReport.totals.missingEvidence,
      manualCasesStillRequired: nativeManualEvidenceGapsReport.manualCasesStillRequired,
    },
    nativeManualNextCaseActions,
    nativeManualEvidenceGapsLimitation: nativeManualEvidenceGapsReport.limitation,
    nativeManualExecutionQueueStatus: {
      status: nativeManualExecutionQueueReport.status,
      caseCount: nativeManualExecutionQueueReport.totals.caseCount,
      captureCommandCount: nativeManualExecutionQueueReport.totals.captureCommandCount,
      missingEvidence: nativeManualExecutionQueueReport.totals.missingEvidence,
      missingRequiredEvidence: nativeManualExecutionQueueReport.totals.missingRequiredEvidence,
      missingRequiredSteps: nativeManualExecutionQueueReport.totals.missingRequiredSteps,
      missingExpectedResults: nativeManualExecutionQueueReport.totals.missingExpectedResults,
      missingRequiredOutcomeNotes: nativeManualExecutionQueueReport.totals.missingRequiredOutcomeNotes,
      captureManifestReadyCommands: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount,
      captureManifestNotReadyCommands: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.notReadyCommandCount,
      captureManifestMissingArtifacts: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
      manualCasesStillRequired: nativeManualExecutionQueueReport.manualCasesStillRequired,
    },
    nativeManualExecutionQueueLimitation: nativeManualExecutionQueueReport.limitation,
    nativeManualCaptureCommandsStatus: {
      passed: nativeManualCaptureCommandsReport.passed,
      script: nativeManualCaptureCommandsReport.script,
      caseCount: nativeManualCaptureCommandsReport.caseCount,
      commandCount: nativeManualCaptureCommandsReport.commandCount,
      videoCommandCount: nativeManualCaptureCommandsReport.videoCommandCount,
      dryRunChecks: nativeManualCaptureCommandsReport.dryRunChecks.map((check) => ({
        name: check.name,
        expectedMatchedCommandCount: check.expectedMatchedCommandCount,
        exitCode: check.exitCode,
      })),
      executionPreflightOnlyChecks: nativeManualCaptureCommandsReport.executionPreflightOnlyChecks.map((check) => ({
        name: check.name,
        expectedMatchedCommandCount: check.expectedMatchedCommandCount,
        exitCode: check.exitCode,
        matchedCommandCountReported: check.matchedCommandCountReported,
        preflightStarted: check.preflightStarted,
        stoppedBeforeAdbCapture: check.stoppedBeforeAdbCapture,
      })),
      zeroMatchDryRun: {
        env: nativeManualCaptureCommandsReport.zeroMatchDryRun.env,
        exitCode: nativeManualCaptureCommandsReport.zeroMatchDryRun.exitCode,
      },
    },
    nativeManualCaptureCommandsLimitation: nativeManualCaptureCommandsReport.limitation,
    nativeManualExecutionQueueNegativeStatus: {
      passed: nativeManualExecutionQueueNegativeReport.passed,
      caseId: nativeManualExecutionQueueNegativeReport.caseId,
      emptyArtifact: nativeManualExecutionQueueNegativeReport.emptyArtifact,
      preservedReports: nativeManualExecutionQueueNegativeReport.preservedReports,
    },
    nativeManualExecutionQueueNegativeLimitation: nativeManualExecutionQueueNegativeReport.limitation,
    nativeManualNextActionsStatus: {
      passed: nativeManualNextActionsReport.passed,
      status: nativeManualNextActionsReport.status,
      phaseCount: nativeManualNextActionsReport.recommendedSequence.length,
      caseCount: nativeManualNextActionsReport.totals.caseCount,
      captureCommandCount: nativeManualNextActionsReport.totals.captureCommandCount,
      localUnblockerAvailable: nativeManualNextActionsReport.currentBlockers.localUnblockerAvailable,
      onlineDeviceCount: nativeManualNextActionsReport.currentBlockers.onlineDeviceCount,
      defaultCandidateExists: nativeManualNextActionsReport.recommendedSequence[3].defaultCandidateExists,
    },
    nativeManualNextActionsLimitation: nativeManualNextActionsReport.limitation,
    nativeManualResultEntryChecklistStatus: {
      passed: nativeManualResultEntryChecklistReport.passed,
      status: nativeManualResultEntryChecklistReport.status,
      caseCount: nativeManualResultEntryChecklistReport.summary.caseCount,
      captureCommandCount: nativeManualResultEntryChecklistReport.summary.captureCommandCount,
      pendingSkeletonCaseCount: nativeManualResultEntryChecklistReport.summary.pendingSkeletonCaseCount,
      blockedResultEntryCaseCount: nativeManualResultEntryChecklistReport.summary.blockedResultEntryCaseCount,
      requiredFieldCount: nativeManualResultEntryChecklistReport.summary.requiredFieldCount,
      requiredEvidencePromptCount: nativeManualResultEntryChecklistReport.summary.requiredEvidencePromptCount,
      requiredStepPromptCount: nativeManualResultEntryChecklistReport.summary.requiredStepPromptCount,
      expectedResultPromptCount: nativeManualResultEntryChecklistReport.summary.expectedResultPromptCount,
      requiredOutcomeNoteCount: nativeManualResultEntryChecklistReport.summary.requiredOutcomeNoteCount,
      completionBlockerReferenceCount:
        nativeManualResultEntryChecklistReport.summary.completionBlockerReferenceCount,
      evidenceToListCount: nativeManualResultEntryChecklistReport.summary.evidenceToListCount,
      queueArtifactEvidenceCount: nativeManualResultEntryChecklistReport.summary.queueArtifactEvidenceCount,
      captureManifestReadyCommandCount:
        nativeManualResultEntryChecklistReport.summary.captureManifestReadyCommandCount,
      captureManifestMissingArtifactCount:
        nativeManualResultEntryChecklistReport.summary.captureManifestMissingArtifactCount,
      defaultCandidateExists: nativeManualResultEntryChecklistReport.summary.defaultCandidateExists,
      completionBoundary: nativeManualResultEntryChecklistReport.completionBoundary,
    },
    nativeManualResultEntryChecklistLimitation: nativeManualResultEntryChecklistReport.limitation,
    nativeManualSessionScriptStatus: {
      passed: nativeManualSessionScriptReport.passed,
      script: nativeManualSessionScriptReport.script,
      prepareCommandCount: nativeManualSessionScriptReport.commandSummary.prepareCommandCount,
      captureCommandCount: nativeManualSessionScriptReport.commandSummary.captureCommandCount,
      finalizationCommandCount: nativeManualSessionScriptReport.commandSummary.finalizationCommandCount,
      caseCount: nativeManualSessionScriptReport.commandSummary.caseCount,
      dryRunChecks: nativeManualSessionScriptReport.dryRunChecks.map((check) => ({
        name: check.name,
        exitCode: check.exitCode,
      })),
    },
    nativeManualSessionScriptLimitation: nativeManualSessionScriptReport.limitation,
    nativeManualSessionPreflightStatus: {
      passed: nativeManualSessionPreflightReport.passed,
      status: nativeManualSessionPreflightReport.status,
      onlineDeviceCount: nativeManualSessionPreflightReport.adb.onlineDeviceCount,
      reportCountsAligned: nativeManualSessionPreflightReport.adb.reportCountsAligned,
      apkPresentNow: nativeManualSessionPreflightReport.inputs.apk.presentNow,
      localFixtureCount: nativeManualSessionPreflightReport.inputs.localFixtureCount,
      cleanState: nativeManualSessionPreflightReport.dependencyReports.cleanState,
      resultCandidateSafety: nativeManualSessionPreflightReport.resultCandidateSafety,
      nextAction: nativeManualSessionPreflightReport.nextAction,
    },
    nativeManualSessionPreflightLimitation: nativeManualSessionPreflightReport.limitation,
    nativeManualSessionPreflightNegativeStatus: {
      passed: nativeManualSessionPreflightNegativeReport.passed,
      caseCount: nativeManualSessionPreflightNegativeReport.caseCount,
      caseIds: nativeManualSessionPreflightNegativeReport.cases.map((negativeCase) => negativeCase.id),
      restored: nativeManualSessionPreflightNegativeReport.restored,
      finalPreflight: nativeManualSessionPreflightNegativeReport.finalPreflight,
    },
    nativeManualSessionPreflightNegativeLimitation: nativeManualSessionPreflightNegativeReport.limitation,
    nativeManualResultDraftStatus: nativeManualDraftReport.resultStatus,
    nativeManualResultDraftLimitation: nativeManualDraftReport.limitation,
    nativeManualResultCandidateInitStatus: {
      passed: nativeManualResultCandidateInitReport.passed,
      skeleton: nativeManualResultCandidateInitReport.skeleton,
      suggestedCandidate: nativeManualResultCandidateInitReport.suggestedCandidate,
      defaultCandidateExists: nativeManualResultCandidateInitReport.defaultCandidateExists,
      overwriteRejected: nativeManualResultCandidateInitReport.overwriteRejected,
      disallowedTargetCount: nativeManualResultCandidateInitReport.disallowedTargetCases.length,
      candidateSafety: nativeManualResultCandidateInitReport.candidateSafety,
    },
    nativeManualResultCandidateInitLimitation: nativeManualResultCandidateInitReport.limitation,
    nativeManualResultApplyStatus: {
      status: nativeManualResultApplyReport.status,
      applied: nativeManualResultApplyReport.applied,
      target: nativeManualResultApplyReport.target,
    },
    nativeManualResultApplyLimitation: nativeManualResultApplyReport.limitation,
    nativeManualResultReadinessStatus: {
      status: nativeManualResultReadinessReport.status,
      readyForApply: nativeManualResultReadinessReport.readyForApply,
      queueMissingEvidence: nativeManualResultReadinessReport.queue.missingEvidence,
      blockedCaseCount: nativeManualResultReadinessReport.queue.blockedCases.length,
      target: nativeManualResultReadinessReport.target,
    },
    nativeManualResultReadinessLimitation: nativeManualResultReadinessReport.limitation,
    nativeManualResultReadinessNegativeStatus: {
      passed: nativeManualResultReadinessNegativeReport.passed,
      caseCount: nativeManualResultReadinessNegativeReport.caseCount,
      finalReadinessReport: nativeManualResultReadinessNegativeReport.finalReadinessReport,
    },
    nativeManualResultReadinessNegativeLimitation: nativeManualResultReadinessNegativeReport.limitation,
    nativeManualResultApplyNegativeStatus: {
      passed: nativeManualResultApplyNegativeReport.passed,
      caseCount: nativeManualResultApplyNegativeReport.caseCount,
      finalApplyReport: nativeManualResultApplyNegativeReport.finalApplyReport,
    },
    nativeManualResultApplyNegativeLimitation: nativeManualResultApplyNegativeReport.limitation,
    nativeManualCleanStateStatus: {
      passed: nativeManualCleanStateReport.passed,
      defaultCandidateExists: nativeManualCleanStateReport.defaultCandidate.exists,
      knownTempEntryCount: nativeManualCleanStateReport.knownTempEntries.length,
      residualTempEntryCount: nativeManualCleanStateReport.residualTempEntries.length,
      readinessStatus: nativeManualCleanStateReport.guardrailReports.readiness.status,
      readyForApply: nativeManualCleanStateReport.guardrailReports.readiness.readyForApply,
      applyStatus: nativeManualCleanStateReport.guardrailReports.apply.status,
      applied: nativeManualCleanStateReport.guardrailReports.apply.applied,
    },
    nativeManualCleanStateLimitation: nativeManualCleanStateReport.limitation,
    nativeManualHandoffStatus: {
      passed: nativeManualHandoffReport.passed,
      caseCount: nativeManualHandoffReport.plan.caseCount,
      requiredCommands: nativeManualHandoffReport.runbook.requiredCommands,
      applyStatus: nativeManualHandoffReport.apply.status,
    },
    nativeManualHandoffLimitation: nativeManualHandoffReport.limitation,
    nativeDirectBuildAttemptResult: nativeDirectBuildAttemptReport.observedAttempt.gradleBuild.result,
    nativeDirectBuildAttemptLimitation: nativeDirectBuildAttemptReport.limitation,
    androidEmulatorProbeResult: androidEmulatorProbeReport.bootProbe.result,
    androidEmulatorProbeLimitation: androidEmulatorProbeReport.limitation,
    manualPlanCases: manualPlanReport.plan.caseCount,
    manualPlanRequiredCases: manualPlanReport.plan.requiredCaseCount,
    manualPlanLimitation: manualPlanReport.limitation,
  },
  conclusion: blockerCount
    ? "The goal is not complete yet. Automated Web/core/static coverage is strong, but native runtime and manual visual/gesture validation remain unfinished."
    : "All objective requirements are covered by current evidence.",
};

assert.deepEqual(
  Object.keys(report.verifiedArtifacts.sourceSnapshots).sort(),
  [...requiredExportedSourceSnapshotKeys].sort(),
  "completion audit report must export every verified report source snapshot set",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Completion audit generated: ${blockers.length} blocker groups remain.`);
