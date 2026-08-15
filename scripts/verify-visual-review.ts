import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type ScreenshotMetric = {
  file: string;
  project: "desktop" | "mobile";
  view: string;
  width: number;
  height: number;
  sampledPixels: number;
  uniqueColorBuckets: number;
  nonWhiteRatio: number;
  darkPixelRatio: number;
  accentPixelRatio: number;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const UI_DIR = path.join(ARTIFACT_DIR, "ui");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "visual-review-report.json");

const projects = ["desktop", "mobile"] as const;
const requiredViews = [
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
const sourceSnapshotPaths = [
  "scripts/verify-visual-review.ts",
  "scripts/stableGeneratedReport.ts",
  "tests/web-ui.spec.ts",
  "playwright.config.ts",
  "docs/test-cases/ui-artifact-report.json",
  ...projects.flatMap((project) => requiredViews.map((view) => `docs/test-cases/ui/${project}-${view}.png`)),
] as const;

const pngSignature = "89504e470d0a1a0a";
const dimensionContracts: Record<
  (typeof projects)[number],
  { width: number; height: number; orientation: "landscape" | "portrait" }
> = {
  desktop: { width: 1280, height: 900, orientation: "landscape" },
  mobile: { width: 1081, height: 1999, orientation: "portrait" },
};

const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const bytesPerPixel = (colorType: number) => {
  if (colorType === 2) {
    return 3;
  }
  if (colorType === 6) {
    return 4;
  }
  throw new Error(`Unsupported PNG color type ${colorType}`);
};

const parsePng = (filePath: string) => {
  const buffer = readFileSync(filePath);
  assert.equal(buffer.subarray(0, 8).toString("hex"), pngSignature, `${filePath} is not a PNG`);

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const data = buffer.subarray(dataStart, dataEnd);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  assert.equal(bitDepth, 8, `${filePath} must use 8-bit PNG channels`);
  assert(width > 0 && height > 0, `${filePath} has invalid dimensions`);
  assert(idatChunks.length > 0, `${filePath} has no image data`);

  const channels = bytesPerPixel(colorType);
  const rowBytes = width * channels;
  const inflated = inflateSync(Buffer.concat(idatChunks));
  const pixels = Buffer.alloc(width * height * 4);
  let sourceOffset = 0;
  let previousRow = Buffer.alloc(rowBytes);

  for (let y = 0; y < height; y += 1) {
    const filter = inflated[sourceOffset];
    sourceOffset += 1;
    const row = Buffer.from(inflated.subarray(sourceOffset, sourceOffset + rowBytes));
    sourceOffset += rowBytes;
    const recon = Buffer.alloc(rowBytes);

    for (let x = 0; x < rowBytes; x += 1) {
      const left = x >= channels ? recon[x - channels] : 0;
      const up = previousRow[x] ?? 0;
      const upLeft = x >= channels ? previousRow[x - channels] : 0;
      let predictor = 0;
      if (filter === 1) {
        predictor = left;
      } else if (filter === 2) {
        predictor = up;
      } else if (filter === 3) {
        predictor = Math.floor((left + up) / 2);
      } else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) {
        throw new Error(`Unsupported PNG filter ${filter} in ${filePath}`);
      }
      recon[x] = (row[x] + predictor) & 0xff;
    }

    for (let x = 0; x < width; x += 1) {
      const sourceIndex = x * channels;
      const targetIndex = (y * width + x) * 4;
      pixels[targetIndex] = recon[sourceIndex];
      pixels[targetIndex + 1] = recon[sourceIndex + 1];
      pixels[targetIndex + 2] = recon[sourceIndex + 2];
      pixels[targetIndex + 3] = channels === 4 ? recon[sourceIndex + 3] : 255;
    }
    previousRow = recon;
  }

  return { width, height, pixels };
};

const analyzeScreenshot = (filePath: string, project: "desktop" | "mobile", view: string): ScreenshotMetric => {
  const image = parsePng(filePath);
  const dimensionContract = dimensionContracts[project];
  const sampleStep = Math.max(1, Math.floor(Math.sqrt((image.width * image.height) / 12000)));
  const colorBuckets = new Set<string>();
  let sampledPixels = 0;
  let nonWhitePixels = 0;
  let darkPixels = 0;
  let accentPixels = 0;

  for (let y = 0; y < image.height; y += sampleStep) {
    for (let x = 0; x < image.width; x += sampleStep) {
      const index = (y * image.width + x) * 4;
      const r = image.pixels[index];
      const g = image.pixels[index + 1];
      const b = image.pixels[index + 2];
      const alpha = image.pixels[index + 3];
      if (alpha < 10) {
        continue;
      }
      sampledPixels += 1;
      colorBuckets.add(`${Math.floor(r / 24)}:${Math.floor(g / 24)}:${Math.floor(b / 24)}`);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const luminance = r * 0.299 + g * 0.587 + b * 0.114;
      if (!(r > 248 && g > 248 && b > 248)) {
        nonWhitePixels += 1;
      }
      if (luminance < 110) {
        darkPixels += 1;
      }
      if (max - min > 38) {
        accentPixels += 1;
      }
    }
  }

  const metric = {
    file: path.relative(process.cwd(), filePath),
    project,
    view,
    width: image.width,
    height: image.height,
    sampledPixels,
    uniqueColorBuckets: colorBuckets.size,
    nonWhiteRatio: Number((nonWhitePixels / sampledPixels).toFixed(4)),
    darkPixelRatio: Number((darkPixels / sampledPixels).toFixed(4)),
    accentPixelRatio: Number((accentPixels / sampledPixels).toFixed(4)),
  };

  assert.equal(metric.width, dimensionContract.width, `${metric.file} width does not match ${project} viewport evidence`);
  assert.equal(metric.height, dimensionContract.height, `${metric.file} height does not match ${project} viewport evidence`);
  assert(
    dimensionContract.orientation === "landscape" ? metric.width > metric.height : metric.height > metric.width,
    `${metric.file} orientation does not match ${project} viewport evidence`,
  );
  assert(metric.sampledPixels > 5000, `${metric.file} has too few sampled pixels`);
  assert(metric.uniqueColorBuckets >= 12, `${metric.file} is visually too flat`);
  assert(metric.nonWhiteRatio >= 0.08, `${metric.file} is mostly blank white space`);
  assert(metric.darkPixelRatio >= 0.002, `${metric.file} appears to have too little visible text/detail`);
  assert(metric.accentPixelRatio >= 0.002, `${metric.file} appears to have too little color variation`);
  return metric;
};

mkdirSync(ARTIFACT_DIR, { recursive: true });

const screenshots: ScreenshotMetric[] = [];
for (const project of projects) {
  for (const view of requiredViews) {
    const filePath = path.join(UI_DIR, `${project}-${view}.png`);
    screenshots.push(analyzeScreenshot(filePath, project, view));
  }
}

const byProject = projects.map((project) => ({
  project,
  views: screenshots.filter((item) => item.project === project).map((item) => item.view),
  averageUniqueColorBuckets: Number((
    screenshots
      .filter((item) => item.project === project)
      .reduce((sum, item) => sum + item.uniqueColorBuckets, 0) / requiredViews.length
  ).toFixed(2)),
}));

const completionBoundary = {
  isCompletionEvidence: false,
  savedScreenshotAnalysisOnly: true,
  executesNativeRuntime: false,
  executesNativeManualCases: false,
  capturesNativeScreens: false,
  reviewsNativeScreens: false,
  replacesNativeVisualReview: false,
  replacesHumanVisualJudgment: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil: "real native/manual visual review evidence plus zero-blocker completion audit",
};
assert.equal(completionBoundary.isCompletionEvidence, false, "visual review report must not be completion evidence");
assert.equal(completionBoundary.savedScreenshotAnalysisOnly, true, "visual review report must identify saved screenshot scope");
assert.equal(completionBoundary.capturesNativeScreens, false, "visual review report must not capture native screens");
assert.equal(completionBoundary.reviewsNativeScreens, false, "visual review report must not review native screens");
assert.equal(completionBoundary.replacesNativeVisualReview, false, "visual review report must not replace native visual review");
assert.equal(completionBoundary.replacesHumanVisualJudgment, false, "visual review report must not replace human visual judgment");
assert.equal(completionBoundary.requiresRealNativeManualEvidence, true, "visual review report must require native/manual evidence");
assert.equal(completionBoundary.requiresZeroBlockerCompletionAudit, true, "visual review report must require final audit clearance");

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  dimensionContracts,
  screenshots,
  byProject,
  completionBoundary,
  assertions: [
    "all required desktop and mobile screenshots are decoded from PNG pixel data",
    "all screenshots match the expected saved viewport dimensions for their project",
    "screenshots are not mostly blank white space",
    "screenshots contain visible dark detail or text",
    "screenshots contain enough color variation to catch flat or empty renders",
    "desktop and mobile screenshot matrices cover the same required views",
  ],
  limitation: "This automated visual review checks saved screenshot substance and variation. It does not replace final human visual judgment on aesthetics.",
};

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Visual review verification passed: ${screenshots.length} screenshots analyzed.`);
