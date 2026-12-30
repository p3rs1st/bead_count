import { BeadDelta, BeadItem, Pattern, PatternBead, PatternRecognitionMethod, PatternRecognitionStatus } from "./types";
import { completePaletteCodes, isKnownPalettePair, normalizeCocoCode, normalizeMardCode } from "./palette";

export const normalizeCode = (value: unknown) => String(value ?? "").trim().toUpperCase();

export const beadKey = (mard: string, coco: string) =>
  `${normalizeMardCode(mard).toLowerCase()}::${normalizeCocoCode(coco).toLowerCase()}`;

export const beadId = (mard: string, coco: string) =>
  encodeURIComponent(beadKey(mard, coco));

export const displayCode = (mard: string, coco: string) => {
  const mardText = normalizeMardCode(mard);
  const cocoText = normalizeCocoCode(coco);
  if (mardText && cocoText) {
    return `M ${mardText} / C ${cocoText}`;
  }
  if (mardText) {
    return `M ${mardText}`;
  }
  if (cocoText) {
    return `C ${cocoText}`;
  }
  return "未标记";
};

const splitMardCode = (mard: string) => {
  const normalized = normalizeMardCode(mard);
  const match = normalized.match(/^([A-Z]+)(\d+)$/);
  if (!match) {
    return { prefix: normalized, number: Number.POSITIVE_INFINITY };
  }
  return {
    prefix: match[1],
    number: Number.parseInt(match[2], 10),
  };
};

export const compareMardCode = (a: string, b: string) => {
  const left = splitMardCode(a);
  const right = splitMardCode(b);
  const prefixCompare = left.prefix.localeCompare(right.prefix);
  if (prefixCompare !== 0) {
    return prefixCompare;
  }
  if (left.number !== right.number) {
    return left.number - right.number;
  }
  return normalizeMardCode(a).localeCompare(normalizeMardCode(b));
};

export const compareInventoryByMard = (a: Pick<BeadItem, "mard" | "coco">, b: Pick<BeadItem, "mard" | "coco">) => {
  const mardCompare = compareMardCode(a.mard, b.mard);
  if (mardCompare !== 0) {
    return mardCompare;
  }
  return normalizeCocoCode(a.coco).localeCompare(normalizeCocoCode(b.coco));
};

export const sortPatternBeadsByMard = <T extends Pick<PatternBead, "mard" | "coco">>(beads: T[]) =>
  [...beads].sort(compareInventoryByMard);

const inventoryTaskYieldInterval = 200;
const waitForInventoryTaskYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object";

const patternStatuses = new Set<Pattern["status"]>(["available", "deducted"]);
const recognitionStatuses = new Set<PatternRecognitionStatus>(["unrecognized", "recognizing", "success", "failed"]);
const recognitionMethods = new Set<PatternRecognitionMethod>(["legend-usage", "grid-color-count", "pixel-color-cluster"]);
const recognitionConfidences = new Set<Pattern["recognition"]["confidence"]>(["low", "medium", "high"]);

const normalizePatternRecognitionStatus = (status: unknown, beads: PatternBead[]): PatternRecognitionStatus => {
  if (status === "recognizing") {
    return beads.length ? "success" : "failed";
  }
  if (recognitionStatuses.has(status as PatternRecognitionStatus)) {
    return status as PatternRecognitionStatus;
  }
  return beads.length ? "success" : "unrecognized";
};

const normalizePatternRecognitionNote = (pattern: Pattern, recognitionStatus: PatternRecognitionStatus) => {
  if (pattern.recognitionStatus === "recognizing" && recognitionStatus === "failed") {
    return "上次识别未完成，已标记为识别失败，可重新识别或删除。";
  }
  return typeof pattern.recognition?.note === "string" && pattern.recognition.note.trim()
    ? pattern.recognition.note
    : "历史图纸记录。";
};

export const buildBeadDelta = (
  mard: unknown,
  coco: unknown,
  delta: unknown,
): BeadDelta | null => {
  if (!isKnownPalettePair(mard, coco)) {
    return null;
  }
  const { mard: mardText, coco: cocoText } = completePaletteCodes(mard, coco);
  if (!mardText && !cocoText) {
    return null;
  }
  const numericDelta =
    delta === "" || delta === null || delta === undefined
      ? 0
      : Number(delta);
  if (!Number.isFinite(numericDelta) || !Number.isInteger(numericDelta) || numericDelta === 0) {
    return null;
  }
  return {
    mard: normalizeMardCode(mardText),
    coco: normalizeCocoCode(cocoText),
    delta: numericDelta,
  };
};

const mergeValidDeltas = (deltas: BeadDelta[]) => {
  const map = new Map<string, BeadDelta>();
  deltas.forEach((delta) => {
    const normalizedDelta = buildBeadDelta(delta.mard, delta.coco, delta.delta);
    if (!normalizedDelta) {
      return;
    }
    const key = beadKey(normalizedDelta.mard, normalizedDelta.coco);
    const existing = map.get(key);
    map.set(key, {
      ...normalizedDelta,
      delta: (existing?.delta ?? 0) + normalizedDelta.delta,
    });
  });
  return Array.from(map.values()).filter((delta) => delta.delta !== 0);
};

const mergeValidDeltasResponsive = async (deltas: BeadDelta[]) => {
  const map = new Map<string, BeadDelta>();
  for (let index = 0; index < deltas.length; index += 1) {
    if (index > 0 && index % inventoryTaskYieldInterval === 0) {
      await waitForInventoryTaskYield();
    }
    const delta = deltas[index];
    const normalizedDelta = buildBeadDelta(delta.mard, delta.coco, delta.delta);
    if (!normalizedDelta) {
      continue;
    }
    const key = beadKey(normalizedDelta.mard, normalizedDelta.coco);
    const existing = map.get(key);
    map.set(key, {
      ...normalizedDelta,
      delta: (existing?.delta ?? 0) + normalizedDelta.delta,
    });
  }
  return Array.from(map.values()).filter((delta) => delta.delta !== 0);
};

export const sanitizePatternBeads = (beads: unknown): PatternBead[] => {
  if (!Array.isArray(beads)) {
    return [];
  }
  return beads
    .map((bead) => {
      if (!isRecord(bead)) {
        return null;
      }
      const delta = buildBeadDelta(bead.mard, bead.coco, bead.count);
      if (!delta || delta.delta <= 0) {
        return null;
      }
      return {
        ...bead,
        key: beadKey(delta.mard, delta.coco),
        mard: delta.mard,
        coco: delta.coco,
        count: delta.delta,
        colorHex: typeof bead.colorHex === "string" && bead.colorHex.trim() ? bead.colorHex : "#D8DDE6",
      };
    })
    .filter((bead): bead is PatternBead => Boolean(bead));
};

export const sanitizePatternBeadsResponsive = async (beads: unknown): Promise<PatternBead[]> => {
  if (!Array.isArray(beads)) {
    return [];
  }
  const sanitizedBeads: PatternBead[] = [];
  for (let index = 0; index < beads.length; index += 1) {
    if (index > 0 && index % inventoryTaskYieldInterval === 0) {
      await waitForInventoryTaskYield();
    }
    const bead = beads[index];
    if (!isRecord(bead)) {
      continue;
    }
    const delta = buildBeadDelta(bead.mard, bead.coco, bead.count);
    if (!delta || delta.delta <= 0) {
      continue;
    }
    sanitizedBeads.push({
      ...bead,
      key: beadKey(delta.mard, delta.coco),
      mard: delta.mard,
      coco: delta.coco,
      count: delta.delta,
      colorHex: typeof bead.colorHex === "string" && bead.colorHex.trim() ? bead.colorHex : "#D8DDE6",
    });
  }
  return sanitizedBeads;
};

export const sanitizeDeductedDeltas = (
  deltas: unknown,
  allowedBeads?: Pick<PatternBead, "mard" | "coco">[],
): BeadDelta[] => {
  if (!Array.isArray(deltas)) {
    return [];
  }
  const allowedCounts = allowedBeads
    ? allowedBeads.reduce<Map<string, number>>((map, bead) => {
      const key = beadKey(bead.mard, bead.coco);
      const count = "count" in bead && typeof bead.count === "number" ? bead.count : Number.POSITIVE_INFINITY;
      map.set(key, (map.get(key) ?? 0) + count);
      return map;
    }, new Map())
    : null;
  return deltas
    .map((item) => {
      if (!isRecord(item)) {
        return null;
      }
      const delta = buildBeadDelta(item.mard, item.coco, item.delta);
      if (!delta || delta.delta >= 0) {
        return null;
      }
      const key = beadKey(delta.mard, delta.coco);
      const allowedCount = allowedCounts?.get(key);
      if (allowedCounts && (!allowedCount || Math.abs(delta.delta) > allowedCount)) {
        return null;
      }
      if (allowedCounts) {
        allowedCounts.set(key, (allowedCount ?? 0) - Math.abs(delta.delta));
      }
      return delta;
    })
    .filter((delta): delta is BeadDelta => Boolean(delta));
};

export const sanitizeDeductedDeltasResponsive = async (
  deltas: unknown,
  allowedBeads?: Pick<PatternBead, "mard" | "coco">[],
): Promise<BeadDelta[]> => {
  if (!Array.isArray(deltas)) {
    return [];
  }
  const allowedCounts = allowedBeads
    ? allowedBeads.reduce<Map<string, number>>((map, bead) => {
      const key = beadKey(bead.mard, bead.coco);
      const count = "count" in bead && typeof bead.count === "number" ? bead.count : Number.POSITIVE_INFINITY;
      map.set(key, (map.get(key) ?? 0) + count);
      return map;
    }, new Map())
    : null;
  const sanitizedDeltas: BeadDelta[] = [];
  for (let index = 0; index < deltas.length; index += 1) {
    if (index > 0 && index % inventoryTaskYieldInterval === 0) {
      await waitForInventoryTaskYield();
    }
    const item = deltas[index];
    if (!isRecord(item)) {
      continue;
    }
    const delta = buildBeadDelta(item.mard, item.coco, item.delta);
    if (!delta || delta.delta >= 0) {
      continue;
    }
    const key = beadKey(delta.mard, delta.coco);
    const allowedCount = allowedCounts?.get(key);
    if (allowedCounts && (!allowedCount || Math.abs(delta.delta) > allowedCount)) {
      continue;
    }
    if (allowedCounts) {
      allowedCounts.set(key, (allowedCount ?? 0) - Math.abs(delta.delta));
    }
    sanitizedDeltas.push(delta);
  }
  return sanitizedDeltas;
};

const sanitizeColorReplacements = (value: unknown): Pattern["colorReplacements"] => {
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value).filter((entry): entry is [string, string] => {
    const [from, to] = entry;
    return /^[A-Z]+[0-9]+$/.test(from) && typeof to === "string" && /^[A-Z]+[0-9]+$/.test(to) && from !== to;
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
};

const sanitizePatternProgress = (pattern: Pattern) => {
  const valid = (value?: number): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value > 0;
  const gridRows = valid(pattern.gridRows) && valid(pattern.gridColumns) ? pattern.gridRows : undefined;
  return {
    gridRows,
    gridColumns: gridRows ? pattern.gridColumns : undefined,
    makingRow: valid(pattern.makingRow) ? Math.min(pattern.makingRow, gridRows ?? 9999) : undefined,
  };
};

export const sanitizePattern = (pattern: Pattern): Pattern => {
  const beads = sanitizePatternBeads(pattern.beads);
  const status = patternStatuses.has(pattern.status) ? pattern.status : "available";
  const deductedDeltas = status === "deducted"
    ? sanitizeDeductedDeltas(pattern.deductedDeltas, beads)
    : [];
  const recognitionStatus = normalizePatternRecognitionStatus(pattern.recognitionStatus, beads);
  return {
    ...pattern,
    beads,
    status,
    deductedDeltas: deductedDeltas.length ? deductedDeltas : undefined,
    colorReplacements: sanitizeColorReplacements(pattern.colorReplacements),
    ...sanitizePatternProgress(pattern),
    recognitionStatus,
    recognition: {
      confidence: recognitionConfidences.has(pattern.recognition?.confidence) ? pattern.recognition.confidence : "low",
      note: normalizePatternRecognitionNote(pattern, recognitionStatus),
      method: recognitionMethods.has(pattern.recognition?.method as PatternRecognitionMethod)
        ? pattern.recognition?.method
        : undefined,
    },
  };
};

export const sanitizePatternResponsive = async (pattern: Pattern): Promise<Pattern> => {
  const beads = await sanitizePatternBeadsResponsive(pattern.beads);
  const status = patternStatuses.has(pattern.status) ? pattern.status : "available";
  const deductedDeltas = status === "deducted"
    ? await sanitizeDeductedDeltasResponsive(pattern.deductedDeltas, beads)
    : [];
  const recognitionStatus = normalizePatternRecognitionStatus(pattern.recognitionStatus, beads);
  return {
    ...pattern,
    beads,
    status,
    deductedDeltas: deductedDeltas.length ? deductedDeltas : undefined,
    colorReplacements: sanitizeColorReplacements(pattern.colorReplacements),
    ...sanitizePatternProgress(pattern),
    recognitionStatus,
    recognition: {
      confidence: recognitionConfidences.has(pattern.recognition?.confidence) ? pattern.recognition.confidence : "low",
      note: normalizePatternRecognitionNote(pattern, recognitionStatus),
      method: recognitionMethods.has(pattern.recognition?.method as PatternRecognitionMethod)
        ? pattern.recognition?.method
        : undefined,
    },
  };
};

export const sanitizePatternsResponsive = async (patterns: Pattern[]): Promise<Pattern[]> => {
  const sanitizedPatterns: Pattern[] = [];
  for (let index = 0; index < patterns.length; index += 1) {
    if (index > 0 && index % inventoryTaskYieldInterval === 0) {
      await waitForInventoryTaskYield();
    }
    sanitizedPatterns.push(await sanitizePatternResponsive(patterns[index]));
  }
  return sanitizedPatterns;
};

export const sanitizeInventory = (inventory: BeadItem[]) => {
  const map = new Map<string, BeadItem>();

  inventory.forEach((item) => {
    if (!isKnownPalettePair(item.mard, item.coco) || !Number.isFinite(item.count)) {
      return;
    }
    const completed = completePaletteCodes(item.mard, item.coco);
    if (!completed.mard || !completed.coco) {
      return;
    }
    const count = Math.max(0, Math.trunc(item.count));
    const key = beadKey(completed.mard, completed.coco);
    const existing = map.get(key);
    map.set(key, {
      id: existing?.id ?? beadId(completed.mard, completed.coco),
      mard: completed.mard,
      coco: completed.coco,
      count: (existing?.count ?? 0) + count,
      updatedAt: existing?.updatedAt ?? item.updatedAt ?? new Date().toISOString(),
    });
  });

  return Array.from(map.values()).sort(compareInventoryByMard);
};

export const sanitizeInventoryResponsive = async (inventory: BeadItem[]) => {
  const map = new Map<string, BeadItem>();

  for (let index = 0; index < inventory.length; index += 1) {
    if (index > 0 && index % inventoryTaskYieldInterval === 0) {
      await waitForInventoryTaskYield();
    }
    const item = inventory[index];
    if (!isKnownPalettePair(item.mard, item.coco) || !Number.isFinite(item.count)) {
      continue;
    }
    const completed = completePaletteCodes(item.mard, item.coco);
    if (!completed.mard || !completed.coco) {
      continue;
    }
    const count = Math.max(0, Math.trunc(item.count));
    const key = beadKey(completed.mard, completed.coco);
    const existing = map.get(key);
    map.set(key, {
      id: existing?.id ?? beadId(completed.mard, completed.coco),
      mard: completed.mard,
      coco: completed.coco,
      count: (existing?.count ?? 0) + count,
      updatedAt: existing?.updatedAt ?? item.updatedAt ?? new Date().toISOString(),
    });
  }
  await waitForInventoryTaskYield();

  return Array.from(map.values()).sort(compareInventoryByMard);
};

export const applyDeltas = (inventory: BeadItem[], deltas: BeadDelta[]) => {
  const map = new Map<string, BeadItem>();
  const now = new Date().toISOString();

  sanitizeInventory(inventory).forEach((item) => {
    map.set(beadKey(item.mard, item.coco), { ...item });
  });

  mergeValidDeltas(deltas).forEach((delta) => {
    const key = beadKey(delta.mard, delta.coco);
    const existing = map.get(key);
    const nextCount = Math.max(0, (existing?.count ?? 0) + delta.delta);
    map.set(key, {
      id: existing?.id ?? beadId(delta.mard, delta.coco),
      mard: normalizeMardCode(existing?.mard || delta.mard),
      coco: normalizeCocoCode(existing?.coco || delta.coco),
      count: nextCount,
      updatedAt: now,
    });
  });

  return Array.from(map.values()).sort(compareInventoryByMard);
};

export const applyDeltasResponsive = async (inventory: BeadItem[], deltas: BeadDelta[]) => {
  const map = new Map<string, BeadItem>();
  const now = new Date().toISOString();
  const sanitizedInventory = await sanitizeInventoryResponsive(inventory);

  for (let index = 0; index < sanitizedInventory.length; index += 1) {
    if (index > 0 && index % inventoryTaskYieldInterval === 0) {
      await waitForInventoryTaskYield();
    }
    const item = sanitizedInventory[index];
    map.set(beadKey(item.mard, item.coco), { ...item });
  }

  const mergedDeltas = await mergeValidDeltasResponsive(deltas);
  for (let index = 0; index < mergedDeltas.length; index += 1) {
    if (index > 0 && index % inventoryTaskYieldInterval === 0) {
      await waitForInventoryTaskYield();
    }
    const delta = mergedDeltas[index];
    const key = beadKey(delta.mard, delta.coco);
    const existing = map.get(key);
    const nextCount = Math.max(0, (existing?.count ?? 0) + delta.delta);
    map.set(key, {
      id: existing?.id ?? beadId(delta.mard, delta.coco),
      mard: normalizeMardCode(existing?.mard || delta.mard),
      coco: normalizeCocoCode(existing?.coco || delta.coco),
      count: nextCount,
      updatedAt: now,
    });
  }
  await waitForInventoryTaskYield();

  return Array.from(map.values()).sort(compareInventoryByMard);
};

export const patternToDeltas = (
  beads: PatternBead[],
  multiplier: 1 | -1,
): BeadDelta[] =>
  sortPatternBeadsByMard(beads).map((bead) => ({
    mard: bead.mard,
    coco: bead.coco,
    delta: bead.count * multiplier,
  }));

export const buildPatternDeductDeltas = (
  pattern: Pattern,
  inventory: BeadItem[],
  force: boolean,
) =>
  sortPatternBeadsByMard(pattern.beads)
    .map((bead) => {
      const available = getInventoryCount(inventory, bead);
      const actualDeduct = force ? Math.min(available, bead.count) : bead.count;
      return {
        mard: bead.mard,
        coco: bead.coco,
        delta: -actualDeduct,
      };
    })
    .filter((delta) => delta.delta !== 0);

export const buildPatternDeductDeltasResponsive = async (
  pattern: Pattern,
  inventory: BeadItem[],
  force: boolean,
) => {
  const deltas: BeadDelta[] = [];
  const sortedBeads = sortPatternBeadsByMard(pattern.beads);
  for (let index = 0; index < sortedBeads.length; index += 1) {
    if (index > 0 && index % inventoryTaskYieldInterval === 0) {
      await waitForInventoryTaskYield();
    }
    const bead = sortedBeads[index];
    const available = getInventoryCount(inventory, bead);
    const actualDeduct = force ? Math.min(available, bead.count) : bead.count;
    if (actualDeduct !== 0) {
      deltas.push({
        mard: bead.mard,
        coco: bead.coco,
        delta: -actualDeduct,
      });
    }
  }
  await waitForInventoryTaskYield();
  return deltas;
};

export const patternRollbackDeltas = (pattern: Pattern) => {
  const deductedDeltas = sanitizeDeductedDeltas(pattern.deductedDeltas, pattern.beads);
  return deductedDeltas.length
    ? deductedDeltas.map((delta) => ({ ...delta, delta: -delta.delta }))
    : patternToDeltas(sanitizePatternBeads(pattern.beads), 1);
};

export const patternRollbackDeltasResponsive = async (pattern: Pattern) => {
  const deductedDeltas = await sanitizeDeductedDeltasResponsive(pattern.deductedDeltas, pattern.beads);
  if (deductedDeltas.length) {
    const rollbackDeltas: BeadDelta[] = [];
    for (let index = 0; index < deductedDeltas.length; index += 1) {
      if (index > 0 && index % inventoryTaskYieldInterval === 0) {
        await waitForInventoryTaskYield();
      }
      const delta = deductedDeltas[index];
      rollbackDeltas.push({ ...delta, delta: -delta.delta });
    }
    await waitForInventoryTaskYield();
    return rollbackDeltas;
  }
  const beads = await sanitizePatternBeadsResponsive(pattern.beads);
  const rollbackDeltas: BeadDelta[] = [];
  for (let index = 0; index < beads.length; index += 1) {
    if (index > 0 && index % inventoryTaskYieldInterval === 0) {
      await waitForInventoryTaskYield();
    }
    const bead = beads[index];
    rollbackDeltas.push({ mard: bead.mard, coco: bead.coco, delta: bead.count });
  }
  await waitForInventoryTaskYield();
  return rollbackDeltas;
};

export const getInventoryCount = (
  inventory: BeadItem[],
  bead: Pick<BeadItem, "mard" | "coco">,
) =>
  inventory.find((item) => beadKey(item.mard, item.coco) === beadKey(bead.mard, bead.coco))
    ?.count ?? 0;

export const getPatternShortage = (
  inventory: BeadItem[],
  beads: PatternBead[],
) =>
  sortPatternBeadsByMard(beads)
    .map((bead) => {
      const available = getInventoryCount(inventory, bead);
      return {
        bead,
        available,
        missing: Math.max(0, bead.count - available),
      };
    })
    .filter((item) => item.missing > 0);
