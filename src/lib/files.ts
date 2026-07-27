import JSZip from "jszip";
import * as XLSX from "xlsx";
import { applyDeltas, buildBeadDelta } from "./inventory";
import type { Account, AccountData, BackupFile, BeadDelta, Pattern } from "./types";

const loadStorage = () => import("./storage");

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

export const parseExcelDeltas = async (uri: string): Promise<BeadDelta[]> => {
  const { readFileAsBase64 } = await loadStorage();
  const base64 = await readFileAsBase64(uri);
  const workbook = XLSX.read(base64, { type: "base64" });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!firstSheet) {
    return [];
  }
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
    defval: "",
  });
  return rows
    .map((row) =>
      buildBeadDelta(
        findValue(row, ["mard", "马德", "mard色号"]),
        findValue(row, ["coco", "coco色号"]),
        findValue(row, ["数量", "count", "quantity", "qty"]),
      ),
    )
    .filter((item): item is BeadDelta => Boolean(item));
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

export const exportInventoryExcel = async (data: AccountData) => {
  const { writeBase64File } = await loadStorage();
  const base64 = createInventoryWorkbook(data);
  const uri = await writeBase64File(`bead_inventory_${Date.now()}.xlsx`, base64);
  await shareFile(uri);
  return uri;
};

export const createPatternWorkbook = (pattern: Pattern) => {
  const rows = pattern.beads.map((item) => ({
    mard: item.mard,
    coco: item.coco,
    数量: item.count,
    color: item.colorHex,
  }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "图纸用量");
  return XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
};

export const exportPatternExcel = async (pattern: Pattern) => {
  const { writeBase64File } = await loadStorage();
  const safeName = pattern.name.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 30);
  const base64 = createPatternWorkbook(pattern);
  const uri = await writeBase64File(`pattern_${safeName || pattern.id}.xlsx`, base64);
  await shareFile(uri);
  return uri;
};

export const createBackupZipBase64 = async (
  account: Account,
  data: AccountData,
  readPatternImageBase64?: (pattern: Pattern) => Promise<{ fileName: string; base64: string } | null>,
) => {
  const zip = new JSZip();
  const patternImages: Record<string, string> = {};
  for (const pattern of data.patterns) {
    if (!pattern.imageUri && !readPatternImageBase64) {
      continue;
    }
    const patternImageUri = pattern.imageUri;
    const image = readPatternImageBase64
      ? await readPatternImageBase64(pattern)
      : patternImageUri
        ? await (async () => {
          const { readFileAsBase64 } = await loadStorage();
          return {
            base64: await readFileAsBase64(patternImageUri),
            fileName: `${pattern.id}.${patternImageUri.split(".").pop()?.split("?")[0] || "jpg"}`,
          };
        })()
        : null;
    if (image) {
      const fileName = `patterns/${image.fileName.replace(/[^a-zA-Z0-9._-]+/g, "_")}`;
      patternImages[pattern.id] = fileName;
      zip.file(fileName, image.base64, { base64: true });
    }
  }
  const payload: BackupFile = {
    schema: "bead-count-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    account,
    data,
    patternImages,
  };
  zip.file("bead-count-backup.json", JSON.stringify(payload, null, 2));
  return zip.generateAsync({ type: "base64" });
};

export const buildBackupZip = async (account: Account, data: AccountData) => {
  const { writeBase64File } = await loadStorage();
  const base64 = await createBackupZipBase64(account, data);
  const uri = await writeBase64File(`bead_count_backup_${Date.now()}.zip`, base64);
  await shareFile(uri);
  return uri;
};

export const parseBackupZipBase64 = async (base64: string) => {
  const zip = await JSZip.loadAsync(base64, { base64: true });
  const manifestRaw = await zip.file("bead-count-backup.json")?.async("string");
  if (!manifestRaw) {
    throw new Error("备份文件缺少 bead-count-backup.json");
  }
  const manifest = JSON.parse(manifestRaw) as BackupFile;
  if (manifest.schema !== "bead-count-backup" || manifest.version !== 1) {
    throw new Error("备份文件格式不兼容");
  }
  return { manifest, zip };
};

export const parseBackupZip = async (uri: string) => {
  const { readFileAsBase64 } = await loadStorage();
  const base64 = await readFileAsBase64(uri);
  return parseBackupZipBase64(base64);
};

export const mergeImportedData = (current: AccountData, imported: AccountData) => ({
  inventory: applyDeltas(
    current.inventory,
    imported.inventory.map((item) => ({
      mard: item.mard,
      coco: item.coco,
      delta: item.count,
    })),
  ),
  patterns: [...current.patterns, ...imported.patterns],
});

export const shareFile = async (uri: string) => {
  const Sharing = await import("expo-sharing");
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri);
  }
};
