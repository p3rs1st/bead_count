import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import jpeg from "jpeg-js";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { applyDeltas, applyDeltasResponsive, buildBeadDelta, buildPatternDeductDeltas, buildPatternDeductDeltasResponsive, compareInventoryByMard, compareMardCode, getPatternShortage, patternRollbackDeltas, patternRollbackDeltasResponsive, patternToDeltas } from "../src/lib/inventory";
import { findPaletteColorByMard } from "../src/lib/palette";
import {
  createBackupZipBase64,
  createInventoryWorkbook,
  createPatternWorkbook,
  mergeImportedData,
  parseBackupZipBase64,
  parseExcelDeltasBase64,
  safeBackupZipFileName,
  safeInventoryExcelFileName,
  safePatternExcelFileName,
  sanitizeImportedData,
  sanitizeImportedDataResponsive,
} from "../src/lib/files";
import { generatePhotoPattern, recognizePatternImageBase64 } from "../src/lib/patternRecognition";
import { emptyAccountData, normalizeAppState, normalizeAppStateResponsive, safeRestoredPatternImageFileName } from "../src/lib/storage";
import type { Account, AccountData, AppState, BeadItem, Pattern } from "../src/lib/types";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type Rgb = { r: number; g: number; b: number };

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const PATTERN_DIR = path.join(ARTIFACT_DIR, "patterns");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "core-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-core.ts",
  "scripts/stableGeneratedReport.ts",
  "src/lib/inventory.ts",
  "src/lib/files.ts",
  "src/lib/storage.ts",
  "src/lib/patternRecognition.ts",
  "src/lib/palette.ts",
  "src/lib/types.ts",
  "docs/test-cases/patterns/generated-grid-pattern.jpg",
  "docs/test-cases/patterns/generated-variable-cell-grid-pattern.jpg",
  "docs/test-cases/patterns/generated-single-color-grid-pattern.jpg",
  "docs/test-cases/patterns/generated-false-tiny-grid-bounds-pattern.jpg",
  "docs/test-cases/patterns/generated-two-color-legend-pattern.jpg",
  "docs/test-cases/patterns/generated-extended-prefix-legend-pattern.jpg",
  "docs/test-cases/patterns/generated-legend-priority-pattern.jpg",
  "docs/test-cases/patterns/generated-incomplete-legend-pattern.jpg",
  "docs/test-cases/patterns/generated-zero-count-legend-pattern.jpg",
] as const;
const GLYPH_TEMPLATES: Record<string, string[]> = {
  A: [
    ".#####.",
    "#######",
    "##...##",
    "##...##",
    "#######",
    "#######",
    "##...##",
    "##...##",
    "##...##",
  ],
  B: [
    "######.",
    "#######",
    "##...##",
    "######.",
    "#######",
    "##...##",
    "##...##",
    "#######",
    "######.",
  ],
  C: [
    ".######",
    "#######",
    "###....",
    "##.....",
    "##.....",
    "##.....",
    "###....",
    "#######",
    ".######",
  ],
  D: [
    "######.",
    "#######",
    "##...##",
    "##...##",
    "##...##",
    "##...##",
    "##...##",
    "#######",
    "######.",
  ],
  E: [
    "#######",
    "#######",
    "##.....",
    "######.",
    "#######",
    "######.",
    "##.....",
    "#######",
    "#######",
  ],
  F: [
    "#######",
    "#######",
    "##.....",
    "######.",
    "#######",
    "#######",
    "##.....",
    "##.....",
    "##.....",
  ],
  G: [
    ".######",
    "#######",
    "###...#",
    "##.....",
    "##..###",
    "##..###",
    "#######",
    "#######",
    ".######",
  ],
  H: [
    "##...##",
    "##...##",
    "##...##",
    "#######",
    "#######",
    "#######",
    "##...##",
    "##...##",
    "##...##",
  ],
  J: [
    "#######",
    "#######",
    "....##.",
    "....##.",
    "....##.",
    "....##.",
    "##..##.",
    "######.",
    ".####..",
  ],
  K: [
    "##...##",
    "##..##.",
    "##.##..",
    "####...",
    "###....",
    "####...",
    "##.##..",
    "##..##.",
    "##...##",
  ],
  L: [
    "##.....",
    "##.....",
    "##.....",
    "##.....",
    "##.....",
    "##.....",
    "##.....",
    "#######",
    "#######",
  ],
  M: [
    "##...##",
    "###.###",
    "#######",
    "#######",
    "##.#.##",
    "##...##",
    "##...##",
    "##...##",
    "##...##",
  ],
  N: [
    "##...##",
    "###..##",
    "####.##",
    "#######",
    "##.####",
    "##..###",
    "##...##",
    "##...##",
    "##...##",
  ],
  P: [
    "######.",
    "#######",
    "##...##",
    "##...##",
    "#######",
    "######.",
    "##.....",
    "##.....",
    "##.....",
  ],
  Q: [
    ".#####.",
    "#######",
    "##...##",
    "##...##",
    "##...##",
    "##.####",
    "##..##.",
    "#######",
    ".####.#",
  ],
  R: [
    "######.",
    "#######",
    "##...##",
    "##...##",
    "#######",
    "######.",
    "##.##..",
    "##..##.",
    "##...##",
  ],
  S: [
    ".######",
    "#######",
    "##.....",
    "######.",
    ".######",
    ".....##",
    "##...##",
    "#######",
    "######.",
  ],
  T: [
    "#######",
    "#######",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
  ],
  W: [
    "##...##",
    "##...##",
    "##...##",
    "##...##",
    "##.#.##",
    "#######",
    "#######",
    "###.###",
    "##...##",
  ],
  Y: [
    "##...##",
    "##...##",
    ".##.##.",
    ".#####.",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
  ],
  Z: [
    "#######",
    "#######",
    "....##.",
    "...##..",
    "..###..",
    ".##....",
    "##.....",
    "#######",
    "#######",
  ],
  "0": [
    ".#####.",
    "#######",
    "###.###",
    "###.###",
    "###.###",
    "###.###",
    "###.###",
    "#######",
    ".#####.",
  ],
  "1": [
    "..#####",
    ".######",
    ".######",
    "....###",
    "....###",
    "....###",
    "....###",
    "....###",
    "....###",
  ],
  "2": [
    "######.",
    "#######",
    "#...###",
    "...####",
    "...###.",
    ".#####.",
    "###....",
    "#######",
    "#######",
  ],
  "3": [
    "#######",
    "#######",
    "#....##",
    "...####",
    "...####",
    "....###",
    "##...##",
    "#######",
    "#######",
  ],
  "4": [
    "...##..",
    "..###..",
    ".###...",
    ".#####.",
    "###.##.",
    "#######",
    "#######",
    "....##.",
    "....##.",
  ],
  "5": [
    "#######",
    "#######",
    "####...",
    "######.",
    "#######",
    "##..###",
    "##..###",
    "#######",
    "#######",
  ],
  "6": [
    ".#####.",
    "#######",
    "###....",
    "######.",
    "#######",
    "###.###",
    "###.###",
    "#######",
    ".#####.",
  ],
  "7": [
    "#######",
    "#######",
    ".....##",
    "....###",
    "...###.",
    "..####.",
    "..###..",
    ".####..",
    ".###...",
  ],
  "8": [
    "#######",
    "#######",
    "###..##",
    "#######",
    "#######",
    "###..##",
    "##...##",
    "#######",
    "#######",
  ],
  "9": [
    ".#####.",
    "#######",
    "###.###",
    "###.###",
    "#######",
    ".######",
    "....###",
    "#######",
    ".#####.",
  ],
};

const hexToRgb = (hex: string): Rgb => {
  const value = hex.replace("#", "");
  return {
    r: Number.parseInt(value.slice(0, 2), 16),
    g: Number.parseInt(value.slice(2, 4), 16),
    b: Number.parseInt(value.slice(4, 6), 16),
  };
};

const encodeJpeg = (width: number, height: number, pixelAt: (x: number, y: number) => Rgb) => {
  const frame = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const pixel = pixelAt(x, y);
      frame[offset] = pixel.r;
      frame[offset + 1] = pixel.g;
      frame[offset + 2] = pixel.b;
      frame[offset + 3] = 255;
    }
  }
  return jpeg.encode({ width, height, data: frame }, 100).data.toString("base64");
};

const drawRect = (
  frame: Buffer,
  width: number,
  x: number,
  y: number,
  rectWidth: number,
  rectHeight: number,
  color: Rgb,
) => {
  for (let py = y; py < y + rectHeight; py += 1) {
    for (let px = x; px < x + rectWidth; px += 1) {
      const offset = (py * width + px) * 4;
      frame[offset] = color.r;
      frame[offset + 1] = color.g;
      frame[offset + 2] = color.b;
      frame[offset + 3] = 255;
    }
  }
};

const drawGlyph = (
  frame: Buffer,
  width: number,
  x: number,
  y: number,
  glyph: string,
  scale: number,
  color: Rgb,
) => {
  const template = GLYPH_TEMPLATES[glyph];
  if (!template) {
    throw new Error(`Missing glyph template: ${glyph}`);
  }
  template.forEach((row, rowIndex) => {
    [...row].forEach((cell, columnIndex) => {
      if (cell === "#") {
        drawRect(frame, width, x + columnIndex * scale, y + rowIndex * scale, scale, scale, color);
      }
    });
  });
};

const drawText = (
  frame: Buffer,
  width: number,
  x: number,
  y: number,
  text: string,
  scale: number,
  color: Rgb,
) => {
  [...text].forEach((glyph, index) => {
    drawGlyph(frame, width, x + index * (7 * scale + 4), y, glyph, scale, color);
  });
};

const buildGridPattern = () => {
  const red = hexToRgb(findPaletteColorByMard("F2")?.hex ?? "#F73D48");
  const green = hexToRgb(findPaletteColorByMard("B2")?.hex ?? "#64F343");
  const blue = hexToRgb(findPaletteColorByMard("C5")?.hex ?? "#06ABE3");
  const columns = 10;
  const rows = 10;
  const cell = 29;
  const line = { r: 120, g: 120, b: 120 };
  const paper = { r: 255, g: 255, b: 255 };
  return encodeJpeg(columns * cell + 1, rows * cell + 1, (x, y) => {
    if (x % cell === 0 || y % cell === 0) {
      return line;
    }
    const column = Math.floor(x / cell);
    const row = Math.floor(y / cell);
    if (row < 4) {
      return red;
    }
    if (row < 7) {
      return green;
    }
    if (column < 5) {
      return blue;
    }
    return paper;
  });
};

const buildVariableCellGridPattern = () => {
  const red = hexToRgb(findPaletteColorByMard("F2")?.hex ?? "#F73D48");
  const green = hexToRgb(findPaletteColorByMard("B2")?.hex ?? "#64F343");
  const blue = hexToRgb(findPaletteColorByMard("C5")?.hex ?? "#06ABE3");
  const black = hexToRgb(findPaletteColorByMard("H7")?.hex ?? "#010101");
  const columns = 12;
  const rows = 9;
  const cellWidth = 23;
  const cellHeight = 31;
  const line = { r: 120, g: 120, b: 120 };
  const paper = { r: 255, g: 255, b: 255 };
  return encodeJpeg(columns * cellWidth + 1, rows * cellHeight + 1, (x, y) => {
    if (x % cellWidth === 0 || y % cellHeight === 0) {
      return line;
    }
    const column = Math.floor(x / cellWidth);
    const row = Math.floor(y / cellHeight);
    if (row === 8 && column === 11) {
      return black;
    }
    if (row < 3) {
      return red;
    }
    if (row < 6 && column < 8) {
      return green;
    }
    if (row >= 6 && column < 4) {
      return blue;
    }
    return paper;
  });
};

const buildSingleColorGridPattern = () => {
  const black = hexToRgb(findPaletteColorByMard("H7")?.hex ?? "#010101");
  const columns = 8;
  const rows = 8;
  const cell = 25;
  const line = { r: 120, g: 120, b: 120 };
  return encodeJpeg(columns * cell + 1, rows * cell + 1, (x, y) => {
    if (x % cell === 0 || y % cell === 0) {
      return line;
    }
    return black;
  });
};

const buildFalseTinyGridBoundsPattern = () => {
  const red = hexToRgb(findPaletteColorByMard("F2")?.hex ?? "#F73D48");
  const green = hexToRgb(findPaletteColorByMard("B2")?.hex ?? "#64F343");
  const blue = hexToRgb(findPaletteColorByMard("C5")?.hex ?? "#06ABE3");
  const line = { r: 120, g: 120, b: 120 };
  const paper = { r: 255, g: 255, b: 255 };
  return encodeJpeg(160, 160, (x, y) => {
    if (x === 2 || x === 4 || y === 2 || y === 4) {
      return line;
    }
    if (x >= 20 && x < 72 && y >= 24 && y < 84) {
      return red;
    }
    if (x >= 86 && x < 140 && y >= 24 && y < 84) {
      return green;
    }
    if (x >= 42 && x < 118 && y >= 104 && y < 146) {
      return blue;
    }
    return paper;
  });
};

const buildTwoColorLegendPattern = (singleColor = false) => {
  const width = 720;
  const height = 720;
  const frame = Buffer.alloc(width * height * 4);
  const paper = { r: 255, g: 255, b: 255 };
  const label = { r: 218, g: 224, b: 232 };
  const ink = { r: 18, g: 24, b: 31 };
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    frame[offset] = paper.r;
    frame[offset + 1] = paper.g;
    frame[offset + 2] = paper.b;
    frame[offset + 3] = 255;
  }

  [
    ["F2", 7],
    ["B2", 3],
  ].slice(0, singleColor ? 1 : 2).forEach(([mard, count], index) => {
    const left = 52;
    const top = 52 + index * 44;
    const labelWidth = 126;
    const labelHeight = 32;
    drawRect(frame, width, left, top, labelWidth, labelHeight, label);
    drawText(frame, width, left + 8, top + 7, String(mard), 2, ink);
    drawText(frame, width, left + 62, top + 7, String(count), 2, ink);
  });

  return jpeg.encode({ width, height, data: frame }, 100).data.toString("base64");
};

const buildExtendedPrefixLegendPattern = () => {
  const width = 720;
  const height = 720;
  const frame = Buffer.alloc(width * height * 4);
  const paper = { r: 255, g: 255, b: 255 };
  const label = { r: 218, g: 224, b: 232 };
  const ink = { r: 18, g: 24, b: 31 };
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    frame[offset] = paper.r;
    frame[offset + 1] = paper.g;
    frame[offset + 2] = paper.b;
    frame[offset + 3] = 255;
  }

  [
    ["A1", 5],
    ["C5", 4],
    ["ZG1", 3],
    ["D4", 2],
    ["ZG8", 1],
  ].forEach(([mard, count], index) => {
    const left = 52;
    const top = 52 + index * 44;
    const labelWidth = 126;
    const labelHeight = 32;
    drawRect(frame, width, left, top, labelWidth, labelHeight, label);
    drawText(frame, width, left + 8, top + 7, String(mard), 2, ink);
    drawText(frame, width, left + 62, top + 7, String(count), 2, ink);
  });

  return jpeg.encode({ width, height, data: frame }, 100).data.toString("base64");
};

const buildLegendPriorityPattern = () => {
  const width = 720;
  const height = 720;
  const frame = Buffer.alloc(width * height * 4);
  const paper = { r: 255, g: 255, b: 255 };
  const label = { r: 218, g: 224, b: 232 };
  const ink = { r: 18, g: 24, b: 31 };
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    frame[offset] = paper.r;
    frame[offset + 1] = paper.g;
    frame[offset + 2] = paper.b;
    frame[offset + 3] = 255;
  }

  [
    ["F2", 12],
    ["F3", 8],
    ["F4", 6],
    ["G1", 4],
    ["H7", 2],
  ].forEach(([mard, count], index) => {
    const left = 52;
    const top = 52 + index * 44;
    const labelWidth = 126;
    const labelHeight = 32;
    drawRect(frame, width, left, top, labelWidth, labelHeight, label);
    drawText(frame, width, left + 8, top + 7, String(mard), 2, ink);
    drawText(frame, width, left + 62, top + 7, String(count), 2, ink);
  });

  return jpeg.encode({ width, height, data: frame }, 100).data.toString("base64");
};

const buildIncompleteLegendPattern = () => {
  const width = 720;
  const height = 720;
  const frame = Buffer.alloc(width * height * 4);
  const paper = { r: 255, g: 255, b: 255 };
  const label = { r: 218, g: 224, b: 232 };
  const ink = { r: 18, g: 24, b: 31 };
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    frame[offset] = paper.r;
    frame[offset + 1] = paper.g;
    frame[offset + 2] = paper.b;
    frame[offset + 3] = 255;
  }

  [
    { mard: "F2", count: "12" },
    { mard: "B2", count: "" },
  ].forEach(({ mard, count }, index) => {
    const left = 52;
    const top = 52 + index * 44;
    const labelWidth = 126;
    const labelHeight = 32;
    drawRect(frame, width, left, top, labelWidth, labelHeight, label);
    drawText(frame, width, left + 8, top + 7, mard, 2, ink);
    if (count) {
      drawText(frame, width, left + 62, top + 7, count, 2, ink);
    }
  });

  return jpeg.encode({ width, height, data: frame }, 100).data.toString("base64");
};

const buildZeroCountLegendPattern = () => {
  const width = 720;
  const height = 720;
  const frame = Buffer.alloc(width * height * 4);
  const paper = { r: 255, g: 255, b: 255 };
  const label = { r: 218, g: 224, b: 232 };
  const ink = { r: 18, g: 24, b: 31 };
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    frame[offset] = paper.r;
    frame[offset + 1] = paper.g;
    frame[offset + 2] = paper.b;
    frame[offset + 3] = 255;
  }

  [
    { mard: "F2", count: "12" },
    { mard: "B2", count: "0" },
  ].forEach(({ mard, count }, index) => {
    const left = 52;
    const top = 52 + index * 44;
    const labelWidth = 126;
    const labelHeight = 32;
    drawRect(frame, width, left, top, labelWidth, labelHeight, label);
    drawText(frame, width, left + 8, top + 7, mard, 2, ink);
    drawText(frame, width, left + 62, top + 7, count, 2, ink);
  });

  return jpeg.encode({ width, height, data: frame }, 100).data.toString("base64");
};

const inventoryCount = (inventory: BeadItem[], mard: string) =>
  inventory.find((item) => item.mard === mard)?.count ?? 0;

const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");

const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const runInventoryChecks = async () => {
  const decimalDelta = buildBeadDelta("F2", "", 0.5);
  assert.equal(decimalDelta, null, "fractional inventory deltas are rejected instead of truncated");
  const zeroDelta = buildBeadDelta("F2", "", 0);
  assert.equal(zeroDelta, null, "zero inventory deltas are rejected instead of creating no-op records");

  const deltas = [
    buildBeadDelta("F2", "", 120),
    buildBeadDelta("", "F08", 80),
    buildBeadDelta("A5", "D03", -15),
    buildBeadDelta("UNKNOWN", "", 5),
  ].filter((item): item is NonNullable<typeof item> => Boolean(item));
  assert.equal(deltas.length, 3, "invalid palette rows are ignored");

  const inventory = applyDeltas([], deltas);
  assert.equal(inventoryCount(inventory, "F2"), 120, "single color add by MARD");
  assert.equal(inventoryCount(inventory, "B2"), 80, "single color add by COCO completion");
  assert.equal(inventoryCount(inventory, "A5"), 0, "delete cannot drive stock below zero");

  const updated = applyDeltas(inventory, [
    { mard: "F2", coco: "C02", delta: -20 },
    { mard: "A5", coco: "D03", delta: 42 },
  ]);
  assert.equal(inventoryCount(updated, "F2"), 100, "single color decrement");
  assert.equal(inventoryCount(updated, "A5"), 42, "single color add after zero");
  const zeroApplied = applyDeltas(updated, [{ mard: "F2", coco: "C02", delta: 0 }]);
  assert.deepEqual(zeroApplied, updated, "direct zero deltas are ignored without refreshing inventory records");
  const netMerged = applyDeltas(updated, [
    { mard: "F2", coco: "C02", delta: -150 },
    { mard: "F2", coco: "C02", delta: 130 },
  ]);
  assert.equal(
    inventoryCount(netMerged, "F2"),
    80,
    "repeated same-color inventory deltas merge before the zero floor is applied",
  );
  const responsiveUpdated = await applyDeltasResponsive(inventory, [
    { mard: "F2", coco: "C02", delta: -20 },
    { mard: "A5", coco: "D03", delta: 42 },
  ]);
  assert.deepEqual(
    summarizeInventoryRows(responsiveUpdated),
    summarizeInventoryRows(updated),
    "responsive inventory delta application preserves the synchronous result",
  );

  const shortage = getPatternShortage(updated, [
    { key: "F2::C02", mard: "F2", coco: "C02", count: 90, colorHex: "#F73D48" },
    { key: "B2::F08", mard: "B2", coco: "F08", count: 100, colorHex: "#64F343" },
  ]);
  assert.deepEqual(shortage.map((item) => [item.bead.mard, item.missing]), [["B2", 20]], "shortage is calculated per color");
  const naturallySortedMard = ["A10", "A2", "ZG8", "ZG2"].sort(compareMardCode);
  assert.deepEqual(naturallySortedMard, ["A2", "A10", "ZG2", "ZG8"], "MARD code sorting keeps numeric order inside each prefix");
  const lowStockTieBreakOrder = [
    { id: "ZG8", mard: "ZG8", coco: "GB08", count: 5, updatedAt: "2026-07-28T00:00:00.000Z" },
    { id: "A10", mard: "A10", coco: "D07", count: 5, updatedAt: "2026-07-28T00:00:00.000Z" },
    { id: "A2", mard: "A2", coco: "E01", count: 5, updatedAt: "2026-07-28T00:00:00.000Z" },
    { id: "ZG2", mard: "ZG2", coco: "GB02", count: 5, updatedAt: "2026-07-28T00:00:00.000Z" },
  ].sort((left, right) => left.count - right.count || compareInventoryByMard(left, right)).map((item) => item.mard);
  assert.deepEqual(
    lowStockTieBreakOrder,
    ["A2", "A10", "ZG2", "ZG8"],
    "low-stock equal-count rows use natural MARD tie-break sorting",
  );
  const shortageSortOrder = getPatternShortage([], [
    { key: "ZG8::GB08", mard: "ZG8", coco: "GB08", count: 1, colorHex: "#AB91C0" },
    { key: "A10::D07", mard: "A10", coco: "D07", count: 1, colorHex: "#F47E36" },
    { key: "A2::E01", mard: "A2", coco: "E01", count: 1, colorHex: "#FCFED6" },
    { key: "ZG2::GB02", mard: "ZG2", coco: "GB02", count: 1, colorHex: "#D6AA87" },
  ]).map((item) => item.bead.mard);
  assert.deepEqual(
    shortageSortOrder,
    ["A2", "A10", "ZG2", "ZG8"],
    "pattern shortage rows use natural MARD sorting",
  );

  return {
    acceptedDeltaCount: deltas.length,
    ignoredInvalidDelta: true,
    rejectedFractionalDelta: decimalDelta === null,
    rejectedZeroDelta: zeroDelta === null,
    ignoredAppliedZeroDelta: JSON.stringify(zeroApplied) === JSON.stringify(updated),
    repeatedSameColorDeltasMergeBeforeZeroFloor: inventoryCount(netMerged, "F2") === 80,
    responsiveApplyMatches: JSON.stringify(summarizeInventoryRows(responsiveUpdated)) === JSON.stringify(summarizeInventoryRows(updated)),
    afterInitialDeltas: {
      F2: inventoryCount(inventory, "F2"),
      B2: inventoryCount(inventory, "B2"),
      A5: inventoryCount(inventory, "A5"),
    },
    afterUpdateDeltas: {
      F2: inventoryCount(updated, "F2"),
      B2: inventoryCount(updated, "B2"),
      A5: inventoryCount(updated, "A5"),
    },
    naturalMardSort: naturallySortedMard,
    lowStockTieBreakSort: lowStockTieBreakOrder,
    patternShortageSort: shortageSortOrder,
    shortage: shortage.map((item) => ({
      mard: item.bead.mard,
      coco: item.bead.coco,
      available: item.available,
      missing: item.missing,
    })),
  };
};

const readWorkbookRows = (base64: string) => {
  const workbook = XLSX.read(base64, { type: "base64" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
};

const sha256Base64 = (base64: string) => createHash("sha256").update(Buffer.from(base64, "base64")).digest("hex");

const expectBackupParseError = async (base64: string, expectedMessage: string) => {
  let errorMessage = "";
  try {
    await parseBackupZipBase64(base64);
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : String(error);
  }
  assert.equal(errorMessage, expectedMessage, `backup parse error changed for: ${expectedMessage}`);
  return errorMessage;
};

const summarizeSanitizedImport = (data: AccountData) => ({
  inventory: data.inventory.map((item) => ({ mard: item.mard, coco: item.coco, count: item.count })),
  patterns: data.patterns.map((item) => ({
    id: item.id,
    name: item.name,
    status: item.status,
    recognitionStatus: item.recognitionStatus,
    recognition: item.recognition,
    deductedDeltas: item.deductedDeltas ?? [],
    beads: item.beads.map((bead) => ({ mard: bead.mard, coco: bead.coco, count: bead.count })),
  })),
});

const summarizeInventoryRows = (inventory: AccountData["inventory"]) =>
  inventory.map((item) => ({ mard: item.mard, coco: item.coco, count: item.count }));

const zipManifestBase64 = async (manifest: unknown) => {
  const zip = new JSZip();
  zip.file("bead-count-backup.json", typeof manifest === "string" ? manifest : JSON.stringify(manifest));
  return zip.generateAsync({ type: "base64" });
};

const runFileChecks = async () => {
  const account: Account = {
    id: "acct_test",
    name: "测试账号",
    createdAt: "2026-07-27T00:00:00.000Z",
  };
  const pattern: Pattern = {
    id: "pattern_test",
    name: "测试图纸",
    importedAt: "2026-07-27T00:00:00.000Z",
    imageUri: "pattern.jpg",
    beads: [
      { key: "F2::C02", mard: "F2", coco: "C02", count: 12, colorHex: "#F73D48" },
      { key: "B2::F08", mard: "B2", coco: "F08", count: 8, colorHex: "#64F343" },
    ],
    status: "available",
    recognitionStatus: "success",
    recognition: {
      method: "grid-color-count",
      confidence: "medium",
      note: "测试图纸。",
    },
  };
  const data: AccountData = {
    inventory: [
      { id: "F2", mard: "F2", coco: "C02", count: 100, updatedAt: "2026-07-27T00:00:00.000Z" },
      { id: "B2", mard: "B2", coco: "F08", count: 50, updatedAt: "2026-07-27T00:00:00.000Z" },
    ],
    patterns: [pattern],
  };

  const inventoryRows = readWorkbookRows(createInventoryWorkbook(data));
  assert.equal(inventoryRows.length, 2, "inventory workbook exports every color");
  assert.equal(inventoryRows[0].mard, "F2", "inventory workbook keeps MARD code");
  assert.equal(inventoryRows[0].数量, 100, "inventory workbook keeps count");
  assert.deepEqual(
    [
      safeInventoryExcelFileName(account, 1785905074260),
      safeInventoryExcelFileName({ id: "../bad/account:id", name: "" }, 1785905074260),
      safeInventoryExcelFileName({ id: "...", name: "" }, 1785905074260),
      safeInventoryExcelFileName({ id: "acct_named", name: "主账号/库存 数据" }, 1785905074260),
    ],
    [
      "bead_inventory_测试账号_1785905074260.xlsx",
      "bead_inventory__bad_account_id_1785905074260.xlsx",
      "bead_inventory_account_1785905074260.xlsx",
      "bead_inventory_主账号_库存_数据_1785905074260.xlsx",
    ],
    "inventory Excel export filenames identify the account and stay basename-safe",
  );

  const patternRows = readWorkbookRows(createPatternWorkbook(pattern));
  assert.equal(patternRows.length, 2, "pattern workbook exports every recognized color");
  assert.deepEqual(
    patternRows.map((row) => row.mard),
    ["B2", "F2"],
    "pattern workbook uses natural MARD row sorting",
  );
  assert.deepEqual(
    [
      safePatternExcelFileName(pattern),
      safePatternExcelFileName({ id: "../bad/pattern:id", name: "" }),
      safePatternExcelFileName({ id: "...", name: "" }),
      safePatternExcelFileName({ id: "pattern_named", name: "库存/充足 图纸" }),
    ],
    [
      "pattern_测试图纸.xlsx",
      "pattern__bad_pattern_id.xlsx",
      "pattern_pattern.xlsx",
      "pattern_库存_充足_图纸.xlsx",
    ],
    "pattern Excel export filenames stay writable and basename-safe",
  );
  assert.deepEqual(
    [
      safeBackupZipFileName(account, 1785905074260),
      safeBackupZipFileName({ id: "../bad/account:id", name: "" }, 1785905074260),
      safeBackupZipFileName({ id: "...", name: "" }, 1785905074260),
      safeBackupZipFileName({ id: "acct_named", name: "主账号/备份 数据" }, 1785905074260),
    ],
    [
      "bead_count_backup_测试账号_1785905074260.zip",
      "bead_count_backup__bad_account_id_1785905074260.zip",
      "bead_count_backup_account_1785905074260.zip",
      "bead_count_backup_主账号_备份_数据_1785905074260.zip",
    ],
    "backup ZIP export filenames identify the account and stay basename-safe",
  );
  const patternDeltaSortOrder = patternToDeltas(pattern.beads, -1).map((delta) => delta.mard);
  assert.deepEqual(
    patternDeltaSortOrder,
    ["B2", "F2"],
    "pattern deduct deltas use natural MARD sorting",
  );
  const normalDeductDeltas = buildPatternDeductDeltas(pattern, data.inventory, false);
  const responsiveNormalDeductDeltas = await buildPatternDeductDeltasResponsive(pattern, data.inventory, false);
  assert.deepEqual(
    normalDeductDeltas,
    [
      { mard: "B2", coco: "F08", delta: -8 },
      { mard: "F2", coco: "C02", delta: -12 },
    ],
    "normal pattern deduct records full pattern usage when stock is sufficient",
  );
  assert.deepEqual(
    responsiveNormalDeductDeltas,
    normalDeductDeltas,
    "responsive normal pattern deduct delta builder preserves the synchronous result",
  );
  const shortagePattern: Pattern = {
    ...pattern,
    id: "pattern_shortage",
    beads: [{ key: "C5::H07", mard: "C5", coco: "H07", count: 10, colorHex: "#06ABE3" }],
  };
  const shortageInventory: AccountData["inventory"] = [
    { id: "C5", mard: "C5", coco: "H07", count: 6, updatedAt: "2026-07-27T00:00:00.000Z" },
  ];
  const forcedDeductDeltas = buildPatternDeductDeltas(shortagePattern, shortageInventory, true);
  const responsiveForcedDeductDeltas = await buildPatternDeductDeltasResponsive(shortagePattern, shortageInventory, true);
  const forcedRollbackDeltas = patternRollbackDeltas({ ...shortagePattern, status: "deducted", deductedDeltas: forcedDeductDeltas });
  const responsiveForcedRollbackDeltas = await patternRollbackDeltasResponsive({
    ...shortagePattern,
    status: "deducted",
    deductedDeltas: forcedDeductDeltas,
  });
  assert.deepEqual(
    forcedDeductDeltas,
    [{ mard: "C5", coco: "H07", delta: -6 }],
    "forced pattern deduct records only actual inventory removed",
  );
  assert.deepEqual(
    responsiveForcedDeductDeltas,
    forcedDeductDeltas,
    "responsive forced pattern deduct delta builder preserves the synchronous result",
  );
  assert.deepEqual(
    forcedRollbackDeltas,
    [{ mard: "C5", coco: "H07", delta: 6 }],
    "forced pattern rollback restores only the actual deducted inventory",
  );
  assert.deepEqual(
    responsiveForcedRollbackDeltas,
    forcedRollbackDeltas,
    "responsive forced pattern rollback preserves the synchronous result",
  );

  const importWorkbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    importWorkbook,
    XLSX.utils.json_to_sheet([
      { mard: "F2", coco: "C02", 数量: "" },
      { mard: "C5", coco: "H07", 数量: 0 },
      { mard: "A5", coco: "D03", 数量: 0.5 },
      { mard: "B2", coco: "F08", 数量: 6 },
    ]),
    "库存增删",
  );
  const parsedDeltas = parseExcelDeltasBase64(XLSX.write(importWorkbook, { type: "base64", bookType: "xlsx" }));
  assert.deepEqual(parsedDeltas, [{ mard: "B2", coco: "F08", delta: 6 }], "Excel import ignores rows without positive or negative integer quantities");

  const backupBase64 = await createBackupZipBase64(account, data, async () => ({
    fileName: "pattern_test.jpg",
    base64: buildGridPattern(),
  }));
  const deterministicBackupOptions = {
    exportedAt: "2026-07-27T00:00:00.000Z",
    entryDate: new Date("2026-07-27T00:00:00.000Z"),
  };
  const deterministicBackupBase64 = await createBackupZipBase64(
    account,
    data,
    async () => ({
      fileName: "pattern_test.jpg",
      base64: buildGridPattern(),
    }),
    undefined,
    deterministicBackupOptions,
  );
  const repeatedDeterministicBackupBase64 = await createBackupZipBase64(
    account,
    data,
    async () => ({
      fileName: "pattern_test.jpg",
      base64: buildGridPattern(),
    }),
    undefined,
    deterministicBackupOptions,
  );
  assert.equal(
    sha256Base64(repeatedDeterministicBackupBase64),
    sha256Base64(deterministicBackupBase64),
    "backup ZIP export stays byte-stable when exportedAt and entryDate are fixed",
  );
  const { manifest, zip } = await parseBackupZipBase64(backupBase64);
  assert.equal(manifest.account.name, "测试账号", "backup keeps account metadata");
  assert.equal(manifest.data.inventory.length, 2, "backup keeps inventory");
  assert.equal(manifest.data.patterns.length, 1, "backup keeps pattern records");
  assert.equal(Boolean(await zip.file(manifest.patternImages?.pattern_test ?? "")?.async("base64")), true, "backup keeps pattern image");
  const dataUriPatternImageBase64 = buildGridPattern();
  const dataUriBackupBase64 = await createBackupZipBase64(account, {
    ...data,
    patterns: [{ ...pattern, id: "pattern_data_uri", imageUri: `data:image/jpeg;base64,${dataUriPatternImageBase64}` }],
  });
  const { manifest: dataUriBackupManifest, zip: dataUriBackupZip } = await parseBackupZipBase64(dataUriBackupBase64);
  const dataUriPatternImagePath = dataUriBackupManifest.patternImages?.pattern_data_uri ?? "";
  const dataUriStoredPatternImageBase64 = await dataUriBackupZip.file(dataUriPatternImagePath)?.async("base64");
  assert.equal(
    dataUriPatternImagePath,
    "patterns/pattern_data_uri.jpg",
    "backup export maps data URI pattern images to restorable pattern file names",
  );
  assert.equal(
    dataUriStoredPatternImageBase64,
    dataUriPatternImageBase64,
    "backup export stores data URI pattern image bytes in the ZIP",
  );
  const backupWithMissingImageBase64 = await createBackupZipBase64(
    account,
    {
      ...data,
      patterns: [
        { ...pattern, id: "pattern_missing_export_image", imageUri: "file:///missing-export-image.jpg" },
        { ...pattern, id: "pattern_export_image_ok", imageUri: "file:///ok-export-image.jpg" },
      ],
    },
    async (sourcePattern) => {
      if (sourcePattern.id === "pattern_missing_export_image") {
        throw new Error("missing pattern image fixture");
      }
      return {
        fileName: `${sourcePattern.id}.jpg`,
        base64: buildGridPattern(),
      };
    },
  );
  const { manifest: backupWithMissingImageManifest, zip: backupWithMissingImageZip } =
    await parseBackupZipBase64(backupWithMissingImageBase64);
  assert.equal(
    backupWithMissingImageManifest.data.patterns.length,
    2,
    "backup export keeps pattern records when one pattern image cannot be read",
  );
  assert.equal(
    backupWithMissingImageManifest.patternImages?.pattern_missing_export_image,
    undefined,
    "backup export omits only the unreadable pattern image mapping",
  );
  assert.equal(
    Boolean(await backupWithMissingImageZip.file(backupWithMissingImageManifest.patternImages?.pattern_export_image_ok ?? "")?.async("base64")),
    true,
    "backup export still stores readable pattern images after one image read fails",
  );
  const duplicateImagePatternA = { ...pattern, id: "pattern_duplicate_a", imageUri: "file:///duplicate-a.jpg" };
  const duplicateImagePatternB = { ...pattern, id: "pattern_duplicate_b", imageUri: "file:///duplicate-b.jpg" };
  const duplicateImageABytes = buildGridPattern();
  const duplicateImageBBytes = buildVariableCellGridPattern();
  const backupWithDuplicateImageNamesBase64 = await createBackupZipBase64(
    account,
    {
      ...data,
      patterns: [duplicateImagePatternA, duplicateImagePatternB],
    },
    async (sourcePattern) => ({
      fileName: "same-name.jpg",
      base64: sourcePattern.id === "pattern_duplicate_a" ? duplicateImageABytes : duplicateImageBBytes,
    }),
  );
  const { manifest: backupWithDuplicateImageNamesManifest, zip: backupWithDuplicateImageNamesZip } =
    await parseBackupZipBase64(backupWithDuplicateImageNamesBase64);
  assert.deepEqual(
    backupWithDuplicateImageNamesManifest.patternImages,
    {
      pattern_duplicate_a: "patterns/same-name.jpg",
      pattern_duplicate_b: "patterns/same-name_2.jpg",
    },
    "backup export keeps duplicate source image names as distinct ZIP entries",
  );
  assert.equal(
    await backupWithDuplicateImageNamesZip.file("patterns/same-name.jpg")?.async("base64"),
    duplicateImageABytes,
    "backup export preserves the first duplicate-named image bytes",
  );
  assert.equal(
    await backupWithDuplicateImageNamesZip.file("patterns/same-name_2.jpg")?.async("base64"),
    duplicateImageBBytes,
    "backup export preserves the second duplicate-named image bytes",
  );
  const backupWithUnsafeImageNamesBase64 = await createBackupZipBase64(
    account,
    {
      ...data,
      patterns: [
        { ...pattern, id: "pattern_empty_name", imageUri: "file:///empty-name.jpg" },
        { ...pattern, id: "pattern_dot_name", imageUri: "file:///dot-name.jpg" },
        { ...pattern, id: "...", imageUri: "file:///dot-id-empty-name.jpg" },
      ],
    },
    async (sourcePattern) => ({
      fileName: sourcePattern.id === "pattern_dot_name" ? "..." : "",
      base64: buildGridPattern(),
    }),
  );
  const { manifest: backupWithUnsafeImageNamesManifest, zip: backupWithUnsafeImageNamesZip } =
    await parseBackupZipBase64(backupWithUnsafeImageNamesBase64);
  assert.deepEqual(
    backupWithUnsafeImageNamesManifest.patternImages,
    {
      pattern_empty_name: "patterns/pattern_empty_name.jpg",
      pattern_dot_name: "patterns/pattern_dot_name.jpg",
      "...": "patterns/pattern.jpg",
    },
    "backup export falls back from unsafe image names to restorable pattern image file names",
  );
  assert.equal(
    Boolean(await backupWithUnsafeImageNamesZip.file("patterns/pattern_empty_name.jpg")?.async("base64")),
    true,
    "backup export stores empty-name image under the fallback file name",
  );
  assert.equal(
    Boolean(await backupWithUnsafeImageNamesZip.file("patterns/pattern_dot_name.jpg")?.async("base64")),
    true,
    "backup export stores dot-only image under the fallback file name",
  );
  assert.equal(
    Boolean(await backupWithUnsafeImageNamesZip.file("patterns/pattern.jpg")?.async("base64")),
    true,
    "backup export stores images with unsafe fallback ids under the default pattern file name",
  );

  const backupErrors = {
    invalidZip: await expectBackupParseError("not a backup zip", "备份文件无法读取，请选择由本应用导出的完整备份 ZIP。"),
    corruptManifest: await expectBackupParseError(
      await zipManifestBase64("{not valid json"),
      "备份文件清单无法解析，请重新导出完整备份后再导入。",
    ),
    missingManifest: await (async () => {
      const missingManifestZip = new JSZip();
      missingManifestZip.file("readme.txt", "missing backup manifest");
      return expectBackupParseError(
        await missingManifestZip.generateAsync({ type: "base64" }),
        "备份文件缺少 bead-count-backup.json",
      );
    })(),
    incompatibleManifest: await expectBackupParseError(
      await zipManifestBase64({ schema: "bead-count-backup", version: 99, account: {}, data: { inventory: [], patterns: [] } }),
      "备份文件格式不兼容",
    ),
    incompleteManifest: await expectBackupParseError(
      await zipManifestBase64({ schema: "bead-count-backup", version: 1, account: { id: "broken", name: "坏备份" }, data: {} }),
      "备份文件内容不完整，请重新导出完整备份后再导入。",
    ),
  };
  assert.deepEqual(
    [
      safeRestoredPatternImageFileName(""),
      safeRestoredPatternImageFileName("..."),
      safeRestoredPatternImageFileName("拼豆 图片.webp"),
      safeRestoredPatternImageFileName("pattern.ok.jpg"),
    ],
    ["pattern.jpg", "pattern.jpg", "_.webp", "pattern.ok.jpg"],
    "backup import pattern image restore filenames stay writable and basename-safe",
  );

  const merged = mergeImportedData({ inventory: [], patterns: [] }, data);
  assert.equal(merged.inventory.length, 2, "import merge adds inventory");
  assert.equal(merged.patterns.length, 1, "import merge adds patterns");
  const negativeInventoryImportMerge = mergeImportedData(
    { inventory: [{ id: "F2", mard: "F2", coco: "C02", count: 9, updatedAt: "2026-07-27T00:00:00.000Z" }], patterns: [] },
    { inventory: [{ id: "F2", mard: "F2", coco: "C02", count: -4, updatedAt: "2026-07-27T00:00:00.000Z" }], patterns: [] },
  );
  const positiveInventoryImportMerge = mergeImportedData(
    { inventory: [{ id: "F2", mard: "F2", coco: "C02", count: 9, updatedAt: "2026-07-27T00:00:00.000Z" }], patterns: [] },
    {
      inventory: [
        { id: "F2", mard: "F2", coco: "C02", count: 4, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "B2", mard: "B2", coco: "F08", count: 3, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [],
    },
  );
  assert.deepEqual(
    negativeInventoryImportMerge.inventory.map((item) => ({ mard: item.mard, coco: item.coco, count: item.count })),
    [{ mard: "F2", coco: "C02", count: 9 }],
    "backup import merge must ignore negative imported inventory rows instead of decrementing current stock",
  );
  assert.deepEqual(
    positiveInventoryImportMerge.inventory.map((item) => ({ mard: item.mard, coco: item.coco, count: item.count })),
    [
      { mard: "B2", coco: "F08", count: 3 },
      { mard: "F2", coco: "C02", count: 13 },
    ],
    "backup import merge adds positive imported inventory to the current account",
  );

  const dirtyImportedData: AccountData = {
    inventory: [
      null as unknown as AccountData["inventory"][number],
      "not inventory" as unknown as AccountData["inventory"][number],
      42 as unknown as AccountData["inventory"][number],
      { id: "F2", mard: "F2", coco: "C02", count: 5, updatedAt: "2026-07-27T00:00:00.000Z" },
      { id: "A5", mard: "A5", coco: "D03", count: 0.5, updatedAt: "2026-07-27T00:00:00.000Z" },
      { id: "C5", mard: "C5", coco: "H07", count: -3, updatedAt: "2026-07-27T00:00:00.000Z" },
      { id: "bad", mard: "UNKNOWN", coco: "", count: 12, updatedAt: "2026-07-27T00:00:00.000Z" },
    ],
    patterns: [
      null as unknown as Pattern,
      "not a pattern" as unknown as Pattern,
      42 as unknown as Pattern,
      {
        ...pattern,
        id: "pattern_dirty",
        name: "脏备份图纸",
        status: "deducted",
        recognitionStatus: "not-a-real-status" as Pattern["recognitionStatus"],
        recognition: {
          method: "legacy-method" as Pattern["recognition"]["method"],
          confidence: "certain" as Pattern["recognition"]["confidence"],
          note: "",
        },
        deductedDeltas: [
          { mard: "F2", coco: "C02", delta: -1 },
          { mard: "B2", coco: "F08", delta: -1 },
          { mard: "F2", coco: "C02", delta: -3 },
          { mard: "F2", coco: "C02", delta: 1 },
          { mard: "UNKNOWN", coco: "", delta: -1 },
        ],
        beads: [
          { key: "F2::C02", mard: "F2", coco: "C02", count: 2, colorHex: "#F73D48" },
          { key: "A5::D03", mard: "A5", coco: "D03", count: 0.5, colorHex: "#FFE44B" },
          { key: "C5::H07", mard: "C5", coco: "H07", count: -1, colorHex: "#06ABE3" },
          { key: "unknown", mard: "UNKNOWN", coco: "", count: 9, colorHex: "#000000" },
        ],
      },
      {
        ...pattern,
        id: "pattern_empty_after_clean",
        name: "清洗后空图纸",
        beads: [
          { key: "A5::D03", mard: "A5", coco: "D03", count: 0.5, colorHex: "#FFE44B" },
          { key: "unknown", mard: "UNKNOWN", coco: "", count: 9, colorHex: "#000000" },
        ],
      },
      {
        ...pattern,
        id: "pattern_invalid_status",
        name: "非法状态图纸",
        status: "legacy-deducted" as Pattern["status"],
        deductedDeltas: [{ mard: "B2", coco: "F08", delta: -2 }],
        beads: [{ key: "B2::F08", mard: "B2", coco: "F08", count: 4, colorHex: "#64F343" }],
      },
    ],
  };
  const sanitizedImport = sanitizeImportedData(dirtyImportedData);
  const responsiveSanitizedImport = await sanitizeImportedDataResponsive(dirtyImportedData);
  const emptyImportFromInvalidPayload = { inventory: [], patterns: [] };
  assert.deepEqual(
    sanitizeImportedData(null as unknown as AccountData),
    emptyImportFromInvalidPayload,
    "backup import sanitizer treats non-object payloads as empty imports",
  );
  assert.deepEqual(
    await sanitizeImportedDataResponsive(null as unknown as AccountData),
    emptyImportFromInvalidPayload,
    "responsive backup import sanitizer treats non-object payloads as empty imports",
  );
  assert.deepEqual(
    summarizeSanitizedImport(responsiveSanitizedImport),
    summarizeSanitizedImport(sanitizedImport),
    "responsive backup import sanitizer preserves the synchronous sanitizer result",
  );
  assert.deepEqual(
    sanitizedImport.inventory.map((item) => [item.mard, item.coco, item.count]),
    [["F2", "C02", 5]],
    "backup import sanitizes invalid inventory rows",
  );
  assert.equal(
    dirtyImportedData.inventory.length - sanitizedImport.inventory.length,
    6,
    "backup import skips non-object inventory entries and invalid inventory rows",
  );
  assert.equal(sanitizedImport.patterns.length, 2, "backup import drops patterns with no valid beads");
  assert.equal(
    dirtyImportedData.patterns.length - sanitizedImport.patterns.length,
    4,
    "backup import skips non-object pattern entries and patterns with no valid beads",
  );
  assert.deepEqual(
    sanitizedImport.patterns[0].beads.map((bead) => [bead.mard, bead.coco, bead.count]),
    [["F2", "C02", 2]],
    "backup import sanitizes invalid pattern beads",
  );
  assert.deepEqual(
    sanitizedImport.patterns[0].deductedDeltas,
    [{ mard: "F2", coco: "C02", delta: -1 }],
    "backup import keeps only safe deducted deltas for sanitized pattern beads",
  );
  assert.equal(sanitizedImport.patterns[0].status, "deducted", "backup import preserves valid deducted status");
  assert.equal(sanitizedImport.patterns[0].recognitionStatus, "success", "backup import resets invalid recognition status");
  assert.deepEqual(
    sanitizedImport.patterns[0].recognition,
    { confidence: "low", note: "历史图纸记录。", method: undefined },
    "backup import sanitizes invalid pattern recognition metadata",
  );
  assert.deepEqual(
    patternRollbackDeltas(sanitizedImport.patterns[0]),
    [{ mard: "F2", coco: "C02", delta: 1 }],
    "backup import rollback restores only the sanitized actual deduction",
  );
  assert.equal(sanitizedImport.patterns[1].status, "available", "backup import resets invalid pattern status");
  assert.equal(sanitizedImport.patterns[1].deductedDeltas, undefined, "backup import clears deltas when imported status is invalid");
  assert.deepEqual(
    patternRollbackDeltas({
      ...pattern,
      status: "deducted",
      deductedDeltas: [{ mard: "F2", coco: "C02", delta: -3 }],
      beads: [{ key: "F2::C02", mard: "F2", coco: "C02", count: 2, colorHex: "#F73D48" }],
    }),
    [{ mard: "F2", coco: "C02", delta: 2 }],
    "unsafe deducted deltas fall back to full sanitized pattern rollback",
  );

  return {
    inventoryWorkbook: {
      rowCount: inventoryRows.length,
      safeInventoryFileNames: [
        safeInventoryExcelFileName(account, 1785905074260),
        safeInventoryExcelFileName({ id: "../bad/account:id", name: "" }, 1785905074260),
        safeInventoryExcelFileName({ id: "...", name: "" }, 1785905074260),
        safeInventoryExcelFileName({ id: "acct_named", name: "主账号/库存 数据" }, 1785905074260),
      ],
      safeBackupFileNames: [
        safeBackupZipFileName(account, 1785905074260),
        safeBackupZipFileName({ id: "../bad/account:id", name: "" }, 1785905074260),
        safeBackupZipFileName({ id: "...", name: "" }, 1785905074260),
        safeBackupZipFileName({ id: "acct_named", name: "主账号/备份 数据" }, 1785905074260),
      ],
      firstRow: {
        mard: inventoryRows[0].mard,
        coco: inventoryRows[0].coco,
        count: inventoryRows[0].数量,
      },
    },
    patternWorkbook: {
      rowCount: patternRows.length,
      rowOrder: patternRows.map((row) => row.mard),
      safeFileNames: [
        safePatternExcelFileName(pattern),
        safePatternExcelFileName({ id: "../bad/pattern:id", name: "" }),
        safePatternExcelFileName({ id: "...", name: "" }),
        safePatternExcelFileName({ id: "pattern_named", name: "库存/充足 图纸" }),
      ],
      firstRow: {
        mard: patternRows[0].mard,
        coco: patternRows[0].coco,
        count: patternRows[0].数量,
        color: patternRows[0].color,
      },
      patternDeltaSortOrder,
      normalDeductDeltas,
      forcedDeductDeltas,
      forcedRollbackDeltas,
      responsiveNormalDeductMatches: JSON.stringify(responsiveNormalDeductDeltas) === JSON.stringify(normalDeductDeltas),
      responsiveForcedDeductMatches: JSON.stringify(responsiveForcedDeductDeltas) === JSON.stringify(forcedDeductDeltas),
      responsiveForcedRollbackMatches: JSON.stringify(responsiveForcedRollbackDeltas) === JSON.stringify(forcedRollbackDeltas),
    },
    parsedExcelDeltas: parsedDeltas,
    backup: {
      schema: manifest.schema,
      version: manifest.version,
      accountName: manifest.account.name,
      inventoryCount: manifest.data.inventory.length,
      patternCount: manifest.data.patterns.length,
      patternImagePath: manifest.patternImages?.pattern_test,
      patternImagePresent: Boolean(await zip.file(manifest.patternImages?.pattern_test ?? "")?.async("base64")),
      dataUriImageExport: {
        patternImagePath: dataUriPatternImagePath,
        patternImageBytesMatch: dataUriStoredPatternImageBase64 === dataUriPatternImageBase64,
      },
      missingImageExport: {
        patternCount: backupWithMissingImageManifest.data.patterns.length,
        missingImagePath: backupWithMissingImageManifest.patternImages?.pattern_missing_export_image ?? null,
        readableImagePath: backupWithMissingImageManifest.patternImages?.pattern_export_image_ok,
        readableImagePresent: Boolean(
          await backupWithMissingImageZip.file(backupWithMissingImageManifest.patternImages?.pattern_export_image_ok ?? "")?.async("base64"),
        ),
      },
      duplicateImageNameExport: {
        patternImages: backupWithDuplicateImageNamesManifest.patternImages,
        firstImageBytesMatch:
          (await backupWithDuplicateImageNamesZip.file("patterns/same-name.jpg")?.async("base64")) === duplicateImageABytes,
        secondImageBytesMatch:
          (await backupWithDuplicateImageNamesZip.file("patterns/same-name_2.jpg")?.async("base64")) === duplicateImageBBytes,
      },
      unsafeImageNameExport: backupWithUnsafeImageNamesManifest.patternImages,
    },
    backupErrors,
    merge: {
      inventoryCount: merged.inventory.length,
      patternCount: merged.patterns.length,
      negativeInventoryImportIgnored: negativeInventoryImportMerge.inventory.map((item) => ({
        mard: item.mard,
        coco: item.coco,
        count: item.count,
      })),
      positiveInventoryImportAdded: positiveInventoryImportMerge.inventory.map((item) => ({
        mard: item.mard,
        coco: item.coco,
        count: item.count,
      })),
      sanitizedInventory: sanitizedImport.inventory.map((item) => ({ mard: item.mard, coco: item.coco, count: item.count })),
      ignoredInvalidInventoryEntries: dirtyImportedData.inventory.length - sanitizedImport.inventory.length,
      sanitizedPatternCount: sanitizedImport.patterns.length,
      ignoredInvalidPatternEntries: dirtyImportedData.patterns.length - sanitizedImport.patterns.length,
      sanitizedPatternBeads: sanitizedImport.patterns.map((item) => ({
        id: item.id,
        status: item.status,
        recognitionStatus: item.recognitionStatus,
        recognition: item.recognition,
        deductedDeltas: item.deductedDeltas ?? [],
        beads: item.beads.map((bead) => ({
          mard: bead.mard,
          coco: bead.coco,
          count: bead.count,
        })),
      })),
      responsiveSanitizerMatches: JSON.stringify(summarizeSanitizedImport(responsiveSanitizedImport)) ===
        JSON.stringify(summarizeSanitizedImport(sanitizedImport)),
      invalidPayloadBecomesEmpty: JSON.stringify(sanitizeImportedData(null as unknown as AccountData)) ===
        JSON.stringify(emptyImportFromInvalidPayload),
    },
  };
};

const summarizeNormalizedState = (state: AppState) => ({
  activeAccountId: state.activeAccountId,
  accountIds: state.accounts.map((account) => account.id),
  dataAccountIds: Object.keys(state.dataByAccount).sort(),
  dataByAccount: Object.fromEntries(Object.entries(state.dataByAccount).map(([accountId, data]) => [
    accountId,
    {
      inventory: data.inventory.map((item) => ({
        mard: item.mard,
        coco: item.coco,
        count: item.count,
      })),
      patterns: data.patterns.map((pattern) => ({
        id: pattern.id,
        status: pattern.status,
        recognitionStatus: pattern.recognitionStatus,
        recognition: pattern.recognition,
        deductedDeltas: pattern.deductedDeltas ?? [],
        beads: pattern.beads.map((bead) => ({
          mard: bead.mard,
          coco: bead.coco,
          count: bead.count,
        })),
      })),
    },
  ])),
});

const runStorageChecks = async () => {
  const legacyState: AppState = {
    activeAccountId: "missing_active",
    accounts: [
      { id: "acct_keep", name: "保留账号", createdAt: "2026-07-27T00:00:00.000Z" },
      { id: "acct_empty", name: "空账号", createdAt: "2026-07-27T00:00:00.000Z" },
    ],
    dataByAccount: {
      acct_keep: {
        inventory: [
          { id: "bad", mard: "UNKNOWN", coco: "", count: 9, updatedAt: "2026-07-27T00:00:00.000Z" },
          { id: "F2", mard: "F2", coco: "C02", count: 3.8, updatedAt: "2026-07-27T00:00:00.000Z" },
        ],
        patterns: [
          {
            id: "pattern_keep",
            name: "旧状态图纸",
            importedAt: "2026-07-27T00:00:00.000Z",
            beads: [
              { key: "F2::C02", mard: "F2", coco: "C02", count: 2, colorHex: "#F73D48" },
              { key: "bad", mard: "UNKNOWN", coco: "", count: 9, colorHex: "#000000" },
            ],
            status: "deducted",
            deductedDeltas: [{ mard: "F2", coco: "C02", delta: -1 }],
            recognitionStatus: "not-real" as Pattern["recognitionStatus"],
            recognition: {
              method: "legacy-method" as Pattern["recognition"]["method"],
              confidence: "certain" as Pattern["recognition"]["confidence"],
              note: "",
            },
          },
          {
            id: "pattern_interrupted",
            name: "中断识别图纸",
            importedAt: "2026-07-27T00:00:00.000Z",
            beads: [],
            status: "available",
            recognitionStatus: "recognizing",
            recognition: {
              confidence: "low",
              note: "图纸已加入管理，正在识别色号用量。",
            },
          },
        ],
      },
      orphan_account: {
        inventory: [{ id: "B2", mard: "B2", coco: "F08", count: 12, updatedAt: "2026-07-27T00:00:00.000Z" }],
        patterns: [],
      },
    },
  };
  const normalized = normalizeAppState(legacyState);
  const responsiveNormalized = await normalizeAppStateResponsive(legacyState);
  assert.deepEqual(
    summarizeNormalizedState(responsiveNormalized),
    summarizeNormalizedState(normalized),
    "responsive state normalization matches synchronous semantics",
  );
  assert.equal(normalized.activeAccountId, "acct_keep", "state normalization falls back to the first visible account");
  assert.deepEqual(
    Object.keys(normalized.dataByAccount).sort(),
    ["acct_empty", "acct_keep"],
    "state normalization drops orphan account data",
  );
  assert.deepEqual(
    normalized.dataByAccount.acct_empty,
    emptyAccountData(),
    "state normalization creates empty data for accounts missing a data slot",
  );
  assert.deepEqual(
    normalized.dataByAccount.acct_keep.inventory.map((item) => [item.mard, item.coco, item.count]),
    [["F2", "C02", 3]],
    "state normalization sanitizes inventory while preserving visible account data",
  );
  assert.deepEqual(
    normalized.dataByAccount.acct_keep.patterns.map((pattern) => ({
      id: pattern.id,
      status: pattern.status,
      recognitionStatus: pattern.recognitionStatus,
      recognition: pattern.recognition,
      deductedDeltas: pattern.deductedDeltas ?? [],
      beads: pattern.beads.map((bead) => [bead.mard, bead.coco, bead.count]),
    })),
    [{
      id: "pattern_keep",
      status: "deducted",
      recognitionStatus: "success",
      recognition: { confidence: "low", note: "历史图纸记录。", method: undefined },
      deductedDeltas: [{ mard: "F2", coco: "C02", delta: -1 }],
      beads: [["F2", "C02", 2]],
    }, {
      id: "pattern_interrupted",
      status: "available",
      recognitionStatus: "failed",
      recognition: { confidence: "low", note: "上次识别未完成，已标记为识别失败，可重新识别或删除。", method: undefined },
      deductedDeltas: [],
      beads: [],
    }],
    "state normalization sanitizes persisted patterns and clears interrupted recognition",
  );

  return {
    activeAccountId: normalized.activeAccountId,
    accountIds: normalized.accounts.map((account) => account.id),
    dataAccountIds: Object.keys(normalized.dataByAccount).sort(),
    responsiveMatchesSync: true,
    emptyAccountData: normalized.dataByAccount.acct_empty,
    keptInventory: normalized.dataByAccount.acct_keep.inventory.map((item) => ({
      mard: item.mard,
      coco: item.coco,
      count: item.count,
    })),
    keptPatterns: normalized.dataByAccount.acct_keep.patterns.map((pattern) => ({
      id: pattern.id,
      status: pattern.status,
      recognitionStatus: pattern.recognitionStatus,
      recognition: pattern.recognition,
      deductedDeltas: pattern.deductedDeltas ?? [],
      beads: pattern.beads.map((bead) => ({
        mard: bead.mard,
        coco: bead.coco,
        count: bead.count,
      })),
    })),
  };
};

const runRecognitionChecks = async () => {
  const gridPatternBase64 = buildGridPattern();
  const gridResult = await recognizePatternImageBase64(gridPatternBase64);
  assert.equal(gridResult.method, "grid-color-count", "grid image uses cell color counting when no legend is present");
  assert.equal(gridResult.confidence, "medium", "grid image returns medium confidence");

  const counts = new Map(gridResult.beads.map((item) => [item.mard, item.count]));
  assert.equal(counts.get("F2"), 40, `grid recognition counts red cells: ${JSON.stringify(gridResult.beads)}`);
  assert.equal(counts.get("B2"), 30, `grid recognition counts green cells: ${JSON.stringify(gridResult.beads)}`);
  assert.equal(counts.get("C5"), 15, `grid recognition ignores white paper cells: ${JSON.stringify(gridResult.beads)}`);

  const variableCellGridPatternBase64 = buildVariableCellGridPattern();
  const variableCellGridResult = await recognizePatternImageBase64(variableCellGridPatternBase64);
  assert.equal(variableCellGridResult.method, "grid-color-count", "variable-size grid image still uses cell color counting");
  const variableCounts = new Map(variableCellGridResult.beads.map((item) => [item.mard, item.count]));
  assert.equal(variableCounts.get("F2"), 36, `variable grid counts red cells by cell, not pixel area: ${JSON.stringify(variableCellGridResult.beads)}`);
  assert.equal(variableCounts.get("B2"), 24, `variable grid counts green cells by cell, not pixel area: ${JSON.stringify(variableCellGridResult.beads)}`);
  assert.equal(variableCounts.get("C5"), 12, `variable grid counts blue cells by cell, not pixel area: ${JSON.stringify(variableCellGridResult.beads)}`);
  assert.equal(variableCounts.get("H7"), 1, `variable grid keeps one-cell rare colors: ${JSON.stringify(variableCellGridResult.beads)}`);

  const singleColorGridPatternBase64 = buildSingleColorGridPattern();
  const singleColorGridResult = await recognizePatternImageBase64(singleColorGridPatternBase64);
  assert.equal(singleColorGridResult.method, "grid-color-count", "single-color grid image still uses cell color counting");
  const singleColorCounts = new Map(singleColorGridResult.beads.map((item) => [item.mard, item.count]));
  assert.equal(singleColorCounts.get("H7"), 64, `single-color grid counts all cells: ${JSON.stringify(singleColorGridResult.beads)}`);
  assert.equal(singleColorGridResult.beads.length, 1, `single-color grid keeps exactly one color: ${JSON.stringify(singleColorGridResult.beads)}`);

  const falseTinyGridBoundsPatternBase64 = buildFalseTinyGridBoundsPattern();
  const falseTinyGridBoundsResult = await recognizePatternImageBase64(falseTinyGridBoundsPatternBase64);
  assert.equal(
    falseTinyGridBoundsResult.method,
    "pixel-color-cluster",
    "tiny false grid bounds fall back to un-cropped bead pixels",
  );
  const falseTinyGridMards = new Set(falseTinyGridBoundsResult.beads.map((item) => item.mard));
  assert.ok(falseTinyGridMards.has("F2"), `false-grid fallback keeps red cluster: ${JSON.stringify(falseTinyGridBoundsResult.beads)}`);
  assert.ok(falseTinyGridMards.has("B2"), `false-grid fallback keeps green cluster: ${JSON.stringify(falseTinyGridBoundsResult.beads)}`);
  assert.ok(falseTinyGridMards.has("C5"), `false-grid fallback keeps blue cluster: ${JSON.stringify(falseTinyGridBoundsResult.beads)}`);

  const twoColorLegendPatternBase64 = buildTwoColorLegendPattern();
  const twoColorLegendResult = await recognizePatternImageBase64(twoColorLegendPatternBase64, gridPatternBase64);
  assert.equal(twoColorLegendResult.method, "legend-usage", "two-color legend usage must take priority over grid color counting");
  assert.equal(twoColorLegendResult.confidence, "high", "two-color legend usage returns high confidence");
  const twoColorLegendCounts = new Map(twoColorLegendResult.beads.map((item) => [item.mard, item.count]));
  assert.equal(twoColorLegendCounts.get("F2"), 7, `two-color legend keeps F2 legend count: ${JSON.stringify(twoColorLegendResult.beads)}`);
  assert.equal(twoColorLegendCounts.get("B2"), 3, `two-color legend keeps B2 legend count: ${JSON.stringify(twoColorLegendResult.beads)}`);

  const singleLegend = await recognizePatternImageBase64(buildTwoColorLegendPattern(true), gridPatternBase64);
  assert.equal(singleLegend.method, "legend-usage");
  assert.deepEqual(singleLegend.beads.map(({ mard, count }) => ({ mard, count })), [{ mard: "F2", count: 7 }]);
  const photoPattern = await generatePhotoPattern(gridPatternBase64, 16, ["F2", "B2"]);
  assert.equal(photoPattern.beads.reduce((sum, bead) => sum + bead.count, 0), 16 * 16);
  assert.ok(photoPattern.beads.every((bead) => ["F2", "B2"].includes(bead.mard)));
  const photoJpeg = jpeg.decode(Buffer.from(photoPattern.base64, "base64"));
  assert.equal(photoJpeg.width, 321);
  assert.equal(photoJpeg.height, 321);

  const extendedPrefixLegendPatternBase64 = buildExtendedPrefixLegendPattern();
  const extendedPrefixLegendResult = await recognizePatternImageBase64(extendedPrefixLegendPatternBase64, gridPatternBase64);
  assert.equal(extendedPrefixLegendResult.method, "legend-usage", "extended-prefix legend usage must take priority over grid color counting");
  assert.equal(extendedPrefixLegendResult.confidence, "high", "extended-prefix legend usage returns high confidence");
  const extendedPrefixLegendCounts = new Map(extendedPrefixLegendResult.beads.map((item) => [item.mard, item.count]));
  assert.equal(extendedPrefixLegendCounts.get("A1"), 5, `extended-prefix legend reads A1 count: ${JSON.stringify(extendedPrefixLegendResult.beads)}`);
  assert.equal(extendedPrefixLegendCounts.get("C5"), 4, `extended-prefix legend reads C5 count: ${JSON.stringify(extendedPrefixLegendResult.beads)}`);
  assert.equal(extendedPrefixLegendCounts.get("ZG1"), 3, `extended-prefix legend reads ZG1 count: ${JSON.stringify(extendedPrefixLegendResult.beads)}`);
  assert.equal(extendedPrefixLegendCounts.get("D4"), 2, `extended-prefix legend reads D4 count: ${JSON.stringify(extendedPrefixLegendResult.beads)}`);
  assert.equal(extendedPrefixLegendCounts.get("ZG8"), 1, `extended-prefix legend reads ZG8 count: ${JSON.stringify(extendedPrefixLegendResult.beads)}`);

  const legendPatternBase64 = buildLegendPriorityPattern();
  const legendResult = await recognizePatternImageBase64(legendPatternBase64, gridPatternBase64);
  assert.equal(legendResult.method, "legend-usage", "complete legend usage must take priority over grid color counting");
  assert.equal(legendResult.confidence, "high", "complete legend usage returns high confidence");
  const legendCounts = new Map(legendResult.beads.map((item) => [item.mard, item.count]));
  assert.equal(legendCounts.get("F2"), 12, `legend priority keeps F2 legend count: ${JSON.stringify(legendResult.beads)}`);
  assert.equal(legendCounts.get("F3"), 8, `legend priority reads F3 count: ${JSON.stringify(legendResult.beads)}`);
  assert.equal(legendCounts.get("F4"), 6, `legend priority reads F4 count: ${JSON.stringify(legendResult.beads)}`);
  assert.equal(legendCounts.get("G1"), 4, `legend priority reads G1 count: ${JSON.stringify(legendResult.beads)}`);
  assert.equal(legendCounts.get("H7"), 2, `legend priority reads H7 count: ${JSON.stringify(legendResult.beads)}`);

  const incompleteLegendPatternBase64 = buildIncompleteLegendPattern();
  let incompleteLegendError = "";
  try {
    await recognizePatternImageBase64(incompleteLegendPatternBase64, gridPatternBase64);
  } catch (error) {
    incompleteLegendError = error instanceof Error ? error.message : String(error);
  }
  assert.equal(
    incompleteLegendError,
    "图纸色号栏识别不完整：检测到 2 个色号标签，成功读取 1 个。为避免错误扣减，未保存本次结果。请放大或裁正图纸后重试。",
    "incomplete legend usage must fail instead of falling back to conflicting grid counts",
  );

  const partialLegend = await recognizePatternImageBase64(incompleteLegendPatternBase64, gridPatternBase64, "review");
  assert.equal(partialLegend.requiresReview, true);
  assert.equal(partialLegend.beads.length, 1);
  const explicitGrid = await recognizePatternImageBase64(incompleteLegendPatternBase64, gridPatternBase64, "grid");
  assert.equal(explicitGrid.method, "grid-color-count");

  const zeroCountLegendPatternBase64 = buildZeroCountLegendPattern();
  let zeroCountLegendError = "";
  try {
    await recognizePatternImageBase64(zeroCountLegendPatternBase64, gridPatternBase64);
  } catch (error) {
    zeroCountLegendError = error instanceof Error ? error.message : String(error);
  }
  assert.equal(
    zeroCountLegendError,
    "图纸色号栏识别不完整：检测到 2 个色号标签，成功读取 1 个。为避免错误扣减，未保存本次结果。请放大或裁正图纸后重试。",
    "zero-count legend usage must fail instead of saving a no-op recognized bead",
  );

  return {
    gridPatternBase64,
    gridResult,
    variableCellGridPatternBase64,
    variableCellGridResult,
    singleColorGridPatternBase64,
    singleColorGridResult,
    falseTinyGridBoundsPatternBase64,
    falseTinyGridBoundsResult,
    twoColorLegendPatternBase64,
    twoColorLegendResult,
    extendedPrefixLegendPatternBase64,
    extendedPrefixLegendResult,
    legendPatternBase64,
    legendResult,
    incompleteLegendPatternBase64,
    incompleteLegendError,
    zeroCountLegendPatternBase64,
    zeroCountLegendError,
  };
};

const saveArtifacts = (
  inventory: Awaited<ReturnType<typeof runInventoryChecks>>,
  files: Awaited<ReturnType<typeof runFileChecks>>,
  storage: Awaited<ReturnType<typeof runStorageChecks>>,
  recognition: Awaited<ReturnType<typeof runRecognitionChecks>>,
) => {
  mkdirSync(PATTERN_DIR, { recursive: true });
  const completionBoundary = {
    isCompletionEvidence: false,
    coreLogicAndFixtureOnly: true,
    executesNativeRuntime: false,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    clearsCompletionAuditBlockers: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil:
      "real native/manual UI, gesture, responsiveness, visual review evidence plus completed candidate apply and zero-blocker completion audit",
  };
  const gridImagePath = path.join(PATTERN_DIR, "generated-grid-pattern.jpg");
  const variableCellGridImagePath = path.join(PATTERN_DIR, "generated-variable-cell-grid-pattern.jpg");
  const singleColorGridImagePath = path.join(PATTERN_DIR, "generated-single-color-grid-pattern.jpg");
  const falseTinyGridBoundsImagePath = path.join(PATTERN_DIR, "generated-false-tiny-grid-bounds-pattern.jpg");
  const twoColorLegendImagePath = path.join(PATTERN_DIR, "generated-two-color-legend-pattern.jpg");
  const extendedPrefixLegendImagePath = path.join(PATTERN_DIR, "generated-extended-prefix-legend-pattern.jpg");
  const legendImagePath = path.join(PATTERN_DIR, "generated-legend-priority-pattern.jpg");
  const incompleteLegendImagePath = path.join(PATTERN_DIR, "generated-incomplete-legend-pattern.jpg");
  const zeroCountLegendImagePath = path.join(PATTERN_DIR, "generated-zero-count-legend-pattern.jpg");
  writeFileSync(gridImagePath, Buffer.from(recognition.gridPatternBase64, "base64"));
  writeFileSync(variableCellGridImagePath, Buffer.from(recognition.variableCellGridPatternBase64, "base64"));
  writeFileSync(singleColorGridImagePath, Buffer.from(recognition.singleColorGridPatternBase64, "base64"));
  writeFileSync(falseTinyGridBoundsImagePath, Buffer.from(recognition.falseTinyGridBoundsPatternBase64, "base64"));
  writeFileSync(twoColorLegendImagePath, Buffer.from(recognition.twoColorLegendPatternBase64, "base64"));
  writeFileSync(extendedPrefixLegendImagePath, Buffer.from(recognition.extendedPrefixLegendPatternBase64, "base64"));
  writeFileSync(legendImagePath, Buffer.from(recognition.legendPatternBase64, "base64"));
  writeFileSync(incompleteLegendImagePath, Buffer.from(recognition.incompleteLegendPatternBase64, "base64"));
  writeFileSync(zeroCountLegendImagePath, Buffer.from(recognition.zeroCountLegendPatternBase64, "base64"));
  const report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    commands: ["npm run typecheck", "npm run test:core"],
    cases: {
        inventory: [
          "F2 +120 by MARD",
          "F08 +80 by COCO completion",
          "A5 -15 clamps at zero",
          "F2 0 is rejected as a no-op delta",
          "direct F2 0 apply leaves inventory records unchanged",
          "F2 -20 decrements existing stock",
          "B2 shortage is detected",
          "MARD suggestions, inventory, low-stock rows, and pattern shortages use natural prefix-number sorting",
        ],
        files: [
          "inventory workbook rows",
          "inventory Excel export filenames identify the account and stay basename-safe",
          "backup ZIP export filenames identify the account and stay basename-safe",
          "pattern workbook rows use natural MARD sorting",
          "pattern Excel export filenames stay writable and basename-safe",
          "pattern deduct deltas use natural MARD sorting",
          "normal pattern deduct records full pattern usage when stock is sufficient",
          "backup zip manifest",
          "backup zip pattern image",
          "backup zip stores data URI pattern image bytes",
          "invalid backup zip error",
          "corrupt backup manifest error",
          "missing backup manifest error",
          "incompatible backup manifest error",
          "incomplete backup manifest error",
          "backup import pattern image restore filenames stay writable and basename-safe",
          "import merge",
          "backup import merge ignores negative inventory rows instead of decrementing current stock",
          "backup import merge adds positive imported inventory to current account stock",
          "responsive backup import sanitizer matches the sync sanitizer",
        ],
        storage: [
          "missing active account falls back to first visible account",
          "orphan account data is dropped during load normalization",
          "missing account data slots are recreated as empty inventory and pattern lists",
          "persisted inventory and pattern metadata are sanitized during load normalization",
          "responsive state normalization matches synchronous semantics",
        ],
        recognition: [
          "generated 10x10 JPEG grid",
          "grid-color-count method",
          "F2=40, B2=30, C5=15",
          "white cells ignored",
          "non-29px rectangular grid cells counted by detected grid lines",
          "variable grid counts F2=36, B2=24, C5=12, H7=1",
          "one-cell rare colors are kept in grid recognition",
          "single-color grid counts H7=64",
          "tiny false grid bounds fall back to un-cropped bead pixels",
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
      },
    artifacts: {
        generatedGridPattern: "docs/test-cases/patterns/generated-grid-pattern.jpg",
        generatedVariableCellGridPattern: "docs/test-cases/patterns/generated-variable-cell-grid-pattern.jpg",
        generatedSingleColorGridPattern: "docs/test-cases/patterns/generated-single-color-grid-pattern.jpg",
        generatedFalseTinyGridBoundsPattern: "docs/test-cases/patterns/generated-false-tiny-grid-bounds-pattern.jpg",
        generatedTwoColorLegendPattern: "docs/test-cases/patterns/generated-two-color-legend-pattern.jpg",
        generatedExtendedPrefixLegendPattern: "docs/test-cases/patterns/generated-extended-prefix-legend-pattern.jpg",
        generatedLegendPriorityPattern: "docs/test-cases/patterns/generated-legend-priority-pattern.jpg",
        generatedIncompleteLegendPattern: "docs/test-cases/patterns/generated-incomplete-legend-pattern.jpg",
        generatedZeroCountLegendPattern: "docs/test-cases/patterns/generated-zero-count-legend-pattern.jpg",
      },
    inventoryResults: inventory,
    fileResults: files,
    storageResults: storage,
    recognitionResults: {
        grid: recognition.gridResult,
        variableCellGrid: recognition.variableCellGridResult,
        singleColorGrid: recognition.singleColorGridResult,
        falseTinyGridBounds: recognition.falseTinyGridBoundsResult,
        twoColorLegend: recognition.twoColorLegendResult,
        extendedPrefixLegend: recognition.extendedPrefixLegendResult,
        legendPriority: recognition.legendResult,
        incompleteLegend: {
          error: recognition.incompleteLegendError,
        },
        zeroCountLegend: {
          error: recognition.zeroCountLegendError,
        },
      },
    completionBoundary,
    limitation:
      "This verifier proves local core logic, generated pattern fixtures, workbook/backup parsing, and recognition priority. It does not execute native UI workflows, collect device evidence, apply completed native/manual results, or replace the zero-blocker completion audit.",
  });
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
};

const main = async () => {
  const inventory = await runInventoryChecks();
  const files = await runFileChecks();
  const storage = await runStorageChecks();
  const recognition = await runRecognitionChecks();
  saveArtifacts(inventory, files, storage, recognition);
  console.log("Core verification passed: inventory, storage normalization, workbook export, backup zip, import merge, grid recognition, and legend priority.");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
