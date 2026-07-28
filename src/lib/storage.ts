import AsyncStorage from "@react-native-async-storage/async-storage";
import { sanitizeDeductedDeltas, sanitizeInventory, sanitizePatternBeads } from "./inventory";
import type { Account, AccountData, AppState, Pattern, PatternRecognitionStatus } from "./types";

const STORAGE_KEY = "bead-count/state/v1";

const loadFileSystem = () => import("expo-file-system/legacy");

const createId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;

export const createAccount = (name: string): Account => ({
  id: createId("acct"),
  name: name.trim() || "默认账号",
  createdAt: new Date().toISOString(),
});

export const emptyAccountData = (): AccountData => ({
  inventory: [],
  patterns: [],
});

export const createInitialState = (): AppState => {
  const account = createAccount("默认账号");
  return {
    activeAccountId: account.id,
    accounts: [account],
    dataByAccount: {
      [account.id]: emptyAccountData(),
    },
  };
};

const patternStatuses = new Set<Pattern["status"]>(["available", "deducted"]);
const recognitionStatuses = new Set<PatternRecognitionStatus>(["unrecognized", "recognizing", "success", "failed"]);

const normalizePattern = (pattern: Pattern): Pattern => {
  const beads = sanitizePatternBeads(pattern.beads);
  const status = patternStatuses.has(pattern.status) ? pattern.status : "available";
  const deductedDeltas = status === "deducted"
    ? sanitizeDeductedDeltas(pattern.deductedDeltas, beads)
    : [];
  return {
    ...pattern,
    beads,
    status,
    deductedDeltas: deductedDeltas.length ? deductedDeltas : undefined,
    recognitionStatus: recognitionStatuses.has(pattern.recognitionStatus)
      ? pattern.recognitionStatus
      : beads.length
        ? "success"
        : "unrecognized",
    recognition: {
      confidence: pattern.recognition?.confidence ?? "low",
      note: pattern.recognition?.note ?? "历史图纸记录。",
      method: pattern.recognition?.method,
    },
  };
};

export const loadState = async (): Promise<AppState> => {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const initial = createInitialState();
    await saveState(initial);
    return initial;
  }
  try {
    const parsed = JSON.parse(raw) as AppState;
    if (!parsed.accounts?.length || !parsed.activeAccountId) {
      throw new Error("invalid state");
    }
    parsed.accounts.forEach((account) => {
      parsed.dataByAccount[account.id] = parsed.dataByAccount[account.id] ?? emptyAccountData();
      parsed.dataByAccount[account.id].inventory = sanitizeInventory(
        parsed.dataByAccount[account.id].inventory,
      );
      parsed.dataByAccount[account.id].patterns = (parsed.dataByAccount[account.id].patterns ?? [])
        .map(normalizePattern);
    });
    await saveState(parsed);
    return parsed;
  } catch {
    const initial = createInitialState();
    await saveState(initial);
    return initial;
  }
};

export const saveState = (state: AppState) =>
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));

export const createEntityId = createId;

export const ensurePatternDir = async () => {
  const FileSystem = await loadFileSystem();
  if (!FileSystem.documentDirectory) {
    return;
  }
  const patternDir = `${FileSystem.documentDirectory}patterns/`;
  const info = await FileSystem.getInfoAsync(patternDir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(patternDir, { intermediates: true });
  }
};

export const copyPatternImage = async (uri: string, extension = "jpg") => {
  const FileSystem = await loadFileSystem();
  if (!FileSystem.documentDirectory) {
    return uri;
  }
  await ensurePatternDir();
  const normalizedExt = extension.replace(/^\./, "") || "jpg";
  const target = `${FileSystem.documentDirectory}patterns/${createId("pattern_img")}.${normalizedExt}`;
  await FileSystem.copyAsync({ from: uri, to: target });
  return target;
};

export const readFileAsBase64 = async (uri: string) => {
  const FileSystem = await loadFileSystem();
  return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
};

export const writeTextFile = async (fileName: string, text: string) => {
  const FileSystem = await loadFileSystem();
  const target = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory}${fileName}`;
  await FileSystem.writeAsStringAsync(target, text, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  return target;
};

export const writeBase64File = async (fileName: string, base64: string) => {
  const FileSystem = await loadFileSystem();
  const target = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory}${fileName}`;
  await FileSystem.writeAsStringAsync(target, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return target;
};

export const writePatternImageBase64 = async (fileName: string, base64: string) => {
  const FileSystem = await loadFileSystem();
  if (!FileSystem.documentDirectory) {
    return writeBase64File(fileName, base64);
  }
  await ensurePatternDir();
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, "_");
  const target = `${FileSystem.documentDirectory}patterns/${safeName}`;
  await FileSystem.writeAsStringAsync(target, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return target;
};
