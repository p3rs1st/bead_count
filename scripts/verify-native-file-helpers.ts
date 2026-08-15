import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";
import {
  parseBackupZipFromReader,
  parseExcelDeltasFromReader,
  sanitizeImportedData,
} from "../src/lib/files";

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const UI_DIR = path.join(ARTIFACT_DIR, "ui");
const NATIVE_URI_FIXTURE_DIR = path.join(ARTIFACT_DIR, "native-file-uri-fixtures");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-file-helper-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-native-file-helpers.ts",
  "scripts/stableGeneratedReport.ts",
  "src/lib/files.ts",
  "docs/test-cases/ui/web-import-deltas.xlsx",
  "docs/test-cases/ui/web-missing-amount-deltas.xlsx",
  "docs/test-cases/ui/web-empty-deltas.xlsx",
  "docs/test-cases/ui/web-import-backup.zip",
  "docs/test-cases/ui/web-incomplete-backup.zip",
  "docs/test-cases/ui/web-missing-pattern-image-backup.zip",
  "docs/test-cases/ui/web-malformed-pattern-image-map-backup.zip",
  "docs/test-cases/ui/web-dirty-backup.zip",
  "docs/test-cases/ui/web-invalid-backup.zip",
  "docs/test-cases/ui/web-corrupt-manifest-backup.zip",
  "docs/test-cases/ui/web-missing-manifest-backup.zip",
  "docs/test-cases/ui/web-incompatible-backup.zip",
  "docs/test-cases/native-file-uri-fixtures/拼豆 库存 导入 测试.xlsx",
  "docs/test-cases/native-file-uri-fixtures/拼豆 完整备份 导入 测试.zip",
] as const;

const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const readNodeFileAsBase64 = async (uri: string) => {
  const fileUrl = new URL(uri);
  assert.equal(fileUrl.protocol, "file:", "native helper verifier expects file:// URIs");
  return readFileSync(fileUrl, "base64");
};

const excelFixturePath = path.join(UI_DIR, "web-import-deltas.xlsx");
const missingAmountExcelFixturePath = path.join(UI_DIR, "web-missing-amount-deltas.xlsx");
const emptyExcelFixturePath = path.join(UI_DIR, "web-empty-deltas.xlsx");
const backupFixturePath = path.join(UI_DIR, "web-import-backup.zip");
const incompleteBackupFixturePath = path.join(UI_DIR, "web-incomplete-backup.zip");
const missingPatternImageBackupFixturePath = path.join(UI_DIR, "web-missing-pattern-image-backup.zip");
const malformedPatternImageMapBackupFixturePath = path.join(UI_DIR, "web-malformed-pattern-image-map-backup.zip");
const dirtyBackupFixturePath = path.join(UI_DIR, "web-dirty-backup.zip");
const invalidBackupFixturePath = path.join(UI_DIR, "web-invalid-backup.zip");
const corruptManifestBackupFixturePath = path.join(UI_DIR, "web-corrupt-manifest-backup.zip");
const missingManifestBackupFixturePath = path.join(UI_DIR, "web-missing-manifest-backup.zip");
const incompatibleBackupFixturePath = path.join(UI_DIR, "web-incompatible-backup.zip");
const encodedExcelFixturePath = path.join(NATIVE_URI_FIXTURE_DIR, "拼豆 库存 导入 测试.xlsx");
const encodedBackupFixturePath = path.join(NATIVE_URI_FIXTURE_DIR, "拼豆 完整备份 导入 测试.zip");
const excelUri = pathToFileURL(excelFixturePath).toString();
const missingAmountExcelUri = pathToFileURL(missingAmountExcelFixturePath).toString();
const emptyExcelUri = pathToFileURL(emptyExcelFixturePath).toString();
const backupUri = pathToFileURL(backupFixturePath).toString();
const incompleteBackupUri = pathToFileURL(incompleteBackupFixturePath).toString();
const missingPatternImageBackupUri = pathToFileURL(missingPatternImageBackupFixturePath).toString();
const malformedPatternImageMapBackupUri = pathToFileURL(malformedPatternImageMapBackupFixturePath).toString();
const dirtyBackupUri = pathToFileURL(dirtyBackupFixturePath).toString();
const invalidBackupUri = pathToFileURL(invalidBackupFixturePath).toString();
const corruptManifestBackupUri = pathToFileURL(corruptManifestBackupFixturePath).toString();
const missingManifestBackupUri = pathToFileURL(missingManifestBackupFixturePath).toString();
const incompatibleBackupUri = pathToFileURL(incompatibleBackupFixturePath).toString();
const encodedExcelUri = pathToFileURL(encodedExcelFixturePath).toString();
const encodedBackupUri = pathToFileURL(encodedBackupFixturePath).toString();

const expectBackupParseError = async (uri: string, expectedMessage: string) => {
  let message = "";
  try {
    await parseBackupZipFromReader(uri, readNodeFileAsBase64);
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  assert.equal(message, expectedMessage, `${uri} should fail with the expected friendly backup error`);
  return message;
};

const main = async () => {
  mkdirSync(NATIVE_URI_FIXTURE_DIR, { recursive: true });
  copyFileSync(excelFixturePath, encodedExcelFixturePath);
  copyFileSync(backupFixturePath, encodedBackupFixturePath);
  assert(
    encodedExcelUri.includes("%20") && encodedExcelUri.includes("%E6%8B%BC%E8%B1%86"),
    "encoded Excel fixture URI should preserve native-style spaces and non-ASCII path encoding",
  );
  assert(
    encodedBackupUri.includes("%20") && encodedBackupUri.includes("%E6%8B%BC%E8%B1%86"),
    "encoded backup fixture URI should preserve native-style spaces and non-ASCII path encoding",
  );

  const excelDeltas = await parseExcelDeltasFromReader(excelUri, readNodeFileAsBase64);
  assert.equal(excelDeltas.length, 3, "Excel file URI import should parse three deltas");
  assert.deepEqual(
    excelDeltas.map((delta) => [delta.mard, delta.coco, delta.delta]),
    [
      ["F2", "C02", 11],
      ["B2", "F08", 4],
      ["C5", "H07", -2],
    ],
    "Excel file URI deltas changed unexpectedly",
  );
  const missingAmountExcelDeltas = await parseExcelDeltasFromReader(missingAmountExcelUri, readNodeFileAsBase64);
  assert.deepEqual(
    missingAmountExcelDeltas.map((delta) => [delta.mard, delta.coco, delta.delta]),
    [["B2", "F08", 6]],
    "Excel file URI parser should ignore missing, zero, and fractional quantity rows",
  );
  const emptyExcelDeltas = await parseExcelDeltasFromReader(emptyExcelUri, readNodeFileAsBase64);
  assert.equal(emptyExcelDeltas.length, 0, "empty Excel file URI fixture should parse zero deltas");
  const encodedExcelDeltas = await parseExcelDeltasFromReader(encodedExcelUri, readNodeFileAsBase64);
  assert.deepEqual(
    encodedExcelDeltas.map((delta) => [delta.mard, delta.coco, delta.delta]),
    excelDeltas.map((delta) => [delta.mard, delta.coco, delta.delta]),
    "Excel parser should read percent-encoded file:// URIs with spaces and non-ASCII names",
  );

  const { manifest, zip } = await parseBackupZipFromReader(backupUri, readNodeFileAsBase64);
  assert.equal(manifest.schema, "bead-count-backup", "backup file URI schema mismatch");
  assert.equal(manifest.version, 1, "backup file URI version mismatch");
  assert.equal(manifest.data.inventory.length, 2, "backup file URI inventory length mismatch");
  assert.equal(manifest.data.patterns.length, 1, "backup file URI pattern length mismatch");
  const imagePath = manifest.patternImages?.pattern_backup;
  assert(imagePath, "backup file URI missing pattern image mapping");
  assert(await zip.file(imagePath)?.async("base64"), "backup file URI missing stored pattern image");
  const encodedBackup = await parseBackupZipFromReader(encodedBackupUri, readNodeFileAsBase64);
  assert.equal(encodedBackup.manifest.schema, manifest.schema, "encoded backup file URI schema mismatch");
  assert.equal(encodedBackup.manifest.version, manifest.version, "encoded backup file URI version mismatch");
  assert.equal(
    encodedBackup.manifest.data.inventory.length,
    manifest.data.inventory.length,
    "backup parser should read percent-encoded file:// URIs with spaces and non-ASCII names",
  );

  const missingImageBackup = await parseBackupZipFromReader(missingPatternImageBackupUri, readNodeFileAsBase64);
  const missingImagePath = missingImageBackup.manifest.patternImages?.pattern_missing_image;
  assert(missingImagePath, "missing-pattern-image backup file URI missing pattern image mapping");
  assert.equal(
    await missingImageBackup.zip.file(missingImagePath)?.async("base64"),
    undefined,
    "missing-pattern-image backup should keep a manifest image mapping without storing the referenced image",
  );

  const malformedImageMapBackup = await parseBackupZipFromReader(malformedPatternImageMapBackupUri, readNodeFileAsBase64);
  assert.equal(
    typeof malformedImageMapBackup.manifest.patternImages?.pattern_malformed_image_map,
    "object",
    "malformed-pattern-image-map backup should preserve non-string manifest mapping for app-level restore handling",
  );

  const dirtyBackup = await parseBackupZipFromReader(dirtyBackupUri, readNodeFileAsBase64);
  assert.deepEqual(
    dirtyBackup.manifest.data.inventory.map((item) => [item.mard, item.coco, item.count]),
    [
      ["F2", "C02", 5],
      ["A5", "D03", 0.5],
      ["C5", "H07", -3],
      ["UNKNOWN", "", 12],
    ],
    "dirty backup file URI parser should preserve raw manifest inventory rows for app-level sanitization",
  );
  const sanitizedDirtyBackup = sanitizeImportedData(dirtyBackup.manifest.data);
  assert.deepEqual(
    sanitizedDirtyBackup.inventory.map((item) => [item.mard, item.coco, item.count]),
    [["F2", "C02", 5]],
    "dirty backup import sanitizer should filter fractional, negative, and unknown inventory rows",
  );
  assert.deepEqual(
    sanitizedDirtyBackup.patterns.map((pattern) => ({
      name: pattern.name,
      beads: pattern.beads.map((bead) => [bead.mard, bead.coco, bead.count]),
    })),
    [{ name: "脏备份图纸", beads: [["F2", "C02", 2]] }],
    "dirty backup import sanitizer should filter invalid pattern beads and empty patterns",
  );

  const invalidBackupError = await expectBackupParseError(
    invalidBackupUri,
    "备份文件无法读取，请选择由本应用导出的完整备份 ZIP。",
  );
  const corruptManifestBackupError = await expectBackupParseError(
    corruptManifestBackupUri,
    "备份文件清单无法解析，请重新导出完整备份后再导入。",
  );
  const missingManifestBackupError = await expectBackupParseError(
    missingManifestBackupUri,
    "备份文件缺少 bead-count-backup.json",
  );
  const incompatibleBackupError = await expectBackupParseError(incompatibleBackupUri, "备份文件格式不兼容");
  const incompleteBackupError = await expectBackupParseError(
    incompleteBackupUri,
    "备份文件内容不完整，请重新导出完整备份后再导入。",
  );
  const completionBoundary = {
    isCompletionEvidence: false,
    helperValidationOnly: true,
    launchesApp: false,
    runsDocumentPicker: false,
    runsFileSystemModule: false,
    runsShareSheet: false,
    recordsManualCaseEvidence: false,
    writesManualResults: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil:
      "A real device or stable simulator executes the native DocumentPicker, FileSystem, share-sheet, picker, gesture, responsiveness, and visual-review cases, result apply succeeds, and completion audit has zero blockers.",
  };

  let report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    passed: true,
    inputs: {
      excelUri,
      missingAmountExcelUri,
      emptyExcelUri,
      backupUri,
      incompleteBackupUri,
      missingPatternImageBackupUri,
      malformedPatternImageMapBackupUri,
      dirtyBackupUri,
      invalidBackupUri,
      corruptManifestBackupUri,
      missingManifestBackupUri,
      incompatibleBackupUri,
      encodedExcelUri,
      encodedBackupUri,
    },
    checks: [
      "parseExcelDeltasFromReader reads a file:// workbook through an injected base64 reader",
      "parsed Excel deltas match the Web picker fixture used by UI tests",
      "parseExcelDeltasFromReader ignores missing, zero, and fractional rows in the file:// Excel fixture",
      "parseExcelDeltasFromReader returns zero rows for an empty file:// Excel fixture",
      "parseExcelDeltasFromReader reads a percent-encoded native-style file:// workbook path with spaces and non-ASCII characters",
      "parseBackupZipFromReader reads a file:// backup ZIP through an injected base64 reader",
      "parsed backup manifest includes account data, inventory, patterns, and pattern image mapping",
      "parseBackupZipFromReader reads a percent-encoded native-style file:// backup path with spaces and non-ASCII characters",
      "parseBackupZipFromReader preserves a missing pattern-image manifest mapping for app-level partial restore handling",
      "parseBackupZipFromReader preserves a malformed pattern-image manifest mapping for app-level partial restore handling",
      "parseBackupZipFromReader reads a raw dirty backup file:// fixture",
      "sanitizeImportedData cleans dirty backup inventory and pattern rows after parsing",
      "parseBackupZipFromReader rejects invalid non-ZIP file:// backup with a friendly error",
      "parseBackupZipFromReader rejects corrupt-manifest file:// backup with a friendly error",
      "parseBackupZipFromReader rejects missing-manifest file:// backup with a friendly error",
      "parseBackupZipFromReader rejects incompatible file:// backup with a friendly error",
      "parseBackupZipFromReader rejects an incomplete file:// backup manifest with a friendly error",
    ],
    results: {
      excelDeltas: excelDeltas.map((delta) => ({
        mard: delta.mard,
        coco: delta.coco,
        delta: delta.delta,
      })),
      missingAmountExcelDeltas: missingAmountExcelDeltas.map((delta) => ({
        mard: delta.mard,
        coco: delta.coco,
        delta: delta.delta,
      })),
      emptyExcelDeltaCount: emptyExcelDeltas.length,
      encodedExcelDeltas: encodedExcelDeltas.map((delta) => ({
        mard: delta.mard,
        coco: delta.coco,
        delta: delta.delta,
      })),
      backup: {
        schema: manifest.schema,
        version: manifest.version,
        inventoryCount: manifest.data.inventory.length,
        patternCount: manifest.data.patterns.length,
        patternImagePath: imagePath,
      },
      encodedBackup: {
        schema: encodedBackup.manifest.schema,
        version: encodedBackup.manifest.version,
        inventoryCount: encodedBackup.manifest.data.inventory.length,
        patternCount: encodedBackup.manifest.data.patterns.length,
      },
      missingPatternImageBackup: {
        schema: missingImageBackup.manifest.schema,
        version: missingImageBackup.manifest.version,
        inventoryCount: missingImageBackup.manifest.data.inventory.length,
        patternCount: missingImageBackup.manifest.data.patterns.length,
        patternImagePath: missingImagePath,
        storedPatternImagePresent: Boolean(await missingImageBackup.zip.file(missingImagePath)?.async("base64")),
      },
      malformedPatternImageMapBackup: {
        schema: malformedImageMapBackup.manifest.schema,
        version: malformedImageMapBackup.manifest.version,
        inventoryCount: malformedImageMapBackup.manifest.data.inventory.length,
        patternCount: malformedImageMapBackup.manifest.data.patterns.length,
        mappingType: typeof malformedImageMapBackup.manifest.patternImages?.pattern_malformed_image_map,
      },
      dirtyBackup: {
        schema: dirtyBackup.manifest.schema,
        version: dirtyBackup.manifest.version,
        rawInventory: dirtyBackup.manifest.data.inventory.map((item) => ({
          mard: item.mard,
          coco: item.coco,
          count: item.count,
        })),
        rawPatterns: dirtyBackup.manifest.data.patterns.map((pattern) => ({
          name: pattern.name,
          beadCount: pattern.beads.length,
          beads: pattern.beads.map((bead) => ({
            mard: bead.mard,
            coco: bead.coco,
            count: bead.count,
          })),
        })),
        sanitizedInventory: sanitizedDirtyBackup.inventory.map((item) => ({
          mard: item.mard,
          coco: item.coco,
          count: item.count,
        })),
        sanitizedPatterns: sanitizedDirtyBackup.patterns.map((pattern) => ({
          name: pattern.name,
          beadCount: pattern.beads.length,
          beads: pattern.beads.map((bead) => ({
            mard: bead.mard,
            coco: bead.coco,
            count: bead.count,
          })),
        })),
      },
      invalidBackupError,
      corruptManifestBackupError,
      missingManifestBackupError,
      incompatibleBackupError,
      incompleteBackupError,
    },
    completionBoundary,
    limitation:
      "This verifies native-style file URI parsing helpers with an injected base64 reader. It does not execute the OS DocumentPicker, FileSystem module, or share sheet on a simulator or real device.",
  };

  mkdirSync(ARTIFACT_DIR, { recursive: true });
  report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
  assert.equal(report.completionBoundary.isCompletionEvidence, false, "native file helper report must not be completion evidence");
  assert.equal(report.completionBoundary.helperValidationOnly, true, "native file helper report must identify helper-only coverage");
  assert.equal(report.completionBoundary.runsDocumentPicker, false, "native file helper report must not claim OS picker execution");
  assert.equal(report.completionBoundary.runsFileSystemModule, false, "native file helper report must not claim native FileSystem execution");
  assert.equal(report.completionBoundary.runsShareSheet, false, "native file helper report must not claim share-sheet execution");
  assert.equal(
    report.completionBoundary.recordsManualCaseEvidence,
    false,
    "native file helper report must not record native/manual case evidence",
  );
  assert(
    /completion audit has zero blockers/.test(report.completionBoundary.blockedUntil),
    "native file helper completion boundary must point to the zero-blocker audit",
  );
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log("Native file helper verification passed: Excel and backup file:// fixtures parsed.");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
