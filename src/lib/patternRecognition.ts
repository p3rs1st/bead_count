import { fromByteArray, toByteArray } from "base64-js";
import { Buffer } from "buffer/";
import jpeg from "jpeg-js";
import { PatternBead, PatternRecognitionResult } from "./types";
import { ALL_PALETTE_COLORS } from "./palette";

type Pixel = {
  r: number;
  g: number;
  b: number;
  a: number;
};

type SampledPixel = Pixel & {
  x: number;
  y: number;
};

type Cluster = {
  r: number;
  g: number;
  b: number;
  count: number;
};

type PaletteSample = {
  mard: string;
  coco: string;
  hex: string;
  r: number;
  g: number;
  b: number;
};

type Rect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
  count: number;
};

type GlyphClassification = {
  value: string;
  score: number;
  margin: number;
};

type LegendRecognition = {
  beads: PatternBead[];
  labelCount: number;
  parsedCount: number;
};

type GridLineBounds = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  verticalLines: number[];
  horizontalLines: number[];
};

type GridCellRecognition = {
  beads: PatternBead[];
  cellColorCount: number;
};

const hexToRgb = (hex: string) => {
  const normalized = hex.replace("#", "");
  if (!/^[0-9A-Fa-f]{6}$/.test(normalized)) {
    return null;
  }
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
};

const rgbToHex = (r: number, g: number, b: number) =>
  `#${[r, g, b]
    .map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;

const colorDistance = (a: Pick<Pixel, "r" | "g" | "b">, b: Pick<Pixel, "r" | "g" | "b">) => {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
};

const PALETTE_SAMPLES: PaletteSample[] = ALL_PALETTE_COLORS
  .map((color) => {
    const rgb = color.hex ? hexToRgb(color.hex) : null;
    if (!rgb) {
      return null;
    }
    return {
      mard: color.mard,
      coco: color.coco,
      hex: color.hex,
      ...rgb,
    };
  })
  .filter((item): item is PaletteSample => Boolean(item));

const isTransparent = (pixel: Pixel) => pixel.a < 80;

const isGridLine = (pixel: Pixel) => {
  const max = Math.max(pixel.r, pixel.g, pixel.b);
  const min = Math.min(pixel.r, pixel.g, pixel.b);
  const brightness = luminance(pixel);
  return max - min < 36 && brightness > 24 && brightness < 244;
};

const isWhitePaper = (pixel: Pick<Pixel, "r" | "g" | "b">) => pixel.r > 246 && pixel.g > 246 && pixel.b > 246;

const luminance = (pixel: Pick<Pixel, "r" | "g" | "b">) => pixel.r * 0.299 + pixel.g * 0.587 + pixel.b * 0.114;

const decodeJpegPixels = (base64: string) => {
  const buffer = toByteArray(base64);
  const image = jpeg.decode(buffer, { useTArray: true });
  return {
    width: image.width,
    height: image.height,
    data: image.data,
  };
};

const yieldToUI = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const loadExpoImageTools = async () => {
  const [{ manipulateAsync, SaveFormat }, { readFileAsBase64 }] = await Promise.all([
    import("expo-image-manipulator"),
    import("./storage"),
  ]);
  return { manipulateAsync, SaveFormat, readFileAsBase64 };
};

const clusterPixels = async (pixels: Pixel[]) => {
  const clusters: Cluster[] = [];
  for (let index = 0; index < pixels.length; index += 1) {
    if (index > 0 && index % 1200 === 0) {
      await yieldToUI();
    }
    const pixel = pixels[index];
    const existing = clusters.find((cluster) => colorDistance(cluster, pixel) <= 34);
    if (existing) {
      const nextCount = existing.count + 1;
      existing.r = (existing.r * existing.count + pixel.r) / nextCount;
      existing.g = (existing.g * existing.count + pixel.g) / nextCount;
      existing.b = (existing.b * existing.count + pixel.b) / nextCount;
      existing.count = nextCount;
      continue;
    }
    clusters.push({ r: pixel.r, g: pixel.g, b: pixel.b, count: 1 });
  }

  return clusters
    .filter((cluster) => cluster.count >= 4)
    .sort((a, b) => b.count - a.count)
    .slice(0, 80);
};

const paletteKey = (color: Pick<PaletteSample, "mard" | "coco">) => `${color.mard}::${color.coco}`;

const findNearestPaletteColor = (
  pixel: Pick<Pixel, "r" | "g" | "b">,
  candidates: PaletteSample[] = PALETTE_SAMPLES,
): PaletteSample | null => {
  let nearestColor: PaletteSample | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  candidates.forEach((color) => {
    const distance = colorDistance(pixel, color);
    if (distance < nearestDistance) {
      nearestColor = color;
      nearestDistance = distance;
    }
  });
  return nearestColor && nearestDistance <= 58 ? nearestColor : null;
};

const recognizeByPalette = async (
  pixels: Pixel[],
  candidates: PaletteSample[] = PALETTE_SAMPLES,
  options?: { maxColors?: number; minRatio?: number; minTopRatio?: number },
): Promise<PatternBead[]> => {
  const counts = new Map<string, PaletteSample & { count: number }>();
  for (let index = 0; index < pixels.length; index += 1) {
    if (index > 0 && index % 1200 === 0) {
      await yieldToUI();
    }
    const pixel = pixels[index];
    const matched = findNearestPaletteColor(pixel, candidates);
    if (!matched) {
      continue;
    }
    const key = paletteKey(matched);
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
      continue;
    }
    counts.set(key, { ...matched, count: 1 });
  }

  const sorted = Array.from(counts.values()).sort((a, b) => b.count - a.count);
  const total = sorted.reduce((sum, item) => sum + item.count, 0);
  const topCount = sorted[0]?.count ?? 0;
  const minCount = Math.max(
    8,
    Math.round(total * (options?.minRatio ?? 0.012)),
    Math.round(topCount * (options?.minTopRatio ?? 0.025)),
  );

  return sorted
    .filter((item) => item.count >= minCount)
    .slice(0, options?.maxColors ?? 32)
    .map((item) => ({
      key: paletteKey(item),
      mard: item.mard,
      coco: item.coco,
      count: Math.max(1, Math.round(item.count)),
      colorHex: item.hex,
    }));
};

const compactLinePositions = (positions: number[]) => {
  const lines: number[] = [];
  let current: number[] = [];

  positions.forEach((position) => {
    if (!current.length || position <= current[current.length - 1] + 1) {
      current.push(position);
      return;
    }
    lines.push(Math.round(current.reduce((sum, value) => sum + value, 0) / current.length));
    current = [position];
  });

  if (current.length) {
    lines.push(Math.round(current.reduce((sum, value) => sum + value, 0) / current.length));
  }

  return lines;
};

const findGridBounds = async (image: ReturnType<typeof decodeJpegPixels>): Promise<GridLineBounds | null> => {
  const xCounts = new Array(image.width).fill(0);
  const yCounts = new Array(image.height).fill(0);
  for (let y = 0; y < image.height; y += 1) {
    if (y > 0 && y % 40 === 0) {
      await yieldToUI();
    }
    for (let x = 0; x < image.width; x += 1) {
      if (isGridLine(readImagePixel(image, x, y))) {
        xCounts[x] += 1;
        yCounts[y] += 1;
      }
    }
  }

  const xThreshold = image.height * 0.22;
  const yThreshold = image.width * 0.22;
  const xs = xCounts.map((count, x) => ({ count, x })).filter((item) => item.count >= xThreshold);
  const ys = yCounts.map((count, y) => ({ count, y })).filter((item) => item.count >= yThreshold);
  if (xs.length < 2 || ys.length < 2) {
    return null;
  }
  const verticalLines = compactLinePositions(xs.map((item) => item.x));
  const horizontalLines = compactLinePositions(ys.map((item) => item.y));
  if (verticalLines.length < 2 || horizontalLines.length < 2) {
    return null;
  }

  return {
    left: Math.max(0, verticalLines[0]),
    right: Math.min(image.width - 1, verticalLines[verticalLines.length - 1]),
    top: Math.max(0, horizontalLines[0]),
    bottom: Math.min(image.height - 1, horizontalLines[horizontalLines.length - 1]),
    verticalLines,
    horizontalLines,
  };
};

const cropToBounds = async (
  pixels: SampledPixel[],
  bounds: { left: number; right: number; top: number; bottom: number } | null,
): Promise<SampledPixel[]> => {
  if (!bounds) {
    return pixels;
  }
  const cropped: SampledPixel[] = [];
  for (let index = 0; index < pixels.length; index += 1) {
    if (index > 0 && index % 2400 === 0) {
      await yieldToUI();
    }
    const pixel = pixels[index];
    if (
      pixel.x >= bounds.left &&
      pixel.x <= bounds.right &&
      pixel.y >= bounds.top &&
      pixel.y <= bounds.bottom
    ) {
      cropped.push(pixel);
    }
  }
  return cropped;
};

const mergeByCluster = async (pixels: SampledPixel[]) => {
  const clusters = await clusterPixels(pixels);
  const total = clusters.reduce((sum, item) => sum + item.count, 0);
  const topCount = clusters[0]?.count ?? 0;
  const minCount = Math.max(8, Math.round(total * 0.01), Math.round(topCount * 0.04));
  return clusters
    .filter((cluster) => cluster.count >= minCount)
    .slice(0, 12)
    .map((cluster) => {
      const nearest = findNearestPaletteColor(cluster);
      if (!nearest) {
        const hex = rgbToHex(cluster.r, cluster.g, cluster.b);
        return {
          key: hex,
          mard: "",
          coco: "",
          count: cluster.count,
          colorHex: hex,
        };
      }
      return {
        key: paletteKey(nearest),
        mard: nearest.mard,
        coco: nearest.coco,
        count: cluster.count,
        colorHex: nearest.hex,
      };
    });
};

const medianColor = (pixels: Pixel[]) => {
  if (!pixels.length) {
    return null;
  }
  const sorted = [...pixels].sort((a, b) => (a.r + a.g + a.b) - (b.r + b.g + b.b));
  const trim = Math.floor(sorted.length * 0.12);
  const usable = sorted.slice(trim, sorted.length - trim || sorted.length);
  const sum = usable.reduce(
    (current, pixel) => ({
      r: current.r + pixel.r,
      g: current.g + pixel.g,
      b: current.b + pixel.b,
    }),
    { r: 0, g: 0, b: 0 },
  );
  return {
    r: sum.r / usable.length,
    g: sum.g / usable.length,
    b: sum.b / usable.length,
  };
};

const isGoldWatermark = (pixel: Pixel) => pixel.r > 145 && pixel.g > 105 && pixel.b < 95;

const GLYPH_TEMPLATES: Record<string, string[][]> = {
  A: [[
    ".#####.",
    "#######",
    "##...##",
    "##...##",
    "#######",
    "#######",
    "##...##",
    "##...##",
    "##...##",
  ]],
  B: [[
    "######.",
    "#######",
    "##...##",
    "######.",
    "#######",
    "##...##",
    "##...##",
    "#######",
    "######.",
  ]],
  C: [[
    ".######",
    "#######",
    "###....",
    "##.....",
    "##.....",
    "##.....",
    "###....",
    "#######",
    ".######",
  ]],
  D: [[
    "######.",
    "#######",
    "##...##",
    "##...##",
    "##...##",
    "##...##",
    "##...##",
    "#######",
    "######.",
  ]],
  E: [[
    "#######",
    "#######",
    "##.....",
    "######.",
    "#######",
    "######.",
    "##.....",
    "#######",
    "#######",
  ]],
  F: [[
    "#######",
    "#######",
    "##.....",
    "######.",
    "#######",
    "#######",
    "##.....",
    "##.....",
    "##.....",
  ]],
  G: [[
    ".######",
    "#######",
    "###...#",
    "##.....",
    "##..###",
    "##..###",
    "#######",
    "#######",
    ".######",
  ]],
  H: [[
    "##...##",
    "##...##",
    "##...##",
    "#######",
    "#######",
    "#######",
    "##...##",
    "##...##",
    "##...##",
  ]],
  J: [[
    "#######",
    "#######",
    "....##.",
    "....##.",
    "....##.",
    "....##.",
    "##..##.",
    "######.",
    ".####..",
  ]],
  K: [[
    "##...##",
    "##..##.",
    "##.##..",
    "####...",
    "###....",
    "####...",
    "##.##..",
    "##..##.",
    "##...##",
  ]],
  L: [[
    "##.....",
    "##.....",
    "##.....",
    "##.....",
    "##.....",
    "##.....",
    "##.....",
    "#######",
    "#######",
  ]],
  M: [[
    "##...##",
    "###.###",
    "#######",
    "#######",
    "##.#.##",
    "##...##",
    "##...##",
    "##...##",
    "##...##",
  ]],
  N: [[
    "##...##",
    "###..##",
    "####.##",
    "#######",
    "##.####",
    "##..###",
    "##...##",
    "##...##",
    "##...##",
  ]],
  P: [[
    "######.",
    "#######",
    "##...##",
    "##...##",
    "#######",
    "######.",
    "##.....",
    "##.....",
    "##.....",
  ]],
  Q: [[
    ".#####.",
    "#######",
    "##...##",
    "##...##",
    "##...##",
    "##.####",
    "##..##.",
    "#######",
    ".####.#",
  ]],
  R: [[
    "######.",
    "#######",
    "##...##",
    "##...##",
    "#######",
    "######.",
    "##.##..",
    "##..##.",
    "##...##",
  ]],
  S: [[
    ".######",
    "#######",
    "##.....",
    "######.",
    ".######",
    ".....##",
    "##...##",
    "#######",
    "######.",
  ]],
  T: [[
    "#######",
    "#######",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
  ]],
  W: [[
    "##...##",
    "##...##",
    "##...##",
    "##...##",
    "##.#.##",
    "#######",
    "#######",
    "###.###",
    "##...##",
  ]],
  Y: [[
    "##...##",
    "##...##",
    ".##.##.",
    ".#####.",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
    "..###..",
  ]],
  Z: [[
    "#######",
    "#######",
    "....##.",
    "...##..",
    "..###..",
    ".##....",
    "##.....",
    "#######",
    "#######",
  ]],
  "0": [[
    ".#####.",
    "#######",
    "###.###",
    "###.###",
    "###.###",
    "###.###",
    "###.###",
    "#######",
    ".#####.",
  ]],
  "1": [
    [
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
    [
      "..#####",
      ".######",
      "..#####",
      "...####",
      "...####",
      "...####",
      "...####",
      "...####",
      "...####",
    ],
  ],
  "2": [[
    "######.",
    "#######",
    "#...###",
    "...####",
    "...###.",
    ".#####.",
    "###....",
    "#######",
    "#######",
  ]],
  "3": [[
    "#######",
    "#######",
    "#....##",
    "...####",
    "...####",
    "....###",
    "##...##",
    "#######",
    "#######",
  ]],
  "4": [
    [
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
    [
      "..###..",
      "..###..",
      "..##...",
      ".##.##.",
      ".##.##.",
      "#######",
      "#######",
      "....##.",
      "....##.",
    ],
  ],
  "5": [[
    "#######",
    "#######",
    "####...",
    "######.",
    "#######",
    "##..###",
    "##..###",
    "#######",
    "#######",
  ]],
  "6": [[
    ".#####.",
    "#######",
    "###....",
    "######.",
    "#######",
    "###.###",
    "###.###",
    "#######",
    ".#####.",
  ]],
  "7": [
    [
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
    [
      "#######",
      "#######",
      "....###",
      "....##.",
      "...###.",
      "..####.",
      "..###..",
      ".###...",
      ".###...",
    ],
  ],
  "8": [
    [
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
    [
      ".######",
      "#######",
      "###..##",
      ".######",
      "#######",
      "###.###",
      "###..##",
      "#######",
      ".######",
    ],
    [
      ".#####.",
      "#######",
      "###.###",
      ".#####.",
      ".#####.",
      "###.###",
      "###.###",
      "#######",
      ".#####.",
    ],
  ],
  "9": [[
    ".#####.",
    "#######",
    "###.###",
    "###.###",
    "#######",
    ".######",
    "....###",
    "#######",
    ".#####.",
  ]],
};

const readImagePixel = (image: ReturnType<typeof decodeJpegPixels>, x: number, y: number): Pixel => {
  const px = Math.max(0, Math.min(image.width - 1, Math.round(x)));
  const py = Math.max(0, Math.min(image.height - 1, Math.round(y)));
  const index = (py * image.width + px) * 4;
  return {
    r: image.data[index],
    g: image.data[index + 1],
    b: image.data[index + 2],
    a: image.data[index + 3],
  };
};

const buildComponents = async (
  width: number,
  height: number,
  isMasked: (x: number, y: number) => boolean,
  minCount: number,
) => {
  const seen = new Uint8Array(width * height);
  const components: Rect[] = [];

  for (let y = 0; y < height; y += 1) {
    if (y > 0 && y % 40 === 0) {
      await yieldToUI();
    }
    for (let x = 0; x < width; x += 1) {
      const startIndex = y * width + x;
      if (seen[startIndex]) {
        continue;
      }
      if (!isMasked(x, y)) {
        seen[startIndex] = 1;
        continue;
      }

      const queue: Array<[number, number]> = [[x, y]];
      let head = 0;
      let left = x;
      let right = x;
      let top = y;
      let bottom = y;
      let count = 0;
      seen[startIndex] = 1;

      while (head < queue.length) {
        if (head > 0 && head % 2500 === 0) {
          await yieldToUI();
        }
        const [currentX, currentY] = queue[head];
        head += 1;
        count += 1;
        left = Math.min(left, currentX);
        right = Math.max(right, currentX);
        top = Math.min(top, currentY);
        bottom = Math.max(bottom, currentY);

        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nextX = currentX + dx;
          const nextY = currentY + dy;
          if (nextX < 0 || nextY < 0 || nextX >= width || nextY >= height) {
            continue;
          }
          const nextIndex = nextY * width + nextX;
          if (seen[nextIndex]) {
            continue;
          }
          if (isMasked(nextX, nextY)) {
            seen[nextIndex] = 1;
            queue.push([nextX, nextY]);
          } else {
            seen[nextIndex] = 1;
          }
        }
      }

      if (count >= minCount) {
        components.push({
          left,
          right,
          top,
          bottom,
          width: right - left + 1,
          height: bottom - top + 1,
          count,
        });
      }
    }
  }

  return components;
};

const isLegendLabelPixel = (pixel: Pixel) => {
  const max = Math.max(pixel.r, pixel.g, pixel.b);
  const min = Math.min(pixel.r, pixel.g, pixel.b);
  if (pixel.r > 248 && pixel.g > 248 && pixel.b > 248) {
    return false;
  }
  if (max - min < 20 && pixel.r > 225) {
    return false;
  }
  return luminance(pixel) < 230 || (max - min > 30 && min < 235);
};

const findLegendLabelBoxes = async (image: ReturnType<typeof decodeJpegPixels>) => {
  const components = await buildComponents(
    image.width,
    image.height,
    (x, y) => isLegendLabelPixel(readImagePixel(image, x, y)),
    Math.max(18, Math.round((image.width * image.height) / 30000)),
  );
  const candidates = components.filter((component) => {
    const ratio = component.width / component.height;
    const areaRatio = component.count / (component.width * component.height);
    return (
      component.width >= Math.max(26, image.width * 0.035) &&
      component.width <= image.width * 0.18 &&
      component.height >= Math.max(14, image.height * 0.012) &&
      component.height <= image.height * 0.055 &&
      ratio >= 1.8 &&
      ratio <= 5.8 &&
      areaRatio >= 0.18
    );
  });

  const alignedGroups: Rect[][] = [];
  for (const direction of ["row", "column"] as const) {
    const groups: Rect[][] = [];
    for (const candidate of candidates) {
      const center = direction === "row"
        ? (candidate.top + candidate.bottom) / 2
        : (candidate.left + candidate.right) / 2;
      const existing = groups.find((group) => {
        const groupCenter = group.reduce(
          (sum, item) => sum + (direction === "row" ? (item.top + item.bottom) / 2 : (item.left + item.right) / 2),
          0,
        ) / group.length;
        const tolerance = direction === "row" ? candidate.height * 0.85 : candidate.width * 0.85;
        return Math.abs(groupCenter - center) <= tolerance;
      });
      if (existing) {
        existing.push(candidate);
      } else {
        groups.push([candidate]);
      }
    }

    groups
      .filter((group) => group.length >= 2)
      .forEach((group) => alignedGroups.push(group));
  }

  const bestGroup = alignedGroups
    .map((group) => ({
      group,
      score: group.length * 100000 + group.reduce((sum, item) => sum + item.width * item.height, 0),
    }))
    .sort((a, b) => b.score - a.score)[0]?.group ?? (candidates.length === 1 ? candidates : []);

  return bestGroup.sort((a, b) => a.top - b.top || a.left - b.left);
};

const median = (values: number[]) => {
  if (!values.length) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const extractGlyphComponents = async (
  image: ReturnType<typeof decodeJpegPixels>,
  rect: Rect,
  isInk: (pixel: Pixel) => boolean,
) => {
  const width = rect.width;
  const height = rect.height;
  return (await buildComponents(
    width,
    height,
    (x, y) => isInk(readImagePixel(image, rect.left + x, rect.top + y)),
    4,
  ))
    .map((component) => ({
      ...component,
      left: component.left + rect.left,
      right: component.right + rect.left,
      top: component.top + rect.top,
      bottom: component.bottom + rect.top,
    }))
    .filter((component) =>
      component.height >= Math.max(5, rect.height * 0.45) &&
      component.width >= 2 &&
      component.width <= rect.width * 0.55,
    )
    .sort((a, b) => a.left - b.left);
};

const glyphBitmap = (
  image: ReturnType<typeof decodeJpegPixels>,
  component: Rect,
  isInk: (pixel: Pixel) => boolean,
) => {
  const rows = 9;
  const columns = 7;
  const bitmap: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    let line = "";
    for (let column = 0; column < columns; column += 1) {
      let hits = 0;
      let total = 0;
      const left = component.left + (component.width * column) / columns;
      const right = component.left + (component.width * (column + 1)) / columns;
      const top = component.top + (component.height * row) / rows;
      const bottom = component.top + (component.height * (row + 1)) / rows;
      for (let y = Math.floor(top); y < Math.ceil(bottom); y += 1) {
        for (let x = Math.floor(left); x < Math.ceil(right); x += 1) {
          if (x < component.left || x > component.right || y < component.top || y > component.bottom) {
            continue;
          }
          total += 1;
          if (isInk(readImagePixel(image, x, y))) {
            hits += 1;
          }
        }
      }
      line += hits / Math.max(1, total) > 0.18 ? "#" : ".";
    }
    bitmap.push(line);
  }
  return bitmap;
};

const classifyGlyph = (
  image: ReturnType<typeof decodeJpegPixels>,
  component: Rect,
  isInk: (pixel: Pixel) => boolean,
  allowed: string[],
) => {
  const bitmap = glyphBitmap(image, component, isInk);
  let best: { value: string; score: number } | null = null;
  let secondBestScore = 0;
  for (const value of allowed) {
    for (const template of GLYPH_TEMPLATES[value] ?? []) {
      let matched = 0;
      let total = 0;
      for (let y = 0; y < template.length; y += 1) {
        for (let x = 0; x < template[y].length; x += 1) {
          total += 1;
          if ((bitmap[y]?.[x] === "#") === (template[y][x] === "#")) {
            matched += 1;
          }
        }
      }
      const score = matched / Math.max(1, total);
      if (!best || score > best.score) {
        secondBestScore = best?.score ?? 0;
        best = { value, score };
      } else if (score > secondBestScore) {
        secondBestScore = score;
      }
    }
  }
  if (best?.value === "0" && allowed.includes("8")) {
    const middleRow = bitmap[4] ?? "";
    const middleDensity = [...middleRow].filter((value) => value === "#").length / Math.max(1, middleRow.length);
    const centerColumnDensity = bitmap
      .map((row) => row[3])
      .filter((value) => value === "#").length / Math.max(1, bitmap.length);
    const eightTemplateScore = (GLYPH_TEMPLATES["8"] ?? []).reduce((maxScore, template) => {
      let matched = 0;
      let total = 0;
      for (let y = 0; y < template.length; y += 1) {
        for (let x = 0; x < template[y].length; x += 1) {
          total += 1;
          if ((bitmap[y]?.[x] === "#") === (template[y][x] === "#")) {
            matched += 1;
          }
        }
      }
      return Math.max(maxScore, matched / Math.max(1, total));
    }, 0);
    if (middleDensity >= 0.7 && centerColumnDensity >= 0.45 && eightTemplateScore >= best.score - 0.08) {
      best = { value: "8", score: Math.max(best.score, eightTemplateScore) };
    }
  }
  return best ? { ...best, margin: best.score - secondBestScore } : null;
};

const findPaletteByMard = (mard: string) => PALETTE_SAMPLES.find((item) => item.mard === mard) ?? null;

const SINGLE_LETTER_MARD_PREFIXES = [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "J",
  "K",
  "L",
  "M",
  "N",
  "P",
  "Q",
  "R",
  "S",
  "T",
  "W",
  "Y",
  "Z",
] as const;

const MARD_CODE_PATTERNS = [
  {
    length: 3,
    allowedAt: [
      ["Z"],
      ["G"],
      ["1", "2", "3", "4", "5", "6", "7", "8"],
    ],
  },
  {
    length: 3,
    allowedAt: [
      SINGLE_LETTER_MARD_PREFIXES,
      ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"],
      ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"],
    ],
  },
  {
    length: 2,
    allowedAt: [
      SINGLE_LETTER_MARD_PREFIXES,
      ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
    ],
  },
] as const;

const parseMardCodeFromLabel = async (image: ReturnType<typeof decodeJpegPixels>, box: Rect) => {
  const split = Math.round(box.left + box.width * 0.48);
  const codeRect: Rect = {
    left: box.left + 3,
    right: Math.max(box.left + 3, split - 2),
    top: box.top + 3,
    bottom: box.bottom - 3,
    width: Math.max(1, split - box.left - 4),
    height: Math.max(1, box.height - 6),
    count: 0,
  };
  const luminances: number[] = [];
  for (let y = codeRect.top; y <= codeRect.bottom; y += 1) {
    for (let x = codeRect.left; x <= codeRect.right; x += 1) {
      luminances.push(luminance(readImagePixel(image, x, y)));
    }
  }
  const background = median(luminances);
  const modes = [
    {
      kind: "light",
      isInk: (pixel: Pixel) => luminance(pixel) > Math.max(120, background + 35),
    },
    {
      kind: "dark",
      isInk: (pixel: Pixel) => luminance(pixel) < (background > 180 ? background - 35 : Math.min(105, background - 25)),
    },
  ];

  let best: { mard: string; score: number } | null = null;
  for (const mode of modes) {
    const components = (await extractGlyphComponents(image, codeRect, mode.isInk)).slice(0, 3);
    if (components.length < 2) {
      continue;
    }
    for (const pattern of MARD_CODE_PATTERNS) {
      if (components.length !== pattern.length) {
        continue;
      }
      const chars = components.map((component, index) => classifyGlyph(
        image,
        component,
        mode.isInk,
        [...pattern.allowedAt[index]],
      ));
      if (chars.some((item) => !item || item.score < 0.72 || item.margin < 0.015)) {
        continue;
      }
      const value = chars.map((item) => item?.value).join("");
      const score = chars.reduce((sum, item) => sum + (item?.score ?? 0), 0) / chars.length;
      if (findPaletteByMard(value) && (!best || score > best.score)) {
        best = { mard: value, score };
      }
    }
  }

  if (best) {
    return best;
  }
  return null;
};

const parseCountFromLabel = async (image: ReturnType<typeof decodeJpegPixels>, box: Rect) => {
  const split = Math.round(box.left + box.width * 0.42);
  const numberRect: Rect = {
    left: split + Math.max(2, Math.round(box.width * 0.035)),
    right: box.right - Math.max(4, Math.round(box.width * 0.035)),
    top: box.top + 2,
    bottom: box.bottom - 2,
    width: Math.max(1, box.right - split - Math.max(6, Math.round(box.width * 0.07))),
    height: Math.max(1, box.height - 4),
    count: 0,
  };
  const isInk = (pixel: Pixel) => luminance(pixel) < 150;
  const components = (await extractGlyphComponents(image, numberRect, isInk))
    .filter((component) =>
      component.width <= numberRect.width * 0.34 &&
      component.left > numberRect.left + 1 &&
      component.right < numberRect.right - 1 &&
      !(component.width <= 4 && component.height > numberRect.height * 0.78),
    )
    .slice(0, 5);
  if (!components.length) {
    return null;
  }
  const digits = components.map((component) => classifyGlyph(
    image,
    component,
    isInk,
    ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"],
  ));
  if (digits.some((item) => !item || item.score < 0.72)) {
    return null;
  }
  const value = Number.parseInt(digits.map((item) => item?.value).join(""), 10);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return {
    count: value,
    score: digits.reduce((sum, item) => sum + (item?.score ?? 0), 0) / digits.length,
  };
};

const recognizeLegendUsage = async (image: ReturnType<typeof decodeJpegPixels>): Promise<LegendRecognition> => {
  const boxes = await findLegendLabelBoxes(image);
  const matches = new Map<string, PatternBead & { confidence: number }>();
  let parsedCount = 0;

  for (let boxIndex = 0; boxIndex < boxes.length; boxIndex += 1) {
    if (boxIndex > 0) {
      await yieldToUI();
    }
    const box = boxes[boxIndex];
    const code = await parseMardCodeFromLabel(image, box);
    const count = await parseCountFromLabel(image, box);
    if (!code || !count) {
      continue;
    }
    const color = findPaletteByMard(code.mard);
    if (!color) {
      continue;
    }
    parsedCount += 1;
    const key = paletteKey(color);
    const existing = matches.get(key);
    const bead = {
      key,
      mard: color.mard,
      coco: color.coco,
      count: count.count,
      colorHex: color.hex,
      confidence: (code.score + count.score) / 2,
    };
    if (!existing || bead.confidence > existing.confidence) {
      matches.set(key, bead);
    }
  }

  const result = Array.from(matches.values())
    .filter((item) => item.count >= 0 && item.confidence >= 0.72)
    .sort((a, b) => b.count - a.count)
    .map(({ confidence: _confidence, ...item }) => item);
  return {
    beads: result,
    labelCount: boxes.length,
    parsedCount,
  };
};

const recognizeByGridCells = async (
  image: ReturnType<typeof decodeJpegPixels>,
  gridBounds: GridLineBounds | null,
): Promise<GridCellRecognition> => {
  if (!gridBounds) {
    return { beads: [], cellColorCount: 0 };
  }
  const columns = gridBounds.verticalLines.length - 1;
  const rows = gridBounds.horizontalLines.length - 1;
  if (columns < 8 || rows < 8) {
    return { beads: [], cellColorCount: 0 };
  }
  const samplePositions: [number, number][] = [];

  [0.22, 0.28, 0.72, 0.78].forEach((fy) => {
    [0.18, 0.25, 0.75, 0.82].forEach((fx) => samplePositions.push([fx, fy]));
  });
  [0.18, 0.82].forEach((fy) => {
    for (let fx = 0.25; fx <= 0.75; fx += 0.1) {
      samplePositions.push([fx, fy]);
    }
  });
  [0.18, 0.82].forEach((fx) => {
    for (let fy = 0.25; fy <= 0.75; fy += 0.1) {
      samplePositions.push([fx, fy]);
    }
  });

  const readPixel = (x: number, y: number): Pixel => {
    const px = Math.max(0, Math.min(image.width - 1, Math.round(x)));
    const py = Math.max(0, Math.min(image.height - 1, Math.round(y)));
    const index = (py * image.width + px) * 4;
    return {
      r: image.data[index],
      g: image.data[index + 1],
      b: image.data[index + 2],
      a: image.data[index + 3],
    };
  };

  const cellColors: Array<Pick<Pixel, "r" | "g" | "b">> = [];
  for (let row = 0; row < rows; row += 1) {
    if (row > 0 && row % 8 === 0) {
      await yieldToUI();
    }
    const y1 = gridBounds.horizontalLines[row];
    const y2 = gridBounds.horizontalLines[row + 1];
    const cellHeight = y2 - y1;
    for (let column = 0; column < columns; column += 1) {
      const x1 = gridBounds.verticalLines[column];
      const x2 = gridBounds.verticalLines[column + 1];
      const cellWidth = x2 - x1;
      if (cellWidth < 3 || cellHeight < 3) {
        continue;
      }
      const samples = samplePositions
        .map(([fx, fy]) => readPixel(x1 + cellWidth * fx, y1 + cellHeight * fy))
        .filter((pixel) => !isGridLine(pixel) && !isGoldWatermark(pixel));
      const color = medianColor(samples);
      if (!color || isWhitePaper(color)) {
        continue;
      }
      cellColors.push(color);
    }
  }

  const roughCounts = new Map<string, PaletteSample & { count: number }>();
  for (let index = 0; index < cellColors.length; index += 1) {
    if (index > 0 && index % 1200 === 0) {
      await yieldToUI();
    }
    const color = cellColors[index];
    const matched = findNearestPaletteColor(color);
    if (!matched || colorDistance(color, matched) > 95) {
      continue;
    }
    const key = paletteKey(matched);
    const existing = roughCounts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      roughCounts.set(key, { ...matched, count: 1 });
    }
  }
  const totalCells = Array.from(roughCounts.values()).reduce((sum, item) => sum + item.count, 0);
  const topCount = Math.max(...Array.from(roughCounts.values()).map((item) => item.count), 0);
  const dynamicCandidates = Array.from(roughCounts.values())
    .filter((item) => item.count >= Math.max(2, Math.round(totalCells * 0.01), Math.round(topCount * 0.025)))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);
  const candidates = dynamicCandidates.length >= 2 ? dynamicCandidates : PALETTE_SAMPLES;
  const counts = new Map<string, PaletteSample & { count: number }>();

  for (let index = 0; index < cellColors.length; index += 1) {
    if (index > 0 && index % 1200 === 0) {
      await yieldToUI();
    }
    const color = cellColors[index];
    let matched = findNearestPaletteColor(color, candidates);
    if (!matched || colorDistance(color, matched) > 95) {
      matched = findNearestPaletteColor(color);
    }
    if (!matched || colorDistance(color, matched) > 95) {
      continue;
    }
    const key = paletteKey(matched);
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { ...matched, count: 1 });
    }
  }

  return {
    beads: Array.from(counts.values())
      .filter((item) => item.count >= 1)
      .sort((a, b) => b.count - a.count)
      .map((item) => ({
        key: paletteKey(item),
        mard: item.mard,
        coco: item.coco,
        count: item.count,
        colorHex: item.hex,
      })),
    cellColorCount: cellColors.length,
  };
};

const describeRecognitionSamples = (
  image: ReturnType<typeof decodeJpegPixels>,
  samples: {
    allPixels: number;
    beadPixels: number;
    chartPixels: number;
    fallbackPixels: number;
    gridBounds: GridLineBounds | null;
    gridCellColors: number;
  },
) => {
  const gridInfo = samples.gridBounds
    ? `${samples.gridBounds.verticalLines.length}x${samples.gridBounds.horizontalLines.length}`
    : "none";
  return `尺寸 ${image.width}x${image.height}，有效采样 ${samples.allPixels}，主体颜色采样 ${samples.beadPixels}，裁剪采样 ${samples.chartPixels}，兜底采样 ${samples.fallbackPixels}，网格线 ${gridInfo}，格子颜色采样 ${samples.gridCellColors}`;
};

export const recognizePatternImageBase64 = async (
  legendBase64: string,
  bodyBase64 = legendBase64,
  mode: "strict" | "review" | "grid" = "strict",
): Promise<PatternRecognitionResult> => {
  if (mode !== "grid") {
    const legendImage = decodeJpegPixels(legendBase64);
    await yieldToUI();
    const legend = await recognizeLegendUsage(legendImage);
    if (
      legend.labelCount > 0 &&
      legend.beads.length === legend.labelCount &&
      legend.parsedCount === legend.labelCount
    ) {
      return {
        beads: legend.beads,
        method: "legend-usage",
        confidence: "high",
        note: "已优先读取图纸色号用量栏；未使用豆子颜色估算。",
      };
    }
    if (legend.labelCount >= 2) {
      const note = `图纸色号栏识别不完整：检测到 ${legend.labelCount} 个色号标签，读取了 ${legend.beads.length} 种颜色。请对照原图补齐，或改为按格识别。`;
      if (mode === "strict") {
        throw new Error(`图纸色号栏识别不完整：检测到 ${legend.labelCount} 个色号标签，成功读取 ${legend.parsedCount} 个。为避免错误扣减，未保存本次结果。请放大或裁正图纸后重试。`);
      }
      return { beads: legend.beads, method: "legend-usage", confidence: "low", note, requiresReview: true };
    }
  }

  const image = decodeJpegPixels(bodyBase64);
  const pixels: SampledPixel[] = [];
  const beadPixels: SampledPixel[] = [];

  for (let y = 0; y < image.height; y += 2) {
    if (y > 0 && y % 40 === 0) {
      await yieldToUI();
    }
    for (let x = 0; x < image.width; x += 2) {
      const index = (y * image.width + x) * 4;
      const pixel = {
        r: image.data[index],
        g: image.data[index + 1],
        b: image.data[index + 2],
        a: image.data[index + 3],
        x,
        y,
      };
      if (!isTransparent(pixel)) {
        pixels.push(pixel);
        if (!isGridLine(pixel) && !isWhitePaper(pixel)) {
          beadPixels.push(pixel);
        }
      }
    }
  }

  const gridBounds = await findGridBounds(image);
  const chartPixels = await cropToBounds(beadPixels, gridBounds);
  const recognitionPixels = chartPixels.length >= 20 ? chartPixels : beadPixels;
  const gridRecognition = await recognizeByGridCells(image, gridBounds);
  const sampleDescription = () => describeRecognitionSamples(image, {
    allPixels: pixels.length,
    beadPixels: beadPixels.length,
    chartPixels: chartPixels.length,
    fallbackPixels: recognitionPixels.length,
    gridBounds,
    gridCellColors: gridRecognition.cellColorCount,
  });

  if (gridRecognition.beads.length >= 1) {
    return {
      beads: gridRecognition.beads,
      method: "grid-color-count",
      confidence: "medium",
      note: "未读取到可信色号用量栏，已按图纸主体豆子格颜色统计。",
    };
  }

  if (recognitionPixels.length < 20) {
    throw new Error(`图纸无法识别：未找到足够的颜色格。${sampleDescription()}`);
  }

  const clusteredMatches = await mergeByCluster(recognitionPixels);
  if (clusteredMatches.length >= 2) {
    return {
      beads: clusteredMatches,
      method: "pixel-color-cluster",
      confidence: "low",
      note: "未读取到可信色号用量栏，已按图纸主体颜色聚类估算。",
    };
  }

  const paletteMatches = await recognizeByPalette(recognitionPixels, PALETTE_SAMPLES, {
    maxColors: 12,
    minRatio: 0.02,
    minTopRatio: 0.06,
  });
  if (paletteMatches.length) {
    return {
      beads: paletteMatches,
      method: "pixel-color-cluster",
      confidence: "low",
      note: "未读取到可信色号用量栏，已按图纸主体颜色匹配色卡估算。",
    };
  }

  const clusters = await clusterPixels(recognitionPixels);
  if (!clusters.length) {
    throw new Error(`图纸无法识别：颜色统计结果为空。${sampleDescription()}`);
  }

  return {
    beads: clusters.map((cluster, index) => {
      const hex = rgbToHex(cluster.r, cluster.g, cluster.b);
      return {
        key: hex,
        mard: "",
        coco: `色块 ${index + 1}`,
        count: cluster.count,
        colorHex: hex,
      };
    }),
    method: "pixel-color-cluster",
    confidence: "low",
    note: "未读取到可信色号用量栏，已返回主体颜色块估算结果。",
  };
};

export const generatePhotoPattern = async (base64: string, gridSize: number, stockColors?: string[]) => {
  const image = decodeJpegPixels(base64);
  const columns = Math.max(1, Math.round(gridSize * image.width / Math.max(image.width, image.height)));
  const rows = Math.max(1, Math.round(gridSize * image.height / Math.max(image.width, image.height)));
  const colors = stockColors
    ? PALETTE_SAMPLES.filter((color) => stockColors.includes(color.mard))
    : PALETTE_SAMPLES;
  if (!colors.length) throw new Error("当前库存没有可用于生成图纸的颜色。");
  const nearest = (sample: Pick<Pixel, "r" | "g" | "b">, palette: PaletteSample[]) =>
    palette.reduce((best, color) => colorDistance(sample, color) < colorDistance(sample, best) ? color : best);
  const pixels: Array<Pick<Pixel, "r" | "g" | "b">> = [];
  const frequency = new Map<PaletteSample, number>();
  for (let row = 0; row < rows; row += 1) {
    if (row % 4 === 0) await yieldToUI();
    for (let col = 0; col < columns; col += 1) {
      const pixel = { r: 0, g: 0, b: 0 };
      for (let dy = 0; dy < 3; dy += 1) {
        for (let dx = 0; dx < 3; dx += 1) {
          const x = Math.floor((col + (dx + 0.5) / 3) * image.width / columns);
          const y = Math.floor((row + (dy + 0.5) / 3) * image.height / rows);
          const offset = (y * image.width + x) * 4;
          pixel.r += image.data[offset] / 9;
          pixel.g += image.data[offset + 1] / 9;
          pixel.b += image.data[offset + 2] / 9;
        }
      }
      const color = nearest(pixel, colors);
      frequency.set(color, (frequency.get(color) ?? 0) + 1);
      pixels.push(pixel);
    }
  }
  const palette = [...frequency.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([color]) => color);
  const cells = pixels.map((pixel) => nearest(pixel, palette));
  const cellSize = 20;
  const width = columns * cellSize + 1;
  const height = rows * cellSize + 1;
  const data = new Uint8Array(width * height * 4);
  const counts = new Map<PaletteSample, number>();
  for (const color of cells) counts.set(color, (counts.get(color) ?? 0) + 1);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const color = cells[Math.floor(y / cellSize) * columns + Math.floor(x / cellSize)];
      const gridLine = x % cellSize === 0 || y % cellSize === 0;
      data[offset] = gridLine ? 120 : color.r;
      data[offset + 1] = gridLine ? 120 : color.g;
      data[offset + 2] = gridLine ? 120 : color.b;
      data[offset + 3] = 255;
    }
  }
  await yieldToUI();
  // jpeg-js uses Buffer.from in its synchronous CommonJS encoder.
  const jpegGlobals = globalThis as { Buffer?: { from(bytes: number[]): Uint8Array } };
  const originalBuffer = jpegGlobals.Buffer;
  let encoded: Uint8Array;
  try {
    jpegGlobals.Buffer ??= Buffer;
    encoded = jpeg.encode({ width, height, data }, 90).data;
  } finally {
    if (originalBuffer === undefined) delete jpegGlobals.Buffer;
  }
  return {
    base64: fromByteArray(encoded),
    rows,
    columns,
    beads: [...counts.entries()].map(([color, count]) => ({
      key: paletteKey(color), mard: color.mard, coco: color.coco, colorHex: color.hex, count,
    })),
    note: `照片已生成 ${columns} × ${rows} 格图纸，共 ${counts.size} 色。请核对用色和库存。`,
  };
};

export const generatePhotoPatternFromUri = async (uri: string, gridSize: number, stockColors?: string[]) => {
  const { manipulateAsync, SaveFormat, readFileAsBase64 } = await loadExpoImageTools();
  const normalized = await manipulateAsync(uri, [], { compress: 0.9, format: SaveFormat.JPEG });
  return generatePhotoPattern(await readFileAsBase64(normalized.uri), gridSize, stockColors);
};

export const recognizePatternImage = async (uri: string, mode?: "review" | "grid"): Promise<PatternRecognitionResult> => {
  const { manipulateAsync, SaveFormat, readFileAsBase64 } = await loadExpoImageTools();
  let sourceUri = uri;
  let sourceBase64 = await readFileAsBase64(uri);
  let sourceImage: ReturnType<typeof decodeJpegPixels>;
  try {
    sourceImage = decodeJpegPixels(sourceBase64);
  } catch {
    const normalizedSource = await manipulateAsync(
      uri,
      [],
      { compress: 1, format: SaveFormat.JPEG, base64: true },
    );
    sourceUri = normalizedSource.uri;
    sourceBase64 = normalizedSource.base64 ?? await readFileAsBase64(normalizedSource.uri);
    sourceImage = decodeJpegPixels(sourceBase64);
  }
  const normalizeForWidth = async (targetWidth: number) => {
    if (sourceImage.width <= targetWidth) {
      return sourceBase64;
    }
    const normalized = await manipulateAsync(
      sourceUri,
      [{ resize: { width: targetWidth } }],
      { compress: 1, format: SaveFormat.JPEG, base64: false },
    );
    return readFileAsBase64(normalized.uri);
  };
  const [legendBase64, bodyBase64] = await Promise.all([
    normalizeForWidth(1440),
    normalizeForWidth(720),
  ]);
  return recognizePatternImageBase64(legendBase64, bodyBase64, mode);
};
