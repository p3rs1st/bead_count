import * as Sharing from "expo-sharing";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { applyDeltas, buildBeadDelta } from "./inventory";
import { readFileAsBase64, writeBase64File, writeTextFile } from "./storage";
import { Account, AccountData, BackupFile, BeadDelta, Pattern } from "./types";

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
  const safeName = pattern.name.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 30);
  const base64 = createPatternWorkbook(pattern);
  const uri = await writeBase64File(`pattern_${safeName || pattern.id}.xlsx`, base64);
  await shareFile(uri);
  return uri;
};

export const buildBackupZip = async (account: Account, data: AccountData) => {
  const zip = new JSZip();
  const patternImages: Record<string, string> = {};
  for (const pattern of data.patterns) {
    if (pattern.imageUri) {
      const base64 = await readFileAsBase64(pattern.imageUri);
      const ext = pattern.imageUri.split(".").pop()?.split("?")[0] || "jpg";
      const fileName = `patterns/${pattern.id}.${ext}`;
      patternImages[pattern.id] = fileName;
      zip.file(fileName, base64, { base64: true });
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
  const base64 = await zip.generateAsync({ type: "base64" });
  const uri = await writeBase64File(`bead_count_backup_${Date.now()}.zip`, base64);
  await shareFile(uri);
  return uri;
};

export const parseBackupZip = async (uri: string) => {
  const base64 = await readFileAsBase64(uri);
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
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri);
  }
};
