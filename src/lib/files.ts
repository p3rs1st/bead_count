import JSZip from "jszip";
import * as XLSX from "xlsx";
import {
  applyDeltas,
  buildBeadDelta,
  sanitizePattern,
  sanitizePatternResponsive,
  sortPatternBeadsByMard,
} from "./inventory";
import type { Account, AccountData, BackupFile, BeadDelta, Pattern } from "./types";

const loadStorage = () => import("./storage");
const waitForFileTaskYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const fileTaskRowYieldInterval = 200;
type FileProgress = (label: string) => void | Promise<void>;
type JsonPrimitive = string | number | boolean | null;
type BackupZipOptions = {
  exportedAt?: string;
  entryDate?: Date;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object";

const mimeTypeForFile = (fileName: string) => {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith(".xlsx")) {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  if (lowerName.endsWith(".zip")) {
    return "application/zip";
  }
  return "application/octet-stream";
};

const downloadBase64InBrowser = async (fileName: string, base64: string) => {
  if (
    typeof document === "undefined" ||
    typeof Blob === "undefined" ||
    typeof URL === "undefined" ||
    typeof atob === "undefined"
  ) {
    return null;
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    if (index > 0 && index % 65536 === 0) {
      await waitForFileTaskYield();
    }
    bytes[index] = binary.charCodeAt(index);
  }
  const blob = new Blob([bytes], { type: mimeTypeForFile(fileName) });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return `download:${fileName}`;
};

const dataUriImageBase64 = (uri: string) => {
  const match = uri.match(/^data:.*?;base64,(.+)$/);
  return match?.[1] ?? null;
};

const safeBackupPatternImageFileName = (fileName: string, fallbackId: string) => {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, "_");
  if (!safeName || !/[a-zA-Z0-9]/.test(safeName)) {
    const safeFallbackId = fallbackId.replace(/[^a-zA-Z0-9._-]+/g, "_");
    return `${safeFallbackId && /[a-zA-Z0-9]/.test(safeFallbackId) ? safeFallbackId : "pattern"}.jpg`;
  }
  return safeName;
};

const uniqueZipEntryName = (fileName: string, usedNames: Set<string>) => {
  if (!usedNames.has(fileName)) {
    usedNames.add(fileName);
    return fileName;
  }
  const slashIndex = fileName.lastIndexOf("/");
  const directory = slashIndex >= 0 ? fileName.slice(0, slashIndex + 1) : "";
  const basename = slashIndex >= 0 ? fileName.slice(slashIndex + 1) : fileName;
  const extensionIndex = basename.lastIndexOf(".");
  const stem = extensionIndex > 0 ? basename.slice(0, extensionIndex) : basename;
  const extension = extensionIndex > 0 ? basename.slice(extensionIndex) : "";
  let suffix = 2;
  let candidate = `${directory}${stem}_${suffix}${extension}`;
  while (usedNames.has(candidate)) {
    suffix += 1;
    candidate = `${directory}${stem}_${suffix}${extension}`;
  }
  usedNames.add(candidate);
  return candidate;
};

export const safePatternExcelFileName = (pattern: Pick<Pattern, "id" | "name">) => {
  const safeName = String(pattern.name ?? "").replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]+/g, "_").slice(0, 30);
  const safeFallbackId = String(pattern.id ?? "").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60);
  const baseName = safeName || (safeFallbackId && /[a-zA-Z0-9]/.test(safeFallbackId) ? safeFallbackId : "pattern");
  return `pattern_${baseName}.xlsx`;
};

export const safeInventoryExcelFileName = (account: Pick<Account, "id" | "name">, timestamp = Date.now()) => {
  const safeName = String(account.name ?? "").replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]+/g, "_").slice(0, 30);
  const safeFallbackId = String(account.id ?? "").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60);
  const baseName = safeName || (safeFallbackId && /[a-zA-Z0-9]/.test(safeFallbackId) ? safeFallbackId : "account");
  return `bead_inventory_${baseName}_${timestamp}.xlsx`;
};

export const safeBackupZipFileName = (account: Pick<Account, "id" | "name">, timestamp = Date.now()) => {
  const safeName = String(account.name ?? "").replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]+/g, "_").slice(0, 30);
  const safeFallbackId = String(account.id ?? "").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60);
  const baseName = safeName || (safeFallbackId && /[a-zA-Z0-9]/.test(safeFallbackId) ? safeFallbackId : "account");
  return `bead_count_backup_${baseName}_${timestamp}.zip`;
};

const appendJsonField = (parts: string[], key: string, value: JsonPrimitive | Record<string, string> | undefined) => {
  if (value === undefined) {
    return;
  }
  if (parts.length) {
    parts.push(",");
  }
  parts.push(`${JSON.stringify(key)}:${JSON.stringify(value)}`);
};

const stringifyJsonArrayResponsive = async <T>(
  items: T[],
  stringifyItem: (item: T) => Promise<string> | string,
) => {
  const parts = ["["];
  for (let index = 0; index < items.length; index += 1) {
    if (index > 0 && index % fileTaskRowYieldInterval === 0) {
      await waitForFileTaskYield();
    }
    if (index > 0) {
      parts.push(",");
    }
    parts.push(await stringifyItem(items[index]));
  }
  parts.push("]");
  return parts.join("");
};

const stringifyRecordResponsive = async (record: Record<string, string>) => {
  const entries = Object.entries(record);
  const parts = ["{"];
  for (let index = 0; index < entries.length; index += 1) {
    if (index > 0 && index % fileTaskRowYieldInterval === 0) {
      await waitForFileTaskYield();
    }
    const [key, value] = entries[index];
    if (index > 0) {
      parts.push(",");
    }
    parts.push(`${JSON.stringify(key)}:${JSON.stringify(value)}`);
  }
  parts.push("}");
  return parts.join("");
};

const stringifyPatternResponsive = async (pattern: Pattern) => {
  const beads = await stringifyJsonArrayResponsive(pattern.beads, (bead) => JSON.stringify(bead));
  const fields: string[] = [];
  appendJsonField(fields, "id", pattern.id);
  appendJsonField(fields, "name", pattern.name);
  appendJsonField(fields, "imageUri", pattern.imageUri);
  appendJsonField(fields, "importedAt", pattern.importedAt);
  if (fields.length) {
    fields.push(",");
  }
  fields.push(`${JSON.stringify("beads")}:${beads}`);
  appendJsonField(fields, "status", pattern.status);
  appendJsonField(fields, "colorReplacements", pattern.colorReplacements);
  appendJsonField(fields, "gridRows", pattern.gridRows);
  appendJsonField(fields, "gridColumns", pattern.gridColumns);
  appendJsonField(fields, "makingRow", pattern.makingRow);
  if (pattern.deductedDeltas !== undefined) {
    const deductedDeltas = await stringifyJsonArrayResponsive(pattern.deductedDeltas, (delta) => JSON.stringify(delta));
    if (fields.length) {
      fields.push(",");
    }
    fields.push(`${JSON.stringify("deductedDeltas")}:${deductedDeltas}`);
  }
  appendJsonField(fields, "recognitionStatus", pattern.recognitionStatus);
  if (fields.length) {
    fields.push(",");
  }
  fields.push(`${JSON.stringify("recognition")}:${JSON.stringify(pattern.recognition)}`);
  return `{${fields.join("")}}`;
};

const stringifyBackupManifestResponsive = async (
  account: Account,
  data: AccountData,
  patternImages: Record<string, string>,
  exportedAt: string,
) => {
  const inventory = await stringifyJsonArrayResponsive(data.inventory, (item) => JSON.stringify(item));
  await waitForFileTaskYield();
  const patterns = await stringifyJsonArrayResponsive(data.patterns, stringifyPatternResponsive);
  await waitForFileTaskYield();
  const patternImageRecord = await stringifyRecordResponsive(patternImages);
  await waitForFileTaskYield();
  return [
    "{",
    `${JSON.stringify("schema")}:${JSON.stringify("bead-count-backup")},`,
    `${JSON.stringify("version")}:1,`,
    `${JSON.stringify("exportedAt")}:${JSON.stringify(exportedAt)},`,
    `${JSON.stringify("account")}:${JSON.stringify(account)},`,
    `${JSON.stringify("data")}:{"inventory":${inventory},"patterns":${patterns}},`,
    `${JSON.stringify("patternImages")}:${patternImageRecord}`,
    "}",
  ].join("");
};

const findValue = (row: Record<string, unknown>, names: string[]) => {
  const entries = Object.entries(row);
  for (const [key, value] of entries) {
    const normalized = key.trim().toLowerCase();
    if (names.includes(normalized)) {
      return value;
    }
  }
  return undefined;
};

const buildExcelBeadDelta = (row: Record<string, unknown>) => {
  const amount = findValue(row, ["数量", "count", "quantity", "qty"]);
  if (amount === "" || amount === null || amount === undefined) {
    return null;
  }
  return buildBeadDelta(
    findValue(row, ["mard", "马德", "mard色号"]),
    findValue(row, ["coco", "coco色号"]),
    amount,
  );
};

export const parseExcelDeltasBase64 = (base64: string): BeadDelta[] => {
  const workbook = XLSX.read(base64, { type: "base64" });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!firstSheet) {
    return [];
  }
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
    defval: "",
  });
  return rows
    .map(buildExcelBeadDelta)
    .filter((item): item is BeadDelta => Boolean(item));
};

const parseExcelDeltasBase64WithRowYield = async (base64: string): Promise<BeadDelta[]> => {
  await waitForFileTaskYield();
  const workbook = XLSX.read(base64, { type: "base64" });
  await waitForFileTaskYield();
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!firstSheet) {
    return [];
  }
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
    defval: "",
  });
  const deltas: BeadDelta[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    if (index > 0 && index % fileTaskRowYieldInterval === 0) {
      await waitForFileTaskYield();
    }
    const delta = buildExcelBeadDelta(rows[index]);
    if (delta) {
      deltas.push(delta);
    }
  }
  await waitForFileTaskYield();
  return deltas;
};

export const parseExcelDeltasBase64Responsive = async (base64: string): Promise<BeadDelta[]> => {
  return parseExcelDeltasBase64WithRowYield(base64);
};

export const parseExcelDeltasFromReader = async (
  uri: string,
  readFileAsBase64: (uri: string) => Promise<string>,
): Promise<BeadDelta[]> => {
  const base64 = await readFileAsBase64(uri);
  return parseExcelDeltasBase64Responsive(base64);
};

export const parseExcelDeltas = async (uri: string): Promise<BeadDelta[]> => {
  const { readFileAsBase64 } = await loadStorage();
  return parseExcelDeltasFromReader(uri, readFileAsBase64);
};

export const createInventoryWorkbook = (data: AccountData) => {
  const rows = data.inventory.map((item) => ({
    mard: item.mard,
    coco: item.coco,
    数量: item.count,
  }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "库存");
  return XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
};

export const createInventoryWorkbookResponsive = async (data: AccountData) => {
  const rows: Array<{ mard: string; coco: string; 数量: number }> = [];
  for (let index = 0; index < data.inventory.length; index += 1) {
    if (index > 0 && index % fileTaskRowYieldInterval === 0) {
      await waitForFileTaskYield();
    }
    const item = data.inventory[index];
    rows.push({
      mard: item.mard,
      coco: item.coco,
      数量: item.count,
    });
  }
  await waitForFileTaskYield();
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "库存");
  return XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
};

export const exportInventoryExcel = async (data: AccountData, account: Pick<Account, "id" | "name">, onProgress?: FileProgress) => {
  await onProgress?.("生成库存表");
  await waitForFileTaskYield();
  const base64 = await createInventoryWorkbookResponsive(data);
  await waitForFileTaskYield();
  await onProgress?.("准备库存文件");
  const fileName = safeInventoryExcelFileName(account);
  const browserUri = await downloadBase64InBrowser(fileName, base64);
  if (browserUri) {
    return browserUri;
  }
  await onProgress?.("保存库存文件");
  const { writeBase64File } = await loadStorage();
  const uri = await writeBase64File(fileName, base64);
  await onProgress?.("分享库存文件");
  await shareFile(uri);
  return uri;
};

export const createPatternWorkbook = (pattern: Pattern) => {
  const rows = sortPatternBeadsByMard(pattern.beads).map((item) => ({
    mard: item.mard,
    coco: item.coco,
    数量: item.count,
    color: item.colorHex,
  }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "图纸用量");
  return XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
};

export const createPatternWorkbookResponsive = async (pattern: Pattern) => {
  await waitForFileTaskYield();
  const rows: Array<{ mard: string; coco: string; 数量: number; color: string }> = [];
  const sortedBeads = sortPatternBeadsByMard(pattern.beads);
  for (let index = 0; index < sortedBeads.length; index += 1) {
    if (index > 0 && index % fileTaskRowYieldInterval === 0) {
      await waitForFileTaskYield();
    }
    const item = sortedBeads[index];
    rows.push({
      mard: item.mard,
      coco: item.coco,
      数量: item.count,
      color: item.colorHex,
    });
  }
  await waitForFileTaskYield();
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "图纸用量");
  return XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
};

export const exportPatternExcel = async (pattern: Pattern, onProgress?: FileProgress) => {
  await onProgress?.("生成图纸表");
  await waitForFileTaskYield();
  const base64 = await createPatternWorkbookResponsive(pattern);
  await waitForFileTaskYield();
  await onProgress?.("准备图纸文件");
  const fileName = safePatternExcelFileName(pattern);
  const browserUri = await downloadBase64InBrowser(fileName, base64);
  if (browserUri) {
    return browserUri;
  }
  await onProgress?.("保存图纸文件");
  const { writeBase64File } = await loadStorage();
  const uri = await writeBase64File(fileName, base64);
  await onProgress?.("分享图纸文件");
  await shareFile(uri);
  return uri;
};

export const createBackupZipBase64 = async (
  account: Account,
  data: AccountData,
  readPatternImageBase64?: (pattern: Pattern) => Promise<{ fileName: string; base64: string } | null>,
  onProgress?: FileProgress,
  options?: BackupZipOptions,
) => {
  const zip = new JSZip();
  const patternImages: Record<string, string> = {};
  const usedPatternImageNames = new Set<string>();
  const zipFileOptions = {
    ...(options?.entryDate ? { date: options.entryDate } : {}),
    createFolders: false,
  };
  const patternCount = data.patterns.length;
  if (patternCount) {
    await onProgress?.(`打包图纸 0/${patternCount}`);
  }
  let packedPatternCount = 0;
  for (const pattern of data.patterns) {
    await waitForFileTaskYield();
    const patternImageUri = pattern.imageUri;
    if (patternImageUri || readPatternImageBase64) {
      let image: { fileName: string; base64: string } | null = null;
      try {
        image = readPatternImageBase64
          ? await readPatternImageBase64(pattern)
          : patternImageUri
            ? await (async () => {
              const dataUriBase64 = dataUriImageBase64(patternImageUri);
              if (dataUriBase64) {
                return {
                  base64: dataUriBase64,
                  fileName: `${pattern.id}.jpg`,
                };
              }
              const { readFileAsBase64 } = await loadStorage();
              return {
                base64: await readFileAsBase64(patternImageUri),
                fileName: `${pattern.id}.${patternImageUri.split(".").pop()?.split("?")[0] || "jpg"}`,
              };
            })()
            : null;
      } catch {
        image = null;
      }
      if (image) {
        const fileName = uniqueZipEntryName(`patterns/${safeBackupPatternImageFileName(image.fileName, pattern.id)}`, usedPatternImageNames);
        patternImages[pattern.id] = fileName;
        zip.file(fileName, image.base64, { base64: true, ...zipFileOptions });
      }
      await waitForFileTaskYield();
    }
    packedPatternCount += 1;
    if (patternCount) {
      await onProgress?.(`打包图纸 ${packedPatternCount}/${patternCount}`);
    }
  }
  await waitForFileTaskYield();
  const manifest = await stringifyBackupManifestResponsive(
    account,
    data,
    patternImages,
    options?.exportedAt ?? new Date().toISOString(),
  );
  await waitForFileTaskYield();
  zip.file("bead-count-backup.json", manifest, zipFileOptions);
  await waitForFileTaskYield();
  const base64 = await zip.generateAsync({ type: "base64" });
  await waitForFileTaskYield();
  return base64;
};

export const buildBackupZip = async (account: Account, data: AccountData, onProgress?: FileProgress) => {
  await onProgress?.("打包备份");
  const base64 = await createBackupZipBase64(account, data, undefined, onProgress);
  await waitForFileTaskYield();
  await onProgress?.("准备备份文件");
  const fileName = safeBackupZipFileName(account);
  const browserUri = await downloadBase64InBrowser(fileName, base64);
  if (browserUri) {
    return browserUri;
  }
  await onProgress?.("保存备份");
  const { writeBase64File } = await loadStorage();
  const uri = await writeBase64File(fileName, base64);
  await onProgress?.("分享备份");
  await shareFile(uri);
  return uri;
};

export const parseBackupZipBase64 = async (base64: string) => {
  await waitForFileTaskYield();
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(base64, { base64: true });
  } catch {
    throw new Error("备份文件无法读取，请选择由本应用导出的完整备份 ZIP。");
  }
  await waitForFileTaskYield();
  const manifestRaw = await zip.file("bead-count-backup.json")?.async("string");
  if (!manifestRaw) {
    throw new Error("备份文件缺少 bead-count-backup.json");
  }
  let manifest: BackupFile;
  try {
    await waitForFileTaskYield();
    manifest = JSON.parse(manifestRaw) as BackupFile;
    await waitForFileTaskYield();
  } catch {
    throw new Error("备份文件清单无法解析，请重新导出完整备份后再导入。");
  }
  if (manifest.schema !== "bead-count-backup" || manifest.version !== 1) {
    throw new Error("备份文件格式不兼容");
  }
  if (!manifest.account || !Array.isArray(manifest.data?.inventory) || !Array.isArray(manifest.data?.patterns)) {
    throw new Error("备份文件内容不完整，请重新导出完整备份后再导入。");
  }
  await waitForFileTaskYield();
  return { manifest, zip };
};

export const parseBackupZipFromReader = async (
  uri: string,
  readFileAsBase64: (uri: string) => Promise<string>,
) => {
  const base64 = await readFileAsBase64(uri);
  return parseBackupZipBase64(base64);
};

export const parseBackupZip = async (uri: string) => {
  const { readFileAsBase64 } = await loadStorage();
  return parseBackupZipFromReader(uri, readFileAsBase64);
};

export const sanitizeImportedData = (imported: AccountData): AccountData => {
  const importedInventory = isRecord(imported) && Array.isArray(imported.inventory) ? imported.inventory : [];
  const importedPatterns = isRecord(imported) && Array.isArray(imported.patterns) ? imported.patterns : [];
  const inventoryDeltas = importedInventory.reduce<BeadDelta[]>((deltas, item) => {
    if (!isRecord(item)) {
      return deltas;
    }
    const delta = buildBeadDelta(item.mard, item.coco, item.count);
    if (delta && delta.delta >= 0) {
      deltas.push(delta);
    }
    return deltas;
  }, []);
  return {
    inventory: applyDeltas([], inventoryDeltas),
    patterns: importedPatterns
      .filter((pattern): pattern is Pattern => isRecord(pattern))
      .map(sanitizePattern)
      .filter((pattern) => pattern.beads.length > 0),
  };
};

const sanitizeImportedDataWithRowYield = async (imported: AccountData): Promise<AccountData> => {
  const importedInventory = isRecord(imported) && Array.isArray(imported.inventory) ? imported.inventory : [];
  const importedPatterns = isRecord(imported) && Array.isArray(imported.patterns) ? imported.patterns : [];
  const inventoryDeltas: BeadDelta[] = [];
  for (let index = 0; index < importedInventory.length; index += 1) {
    if (index > 0 && index % fileTaskRowYieldInterval === 0) {
      await waitForFileTaskYield();
    }
    const rawInventory = importedInventory[index];
    if (!isRecord(rawInventory)) {
      continue;
    }
    const delta = buildBeadDelta(rawInventory.mard, rawInventory.coco, rawInventory.count);
    if (delta && delta.delta >= 0) {
      inventoryDeltas.push(delta);
    }
  }
  const patterns: Pattern[] = [];
  for (let index = 0; index < importedPatterns.length; index += 1) {
    if (index > 0 && index % fileTaskRowYieldInterval === 0) {
      await waitForFileTaskYield();
    }
    const rawPattern = importedPatterns[index];
    if (!isRecord(rawPattern)) {
      continue;
    }
    const pattern = await sanitizePatternResponsive(rawPattern as Pattern);
    if (pattern.beads.length > 0) {
      patterns.push(pattern);
    }
  }
  await waitForFileTaskYield();
  return {
    inventory: applyDeltas([], inventoryDeltas),
    patterns,
  };
};

export const sanitizeImportedDataResponsive = async (imported: AccountData): Promise<AccountData> => {
  return sanitizeImportedDataWithRowYield(imported);
};

export const mergeImportedData = (current: AccountData, imported: AccountData) => {
  const sanitized = sanitizeImportedData(imported);
  return {
    inventory: applyDeltas(current.inventory, sanitized.inventory.map((item) => ({
      mard: item.mard,
      coco: item.coco,
      delta: item.count,
    }))),
    patterns: [...current.patterns, ...sanitized.patterns],
  };
};

export const shareFile = async (uri: string) => {
  const Sharing = await import("expo-sharing");
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("当前设备不支持系统分享面板，请稍后重试或换用支持分享的设备。");
  }
  await Sharing.shareAsync(uri);
};
