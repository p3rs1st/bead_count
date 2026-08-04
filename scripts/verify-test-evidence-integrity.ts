import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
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
const DEFAULT_COMPLETED_CANDIDATE_PATH = path.join(ARTIFACT_DIR, "manual-native-results.completed-candidate.json");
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
const expectedCountsByExtension = {
  ".err": 10,
  ".jpg": 8,
  ".json": 89,
  ".log": 8,
  ".md": 6,
  ".pid": 8,
  ".png": 30,
  ".sh": 2,
  ".txt": 180,
  ".webp": 1,
  ".xlsx": 4,
  ".zip": 9,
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

const defaultCompletedCandidateExists = existsSync(DEFAULT_COMPLETED_CANDIDATE_PATH);
const residualTempEntries = readdirSync(ARTIFACT_DIR, { withFileTypes: true })
  .filter((entry) => entryIsResidualTemp(entry.name))
  .map((entry) => {
    const absolutePath = path.join(ARTIFACT_DIR, entry.name);
    return {
      path: repoRelative(absolutePath),
      type: entry.isDirectory() ? "directory" : entry.isFile() ? "file" : "other",
    };
  })
  .sort((left, right) => left.path.localeCompare(right.path));
assert.equal(
  defaultCompletedCandidateExists,
  false,
  "default completed native/manual result candidate must remain absent until real native/manual evidence is ready",
);
assert.deepEqual(residualTempEntries, [], "saved test evidence must not include residual top-level native/manual temp entries");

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

const report = {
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
    residualTempEntries,
  },
  files: evidenceFiles,
  assertions: [
    "all saved test evidence files are non-empty except known zero-output native command captures",
    "all JSON evidence files parse successfully",
    "all text evidence files are valid UTF-8",
    "all image and archive evidence files have expected signatures except named negative fixtures",
    "default completed native/manual result candidate and top-level temp entries are absent from saved evidence",
    "saved evidence covers Web UI screenshots, generated pattern fixtures, backup ZIP fixtures, Excel fixtures, native attempt logs, and verifier reports",
  ],
  limitation:
    "This verifier checks saved evidence integrity and signatures. It does not execute native/manual workflows or judge whether blocked native evidence is complete.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Test evidence integrity verification passed: ${evidenceFiles.length} files.`);
