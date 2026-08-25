import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type Platform = "android" | "ios";

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type ExpoMetadata = {
  version: number;
  bundler: string;
  fileMetadata: Record<string, { bundle?: string; assets?: string[] }>;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-bundle-report.json");
const platforms: Platform[] = ["android", "ios"];
const sourceSnapshotPaths = [
  "scripts/verify-native-bundles.ts",
  "scripts/stableGeneratedReport.ts",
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

const outputDirPlaceholder = (platform: Platform) => `<tmp>/bead-count-native-${platform}-bundle-*`;
const exportCommand = (platform: Platform) =>
  `npx expo export --platform ${platform} --output-dir ${outputDirPlaceholder(platform)}`;
const normalizeExportLine = (line: string, platform: Platform) =>
  line.replace(/Exported: .*/, `Exported: ${outputDirPlaceholder(platform)}`).replace(
    new RegExp(`/tmp/bead-count-native-${platform}-bundle-[^\\s]+`, "g"),
    outputDirPlaceholder(platform),
  );
const tail = (text: string, platform: Platform) =>
  text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-12)
    .map((line) => normalizeExportLine(line, platform));
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const runExport = (platform: Platform) => {
  const outputDir = mkdtempSync(path.join(os.tmpdir(), `bead-count-native-${platform}-bundle-`));
  const result = spawnSync("npx", ["expo", "export", "--platform", platform, "--output-dir", outputDir], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 120000,
    env: {
      ...process.env,
      EXPO_NO_TELEMETRY: "1",
    },
  });

  assert.equal(result.status, 0, `${platform} Expo export failed: ${result.stderr || result.stdout}`);

  const metadataPath = path.join(outputDir, "metadata.json");
  assert(existsSync(metadataPath), `${platform} Expo export did not write metadata.json`);
  const metadata = JSON.parse(readFileSync(metadataPath, "utf8")) as ExpoMetadata;
  assert.equal(metadata.bundler, "metro", `${platform} export should use Metro`);
  const platformMetadata = metadata.fileMetadata[platform];
  assert(platformMetadata?.bundle, `${platform} export metadata is missing bundle path`);

  const bundlePath = path.join(outputDir, platformMetadata.bundle);
  assert(existsSync(bundlePath), `${platform} export bundle is missing`);
  const bundleBytes = statSync(bundlePath).size;
  assert(bundleBytes > 100 * 1024, `${platform} export bundle is unexpectedly small`);

  const report = {
    platform,
    command: exportCommand(platform),
    ranWithTemporaryOutputDir: true,
    exitCode: result.status,
    signal: result.signal,
    outputDir: outputDirPlaceholder(platform),
    outputDirRemovedAfterVerification: true,
    metadata: {
      version: metadata.version,
      bundler: metadata.bundler,
      bundle: platformMetadata.bundle,
      assetCount: platformMetadata.assets?.length ?? 0,
    },
    bundle: {
      file: platformMetadata.bundle,
      bytesAtLeast: 100 * 1024,
      meetsMinimumBytes: true,
    },
    stdoutTail: tail(result.stdout, platform).filter((line) => !/Bundled \d+ms /.test(line)),
    stderrTail: tail(result.stderr, platform),
  };

  rmSync(outputDir, { recursive: true, force: true });
  return report;
};

mkdirSync(ARTIFACT_DIR, { recursive: true });

const exports = platforms.map(runExport);
const completionBoundary = {
  isCompletionEvidence: false,
  bundleGenerationOnly: true,
  installsApp: false,
  launchesApp: false,
  runsPicker: false,
  runsShareSheet: false,
  testsGestures: false,
  observesRuntimeResponsiveness: false,
  recordsManualCaseEvidence: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "A real device or stable simulator installs and launches the app, native/manual picker, share-sheet, gesture, responsiveness, and visual-review cases run, result apply succeeds, and completion audit has zero blockers.",
};
let report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  exports,
  checks: [
    "Expo can bundle the app entry for Android with Metro",
    "Expo can bundle the app entry for iOS with Metro",
    "Android and iOS export metadata point to non-empty platform bundles",
    "Native-only Expo module imports resolve during platform bundle generation",
  ],
  completionBoundary,
  limitation:
    "This verifies Android and iOS native-platform bundle generation only. It does not install or launch the app, execute OS pickers, execute share sheets, verify touch gestures, or observe runtime responsiveness on a simulator or real device.",
};

assert.equal(report.completionBoundary.isCompletionEvidence, false, "native bundle generation must not be completion evidence");
assert.equal(report.completionBoundary.bundleGenerationOnly, true, "native bundle report must remain bundle-generation only");
assert.equal(report.completionBoundary.installsApp, false, "native bundle generation must not claim app installation");
assert.equal(report.completionBoundary.launchesApp, false, "native bundle generation must not claim app launch");
assert.equal(report.completionBoundary.recordsManualCaseEvidence, false, "native bundle generation must not record native/manual case evidence");
assert.equal(
  report.completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "native bundle generation must require the final zero-blocker completion audit",
);
assert(
  /completion audit has zero blockers/.test(report.completionBoundary.blockedUntil),
  "native bundle completion boundary must point to the zero-blocker audit",
);

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native bundle verification passed: ${exports.length} platform bundles generated.`);
