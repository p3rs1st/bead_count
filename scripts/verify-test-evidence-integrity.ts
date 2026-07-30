import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TextDecoder } from "node:util";

type EvidenceFile = {
  file: string;
  extension: string;
  bytes: number;
  sha256: string;
  allowedEmpty: boolean;
  allowedInvalidSignature: boolean;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "test-evidence-integrity-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-test-evidence-integrity.ts",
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
const textDecoder = new TextDecoder("utf-8", { fatal: true });

const sha256Buffer = (buffer: Buffer) => createHash("sha256").update(buffer).digest("hex");
const sha256File = (relativePath: string) => sha256Buffer(readFileSync(path.join(process.cwd(), relativePath)));
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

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
  } else if ([".txt", ".md", ".log", ".err", ".pid", ".sh"].includes(extension)) {
    assert.doesNotThrow(() => textDecoder.decode(buffer), `${relativePath} must be valid UTF-8 text`);
  } else {
    assert.fail(`${relativePath} has an unsupported evidence extension: ${extension}`);
  }
};

const absoluteFiles = walkFiles(ARTIFACT_DIR).filter((filePath) => path.resolve(filePath) !== path.resolve(OUTPUT_PATH));
const relativeFiles = absoluteFiles.map((filePath) => path.relative(process.cwd(), filePath)).sort();
assert.equal(new Set(relativeFiles).size, relativeFiles.length, "test evidence file list must not contain duplicates");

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

assert(evidenceFiles.length >= 300, "saved test evidence should include the broad generated/native/Web artifact set");
assert((countsByExtension[".json"] ?? 0) >= 60, "test evidence should include generated JSON reports");
assert((countsByExtension[".png"] ?? 0) >= 20, "test evidence should include saved Web/native screenshots");
assert((countsByExtension[".zip"] ?? 0) >= 8, "test evidence should include backup ZIP fixtures");
assert((countsByExtension[".xlsx"] ?? 0) >= 3, "test evidence should include Excel fixtures");
assert((countsByExtension[".jpg"] ?? 0) >= 6, "test evidence should include generated pattern JPG fixtures");
assert((countsByExtension[".webp"] ?? 0) >= 1, "test evidence should include the downloaded WebP pattern fixture");

const report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  fileCount: evidenceFiles.length,
  countsByExtension,
  totalBytes: evidenceFiles.reduce((sum, file) => sum + file.bytes, 0),
  allowedEmptyFiles: emptyFiles,
  allowedInvalidSignatureFiles: invalidSignatureFiles,
  files: evidenceFiles,
  assertions: [
    "all saved test evidence files are non-empty except known zero-output native command captures",
    "all JSON evidence files parse successfully",
    "all text evidence files are valid UTF-8",
    "all image and archive evidence files have expected signatures except named negative fixtures",
    "saved evidence covers Web UI screenshots, generated pattern fixtures, backup ZIP fixtures, Excel fixtures, native attempt logs, and verifier reports",
  ],
  limitation:
    "This verifier checks saved evidence integrity and signatures. It does not execute native/manual workflows or judge whether blocked native evidence is complete.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Test evidence integrity verification passed: ${evidenceFiles.length} files.`);
