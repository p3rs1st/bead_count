import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type ResponsivenessCheck = {
  id: string;
  requirement: string;
  snippets: string[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "recognition-responsiveness-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-recognition-responsiveness.ts",
  "scripts/stableGeneratedReport.ts",
  "src/lib/patternRecognition.ts",
  "App.tsx",
  "docs/test-cases/core-report.json",
] as const;

const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const recognitionSource = readText("src/lib/patternRecognition.ts");
const appSource = readText("App.tsx");
const coreReport = JSON.parse(readText("docs/test-cases/core-report.json")) as {
  recognitionResults: Record<string, { method: string; beads: unknown[] }>;
};

const checks: ResponsivenessCheck[] = [
  {
    id: "shared-yield-primitive",
    requirement: "Recognition work has a shared cooperative yield primitive so long JS loops can give React Native a paint opportunity.",
    snippets: [
      "const yieldToUI = () => new Promise<void>((resolve) => setTimeout(resolve, 0));",
    ],
  },
  {
    id: "palette-loop-yields",
    requirement: "Palette matching and clustering loops yield while scanning many sampled pixels.",
    snippets: [
      "if (index > 0 && index % 1200 === 0) {\n      await yieldToUI();\n    }",
      "const clusterPixels = async (pixels: Pixel[]) =>",
      "const recognizeByPalette = async (",
    ],
  },
  {
    id: "legend-component-yields",
    requirement: "Legend OCR component discovery and label parsing yield during row scanning, large connected-component flood fills, and per-label OCR work.",
    snippets: [
      "const buildComponents = async (",
      "if (y > 0 && y % 40 === 0) {\n      await yieldToUI();\n    }",
      "if (head > 0 && head % 2500 === 0) {\n          await yieldToUI();\n        }",
      "for (let boxIndex = 0; boxIndex < boxes.length; boxIndex += 1) {",
      "if (boxIndex > 0) {\n      await yieldToUI();\n    }",
    ],
  },
  {
    id: "grid-cell-yields",
    requirement: "Grid-cell recognition yields while sampling rows and matching many cell colors in large bead grids.",
    snippets: [
      "const findGridBounds = async (image: ReturnType<typeof decodeJpegPixels>): Promise<GridLineBounds | null> =>",
      "if (y > 0 && y % 40 === 0) {\n      await yieldToUI();\n    }",
      "const gridBounds = await findGridBounds(image);",
      "const recognizeByGridCells = async (",
      "if (row > 0 && row % 8 === 0) {\n      await yieldToUI();\n    }",
      "for (let index = 0; index < cellColors.length; index += 1) {",
      "if (index > 0 && index % 1200 === 0) {\n      await yieldToUI();\n    }",
    ],
  },
  {
    id: "body-scan-yields",
    requirement: "Fallback body-pixel scanning and post-scan crop filtering yield while traversing high-resolution image bodies.",
    snippets: [
      "for (let y = 0; y < image.height; y += 2) {",
      "if (y > 0 && y % 40 === 0) {\n      await yieldToUI();\n    }",
      "const cropToBounds = async (",
      "if (index > 0 && index % 2400 === 0) {\n      await yieldToUI();\n    }",
      "const chartPixels = await cropToBounds(beadPixels, gridBounds);",
    ],
  },
  {
    id: "native-uri-normalization-does-not-upscale",
    requirement: "Native URI recognition tries direct JPEG bytes first, falls back to JPEG normalization for picker formats such as WebP, then keeps small fixture images at their original size and only downsizes images wider than the recognition target.",
    snippets: [
      "let sourceUri = uri;",
      "let sourceBase64 = await readFileAsBase64(uri);",
      "try {\n    sourceImage = decodeJpegPixels(sourceBase64);\n  } catch {",
      "const normalizedSource = await manipulateAsync(",
      "{ compress: 1, format: SaveFormat.JPEG, base64: true }",
      "sourceUri = normalizedSource.uri;",
      "sourceBase64 = normalizedSource.base64 ?? await readFileAsBase64(normalizedSource.uri);",
      "sourceImage = decodeJpegPixels(sourceBase64);",
      "if (sourceImage.width <= targetWidth) {\n      return sourceBase64;\n    }",
      "sourceUri",
      "[{ resize: { width: targetWidth } }]",
    ],
  },
  {
    id: "app-recognition-phase-feedback",
    requirement: "The app exposes a visible recognition phase while async image recognition is running.",
    snippets: [
      "await setBusyStage('识别图纸', { delay: 'file' });",
      "recognitionStatus: 'recognizing'",
      "note: '图纸已加入管理，正在识别色号用量。'",
      "notify(`${patternDisplayName} 识别成功`, `识别方式：${recognitionMethod} · 可信度：${recognitionConfidenceLabel(recognition.confidence)} · 识别到 ${recognition.beads.length} 种颜色、${recognizedBeadTotal} 个图纸用量；仅保存图纸识别结果，不会扣减库存、切换账号或修改其他图纸。`);",
      "notify('图纸识别失败', `${message}。未扣减库存、未切换账号或修改其他图纸；如果图纸已加入列表，会保留为识别失败并可重新识别或删除。`, 'error');",
    ],
  },
];

const verifiedChecks = checks.map((check) => {
  const source = check.id === "app-recognition-phase-feedback" ? appSource : recognitionSource;
  const missingSnippets = check.snippets.filter((snippet) => !source.includes(snippet));
  assert.deepEqual(missingSnippets, [], `${check.id} is missing responsiveness snippets`);
  return {
    id: check.id,
    requirement: check.requirement,
    snippetCount: check.snippets.length,
  };
});

const expectedRecognitionMethods = {
  grid: "grid-color-count",
  variableCellGrid: "grid-color-count",
  singleColorGrid: "grid-color-count",
  twoColorLegend: "legend-usage",
  extendedPrefixLegend: "legend-usage",
  legendPriority: "legend-usage",
} as const;
for (const [key, method] of Object.entries(expectedRecognitionMethods)) {
  assert.equal(coreReport.recognitionResults[key]?.method, method, `core recognition method changed for ${key}`);
  assert(
    (coreReport.recognitionResults[key]?.beads.length ?? 0) > 0,
    `core recognition result must keep bead counts for ${key}`,
  );
}

const completionBoundary = {
  isCompletionEvidence: false,
  staticSourceContractOnly: true,
  executesNativeRuntime: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  measuresNativeFrameTiming: false,
  observesRealDeviceResponsiveness: false,
  replacesRealDeviceResponsiveness: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil: "real native/manual responsiveness evidence plus zero-blocker completion audit",
};
assert.equal(completionBoundary.isCompletionEvidence, false, "recognition responsiveness report must not be completion evidence");
assert.equal(completionBoundary.staticSourceContractOnly, true, "recognition responsiveness report must identify static source scope");
assert.equal(completionBoundary.executesNativeRuntime, false, "recognition responsiveness report must not execute native runtime flows");
assert.equal(completionBoundary.executesNativeManualCases, false, "recognition responsiveness report must not execute native/manual cases");
assert.equal(completionBoundary.collectsNativeEvidence, false, "recognition responsiveness report must not collect native evidence");
assert.equal(
  completionBoundary.createsOrAppliesCompletedCandidate,
  false,
  "recognition responsiveness report must not create or apply completed candidates",
);
assert.equal(completionBoundary.editsLiveManualResults, false, "recognition responsiveness report must not edit live manual results");
assert.equal(completionBoundary.measuresNativeFrameTiming, false, "recognition responsiveness report must not measure native frame timing");
assert.equal(
  completionBoundary.observesRealDeviceResponsiveness,
  false,
  "recognition responsiveness report must not observe real-device responsiveness",
);
assert.equal(
  completionBoundary.replacesRealDeviceResponsiveness,
  false,
  "recognition responsiveness report must not replace real-device responsiveness evidence",
);
assert.equal(completionBoundary.requiresRealNativeManualEvidence, true, "recognition responsiveness report must require native/manual evidence");
assert.equal(completionBoundary.requiresZeroBlockerCompletionAudit, true, "recognition responsiveness report must require final audit clearance");

mkdirSync(ARTIFACT_DIR, { recursive: true });
let report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  checks: verifiedChecks,
  recognitionMethods: expectedRecognitionMethods,
  completionBoundary,
  limitation:
    "This verifier pins cooperative-yield and visible-phase source contracts for local recognition work. It does not measure native frame timing or replace real-device responsiveness observation.",
};

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Recognition responsiveness verification passed: ${verifiedChecks.length} checks.`);
