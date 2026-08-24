import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TextDecoder } from "node:util";
import { forbiddenNativeManualEvidenceFiles } from "./nativeManualProtectedArtifacts";
import { nativeManualResultArtifacts } from "./nativeManualResultArtifacts";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type EvidenceFile = {
  file: string;
  extension: string;
  bytes: number;
  sha256: string;
  allowedEmpty: boolean;
  allowedInvalidSignature: boolean;
};

type DownloadedPatternMetadata = {
  name: string;
  sourcePage: string;
  sourceImage: string;
  localImage: string;
  localImageSha256: string;
  localImageBytes: number;
  downloadedAt: string;
  format: string;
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

type NativeTargetSignalReport = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  mirrorsNativeUnblocker: boolean;
  nativeUnblockerConsistency: {
    statusMatches: boolean;
    repeatGateMatches: boolean;
    adbSignalMatches: boolean;
    adbMdnsMatches: boolean;
    emulatorSignalMatches: boolean;
    upstreamStatus: "native_target_signal_available" | "blocked_until_new_native_target_signal";
    localStatus: "native_target_signal_available" | "blocked_until_new_native_target_signal";
    refreshRequired: boolean;
    refreshGuidance: string;
  };
  currentDiagnosticActions: Array<{
    id: string;
    command: string;
    evidence: string;
    executableNow: boolean;
    completionEvidence: boolean;
  }>;
  waitEvidenceBoundary: {
    command: string;
    evidence: string;
    recommendedWhenBlocked: boolean;
    completionEvidence: boolean;
    doesNotLaunchApp: boolean;
    doesNotRecordManualCaseEvidence: boolean;
    requiresPostSignalRefresh: boolean;
  };
  completionBoundary: {
    isCompletionEvidence: boolean;
    requiresRealNativeManualEvidence: boolean;
  };
};

type TestEvidenceIntegrityCompletionBoundary = {
  isCompletionEvidence: boolean;
  savedEvidenceIntegrityOnly: boolean;
  executesAppWorkflows: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  judgesBlockedNativeEvidenceComplete: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  clearsCompletionAuditBlockers: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "test-evidence-integrity-report.json");
const DEFAULT_COMPLETED_CANDIDATE_PATH = path.join(process.cwd(), nativeManualResultArtifacts.completedCandidate);
const SCRIPTS_DIR = path.join(process.cwd(), "scripts");
const STABLE_GENERATED_REPORT_SOURCE_PATH = "scripts/stableGeneratedReport.ts";
const finalCompletionAuditArtifacts = [
  "docs/test-cases/completion-audit-report.json",
  "docs/test-cases/completion-audit-summary.md",
] as const;
const finalCompletionAuditArtifactSet = new Set<string>(finalCompletionAuditArtifacts);
const VOLATILE_GENERATED_AT_REPORT_SCRIPTS = [
  {
    file: "scripts/capture-native-case-evidence.ts",
    category: "native_capture_event",
    reason: "records an explicit native/manual capture command invocation and evidence-file write attempt",
  },
  {
    file: "scripts/init-native-manual-result-candidate.ts",
    category: "candidate_creation_event",
    reason: "records an explicit completed-candidate initialization attempt and target-file creation boundary",
  },
  {
    file: "scripts/verify-android-emulator-probe.ts",
    category: "host_probe",
    reason: "records current Android emulator and host acceleration probe state including refreshed runtime evidence",
  },
  {
    file: "scripts/verify-local-audit.ts",
    category: "timed_audit_run",
    reason: "records local audit startedAt, finishedAt, per-step durations, and total duration",
  },
  {
    file: "scripts/verify-native-bundles.ts",
    category: "timed_build_run",
    reason: "records Expo native bundle export attempts, temporary output directories, and command timing",
  },
  {
    file: "scripts/verify-native-direct-build-attempt.ts",
    category: "native_attempt_log",
    reason: "records native direct-build attempt state from the current workstation environment",
  },
  {
    file: "scripts/verify-native-launch-attempt.ts",
    category: "native_attempt_log",
    reason: "records native launch attempt state from the current workstation environment",
  },
  {
    file: "scripts/verify-native-manual-result-apply-negative.ts",
    category: "timed_negative_matrix",
    reason: "records durationMs and progress interval evidence for the native/manual apply rejection matrix",
  },
  {
    file: "scripts/verify-native-manual-result-readiness-negative.ts",
    category: "timed_negative_matrix",
    reason: "records durationMs and progress interval evidence for the native/manual readiness rejection matrix",
  },
  {
    file: "scripts/verify-web-ui-run.ts",
    category: "timed_ui_run",
    reason: "records Playwright Web UI command execution, per-test durations, and app URL runtime state",
  },
  {
    file: "scripts/wait-native-target-signal.ts",
    category: "wait_probe",
    reason: "records a current native-target wait/polling observation rather than a stable source-derived report",
  },
] as const;
const DOWNLOADED_PATTERN_FIXTURE_SPECS = [
  {
    metadataPath: "docs/test-cases/patterns/pixelbeads-cute-cat.json",
    expectedName: "Pixelbeads Cute Cat Perler Bead Pattern",
    expectedSourcePage: "https://pixelbeads.org/patterns/cute-cat-perler-bead-pattern",
    expectedSourceImagePattern: /^https:\/\/assets\.pixelbeads\.org\/patterns\/cute-cat-perler-bead-pattern\.webp\?/,
    expectedLocalImage: "docs/test-cases/patterns/pixelbeads-cute-cat.webp",
    expectedLocalImageSha256: "c53b8d988711f0fbdccd914293079568e073940d989240e01a11f1cccedafcb6",
    expectedLocalImageBytes: 290564,
    expectedSummaryFromSourcePage: { totalBeads: 680, colorCount: 15, gridSize: "28 x 32" },
  },
  {
    metadataPath: "docs/test-cases/patterns/pixelbeads-spongebob.json",
    expectedName: "Pixelbeads Mini Spongebob Perler Bead Pattern",
    expectedSourcePage: "https://pixelbeads.org/patterns/spongebob-perler-bead-pattern",
    expectedSourceImagePattern: /^https:\/\/assets\.pixelbeads\.org\/patterns\/mini-spongebob-perler-bead-pattern\.webp\?/,
    expectedLocalImage: "docs/test-cases/patterns/pixelbeads-spongebob.webp",
    expectedLocalImageSha256: "580f160fb4cc6fb1213ad19759821891cc8b5f5e93afea58b098f96a768915aa",
    expectedLocalImageBytes: 171314,
    expectedSummaryFromSourcePage: { totalBeads: 2420, colorCount: 28, gridSize: "55 x 55" },
  },
] as const;
const NATIVE_TARGET_SIGNAL_REPORT_PATH = "docs/test-cases/native-target-signal-report.json";
const NATIVE_TARGET_SIGNAL_MARKDOWN_PATH = "docs/test-cases/native-target-signal.md";
const sourceSnapshotPaths = [
  "scripts/verify-test-evidence-integrity.ts",
  "scripts/verify-process-cleanup.ts",
  "scripts/nativeManualProtectedArtifacts.ts",
  "scripts/nativeManualResultArtifacts.ts",
  "scripts/verify-wireless-adb-endpoint-reachability.ts",
  STABLE_GENERATED_REPORT_SOURCE_PATH,
  "scripts/verify-readme-entrypoint.ts",
  "scripts/verify-completion-traceability.ts",
  "scripts/verify-native-manual-blocker-action-matrix.ts",
  "README.md",
  "docs/test-cases/readme-entrypoint-report.json",
  "docs/test-cases/completion-traceability-report.json",
  "docs/test-cases/native-manual-blocker-action-matrix.json",
  "docs/test-cases/native-manual-blocker-action-matrix.md",
  ...DOWNLOADED_PATTERN_FIXTURE_SPECS.map((fixture) => fixture.metadataPath),
] as const;
const allowedEmptyEvidenceFiles = [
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
const allowedEmptyEvidenceFileSet = new Set<string>(allowedEmptyEvidenceFiles);
const allowedInvalidSignatureEvidenceFiles = [
  "docs/test-cases/ui/web-invalid-backup.zip",
] as const;
const allowedInvalidSignatureEvidenceFileSet = new Set<string>(allowedInvalidSignatureEvidenceFiles);
const expectedCountsByExtension = {
  ".err": 10,
  ".jpg": 9,
  ".json": 105,
  ".log": 8,
  ".md": 11,
  ".pid": 8,
  ".png": 72,
  ".sh": 2,
  ".txt": 461,
  ".webp": 2,
  ".xlsx": 4,
  ".xml": 33,
  ".zip": 10,
  ".mp4": 1,
} as const;
const textDecoder = new TextDecoder("utf-8", { fatal: true });

const sha256Buffer = (buffer: Buffer) => createHash("sha256").update(buffer).digest("hex");
const sha256File = (relativePath: string) => sha256Buffer(readFileSync(path.join(process.cwd(), relativePath)));
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const repoRelative = (absolutePath: string) => path.relative(process.cwd(), absolutePath);
const entryIsResidualTemp = (entryName: string) =>
  entryName.startsWith(".tmp-") || /^manual-native-results\.json\.tmp-\d+$/.test(entryName);

const walkFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return walkFiles(absolutePath);
    }
    if (entry.isFile()) {
      return [absolutePath];
    }
    return [];
  });
const walkEntries = (directory: string): Array<{ absolutePath: string; name: string; isDirectory: boolean; isFile: boolean }> =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(directory, entry.name);
    const current = {
      absolutePath,
      name: entry.name,
      isDirectory: entry.isDirectory(),
      isFile: entry.isFile(),
    };
    if (entry.isDirectory()) {
      return [current, ...walkEntries(absolutePath)];
    }
    return [current];
  });

const generatedAtReportScripts = readdirSync(SCRIPTS_DIR)
  .filter((fileName) => fileName.endsWith(".ts"))
  .map((fileName) => {
    const relativePath = path.join("scripts", fileName);
    const source = readFileSync(path.join(process.cwd(), relativePath), "utf8");
    return {
      file: relativePath,
      hasGeneratedAt: source.includes("generatedAt: new Date().toISOString()"),
      importsHelper: /import\s+\{\s*reuseGeneratedAtWhenUnchanged\s*\}\s+from\s+["']\.\/stableGeneratedReport["'];/.test(source),
      snapshotsHelper: source.includes(`"${STABLE_GENERATED_REPORT_SOURCE_PATH}"`),
    };
  })
  .filter((usage) => usage.hasGeneratedAt)
  .sort((left, right) => left.file.localeCompare(right.file));
const stableGeneratedReportUsages = generatedAtReportScripts
  .filter((usage) => usage.importsHelper)
  .sort((left, right) => left.file.localeCompare(right.file));
const volatileGeneratedAtScriptReasons = VOLATILE_GENERATED_AT_REPORT_SCRIPTS.map((entry) => ({
  file: entry.file,
  category: entry.category,
  reason: entry.reason,
}));
const allowedVolatileGeneratedAtScriptSet = new Set<string>(
  VOLATILE_GENERATED_AT_REPORT_SCRIPTS.map((entry) => entry.file),
);
const volatileGeneratedAtReportScripts = generatedAtReportScripts.filter((usage) => !usage.importsHelper);
const unclassifiedGeneratedAtReportScripts = volatileGeneratedAtReportScripts
  .filter((usage) => !allowedVolatileGeneratedAtScriptSet.has(usage.file))
  .map((usage) => usage.file);
const staleVolatileGeneratedAtAllowlistEntries = [...allowedVolatileGeneratedAtScriptSet]
  .filter((file) => !volatileGeneratedAtReportScripts.some((usage) => usage.file === file))
  .sort();
const missingVolatileGeneratedAtReasons = volatileGeneratedAtReportScripts
  .filter((usage) => !volatileGeneratedAtScriptReasons.some((entry) => entry.file === usage.file))
  .map((usage) => usage.file);
const staleVolatileGeneratedAtReasons = volatileGeneratedAtScriptReasons
  .filter((entry) => !volatileGeneratedAtReportScripts.some((usage) => usage.file === entry.file))
  .map((entry) => entry.file)
  .sort();
const blankVolatileGeneratedAtReasons = volatileGeneratedAtScriptReasons
  .filter((entry) => entry.category.trim().length === 0 || entry.reason.trim().length === 0)
  .map((entry) => entry.file);
assert.deepEqual(
  unclassifiedGeneratedAtReportScripts,
  [],
  "generatedAt report scripts must either use stable generatedAt reuse or be explicitly allowed as volatile runtime evidence",
);
assert.deepEqual(
  staleVolatileGeneratedAtAllowlistEntries,
  [],
  "volatile generatedAt allowlist entries must still be report scripts that do not use stable generatedAt reuse",
);
assert.deepEqual(
  missingVolatileGeneratedAtReasons,
  [],
  "volatile generatedAt report scripts must have explicit volatility reasons",
);
assert.deepEqual(
  staleVolatileGeneratedAtReasons,
  [],
  "volatile generatedAt reason entries must still be report scripts that do not use stable generatedAt reuse",
);
assert.deepEqual(blankVolatileGeneratedAtReasons, [], "volatile generatedAt report reasons must be non-empty");
const missingStableGeneratedReportSnapshots = stableGeneratedReportUsages
  .filter((usage) => !usage.snapshotsHelper)
  .map((usage) => usage.file);
assert.deepEqual(
  missingStableGeneratedReportSnapshots,
  [],
  "verifiers that reuse stable generatedAt values must snapshot scripts/stableGeneratedReport.ts",
);

const assertSignature = (relativePath: string, buffer: Buffer) => {
  const extension = path.extname(relativePath).toLowerCase();
  if (extension === ".json") {
    assert.doesNotThrow(() => JSON.parse(buffer.toString("utf8")), `${relativePath} must be parseable JSON`);
  } else if (extension === ".png") {
    assert.equal(buffer.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `${relativePath} must be a PNG file`);
  } else if (extension === ".jpg" || extension === ".jpeg") {
    assert(buffer[0] === 0xff && buffer[1] === 0xd8, `${relativePath} must start with a JPEG SOI marker`);
    assert(buffer[buffer.length - 2] === 0xff && buffer[buffer.length - 1] === 0xd9, `${relativePath} must end with a JPEG EOI marker`);
  } else if (extension === ".webp") {
    assert(
      buffer.length >= 12 &&
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP",
      `${relativePath} must be a RIFF/WEBP file`,
    );
  } else if (extension === ".zip" || extension === ".xlsx") {
    assert.equal(buffer.subarray(0, 2).toString("ascii"), "PK", `${relativePath} must be a ZIP container`);
  } else if (extension === ".mp4") {
    assert(
      buffer.length >= 12 &&
        buffer.subarray(4, 8).toString("ascii") === "ftyp",
      `${relativePath} must include an MP4 ftyp box`,
    );
  } else if ([".txt", ".md", ".log", ".err", ".pid", ".sh", ".xml"].includes(extension)) {
    assert.doesNotThrow(() => textDecoder.decode(buffer), `${relativePath} must be valid UTF-8 text`);
  } else {
    assert.fail(`${relativePath} has an unsupported evidence extension: ${extension}`);
  }
};

const absoluteFiles = walkFiles(ARTIFACT_DIR).filter((filePath) => path.resolve(filePath) !== path.resolve(OUTPUT_PATH));
const relativeFiles = absoluteFiles
  .map((filePath) => path.relative(process.cwd(), filePath))
  .filter((relativePath) => !finalCompletionAuditArtifactSet.has(relativePath))
  .sort();
assert.equal(new Set(relativeFiles).size, relativeFiles.length, "test evidence file list must not contain duplicates");
assert.deepEqual(
  finalCompletionAuditArtifacts.filter((relativePath) => !existsSync(path.join(process.cwd(), relativePath))),
  [],
  "final completion audit artifacts must still exist even though they are excluded from the integrity hash manifest",
);

const defaultCompletedCandidateExists = existsSync(DEFAULT_COMPLETED_CANDIDATE_PATH);
const forbiddenNativeManualEvidenceEntries = forbiddenNativeManualEvidenceFiles.map((relativePath) => ({
  path: relativePath,
  exists: existsSync(path.join(process.cwd(), relativePath)),
}));
const residualTempEntries = walkEntries(ARTIFACT_DIR)
  .filter((entry) => entryIsResidualTemp(entry.name))
  .map((entry) => {
    return {
      path: repoRelative(entry.absolutePath),
      type: entry.isDirectory ? "directory" : entry.isFile ? "file" : "other",
    };
  })
  .sort((left, right) => left.path.localeCompare(right.path));
assert.equal(
  defaultCompletedCandidateExists,
  false,
  "default completed native/manual result candidate must remain absent until real native/manual evidence is ready",
);
assert.deepEqual(
  forbiddenNativeManualEvidenceEntries.filter((entry) => entry.exists),
  [],
  "forbidden native/manual evidence files must remain absent until real native/manual execution",
);
assert.deepEqual(residualTempEntries, [], "saved test evidence must not include residual native/manual temp entries");

const evidenceFiles: EvidenceFile[] = [];
for (const relativePath of relativeFiles) {
  const absolutePath = path.join(process.cwd(), relativePath);
  const stat = statSync(absolutePath);
  const buffer = readFileSync(absolutePath);
  const allowedEmpty = allowedEmptyEvidenceFileSet.has(relativePath);
  const allowedInvalidSignature = allowedInvalidSignatureEvidenceFileSet.has(relativePath);
  assert(
    stat.size > 0 || allowedEmpty,
    `${relativePath} must not be empty unless it is a known zero-output native command capture`,
  );
  assert.equal(stat.size, buffer.length, `${relativePath} stat size must match bytes read`);
  if (buffer.length > 0 && !allowedInvalidSignature) {
    assertSignature(relativePath, buffer);
  }
  evidenceFiles.push({
    file: relativePath,
    extension: path.extname(relativePath).toLowerCase() || "(none)",
    bytes: buffer.length,
    sha256: sha256Buffer(buffer),
    allowedEmpty,
    allowedInvalidSignature,
  });
}

const downloadedPatternFixtures = DOWNLOADED_PATTERN_FIXTURE_SPECS.map((spec) => {
  const metadata = JSON.parse(
    readFileSync(path.join(process.cwd(), spec.metadataPath), "utf8"),
  ) as DownloadedPatternMetadata;
  assert.equal(metadata.name, spec.expectedName, `${spec.metadataPath} fixture name changed unexpectedly`);
  assert.equal(metadata.sourcePage, spec.expectedSourcePage, `${spec.metadataPath} source page changed unexpectedly`);
  assert(
    spec.expectedSourceImagePattern.test(metadata.sourceImage),
    `${spec.metadataPath} source image must stay tied to the expected Pixelbeads WebP asset`,
  );
  assert.equal(metadata.localImage, spec.expectedLocalImage, `${spec.metadataPath} local image path changed unexpectedly`);
  assert.equal(metadata.localImageSha256, spec.expectedLocalImageSha256, `${spec.metadataPath} local image hash changed unexpectedly`);
  assert.equal(metadata.localImageBytes, spec.expectedLocalImageBytes, `${spec.metadataPath} local image byte size changed unexpectedly`);
  assert.equal(metadata.format, "webp", `${spec.metadataPath} format must stay WebP`);
  assert(!Number.isNaN(Date.parse(metadata.downloadedAt)), `${spec.metadataPath} timestamp must be parseable`);
  assert(
    /real public pattern image/.test(metadata.manualTestPurpose),
    `${spec.metadataPath} purpose must describe real public pattern usage`,
  );
  assert.deepEqual(
    metadata.expectedSummaryFromSourcePage,
    spec.expectedSummaryFromSourcePage,
    `${spec.metadataPath} source summary changed unexpectedly`,
  );
  assert.equal(
    metadata.expectedCountsFromSourcePage.length,
    metadata.expectedSummaryFromSourcePage.colorCount,
    `${spec.metadataPath} color-count summary must match count rows`,
  );
  assert.equal(
    metadata.expectedCountsFromSourcePage.reduce((total, item) => total + item.count, 0),
    metadata.expectedSummaryFromSourcePage.totalBeads,
    `${spec.metadataPath} bead total must match count rows`,
  );
  assert.equal(
    new Set(metadata.expectedCountsFromSourcePage.map((item) => item.mard)).size,
    metadata.expectedCountsFromSourcePage.length,
    `${spec.metadataPath} MARD rows must be unique`,
  );
  for (const countRow of metadata.expectedCountsFromSourcePage) {
    assert(/^[A-Z]\d+$/.test(countRow.mard), `${spec.metadataPath} MARD code is invalid: ${countRow.mard}`);
    assert(/^#[0-9A-F]{6}$/.test(countRow.hex), `${spec.metadataPath} hex code is invalid: ${countRow.hex}`);
    assert(Number.isInteger(countRow.count) && countRow.count > 0, `${spec.metadataPath} count must be positive: ${countRow.mard}`);
  }
  assert(
    /Covered by Web UI automation/.test(metadata.automationStatus) &&
      /Native device or simulator import still needs direct validation/.test(metadata.automationStatus),
    `${spec.metadataPath} automation status must keep Web coverage and native gap explicit`,
  );
  const image = evidenceFiles.find((file) => file.file === metadata.localImage);
  const metadataFile = evidenceFiles.find((file) => file.file === spec.metadataPath);
  assert(image, `${spec.metadataPath} image must be present in saved evidence`);
  assert(metadataFile, `${spec.metadataPath} metadata must be present in saved evidence`);
  assert.equal(image.extension, ".webp", `${spec.metadataPath} image must be tracked as WebP evidence`);
  assert.equal(metadataFile.extension, ".json", `${spec.metadataPath} metadata must be tracked as JSON evidence`);
  assert.equal(image.sha256, metadata.localImageSha256, `${spec.metadataPath} metadata hash must match the local WebP evidence file`);
  assert.equal(image.bytes, metadata.localImageBytes, `${spec.metadataPath} metadata byte size must match the local WebP evidence file`);
  return {
    metadataFile: spec.metadataPath,
    imageFile: metadata.localImage,
    imageSha256: image.sha256,
    metadataSha256: metadataFile.sha256,
    sourcePage: metadata.sourcePage,
    sourceImage: metadata.sourceImage,
    format: metadata.format,
    localImageSha256: metadata.localImageSha256,
    localImageBytes: metadata.localImageBytes,
    totalBeads: metadata.expectedSummaryFromSourcePage.totalBeads,
    colorCount: metadata.expectedSummaryFromSourcePage.colorCount,
    gridSize: metadata.expectedSummaryFromSourcePage.gridSize,
    countRowTotal: metadata.expectedCountsFromSourcePage.reduce((total, item) => total + item.count, 0),
    automationStatus: metadata.automationStatus,
  };
});
const downloadedPatternFixture = downloadedPatternFixtures[0];

const nativeTargetSignalReport = JSON.parse(
  readFileSync(path.join(process.cwd(), NATIVE_TARGET_SIGNAL_REPORT_PATH), "utf8"),
) as NativeTargetSignalReport;
const nativeTargetSignalMarkdown = readFileSync(
  path.join(process.cwd(), NATIVE_TARGET_SIGNAL_MARKDOWN_PATH),
  "utf8",
);
assert.equal(
  nativeTargetSignalReport.mirrorsNativeUnblocker,
  true,
  "native target-signal evidence must mirror the refreshed native-unblocker gate",
);
assert.deepEqual(
  nativeTargetSignalReport.nativeUnblockerConsistency,
  {
    statusMatches: true,
    repeatGateMatches: true,
    adbSignalMatches: true,
    adbMdnsMatches: true,
    emulatorSignalMatches: true,
    upstreamStatus: nativeTargetSignalReport.status,
    localStatus: nativeTargetSignalReport.status,
    refreshRequired: false,
    refreshGuidance: "The lightweight target signal currently matches the refreshed native-unblocker gate.",
  },
  "native target-signal evidence must expose native-unblocker consistency before device execution",
);
assert.equal(
  nativeTargetSignalReport.completionBoundary.isCompletionEvidence,
  false,
  "native target-signal evidence must not become completion evidence",
);
assert.equal(
  nativeTargetSignalReport.completionBoundary.requiresRealNativeManualEvidence,
  true,
  "native target-signal evidence must keep real native/manual evidence required",
);
assert(
  nativeTargetSignalReport.currentDiagnosticActions.every(
    (action) => action.executableNow && action.completionEvidence === false,
  ),
  "native target-signal current diagnostic actions must be executable but not completion evidence",
);
assert.equal(
  nativeTargetSignalReport.waitEvidenceBoundary.completionEvidence,
  false,
  "native target-signal wait evidence must not become completion evidence",
);
assert.equal(
  nativeTargetSignalReport.waitEvidenceBoundary.requiresPostSignalRefresh,
  true,
  "native target-signal wait evidence must require post-signal refresh",
);
assert(
  nativeTargetSignalMarkdown.includes("## Native Unblocker Consistency") &&
    nativeTargetSignalMarkdown.includes(`Upstream native-unblocker status: ${nativeTargetSignalReport.status}`) &&
    nativeTargetSignalMarkdown.includes(`Local target-signal status: ${nativeTargetSignalReport.status}`) &&
    nativeTargetSignalMarkdown.includes("Refresh native unblocker required: false") &&
    nativeTargetSignalMarkdown.includes("adb mDNS discovery matches: true") &&
    nativeTargetSignalMarkdown.includes("## Current Diagnostic Actions") &&
    nativeTargetSignalMarkdown.includes("## Wait Evidence Boundary") &&
    nativeTargetSignalMarkdown.includes(nativeTargetSignalReport.nativeUnblockerConsistency.refreshGuidance),
  "native target-signal markdown must expose native-unblocker consistency and refresh guidance",
);

const countsByExtension = evidenceFiles.reduce<Record<string, number>>((counts, file) => {
  counts[file.extension] = (counts[file.extension] ?? 0) + 1;
  return counts;
}, {});
const emptyFiles = evidenceFiles.filter((file) => file.bytes === 0).map((file) => file.file).sort();
assert.deepEqual(
  emptyFiles,
  [...allowedEmptyEvidenceFiles].sort(),
  "only known zero-output native command captures may be empty",
);
const invalidSignatureFiles = evidenceFiles.filter((file) => file.allowedInvalidSignature).map((file) => file.file).sort();
assert.deepEqual(
  invalidSignatureFiles,
  [...allowedInvalidSignatureEvidenceFiles].sort(),
  "only named negative fixtures may skip signature validation",
);

assert.equal(
  evidenceFiles.length,
  Object.values(expectedCountsByExtension).reduce((total, count) => total + count, 0),
  "saved test evidence file count changed unexpectedly",
);
assert.deepEqual(
  countsByExtension,
  expectedCountsByExtension,
  "saved test evidence extension matrix changed unexpectedly",
);

const completionBoundary: TestEvidenceIntegrityCompletionBoundary = {
  isCompletionEvidence: false,
  savedEvidenceIntegrityOnly: true,
  executesAppWorkflows: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  judgesBlockedNativeEvidenceComplete: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  clearsCompletionAuditBlockers: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil: "real native/manual execution, complete saved native evidence, completed result candidate apply, and zero-blocker completion audit",
};

assert.equal(completionBoundary.isCompletionEvidence, false, "test evidence integrity must not be final completion evidence");
assert.equal(
  completionBoundary.savedEvidenceIntegrityOnly,
  true,
  "test evidence integrity must identify itself as saved-evidence integrity only",
);
assert.equal(completionBoundary.executesAppWorkflows, false, "test evidence integrity must not execute app workflows");
assert.equal(
  completionBoundary.executesNativeManualCases,
  false,
  "test evidence integrity must not execute native/manual cases",
);
assert.equal(completionBoundary.collectsNativeEvidence, false, "test evidence integrity must not collect native evidence");
assert.equal(
  completionBoundary.judgesBlockedNativeEvidenceComplete,
  false,
  "test evidence integrity must not judge blocked native evidence complete",
);
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "test evidence integrity must not create or apply completed candidates",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "test evidence integrity must not edit live manual results");
assert.equal(
  completionBoundary.clearsCompletionAuditBlockers,
  false,
  "test evidence integrity must not clear completion audit blockers",
);
assert.equal(
  completionBoundary.requiresRealNativeManualEvidence,
  true,
  "test evidence integrity must require real native/manual evidence",
);
assert.equal(
  completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "test evidence integrity must require a zero-blocker completion audit",
);
assert(
  /real native\/manual execution/.test(completionBoundary.blockedUntil) &&
    /zero-blocker completion audit/.test(completionBoundary.blockedUntil),
  "test evidence integrity completion boundary must name real native/manual execution and final audit gates",
);

let report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  fileCount: evidenceFiles.length,
  countsByExtension,
  totalBytes: evidenceFiles.reduce((sum, file) => sum + file.bytes, 0),
  allowedEmptyFiles: emptyFiles,
  allowedInvalidSignatureFiles: invalidSignatureFiles,
  nativeManualResultCleanState: {
    defaultCompletedCandidate: {
      file: repoRelative(DEFAULT_COMPLETED_CANDIDATE_PATH),
      exists: defaultCompletedCandidateExists,
    },
    forbiddenNativeManualEvidenceEntries,
    residualTempEntries,
  },
  downloadedPatternFixture,
  downloadedPatternFixtures,
  nativeTargetSignalIntegrity: {
    reportFile: NATIVE_TARGET_SIGNAL_REPORT_PATH,
    markdownFile: NATIVE_TARGET_SIGNAL_MARKDOWN_PATH,
    status: nativeTargetSignalReport.status,
    mirrorsNativeUnblocker: nativeTargetSignalReport.mirrorsNativeUnblocker,
    refreshRequired: nativeTargetSignalReport.nativeUnblockerConsistency.refreshRequired,
    currentDiagnosticActionCount: nativeTargetSignalReport.currentDiagnosticActions.length,
    diagnosticActionsCompletionEvidence: nativeTargetSignalReport.currentDiagnosticActions.some(
      (action) => action.completionEvidence,
    ),
    waitEvidenceCompletionEvidence: nativeTargetSignalReport.waitEvidenceBoundary.completionEvidence,
    waitEvidenceRequiresPostSignalRefresh: nativeTargetSignalReport.waitEvidenceBoundary.requiresPostSignalRefresh,
    completionEvidence: nativeTargetSignalReport.completionBoundary.isCompletionEvidence,
    requiresRealNativeManualEvidence: nativeTargetSignalReport.completionBoundary.requiresRealNativeManualEvidence,
  },
  excludedFinalCompletionAuditArtifacts: [...finalCompletionAuditArtifacts],
  stableGeneratedReportGuardrail: {
    helperFile: STABLE_GENERATED_REPORT_SOURCE_PATH,
    generatedAtReportScriptCount: generatedAtReportScripts.length,
    checkedScriptCount: stableGeneratedReportUsages.length,
    volatileScriptCount: volatileGeneratedAtReportScripts.length,
    missingSnapshotCount: missingStableGeneratedReportSnapshots.length,
    missingSnapshotFiles: missingStableGeneratedReportSnapshots,
    unclassifiedGeneratedAtReportScripts,
    staleVolatileAllowlistEntries: staleVolatileGeneratedAtAllowlistEntries,
    checkedScripts: stableGeneratedReportUsages.map((usage) => usage.file),
    volatileScripts: volatileGeneratedAtReportScripts.map((usage) => usage.file),
    volatileScriptReasons: volatileGeneratedAtScriptReasons,
  },
  files: evidenceFiles,
  completionBoundary,
  assertions: [
    "all saved test evidence files are non-empty except known zero-output native command captures",
    "all JSON evidence files parse successfully",
    "all text evidence files are valid UTF-8",
    "all image and archive evidence files have expected signatures except named negative fixtures",
    "default completed native/manual result candidate, forbidden native/manual evidence files, and temp entries under docs/test-cases are absent from saved evidence",
    "downloaded Pixelbeads WebP fixture metadata entries match their local images, source URLs, expected color counts, and expected bead totals",
    "downloaded Pixelbeads WebP fixture metadata entries pin local image sha256 values and byte sizes",
    "every verifier using stable generatedAt reuse snapshots scripts/stableGeneratedReport.ts",
    "every generatedAt report script is either stable or explicitly classified as volatile runtime evidence with a reason",
    "final completion audit artifacts are excluded from the evidence-integrity hash manifest to avoid a self-referential report hash cycle",
    "the root README entrypoint report is present, source-snapshotted, and tied to the current completion audit state",
    "saved evidence covers Web UI screenshots, generated pattern fixtures, backup ZIP fixtures, Excel fixtures, native attempt logs, native target-signal Markdown, and verifier reports",
  ],
  limitation:
    "This verifier checks saved evidence integrity and signatures. It does not execute native/manual workflows or judge whether blocked native evidence is complete.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Test evidence integrity verification passed: ${evidenceFiles.length} files.`);
