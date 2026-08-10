import AsyncStorage from "@react-native-async-storage/async-storage";
import { sanitizeInventory, sanitizeInventoryResponsive, sanitizePattern, sanitizePatternsResponsive } from "./inventory";
import type { Account, AccountData, AppState } from "./types";

const STORAGE_KEY = "bead-count/state/v1";
const storageNormalizeYieldInterval = 10;
const waitForStorageNormalizeYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const waitForStorageParseYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const waitForStorageSaveYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const waitForStorageFileYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const loadFileSystem = () => import("expo-file-system/legacy");
const writableFileRoot = (FileSystem: Awaited<ReturnType<typeof loadFileSystem>>) => {
  const root = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!root) {
    throw new Error("当前设备没有可写文件目录，请稍后重试或换用支持文件存储的设备。");
  }
  return root;
};
type LoadStateOptions = {
  onRecover?: (error: unknown) => void;
};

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

export const normalizeAppState = (state: AppState): AppState => {
  if (!Array.isArray(state.accounts) || !state.accounts.length) {
    throw new Error("invalid state");
  }
  const sourceData = state.dataByAccount && typeof state.dataByAccount === "object"
    ? state.dataByAccount
    : {};
  const activeAccountId = state.accounts.some((account) => account.id === state.activeAccountId)
    ? state.activeAccountId
    : state.accounts[0].id;
  const dataByAccount = state.accounts.reduce<AppState["dataByAccount"]>((normalized, account) => {
    const accountData = sourceData[account.id] ?? emptyAccountData();
    normalized[account.id] = {
      inventory: sanitizeInventory(Array.isArray(accountData.inventory) ? accountData.inventory : []),
      patterns: (Array.isArray(accountData.patterns) ? accountData.patterns : []).map(sanitizePattern),
    };
    return normalized;
  }, {});
  return {
    ...state,
    activeAccountId,
    dataByAccount,
  };
};

export const normalizeAppStateResponsive = async (state: AppState): Promise<AppState> => {
  if (!Array.isArray(state.accounts) || !state.accounts.length) {
    throw new Error("invalid state");
  }
  const sourceData = state.dataByAccount && typeof state.dataByAccount === "object"
    ? state.dataByAccount
    : {};
  const activeAccountId = state.accounts.some((account) => account.id === state.activeAccountId)
    ? state.activeAccountId
    : state.accounts[0].id;
  const dataByAccount: AppState["dataByAccount"] = {};
  for (let index = 0; index < state.accounts.length; index += 1) {
    if (index > 0 && index % storageNormalizeYieldInterval === 0) {
      await waitForStorageNormalizeYield();
    }
    const account = state.accounts[index];
    const accountData = sourceData[account.id] ?? emptyAccountData();
    const rawInventory = Array.isArray(accountData.inventory) ? accountData.inventory : [];
    const rawPatterns = Array.isArray(accountData.patterns) ? accountData.patterns : [];
    dataByAccount[account.id] = {
      inventory: await sanitizeInventoryResponsive(rawInventory),
      patterns: await sanitizePatternsResponsive(rawPatterns),
    };
  }
  return {
    ...state,
    activeAccountId,
    dataByAccount,
  };
};

export const loadState = async (options: LoadStateOptions = {}): Promise<AppState> => {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const initial = createInitialState();
    await saveState(initial);
    return initial;
  }
  try {
    await waitForStorageParseYield();
    const parsed = JSON.parse(raw) as AppState;
    await waitForStorageParseYield();
    const normalized = await normalizeAppStateResponsive(parsed);
    await saveState(normalized);
    return normalized;
  } catch (error) {
    options.onRecover?.(error);
    const initial = createInitialState();
    await saveState(initial);
    return initial;
  }
};

export const saveState = async (state: AppState) => {
  await waitForStorageSaveYield();
  const serializedState = JSON.stringify(state);
  await waitForStorageSaveYield();
  return AsyncStorage.setItem(STORAGE_KEY, serializedState);
};

export const createEntityId = createId;

const ensurePatternDirForFileSystem = async (FileSystem: Awaited<ReturnType<typeof loadFileSystem>>) => {
  const patternDir = `${writableFileRoot(FileSystem)}patterns/`;
  const info = await FileSystem.getInfoAsync(patternDir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(patternDir, { intermediates: true });
  }
  return patternDir;
};

export const ensurePatternDir = async () => {
  const FileSystem = await loadFileSystem();
  await ensurePatternDirForFileSystem(FileSystem);
};

export const copyPatternImage = async (uri: string, extension = "jpg") => {
  const FileSystem = await loadFileSystem();
  const patternDir = await ensurePatternDirForFileSystem(FileSystem);
  const normalizedExt = extension.replace(/^\./, "") || "jpg";
  const target = `${patternDir}${createId("pattern_img")}.${normalizedExt}`;
  await waitForStorageFileYield();
  await FileSystem.copyAsync({ from: uri, to: target });
  await waitForStorageFileYield();
  return target;
};

export const readFileAsBase64 = async (uri: string) => {
  const FileSystem = await loadFileSystem();
  await waitForStorageFileYield();
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  await waitForStorageFileYield();
  return base64;
};

export const writeTextFile = async (fileName: string, text: string) => {
  const FileSystem = await loadFileSystem();
  const target = `${writableFileRoot(FileSystem)}${fileName}`;
  await waitForStorageFileYield();
  await FileSystem.writeAsStringAsync(target, text, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  await waitForStorageFileYield();
  return target;
};

export const writeBase64File = async (fileName: string, base64: string) => {
  const FileSystem = await loadFileSystem();
  const target = `${writableFileRoot(FileSystem)}${fileName}`;
  await waitForStorageFileYield();
  await FileSystem.writeAsStringAsync(target, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  await waitForStorageFileYield();
  return target;
};

export const safeRestoredPatternImageFileName = (fileName: string) => {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, "_");
  if (!safeName || !/[a-zA-Z0-9]/.test(safeName)) {
    return "pattern.jpg";
  }
  return safeName;
};

export const writePatternImageBase64 = async (fileName: string, base64: string) => {
  const FileSystem = await loadFileSystem();
  const patternDir = await ensurePatternDirForFileSystem(FileSystem);
  const safeName = `${createId("pattern_restore")}_${safeRestoredPatternImageFileName(fileName)}`;
  const target = `${patternDir}${safeName}`;
  await waitForStorageFileYield();
  await FileSystem.writeAsStringAsync(target, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  await waitForStorageFileYield();
  return target;
};
